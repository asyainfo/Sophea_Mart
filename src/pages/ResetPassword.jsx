import { useState, useEffect, useCallback, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../shared/hooks/useAuth";
import { supabase } from "../shared/services/supabase";
import Button from "../shared/components/ui/Button";
import {
  FiEye,
  FiEyeOff,
  FiLoader,
  FiLock,
  FiCheckCircle,
  FiAlertCircle,
  FiArrowLeft,
} from "react-icons/fi";
import { useTranslation } from "react-i18next";

export default function ResetPassword() {
  const { t } = useTranslation();
  const { updatePassword, user, clearPasswordRecovery } = useAuth();
  const navigate = useNavigate();

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [verifyingLink, setVerifyingLink] = useState(true);
  const [hasValidSession, setHasValidSession] = useState(false);
  const [linkErrorDesc, setLinkErrorDesc] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [isSuccess, setIsSuccess] = useState(false);

  const submittingRef = useRef(false);
  const redirectTimerRef = useRef(null);

  const wipeFields = useCallback(() => {
    setNewPassword("");
    setConfirmPassword("");
    setShowPassword(false);
  }, []);

  const handleBackToLogin = useCallback(() => {
    if (redirectTimerRef.current) {
      clearTimeout(redirectTimerRef.current);
      redirectTimerRef.current = null;
    }
    wipeFields();
    clearPasswordRecovery?.();
    if (typeof window !== "undefined" && (window.location.hash || window.location.search)) {
      window.history.replaceState(null, "", window.location.pathname);
    }
    navigate("/", { replace: true });
  }, [wipeFields, clearPasswordRecovery, navigate]);

  useEffect(() => {
    let isMounted = true;
    let fallbackTimer = null;

    const urlHasRecoveryToken =
      typeof window !== "undefined" &&
      (window.location.hash.includes("access_token") ||
        window.location.hash.includes("type=recovery") ||
        window.location.search.includes("code=") ||
        window.location.search.includes("token_hash=") ||
        window.location.search.includes("type=recovery"));

    const verifyRecoverySession = async () => {
      try {
        const hashParams = new URLSearchParams(
          String(window.location.hash || "").replace(/^#/, ""),
        );
        const searchParams = new URLSearchParams(window.location.search);
        const urlErr =
          hashParams.get("error_description") ||
          searchParams.get("error_description") ||
          hashParams.get("error") ||
          searchParams.get("error");
        if (urlErr && isMounted) {
          setLinkErrorDesc(urlErr.replace(/\+/g, " "));
        }

        // Let supabase.ts (detectSessionInUrl) settle first before falling back
        let {
          data: { session },
        } = await supabase.auth.getSession();

        if (!session?.user) {
          const tokenHash = searchParams.get("token_hash");
          const code = searchParams.get("code");
          const accessToken = hashParams.get("access_token");
          const refreshToken = hashParams.get("refresh_token");

          if (tokenHash) {
            const { data: otpData } = await supabase.auth.verifyOtp({
              token_hash: tokenHash,
              type: "recovery",
            });
            if (otpData?.session?.user) {
              session = otpData.session;
            }
          } else if (code) {
            const { data: exchanged } = await supabase.auth.exchangeCodeForSession(code);
            if (exchanged?.session?.user) {
              session = exchanged.session;
            }
          } else if (accessToken && refreshToken) {
            const { data: restored } = await supabase.auth.setSession({
              access_token: accessToken,
              refresh_token: refreshToken,
            });
            if (restored?.session?.user) {
              session = restored.session;
            }
          }
        }

        if (!isMounted) return;

        if (session?.user) {
          setHasValidSession(true);
          setVerifyingLink(false);
        } else if (urlHasRecoveryToken && !urlErr) {
          fallbackTimer = setTimeout(() => {
            if (isMounted) setVerifyingLink(false);
          }, 3000);
        } else {
          setVerifyingLink(false);
        }
      } catch {
        if (isMounted) setVerifyingLink(false);
      }
    };

    verifyRecoverySession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!isMounted) return;
      if (event === "PASSWORD_RECOVERY" || event === "SIGNED_IN" || session?.user) {
        if (fallbackTimer) clearTimeout(fallbackTimer);
        setHasValidSession(true);
        setVerifyingLink(false);
      }
    });

    return () => {
      isMounted = false;
      if (fallbackTimer) clearTimeout(fallbackTimer);
      if (redirectTimerRef.current) clearTimeout(redirectTimerRef.current);
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (user?.id) {
      setHasValidSession(true);
      setVerifyingLink(false);
    }
  }, [user]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submittingRef.current || isLoading || isSuccess) return;
    setErrorMsg("");

    if (!newPassword || newPassword.length < 8) {
      setErrorMsg("Password must be at least 8 characters for Admin security.");
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMsg(t("reset_password.password_mismatch", "Passwords do not match."));
      return;
    }

    submittingRef.current = true;
    setIsLoading(true);

    try {
      const res = await updatePassword(newPassword);
      const isOk = typeof res === "boolean" ? res : Boolean(res?.success);
      if (isOk) {
        wipeFields();
        clearPasswordRecovery?.();
        setIsSuccess(true);
        if (typeof window !== "undefined" && (window.location.hash || window.location.search)) {
          window.history.replaceState(null, "", window.location.pathname);
        }
        redirectTimerRef.current = setTimeout(() => {
          navigate("/", { replace: true });
        }, 1200);
      } else {
        setNewPassword("");
        setConfirmPassword("");
        setErrorMsg(
          (typeof res === "object" && res?.error) ||
            t(
              "reset_password.error",
              "Failed to update password. The reset link may have expired.",
            ),
        );
      }
    } catch {
      setErrorMsg(
        t(
          "reset_password.error",
          "Failed to update password. The reset link may have expired.",
        ),
      );
    } finally {
      submittingRef.current = false;
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-slate-50 dark:bg-slate-950">
      <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl p-6 sm:p-8">
        <div className="w-14 h-14 rounded-2xl bg-blue-50 dark:bg-blue-500/15 flex items-center justify-center mx-auto mb-4">
          {isSuccess ? (
            <FiCheckCircle size={28} className="text-emerald-600 dark:text-emerald-400" />
          ) : (
            <FiLock size={26} className="text-blue-600 dark:text-blue-400" />
          )}
        </div>

        <h2 className="text-xl font-extrabold text-center text-slate-900 dark:text-white">
          {t("reset_password.title", "Create New Password")}
        </h2>
        <p className="text-sm text-center text-slate-500 dark:text-slate-400 mt-1 mb-6">
          {t(
            "reset_password.instruction",
            "Please enter your new secure password below.",
          )}
        </p>

        {verifyingLink ? (
          <div className="flex flex-col items-center py-6 gap-3">
            <FiLoader size={28} className="text-blue-600 animate-spin" />
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {t("reset_password.verifying", "Verifying secure reset link...")}
            </p>
          </div>
        ) : isSuccess ? (
          <div className="space-y-4">
            <div className="flex items-center gap-3 p-4 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-sm font-medium">
              <FiCheckCircle size={20} className="shrink-0" />
              <span>Password updated securely! Redirecting...</span>
            </div>
            <Button onClick={handleBackToLogin} full>
              <FiArrowLeft size={16} /> Back to Admin Portal
            </Button>
          </div>
        ) : !hasValidSession ? (
          <div className="space-y-4">
            <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-sm font-medium">
              <FiAlertCircle size={18} className="shrink-0 mt-0.5" />
              <span>
                {linkErrorDesc ||
                  "This password reset link is invalid or has expired. Please request a new reset link."}
              </span>
            </div>
            <Button onClick={handleBackToLogin} full>
              <FiArrowLeft size={16} /> Back to Admin Login
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} autoComplete="off" noValidate className="space-y-4">
            {errorMsg && (
              <div className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs font-medium">
                <FiAlertCircle size={16} className="shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1.5">
                {t("reset_password.new_password_label", "New Password")}
              </label>
              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  name="new-password"
                  autoComplete="new-password"
                  disabled={isLoading}
                  placeholder="At least 8 characters"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 pr-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-500/15"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                >
                  {showPassword ? <FiEyeOff size={18} /> : <FiEye size={18} />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1.5">
                Confirm New Password
              </label>
              <input
                type={showPassword ? "text" : "password"}
                name="confirm-password"
                autoComplete="new-password"
                disabled={isLoading}
                placeholder="Re-enter new password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-500/15"
              />
            </div>

            <Button type="submit" full disabled={isLoading}>
              {isLoading ? (
                <>
                  <FiLoader className="animate-spin" size={16} /> Saving...
                </>
              ) : (
                t("reset_password.save_button", "Save New Password")
              )}
            </Button>

            <button
              type="button"
              onClick={handleBackToLogin}
              disabled={isLoading}
              className="w-full py-2 text-xs font-semibold text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
            >
              Back to Admin Login
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
