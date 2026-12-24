import { useState, useEffect, useCallback, useRef } from "react";
import { useAuth } from "../../hooks/useAuth";
import Modal from "../ui/Modal";
import Button from "../ui/Button";
import { FiLoader, FiClock, FiCheckCircle } from "react-icons/fi";
import { useTranslation } from "react-i18next";

const COOLDOWN_SECONDS = 60;
const COOLDOWN_STORAGE_KEY = "sophea_reset_pw_cooldown_until";

function getRemainingCooldown() {
  try {
    const until = Number(sessionStorage.getItem(COOLDOWN_STORAGE_KEY) || 0);
    if (!until) return 0;
    const diff = Math.ceil((until - Date.now()) / 1000);
    if (diff <= 0) {
      sessionStorage.removeItem(COOLDOWN_STORAGE_KEY);
      return 0;
    }
    return diff;
  } catch {
    return 0;
  }
}

export default function ForgotPasswordModal({
  open,
  onClose,
  onSwitchLogin,
  initialEmail = "",
  toast,
}) {
  const { t, i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");
  const { sendPasswordReset } = useAuth();

  const [email, setEmail] = useState(initialEmail || "");
  const [isLoading, setIsLoading] = useState(false);
  const [sentToEmail, setSentToEmail] = useState("");
  const [cooldown, setCooldown] = useState(() => getRemainingCooldown());
  const submittingRef = useRef(false);

  useEffect(() => {
    if (open) {
      setEmail((prev) => (initialEmail ? initialEmail.trim() : prev));
      setSentToEmail("");
      setCooldown(getRemainingCooldown());
    }
  }, [open, initialEmail]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown(getRemainingCooldown());
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const handleClose = useCallback(() => {
    if (isLoading) return;
    setSentToEmail("");
    onClose?.();
  }, [isLoading, onClose]);

  const handleSwitchLogin = useCallback(() => {
    if (isLoading) return;
    setSentToEmail("");
    onSwitchLogin?.();
  }, [isLoading, onSwitchLogin]);

  const submit = async (e) => {
    e.preventDefault();
    if (submittingRef.current || isLoading) return;

    const currentCooldown = getRemainingCooldown();
    if (currentCooldown > 0) {
      setCooldown(currentCooldown);
      toast?.(
        t(
          "forgot_password.wait_cooldown",
          `Please wait ${currentCooldown}s before requesting another link.`,
        ),
        "error",
      );
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      toast?.(
        t(
          "forgot_password.enter_email",
          "Please enter a valid email address first.",
        ),
        "error",
      );
      return;
    }

    submittingRef.current = true;
    setIsLoading(true);

    try {
      const res = await sendPasswordReset(cleanEmail);
      const ok = typeof res === "boolean" ? res : Boolean(res?.success);
      if (ok) {
        const cooldownUntil = Date.now() + COOLDOWN_SECONDS * 1000;
        try {
          sessionStorage.setItem(COOLDOWN_STORAGE_KEY, String(cooldownUntil));
        } catch {
          // Ignore
        }
        setCooldown(COOLDOWN_SECONDS);
        setSentToEmail(cleanEmail);
        toast?.(
          t(
            "forgot_password.check_email",
            "Check your email for the reset link!",
          ),
          "success",
        );
      } else {
        const errMsg = typeof res === "object" ? res?.error : "";
        toast?.(
          errMsg || t("forgot_password.error", "Error sending reset link."),
          "error",
        );
      }
    } catch {
      toast?.(t("forgot_password.error", "Error sending reset link."), "error");
    } finally {
      submittingRef.current = false;
      setIsLoading(false);
    }
  };

  const isCoolingDown = cooldown > 0;

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={t("forgot_password.title", "Forgot Password")}
      size="sm"
    >
      <form onSubmit={submit} autoComplete="on" noValidate className="space-y-4">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          {t(
            "forgot_password.instruction",
            "Enter your account email and we will send you a reset link.",
          )}
        </p>

        {sentToEmail && (
          <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 text-xs font-semibold text-emerald-700 dark:text-emerald-300 space-y-1">
            <div className="flex items-center gap-1.5">
              <FiCheckCircle size={14} className="shrink-0" />
              <span>
                {isKm
                  ? `តំណភ្ជាប់ប្តូរពាក្យសម្ងាត់ត្រូវបានផ្ញើទៅ ${sentToEmail}`
                  : `Reset link sent to ${sentToEmail}`}
              </span>
            </div>
            <div className="font-normal opacity-90">
              {isKm
                ? "សូមពិនិត្យ Inbox ឬ Spam/Junk រួចចុចតំណភ្ជាប់ដើម្បីបង្កើតពាក្យសម្ងាត់ថ្មី។"
                : "Please check your Inbox or Spam folder and click the link to set a new password."}
            </div>
          </div>
        )}

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1.5">
            {t("forgot_password.email_label", "Email address")}
          </label>
          <input
            type="email"
            inputMode="email"
            name="email"
            autoComplete="email"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            disabled={isLoading}
            placeholder="admin@sopheamart.store"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-500/15 transition disabled:opacity-50"
          />
        </div>

        <Button type="submit" full disabled={isLoading || isCoolingDown}>
          {isCoolingDown ? (
            <>
              <FiClock size={16} />
              {t("forgot_password.wait_btn", `Wait ${cooldown}s`)} ({cooldown}s)
            </>
          ) : isLoading ? (
            <>
              <FiLoader className="animate-spin" size={16} />
              {t("forgot_password.sending", "Sending...")}
            </>
          ) : (
            t("forgot_password.send_link", "Send reset link")
          )}
        </Button>

        <p className="text-center text-xs text-slate-500 dark:text-slate-400 pt-1">
          {t("forgot_password.remember", "Remember your password?")}{" "}
          <button
            type="button"
            onClick={handleSwitchLogin}
            className="text-blue-600 dark:text-blue-400 font-semibold hover:underline cursor-pointer"
          >
            {t("forgot_password.sign_in", "Sign In")}
          </button>
        </p>
      </form>
    </Modal>
  );
}
