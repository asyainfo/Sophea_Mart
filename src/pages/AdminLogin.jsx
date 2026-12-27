import { useState, useEffect, useCallback, useRef } from "react";
import {
  FiEye,
  FiEyeOff,
  FiLoader,
  FiLock,
  FiMail,
  FiShield,
  FiSun,
  FiMoon,
  FiGlobe,
  FiAlertCircle,
  FiUserCheck,
  FiX,
  FiCheck,
  FiArrowRight,
} from "react-icons/fi";
import { useTranslation } from "react-i18next";
import { useAuth } from "../shared/hooks/useAuth";
import { useTheme } from "../shared/hooks/useTheme";
import Button from "../shared/components/ui/Button";
import BrandLogo from "../shared/components/ui/BrandLogo";
import ForgotPasswordModal from "../shared/components/auth/ForgotPasswordModal";
import { useToast } from "../shared/components/ui/Toast";
import { computeProgressiveLockoutSeconds } from "../shared/utils/security";

const MAX_ATTEMPTS = 5;
const LOCKOUT_STORAGE_KEY = "sophea_admin_login_lockout_until";
const LOCKOUT_STRIKES_KEY = "sophea_admin_login_lockout_strikes";
const REMEMBERED_ACCOUNTS_KEY = "sophea_remembered_accounts_v2";
const KEEP_SIGNED_IN_KEY = "sophea_keep_signed_in_v1";
const LEGACY_REMEMBER_PREF_KEY = "sophea_remember_me_pref_v2";

function loadRememberedAccounts() {
  try {
    const raw = JSON.parse(localStorage.getItem(REMEMBERED_ACCOUNTS_KEY) || "[]");
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((a) => a && typeof a.email === "string" && a.email.includes("@"))
      .slice(0, 5);
  } catch {
    return [];
  }
}

function saveRememberedAccountList(list) {
  try {
    localStorage.setItem(REMEMBERED_ACCOUNTS_KEY, JSON.stringify(list.slice(0, 5)));
  } catch {
    // Ignore storage quota errors
  }
}

function getKeepSignedInPref() {
  try {
    const val = localStorage.getItem(KEEP_SIGNED_IN_KEY);
    if (val !== null) return val === "1";
    const legacy = localStorage.getItem(LEGACY_REMEMBER_PREF_KEY);
    return legacy === null ? true : legacy === "1";
  } catch {
    return true;
  }
}

function getRemainingLockoutSeconds() {
  try {
    const sessUntil = Number(sessionStorage.getItem(LOCKOUT_STORAGE_KEY) || 0);
    const localUntil = Number(localStorage.getItem(LOCKOUT_STORAGE_KEY) || 0);
    const until = Math.max(sessUntil, localUntil);
    if (!until) return 0;
    const diff = Math.ceil((until - Date.now()) / 1000);
    if (diff <= 0) {
      sessionStorage.removeItem(LOCKOUT_STORAGE_KEY);
      localStorage.removeItem(LOCKOUT_STORAGE_KEY);
      return 0;
    }
    return diff;
  } catch {
    return 0;
  }
}

function getLockoutStrikeCount() {
  try {
    return Math.max(0, Number(localStorage.getItem(LOCKOUT_STRIKES_KEY) || 0));
  } catch {
    return 0;
  }
}

function clearLockoutState() {
  try {
    sessionStorage.removeItem(LOCKOUT_STORAGE_KEY);
    localStorage.removeItem(LOCKOUT_STORAGE_KEY);
    localStorage.removeItem(LOCKOUT_STRIKES_KEY);
  } catch {
    // Ignore storage error
  }
}

