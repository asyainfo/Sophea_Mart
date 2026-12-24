import { useState, useEffect } from "react";
import { FiShield, FiLogOut, FiLock } from "react-icons/fi";
import { supabase } from "../../services/supabase";
import Button from "../ui/Button";
import { useTranslation } from "react-i18next";

export default function MfaChallengeScreen({ email, onVerified, onLogout }) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");

  const [code, setCode] = useState("");
  const [factorId, setFactorId] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const { data, error: factorErr } = await supabase.auth.mfa.listFactors();
        if (factorErr) throw factorErr;
        const verifiedTotp = (data?.totp || []).find(
          (f) => f.status === "verified",
        );
        if (active && verifiedTotp) {
          setFactorId(verifiedTotp.id);
        } else if (active) {
          setError("No verified TOTP authenticator factor found.");
        }
      } catch (err) {
        if (active) setError(err.message || "Failed to load MFA factor.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const cleanCode = code.replace(/\s+/g, "");
    if (!factorId || cleanCode.length !== 6) {
      setError(
        isKm
          ? "សូមបញ្ចូលលេខកូដ ៦ ខ្ទង់ពីកម្មវិធី Authenticator"
          : "Enter the 6-digit code from your authenticator app.",
      );
      return;
    }

    setSubmitting(true);
    setError("");
    try {
      const { error: verifyErr } = await supabase.auth.mfa.challengeAndVerify({
        factorId,
        code: cleanCode,
      });
      if (verifyErr) throw verifyErr;
      await onVerified?.();
    } catch (err) {
      setError(
        err.message ||
          (isKm ? "លេខកូដមិនត្រឹមត្រូវ ឬផុតកំណត់" : "Invalid or expired 2FA code."),
      );
      setCode("");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-slate-50 dark:bg-slate-950">
      <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-7 sm:p-8 space-y-5">
        <div className="text-center space-y-2">
          <div className="w-14 h-14 rounded-2xl bg-blue-50 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400 flex items-center justify-center mx-auto">
            <FiShield size={28} />
          </div>
          <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">
            {isKm ? "ការផ្ទៀងផ្ទាត់ 2FA (TOTP)" : "Two-Factor Verification"}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            {isKm
              ? `បញ្ចូលលេខកូដ ៦ ខ្ទង់សម្រាប់គណនី ${email}`
              : `Enter the 6-digit code from your authenticator app for ${email}`}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="relative">
            <FiLock
              size={16}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              autoFocus
              disabled={loading || submitting}
              placeholder="000000"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              className="w-full pl-10 pr-4 py-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-center text-2xl tracking-[0.45em] font-mono font-black text-slate-900 dark:text-white outline-none focus:border-blue-500"
            />
          </div>

          {error && (
            <div className="px-3.5 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 text-xs font-semibold text-rose-700 dark:text-rose-300 text-center">
              {error}
            </div>
          )}

          <Button
            type="submit"
            variant="primary"
            full
            loading={submitting}
            disabled={loading || !factorId || code.length < 6}
          >
            {isKm ? "ផ្ទៀងផ្ទាត់ និងចូលប្រព័ន្ធ" : "Verify & Continue"}
          </Button>
        </form>

        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex justify-center">
          <button
            type="button"
            onClick={onLogout}
            className="text-xs font-semibold text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 flex items-center gap-1.5 cursor-pointer"
          >
            <FiLogOut size={13} />
            {isKm ? "ចាកចេញពីគណនី" : "Sign out instead"}
          </button>
        </div>
      </div>
    </div>
  );
}
