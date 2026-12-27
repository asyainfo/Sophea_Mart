import {
  createContext,
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
} from "react";
import { supabase } from "../services/supabase";
import { adminApi } from "../../features/mart/services/adminApi";
import { recordAdminActivity } from "../utils/security";

export const AuthContext = createContext(null);

const IDLE_STRICT_MS = 30 * 60 * 1000; // 30 minutes when "Keep me signed in" is unchecked
const IDLE_SHIFT_MS = 12 * 60 * 60 * 1000; // 12-hour store shift when "Keep me signed in" is checked
const LAST_ACTIVITY_KEY = "sophea_admin_last_activity";
const KEEP_SIGNED_IN_KEY = "sophea_keep_signed_in_v1";
const EPHEMERAL_TAB_KEY = "sophea_ephemeral_session_v1";

function clearAllSessionCaches() {
  adminApi.clearCache();
  try {
    localStorage.removeItem("sophea_depot_snapshot_v1");
  } catch {
    // ignore storage errors
  }
  import("../../features/depot/services/depotApi")
    .then((m) => m.depotApi?.clearCache?.())
    .catch(() => {});
  import("../../features/mart/services/analyticsApi")
    .then((m) => m.analyticsApi?.invalidateDashboardCache?.())
    .catch(() => {});
}

function readKeepSignedInPref() {
  try {
    const val = localStorage.getItem(KEEP_SIGNED_IN_KEY);
    return val === null ? true : val === "1";
  } catch {
    return true;
  }
}

function writeActivityNow() {
  const now = Date.now();
  try {
    sessionStorage.setItem(LAST_ACTIVITY_KEY, String(now));
  } catch {
    // Ignore storage error
  }
  return now;
}

function clearActivityTracking() {
  try {
    sessionStorage.removeItem(LAST_ACTIVITY_KEY);
    sessionStorage.removeItem(EPHEMERAL_TAB_KEY);
  } catch {
    // Ignore storage error
  }
}