export default function AdminLogin() {
  const { t, i18n } = useTranslation();
  const { login } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const { show: toast } = useToast();

  const [keepSignedIn, setKeepSignedIn] = useState(() => getKeepSignedInPref());
  const [savedAccounts, setSavedAccounts] = useState(() =>
    loadRememberedAccounts(),
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [forgotOpen, setForgotOpen] = useState(false);

  const [failedAttempts, setFailedAttempts] = useState(0);
  const [lockoutRemaining, setLockoutRemaining] = useState(() =>
    getRemainingLockoutSeconds(),
  );
  const submittingRef = useRef(false);
  const passwordInputRef = useRef(null);

  const isEnglish = (i18n.language || "en").startsWith("en");

  const persistKeepSignedIn = (checked) => {
    setKeepSignedIn(checked);
    try {
      localStorage.setItem(KEEP_SIGNED_IN_KEY, checked ? "1" : "0");
    } catch {
      // Ignore storage error
    }
  };

  const rememberAccountProfile = useCallback((accountInfo) => {
    const cleanEmail = String(accountInfo?.email || "").trim().toLowerCase();
    if (!cleanEmail) return;
    const prev = loadRememberedAccounts().filter((a) => a.email !== cleanEmail);
    const next = [
      {
        email: cleanEmail,
        role: accountInfo.role || "staff",
        fullName: accountInfo.fullName || "",
        lastUsed: Date.now(),
      },
      ...prev,
    ].slice(0, 5);
    saveRememberedAccountList(next);
    setSavedAccounts(next);
  }, []);

  const forgetSavedAccount = (targetEmail) => {
    const next = savedAccounts.filter((a) => a.email !== targetEmail);
    saveRememberedAccountList(next);
    setSavedAccounts(next);
    if (email.trim().toLowerCase() === targetEmail) {
      setEmail("");
      setPassword("");
    }
  };

  const handleSelectSavedAccount = (acc) => {
    setEmail(acc.email);
    setErrorMessage("");
    setTimeout(() => passwordInputRef.current?.focus(), 20);
  };

  useEffect(() => {
    setLockoutRemaining(getRemainingLockoutSeconds());
  }, []);

  useEffect(() => {
    if (lockoutRemaining <= 0) return;
    const timer = setInterval(() => {
      const remaining = getRemainingLockoutSeconds();
      setLockoutRemaining(remaining);
      if (remaining <= 0) setFailedAttempts(0);
    }, 1000);
    return () => clearInterval(timer);
  }, [lockoutRemaining]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (loading || submittingRef.current) return;

    const currentLock = getRemainingLockoutSeconds();
    if (currentLock > 0) {
      setLockoutRemaining(currentLock);
      setErrorMessage(
        t("login.locked_error", `Too many failed attempts. Please wait ${currentLock}s.`, {
          seconds: currentLock,
        }),
      );
      return;
    }

    const rawEmail = email || e.currentTarget?.elements?.email?.value || "";
    const rawPassword = password || e.currentTarget?.elements?.password?.value || "";
    const cleanEmail = String(rawEmail).trim().toLowerCase();
    if (!cleanEmail || !rawPassword) {
      setErrorMessage(
        t("login.fill_fields", "Please enter both email and password."),
      );
      return;
    }
    if (cleanEmail.length > 120 || !cleanEmail.includes("@") || rawPassword.length > 128) {
      setErrorMessage(
        t("login.invalid_credentials", "Invalid email or password."),
      );
      return;
    }

    submittingRef.current = true;
    setLoading(true);
    setErrorMessage("");

    try {
      const result = await login(cleanEmail, rawPassword, { keepSignedIn });
      if (result?.success) {
        if (keepSignedIn) {
          rememberAccountProfile(
            result.user || { email: cleanEmail, role: "staff" },
          );
        } else {
          forgetSavedAccount(cleanEmail);
        }
        // Do NOT wipe password on success so Chrome Password Manager & Touch ID
        // can detect and offer to save the submitted credentials cleanly!
        setFailedAttempts(0);
        setLockoutRemaining(0);
        clearLockoutState();
        toast(t("login.welcome_back", "Welcome back!"), "success");
      } else {
        setPassword("");
        setShowPassword(false);

        const nextAttempts = failedAttempts + 1;
        setFailedAttempts(nextAttempts);

        if (nextAttempts >= MAX_ATTEMPTS) {
          const nextStrike = getLockoutStrikeCount() + 1;
          const lockSec = computeProgressiveLockoutSeconds(nextStrike);
          const lockUntil = Date.now() + lockSec * 1000;
          try {
            sessionStorage.setItem(LOCKOUT_STORAGE_KEY, String(lockUntil));
            localStorage.setItem(LOCKOUT_STORAGE_KEY, String(lockUntil));
            localStorage.setItem(LOCKOUT_STRIKES_KEY, String(nextStrike));
          } catch {
            // Ignore storage error
          }
          setLockoutRemaining(lockSec);
          setErrorMessage(
            t("login.locked_error", `Too many failed attempts. Locked for ${lockSec}s.`, {
              seconds: lockSec,
            }),
          );
        } else {
          setErrorMessage(
            result?.error?.includes("Access denied")
              ? t("login.access_denied", "Access denied: Admin or Cashier account required.")
              : result?.error?.includes("connection")
                ? result.error
                : t("login.invalid_credentials", "Invalid email or password."),
          );
        }
      }
    } catch {
      setPassword("");
      setShowPassword(false);
      setErrorMessage(t("login.system_error", "An unexpected error occurred."));
    } finally {
      setLoading(false);
      submittingRef.current = false;
    }
  };

  const isLocked = lockoutRemaining > 0;

  return (
    <div className="min-h-dvh flex flex-col items-center justify-center px-4 py-8 bg-gradient-to-br from-slate-100 via-blue-50/40 to-indigo-50/50 dark:from-[#070b14] dark:via-[#0b1222] dark:to-[#070b14] relative overflow-hidden">
      {/* Subtle Ambient Background Orbs */}
      <div className="pointer-events-none absolute -top-32 -left-32 w-80 h-80 rounded-full bg-blue-500/10 dark:bg-blue-500/10 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-32 -right-32 w-80 h-80 rounded-full bg-indigo-500/10 dark:bg-indigo-500/10 blur-3xl" />

      {/* Top-right Controls */}
      <div className="fixed top-4 right-4 flex items-center gap-2 z-20">
        <button
          type="button"
          onClick={() => i18n.changeLanguage(isEnglish ? "km" : "en")}
          className="h-9 px-3 rounded-xl bg-white/90 dark:bg-slate-900/90 backdrop-blur border border-slate-200/80 dark:border-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 shadow-sm hover:bg-white dark:hover:bg-slate-800 transition cursor-pointer"
        >
          <FiGlobe size={14} className="text-blue-600 dark:text-blue-400" />
          {isEnglish ? "EN" : "ខ្មែរ"}
        </button>
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={t("nav.toggle_theme", "Toggle dark mode")}
          className="h-9 w-9 rounded-xl bg-white/90 dark:bg-slate-900/90 backdrop-blur border border-slate-200/80 dark:border-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center shadow-sm hover:bg-white dark:hover:bg-slate-800 transition cursor-pointer"
        >
          {isDark ? <FiSun size={16} className="text-amber-400" /> : <FiMoon size={16} />}
        </button>
      </div>

      {/* Main Clean Login Card */}
      <div className="w-full max-w-[430px] rounded-3xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border border-slate-200/80 dark:border-slate-800/90 shadow-2xl shadow-slate-900/10 dark:shadow-black/50 p-6 sm:p-8 relative z-10">
        {/* Header */}
        <div className="flex flex-col items-center text-center mb-6">
          <div className="w-18 h-18 rounded-2xl p-1.5 mb-3.5 bg-white dark:bg-[#0f141f] border border-slate-200/80 dark:border-slate-800 shadow-sm flex items-center justify-center">
            <BrandLogo
              alt="Sophea Mart"
              className="w-full h-full rounded-xl object-contain"
            />
          </div>

          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-50 dark:bg-blue-500/15 border border-blue-200/70 dark:border-blue-500/25 text-blue-700 dark:text-blue-300 text-[11px] font-bold tracking-wider uppercase mb-2.5">
            <FiShield size={11} />
            {t("admin_login.badge", "V1.0.0 • Staff Only")}
          </span>

          <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            Sophea <span className="text-blue-600 dark:text-blue-400">Mart</span>
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            {t(
              "admin_login.subtitle",
              "Enter your authorized Admin or Cashier account",
            )}
          </p>
        </div>

        {/* Saved Staff Quick Switcher */}
        {savedAccounts.length > 0 && (
          <div className="mb-5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <FiUserCheck size={12} className="text-blue-600 dark:text-blue-400" />
                {t("admin_login.saved_accounts", "Quick Staff Sign-In")}
              </span>
            </div>
            <div className="space-y-1.5 max-h-32 overflow-y-auto custom-scroll">
              {savedAccounts.map((acc) => {
                const isSelected = email.trim().toLowerCase() === acc.email;
                const isRoleAdmin = acc.role === "admin";
                return (
                  <div
                    key={acc.email}
                    className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border transition ${
                      isSelected
                        ? "bg-blue-50/90 dark:bg-blue-500/15 border-blue-400 dark:border-blue-500/50"
                        : "bg-slate-50/80 dark:bg-slate-950/70 border-slate-200 dark:border-slate-800 hover:border-blue-300 dark:hover:border-slate-700"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectSavedAccount(acc)}
                      className="flex-1 flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
                    >
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase shrink-0 ${
                          isRoleAdmin
                            ? "bg-blue-600 text-white"
                            : "bg-emerald-600 text-white"
                        }`}
                      >
                        {isRoleAdmin
                          ? t("admin_login.role_admin", "Admin")
                          : t("admin_login.role_cashier", "Cashier")}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {acc.fullName || acc.email}
                        </div>
                        {acc.fullName && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {acc.email}
                          </div>
                        )}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => forgetSavedAccount(acc.email)}
                      title={t("admin_login.forget_account", "Remove saved account")}
                      className="p-1 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-500/15 transition cursor-pointer shrink-0"
                    >
                      <FiX size={13} />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          method="post"
          autoComplete="on"
          noValidate
          className="space-y-4"
        >
          {/* Email Input */}
          <div>
            <label
              htmlFor="staff-login-email"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              {t("login.email_label", "Email Address")}
            </label>
            <div className="relative">
              <FiMail
                size={16}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500 pointer-events-none"
              />
              <input
                id="staff-login-email"
                type="email"
                inputMode="email"
                name="email"
                value={email}
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                disabled={isLocked || loading}
                placeholder="admin@sopheamart.store"
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (errorMessage) setErrorMessage("");
                }}
                className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700/90 bg-slate-50/50 dark:bg-slate-950/80 text-slate-900 dark:text-slate-100 text-sm outline-none focus:bg-white dark:focus:bg-slate-950 focus:border-blue-500 focus:ring-4 focus:ring-blue-500/15 transition disabled:opacity-50"
                required
              />
            </div>
          </div>

          {/* Password Input */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="staff-login-password"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                {t("login.password_label", "Password")}
              </label>
              <button
                type="button"
                onClick={() => setForgotOpen(true)}
                className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                {t("login.forgot_password", "Forgot password?")}
              </button>
            </div>
            <div className="relative">
              <FiLock
                size={16}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500 pointer-events-none"
              />
              <input
                ref={passwordInputRef}
                id="staff-login-password"
                type={showPassword ? "text" : "password"}
                name="password"
                value={password}
                autoComplete="current-password"
                disabled={isLocked || loading}
                placeholder="••••••••"
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (errorMessage) setErrorMessage("");
                }}
                className="w-full pl-10 pr-11 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700/90 bg-slate-50/50 dark:bg-slate-950/80 text-slate-900 dark:text-slate-100 text-sm outline-none focus:bg-white dark:focus:bg-slate-950 focus:border-blue-500 focus:ring-4 focus:ring-blue-500/15 transition disabled:opacity-50"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                disabled={isLocked}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer p-1"
              >
                {showPassword ? <FiEyeOff size={17} /> : <FiEye size={17} />}
              </button>
            </div>
          </div>

          {/* Keep Me Signed In */}
          <label className="flex items-start gap-2.5 cursor-pointer select-none pt-0.5">
            <input
              type="checkbox"
              checked={keepSignedIn}
              onChange={(e) => persistKeepSignedIn(e.target.checked)}
              className="sr-only peer"
            />
            <span className="mt-0.5 w-4.5 h-4.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 peer-checked:bg-blue-600 peer-checked:border-blue-600 text-white flex items-center justify-center transition shrink-0">
              {keepSignedIn && <FiCheck size={12} />}
            </span>
            <span className="text-xs leading-tight">
              <span className="font-semibold text-slate-700 dark:text-slate-200 block">
                {t("admin_login.remember_me", "Keep me signed in")}
              </span>
              <span className="text-[11px] text-slate-400 dark:text-slate-500">
                {t(
                  "admin_login.keep_signed_hint",
                  "Stay signed in for faster return (12h shift)",
                )}
              </span>
            </span>
          </label>

          {failedAttempts > 0 && !isLocked && (
            <p className="text-xs font-medium text-amber-600 dark:text-amber-400">
              {MAX_ATTEMPTS - failedAttempts}{" "}
              {t("login.attempts_left", "attempts remaining before lockout")}
            </p>
          )}

          {errorMessage && (
            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs font-medium">
              <FiAlertCircle size={16} className="shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          <Button
            type="submit"
            full
            disabled={loading || isLocked}
            className="py-3 text-sm font-bold shadow-md shadow-blue-600/20"
          >
            {isLocked ? (
              <>
                <FiLock size={16} />
                {t("login.locked_btn", `Locked (${lockoutRemaining}s)`)}
              </>
            ) : loading ? (
              <>
                <FiLoader className="animate-spin" size={16} />
                {t("login.signing_in", "Signing in...")}
              </>
            ) : (
              <>
                {t("login.sign_in", "Sign In to Sophea Mart")}
                <FiArrowRight size={15} />
              </>
            )}
          </Button>
        </form>

        <div className="mt-6 pt-4 border-t border-slate-100 dark:border-slate-800/80 text-center text-[11px] text-slate-400 dark:text-slate-500">
          {t(
            "admin_login.security_footer",
            "Authorized admin & staff access only • Auto-locks when idle",
          )}
        </div>
      </div>

      <ForgotPasswordModal
        open={forgotOpen}
        onClose={() => setForgotOpen(false)}
        onSwitchLogin={() => setForgotOpen(false)}
        initialEmail={email}
        toast={toast}
      />
    </div>
  );
}
