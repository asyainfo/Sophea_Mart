import { useState, useEffect, useCallback } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  FiShield,
  FiPlus,
  FiTrash2,
  FiCopy,
  FiCheck,
  FiCheckCircle,
} from "react-icons/fi";
import Modal from "../ui/Modal";
import ConfirmModal from "../ui/ConfirmModal";
import Button from "../ui/Button";
import { supabase } from "../../services/supabase";
import { useAuth } from "../../hooks/useAuth";
import { useTranslation } from "react-i18next";

export default function SecurityMfaModal({ open, onClose, triggerToast }) {
  const { refreshMfaState } = useAuth();
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");

  const [factors, setFactors] = useState([]);
  const [loading, setLoading] = useState(false);
  const [enrolling, setEnrolling] = useState(false);
  const [pendingFactor, setPendingFactor] = useState(null); // { id, totp: { uri, secret } }
  const [verifyCode, setVerifyCode] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [confirmFactorId, setConfirmFactorId] = useState(null);
  const [removingFactor, setRemovingFactor] = useState(false);

  const loadFactors = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.auth.mfa.listFactors();
      if (error) throw error;
      setFactors((data?.totp || []).filter((f) => f.status === "verified"));
    } catch (err) {
      triggerToast?.(`Failed to load 2FA factors: ${err.message}`, "error");
    } finally {
      setLoading(false);
    }
  }, [triggerToast]);

  useEffect(() => {
    if (!open) {
      setPendingFactor(null);
      setVerifyCode("");
      return;
    }
    loadFactors();
  }, [open, loadFactors]);

  const handleStartEnroll = async () => {
    setEnrolling(true);
    try {
      // Clean up stale unverified factors if any
      const { data: existing } = await supabase.auth.mfa.listFactors();
      for (const f of existing?.totp || []) {
        if (f.status === "unverified") {
          await supabase.auth.mfa.unenroll({ factorId: f.id }).catch(() => {});
        }
      }

      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: "Sophea Mart Authenticator",
      });
      if (error) throw error;
      setPendingFactor(data);
      setVerifyCode("");
    } catch (err) {
      triggerToast?.(
        `Could not start 2FA setup: ${err.message || "Error"}`,
        "error",
      );
    } finally {
      setEnrolling(false);
    }
  };

  const handleConfirmEnroll = async (e) => {
    e.preventDefault();
    const clean = verifyCode.replace(/\s+/g, "");
    if (!pendingFactor?.id || clean.length !== 6) {
      triggerToast?.("Enter the 6-digit code from your authenticator app.", "error");
      return;
    }

    setVerifying(true);
    try {
      const { error } = await supabase.auth.mfa.challengeAndVerify({
        factorId: pendingFactor.id,
        code: clean,
      });
      if (error) throw error;

      triggerToast?.(
        isKm
          ? "បានបើកដំណើរការ 2FA ដោយជោគជ័យ!"
          : "Two-Factor Authentication enabled!",
        "success",
      );
      setPendingFactor(null);
      setVerifyCode("");
      await loadFactors();
      await refreshMfaState?.(true);
    } catch (err) {
      triggerToast?.(`Verification failed: ${err.message}`, "error");
    } finally {
      setVerifying(false);
    }
  };

  const handleUnenroll = (factorId) => {
    setConfirmFactorId(factorId);
  };

  const executeUnenroll = async () => {
    if (!confirmFactorId) return;
    setRemovingFactor(true);
    try {
      const { error } = await supabase.auth.mfa.unenroll({ factorId: confirmFactorId });
      if (error) throw error;
      triggerToast?.(
        isKm ? "បានដក 2FA ចេញ" : "Authenticator factor removed.",
        "info",
      );
      setConfirmFactorId(null);
      await loadFactors();
      await refreshMfaState?.(true);
    } catch (err) {
      triggerToast?.(`Failed to remove 2FA: ${err.message}`, "error");
    } finally {
      setRemovingFactor(false);
    }
  };

  const copySecret = async () => {
    const sec = pendingFactor?.totp?.secret;
    if (!sec) return;
    try {
      await navigator.clipboard.writeText(sec);
      setCopiedSecret(true);
      setTimeout(() => setCopiedSecret(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isKm ? "សុវត្ថិភាព 2FA (Authenticator App)" : "Two-Factor Authentication (2FA)"}
      size="sm"
    >
      <div className="space-y-4">
        <div className="p-3.5 rounded-xl bg-blue-50 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-500/25 flex items-start gap-2.5 text-xs text-blue-800 dark:text-blue-200">
          <FiShield size={18} className="shrink-0 mt-0.5 text-blue-600 dark:text-blue-400" />
          <p className="leading-relaxed">
            {isKm
              ? "ប្រើ Google Authenticator, 1Password ឬ Apple Passwords ដើម្បីការពារគណនី Admin ដោយកូដ ៦ ខ្ទង់។"
              : "Protect admin sign-in with a 6-digit TOTP authenticator code (Google Authenticator, 1Password, Apple Passwords)."}
          </p>
        </div>

        {/* Active verified factors */}
        {loading ? (
          <div className="py-6 text-center text-xs text-slate-400">Loading security factors...</div>
        ) : (
          <div className="space-y-2">
            {factors.map((f) => (
              <div
                key={f.id}
                className="flex items-center justify-between gap-2 p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/25"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <FiCheckCircle className="text-emerald-600 dark:text-emerald-400 shrink-0" size={16} />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                      {f.friendly_name || "TOTP Authenticator"}
                    </div>
                    <div className="text-[10.5px] text-emerald-700 dark:text-emerald-300 font-semibold">
                      Verified • Active on Login
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleUnenroll(f.id)}
                  className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-500/15 cursor-pointer"
                  title="Remove 2FA factor"
                >
                  <FiTrash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* QR Enrollment Flow */}
        {pendingFactor ? (
          <form
            onSubmit={handleConfirmEnroll}
            className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-4"
          >
            <div className="text-xs font-bold text-slate-800 dark:text-slate-200 text-center">
              {isKm
                ? "1. ស្កេន QR Code នេះក្នុងកម្មវិធី Authenticator"
                : "1. Scan this QR code in your Authenticator app"}
            </div>
            <div className="flex justify-center">
              <div className="p-3 bg-white rounded-2xl shadow-sm border border-slate-200">
                <QRCodeSVG value={pendingFactor.totp.uri} size={172} />
              </div>
            </div>

            {pendingFactor.totp?.secret && (
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <span className="text-[11px] font-mono text-slate-600 dark:text-slate-300 truncate">
                  {pendingFactor.totp.secret}
                </span>
                <button
                  type="button"
                  onClick={copySecret}
                  className="text-xs font-bold text-blue-600 dark:text-blue-400 flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  {copiedSecret ? <FiCheck size={12} /> : <FiCopy size={12} />}
                  {copiedSecret ? "Copied" : "Copy"}
                </button>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                {isKm
                  ? "2. បញ្ចូលលេខកូដ ៦ ខ្ទង់ដើម្បីបញ្ជាក់"
                  : "2. Enter 6-digit verification code"}
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                placeholder="000000"
                value={verifyCode}
                onChange={(e) =>
                  setVerifyCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                }
                className="w-full px-3 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-center text-lg font-mono font-bold tracking-[0.35em] text-slate-900 dark:text-white outline-none focus:border-blue-500"
              />
            </div>

            <div className="flex gap-2 justify-end">
              <Button
                type="button"
                variant="secondary"
                small
                onClick={() => {
                  setPendingFactor(null);
                  setVerifyCode("");
                }}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                small
                loading={verifying}
                disabled={verifyCode.length < 6}
              >
                Verify & Activate
              </Button>
            </div>
          </form>
        ) : (
          <div className="flex justify-end pt-1">
            {factors.length === 0 ? (
              <Button
                variant="primary"
                small
                onClick={handleStartEnroll}
                loading={enrolling}
              >
                <FiPlus size={14} />
                {isKm ? "បន្ថែម 2FA Authenticator" : "Enable Authenticator App"}
              </Button>
            ) : (
              <Button variant="secondary" small onClick={handleStartEnroll} loading={enrolling}>
                <FiPlus size={14} />
                {isKm ? "បន្ថែមឧបករណ៍ថ្មី" : "Add Backup Authenticator"}
              </Button>
            )}
          </div>
        )}
      </div>

      <ConfirmModal
        open={Boolean(confirmFactorId)}
        onClose={() => !removingFactor && setConfirmFactorId(null)}
        onConfirm={executeUnenroll}
        loading={removingFactor}
        title={isKm ? "បិទការផ្ទៀងផ្ទាត់ 2FA" : "Disable Two-Factor Auth"}
        message={
          isKm
            ? "តើអ្នកចង់បិទការផ្ទៀងផ្ទាត់ 2FA នេះមែនទេ? លើកក្រោយអ្នកនឹងចូលដោយប្រើអ៊ីមែល និងពាក្យសម្ងាត់តែប៉ុណ្ណោះ។"
            : "Disable this authenticator factor? Future logins will only require email and password."
        }
        confirmLabel={isKm ? "បាទ/ចាស បិទ 2FA" : "Disable 2FA"}
        cancelLabel={isKm ? "បោះបង់" : "Cancel"}
        variant="danger"
        iconType="shield"
      />
    </Modal>
  );
}