const initialUrlHasRecovery =
  typeof window !== "undefined" &&
  (window.location.hash.includes("type=recovery") ||
    window.location.search.includes("type=recovery") ||
    window.location.search.includes("token_hash=") ||
    window.location.pathname === "/reset-password" ||
    window.location.pathname === "/update-password");

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [resolvedUserId, setResolvedUserId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [needsMfaChallenge, setNeedsMfaChallenge] = useState(false);
  const [keepSignedIn, setKeepSignedIn] = useState(() => readKeepSignedInPref());
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(
    initialUrlHasRecovery,
  );

  const loadedUserIdRef = useRef(null);
  const inFlightPromiseRef = useRef(null);
  const lastActivityRef = useRef(Date.now());

  const fetchProfile = useCallback(async (userId, force = false) => {
    if (!userId) {
      loadedUserIdRef.current = null;
      inFlightPromiseRef.current = null;
      setProfile(null);
      setResolvedUserId(null);
      return { data: null, error: null };
    }

    if (!force && loadedUserIdRef.current === userId) {
      return { data: null, error: null, skipped: true };
    }

    if (!force && inFlightPromiseRef.current) {
      return inFlightPromiseRef.current;
    }

    const promise = (async () => {
      try {
        const { data, error } = await supabase
          .from("profiles")
          .select("*")
          .eq("id", userId)
          .maybeSingle();

        if (error) throw error;
        loadedUserIdRef.current = userId;
        setProfile(data || null);
        setResolvedUserId(userId);
        return { data: data || null, error: null };
      } catch (err) {
        console.error("Error fetching profile:", err.message);
        loadedUserIdRef.current = null;
        setResolvedUserId(userId);
        return { data: null, error: err };
      } finally {
        inFlightPromiseRef.current = null;
      }
    })();

    inFlightPromiseRef.current = promise;
    return promise;
  }, []);

  const refreshMfaState = useCallback(async (hasSession) => {
    if (!hasSession) {
      setNeedsMfaChallenge(false);
      return false;
    }
    try {
      const { data, error } =
        await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (!error && data) {
        const challenge =
          data.currentLevel === "aal1" && data.nextLevel === "aal2";
        setNeedsMfaChallenge(challenge);
        return challenge;
      }
    } catch {
      // Ignore if MFA endpoint unavailable
    }
    setNeedsMfaChallenge(false);
    return false;
  }, []);

  useEffect(() => {
    let isMounted = true;

    const handleSession = async (sessionUser, forceProfile = false) => {
      if (!isMounted) return;

      if (sessionUser?.id) {
        // Resolve profile & MFA BEFORE committing `user` so App never flashes
        // AccessDeniedScreen ("Staff Authorization Required") while permissions load.
        await Promise.all([
          fetchProfile(sessionUser.id, forceProfile),
          refreshMfaState(true),
        ]);
        if (!isMounted) return;
        setUser((prev) => {
          if (
            prev?.id === sessionUser?.id &&
            prev?.email === sessionUser?.email
          ) {
            return prev;
          }
          return sessionUser;
        });
      } else {
        loadedUserIdRef.current = null;
        inFlightPromiseRef.current = null;
        setResolvedUserId(null);
        setProfile(null);
        setNeedsMfaChallenge(false);
        setUser(null);
      }

      if (isMounted) setLoading(false);
    };

    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!isMounted) return;
      if (session?.user && !readKeepSignedInPref() && !initialUrlHasRecovery) {
        let hasActiveTabSession = false;
        try {
          hasActiveTabSession = sessionStorage.getItem(EPHEMERAL_TAB_KEY) === "1";
        } catch {
          hasActiveTabSession = true;
        }
        if (!hasActiveTabSession) {
          await supabase.auth.signOut();
          handleSession(null, false);
          return;
        }
      }
      if (session?.user) {
        lastActivityRef.current = writeActivityNow();
      }
      handleSession(session?.user ?? null, false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") {
        setIsPasswordRecovery(true);
        lastActivityRef.current = writeActivityNow();
        handleSession(session?.user ?? null, false);
      } else if (event === "SIGNED_OUT") {
        setIsPasswordRecovery(false);
        clearActivityTracking();
        clearAllSessionCaches();
        handleSession(null, false);
      } else if (event === "MFA_CHALLENGE_VERIFIED") {
        refreshMfaState(Boolean(session?.user?.id));
      } else if (event === "USER_UPDATED") {
        handleSession(session?.user ?? null, true);
      } else if (event === "SIGNED_IN") {
        lastActivityRef.current = writeActivityNow();
        handleSession(session?.user ?? null, false);
      } else {
        handleSession(session?.user ?? null, false);
      }
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, [fetchProfile, refreshMfaState]);

  const login = useCallback(async (email, password, options = {}) => {
    const cleanEmail = (email || "").trim().toLowerCase();
    const shouldKeepSignedIn =
      options?.keepSignedIn !== undefined
        ? Boolean(options.keepSignedIn)
        : readKeepSignedInPref();

    // Update activity & persistence flags BEFORE signInWithPassword so
    // onAuthStateChange("SIGNED_IN") never races with stale timestamps.
    lastActivityRef.current = writeActivityNow();
    setKeepSignedIn(shouldKeepSignedIn);
    try {
      localStorage.setItem(KEEP_SIGNED_IN_KEY, shouldKeepSignedIn ? "1" : "0");
      if (shouldKeepSignedIn) {
        sessionStorage.removeItem(EPHEMERAL_TAB_KEY);
      } else {
        sessionStorage.setItem(EPHEMERAL_TAB_KEY, "1");
      }
    } catch {
      // Ignore storage error
    }

    const { data, error } = await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password,
    });

    if (error) {
      return { success: false, error: error.message };
    }

    if (data?.user?.id) {
      const { data: prof, error: profErr } = await fetchProfile(data.user.id, true);
      if (profErr) {
        await supabase.auth.signOut();
        return {
          success: false,
          error: "Could not verify staff permissions. Please check your connection and try again.",
        };
      }
      const role = prof?.role;
      if (role !== "admin" && role !== "cashier") {
        await supabase.auth.signOut();
        return {
          success: false,
          error: "Access denied: Admin or Cashier account required.",
        };
      }
      lastActivityRef.current = writeActivityNow();
      recordAdminActivity("auth.login", "Signed in to Sophea Mart V1.0.0", cleanEmail);
      await refreshMfaState(true);
      return {
        success: true,
        error: null,
        user: {
          id: data.user.id,
          email: cleanEmail,
          role,
          fullName: prof?.full_name || "",
        },
      };
    }

    return { success: true, error: null };
  }, [fetchProfile, refreshMfaState]);

  const logout = useCallback(async (reason = "") => {
    const currentEmail = user?.email || "";
    try {
      await supabase.auth.signOut();
    } finally {
      clearActivityTracking();
      clearAllSessionCaches();
      loadedUserIdRef.current = null;
      inFlightPromiseRef.current = null;
      setIsPasswordRecovery(false);
      setResolvedUserId(null);
      setUser(null);
      setProfile(null);
      setNeedsMfaChallenge(false);
      if (currentEmail) {
        recordAdminActivity(
          "auth.logout",
          reason || "Signed out",
          currentEmail,
        );
      }
    }
  }, [user?.email]);

  // Idle auto-lock timer (12h shift window when Keep Signed In is ON, 30m strict when OFF)
  useEffect(() => {
    if (!user?.id || isPasswordRecovery) return;

    const timeoutMs = keepSignedIn ? IDLE_SHIFT_MS : IDLE_STRICT_MS;

    const markActive = () => {
      const now = Date.now();
      if (now - lastActivityRef.current > 5000) {
        lastActivityRef.current = writeActivityNow();
      }
    };

    try {
      const stored = Number(sessionStorage.getItem(LAST_ACTIVITY_KEY) || 0);
      if (stored && Date.now() - stored > timeoutMs) {
        logout("Auto-locked after inactivity");
        return;
      }
      if (!stored) {
        lastActivityRef.current = writeActivityNow();
      }
    } catch {
      // Ignore storage error
    }

    const events = ["mousedown", "keydown", "touchstart", "click"];
    events.forEach((ev) => window.addEventListener(ev, markActive, { passive: true }));

    const interval = setInterval(() => {
      if (Date.now() - lastActivityRef.current >= timeoutMs) {
        window.dispatchEvent(
          new CustomEvent("global-toast", {
            detail: {
              message: keepSignedIn
                ? "Shift session locked after 12 hours of inactivity."
                : "Session locked after 30 minutes of inactivity.",
              type: "info",
            },
          }),
        );
        logout("Idle session timeout");
      }
    }, 30000);

    return () => {
      clearInterval(interval);
      events.forEach((ev) => window.removeEventListener(ev, markActive));
    };
  }, [user?.id, keepSignedIn, isPasswordRecovery, logout]);

  const sendPasswordReset = useCallback(async (email) => {
    const cleanEmail = (email || "").trim().toLowerCase();
    const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    if (error) {
      console.error("Error sending reset email:", error.message);
      return { success: false, error: error.message };
    }
    return { success: true, error: null };
  }, []);

  const updatePassword = useCallback(async (newPassword) => {
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      console.error("Error updating password:", error.message);
      return { success: false, error: error.message };
    }
    lastActivityRef.current = writeActivityNow();
    setIsPasswordRecovery(false);
    return { success: true, error: null };
  }, []);

  const clearPasswordRecovery = useCallback(() => {
    setIsPasswordRecovery(false);
  }, []);

  const refreshProfile = useCallback(() => {
    if (user?.id) {
      return fetchProfile(user.id, true);
    }
    return Promise.resolve(null);
  }, [user?.id, fetchProfile]);

  // Periodically re-verify staff role when returning to tab (>15 min) so revoked staff lose access promptly
  const lastRoleCheckRef = useRef(Date.now());
  useEffect(() => {
    if (!user?.id || isPasswordRecovery) return;
    const onFocusOrVisible = () => {
      if (document.visibilityState === "hidden") return;
      const now = Date.now();
      if (now - lastRoleCheckRef.current < 15 * 60 * 1000) return;
      lastRoleCheckRef.current = now;
      fetchProfile(user.id, true).then(({ data, error }) => {
        if (!error && data && data.role !== "admin" && data.role !== "cashier") {
          logout("Staff access revoked");
        }
      });
    };
    window.addEventListener("focus", onFocusOrVisible);
    document.addEventListener("visibilitychange", onFocusOrVisible);
    return () => {
      window.removeEventListener("focus", onFocusOrVisible);
      document.removeEventListener("visibilitychange", onFocusOrVisible);
    };
  }, [user?.id, isPasswordRecovery, fetchProfile, logout]);

  const isAdmin = profile?.role === "admin";
  const isCashier = profile?.role === "cashier";
  const isStaff = isAdmin || isCashier;
  const verifyingRole = Boolean(user?.id && resolvedUserId !== user.id);

  const contextValue = useMemo(
    () => ({
      user,
      profile,
      loading,
      verifyingRole,
      isAdmin,
      isCashier,
      isStaff,
      needsMfaChallenge,
      refreshMfaState,
      keepSignedIn,
      isPasswordRecovery,
      clearPasswordRecovery,
      refreshProfile,
      login,
      logout,
      signOut: logout,
      sendPasswordReset,
      updatePassword,
    }),
    [
      user,
      profile,
      loading,
      verifyingRole,
      isAdmin,
      isCashier,
      isStaff,
      needsMfaChallenge,
      refreshMfaState,
      keepSignedIn,
      isPasswordRecovery,
      clearPasswordRecovery,
      refreshProfile,
      login,
      logout,
      sendPasswordReset,
      updatePassword,
    ],
  );

  return (
    <AuthContext.Provider value={contextValue}>{children}</AuthContext.Provider>
  );
}
