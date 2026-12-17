import { useState, useEffect, useMemo, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { QRCodeSVG } from "qrcode.react";
import {
  FiCheckCircle,
  FiRefreshCw,
  FiAlertTriangle,
  FiCopy,
  FiSmartphone,
} from "react-icons/fi";
import Modal from "../ui/Modal";
import Button from "../ui/Button";
import { buildDynamicKhqr } from "../../utils/khqr";
import { loadLocalKhqrConfig } from "../../utils/storePrefs";
import { fmtKHR, getRuntimeExchangeRate } from "../../utils/currency";
import { supabase } from "../../services/supabase";

export default function DepotKhqrModal({
  open,
  onClose,
  amountUsd = 0,
  billNumber = "",
  customerName = "",
  onConfirmPaid,
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");

  const [khqrConfig, setKhqrConfig] = useState(() => loadLocalKhqrConfig());
  const [currency, setCurrency] = useState("USD");
  const [checking, setChecking] = useState(false);
  const [verifyInfo, setVerifyInfo] = useState(null);

  useEffect(() => {
    if (!open) return;
    setKhqrConfig(loadLocalKhqrConfig());
    setVerifyInfo(null);
    setChecking(false);
  }, [open]);

  const cleanUsd = Math.max(0, Math.round(Number(amountUsd || 0) * 100) / 100);
  const cleanKhr = Math.round((cleanUsd * getRuntimeExchangeRate()) / 100) * 100;

  const qrResult = useMemo(() => {
    if (!khqrConfig?.bakong_account_id) {
      return { qr: "", error: "NO_ACCOUNT" };
    }
    return buildDynamicKhqr({
      bakongAccountID: khqrConfig.bakong_account_id,
      accountType: khqrConfig.account_type || "individual",
      merchantName: khqrConfig.merchant_name || "SOKLEANG DEPOT",
      merchantCity: khqrConfig.merchant_city || "Prey Veng",
      merchantID: khqrConfig.merchant_id || "",
      accountInformation: khqrConfig.account_information || "",
      acquiringBank: khqrConfig.acquiring_bank || "",
      amount: currency === "KHR" ? cleanKhr : cleanUsd,
      currency,
      billNumber: billNumber || `DP-${Date.now().toString().slice(-6)}`,
      storeLabel: "Sokleang Depot",
      mobileNumber: "012239140",
      purposeOfTransaction: customerName ? `Depot ${customerName}`.slice(0, 25) : "Sokleang Depot",
    });
  }, [khqrConfig, currency, cleanUsd, cleanKhr, billNumber, customerName]);

  const checkBakongStatus = useCallback(
    async ({ silent = false } = {}) => {
      if (!qrResult?.qr) return;
      if (!silent) setChecking(true);
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (!session?.access_token) {
          if (!silent) {
            setVerifyInfo({
              type: "warn",
              text: isKm ? "សូមចូលគណនីឡើងវិញ" : "Please sign in again",
            });
          }
          return;
        }
        const res = await fetch("/api/khqr-status", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({ qr: qrResult.qr }),
        });
        const data = await res.json().catch(() => ({}));
        if (data?.paid) {
          setVerifyInfo({
            type: "paid",
            text: isKm
              ? "បានទទួលប្រាក់តាម Bakong/ABA ជោគជ័យ!"
              : "Payment verified via Bakong/ABA!",
          });
          triggerToast?.(
            isKm
              ? "ផ្ទៀងផ្ទាត់ការបង់ប្រាក់ KHQR ជោគជ័យ!"
              : "KHQR payment verified!",
            "success",
          );
          onConfirmPaid?.();
          onClose?.();
          return;
        }
        if (data?.configured === false) {
          if (!silent) {
            setVerifyInfo({
              type: "info",
              text: isKm
                ? "មិនទាន់ភ្ជាប់ Bakong Auto-Verify ទេ — សូមពិនិត្យការជូនដំណឹងលើទូរស័ព្ទ រួចចុច «បញ្ជាក់បានទទួលប្រាក់»។"
                : "Manual verify mode active — confirm payment on your banking app, then click Confirm Received.",
            });
          }
          return;
        }
        if (!silent) {
          setVerifyInfo({
            type: "pending",
            text: isKm
              ? "កំពុងរង់ចាំអតិថិជនស្កេនបង់ប្រាក់..."
              : "Waiting for customer scan...",
          });
        }
      } catch {
        if (!silent) {
          setVerifyInfo({
            type: "warn",
            text: isKm
              ? "មិនអាចតភ្ជាប់ Bakong API — សូមបញ្ជាក់ដោយដៃបន្ទាប់ពីឃើញប្រាក់ចូល។"
              : "Cannot reach Bakong API — verify on phone and confirm manually.",
          });
        }
      } finally {
        if (!silent) setChecking(false);
      }
    },
    [qrResult?.qr, isKm, onConfirmPaid, onClose, triggerToast],
  );

  // Optional auto-poll ONLY when user enabled auto_verify_payment in Settings
  useEffect(() => {
    if (!open || !qrResult?.qr || !khqrConfig?.auto_verify_payment) return;
    const timer = setInterval(() => {
      checkBakongStatus({ silent: true });
    }, 4500);
    return () => clearInterval(timer);
  }, [open, qrResult?.qr, khqrConfig?.auto_verify_payment, checkBakongStatus]);

  const handleCopyPayload = async () => {
    if (!qrResult?.qr) return;
    try {
      await navigator.clipboard.writeText(qrResult.qr);
      triggerToast?.(
        isKm ? "បានចម្លងកូដ KHQR" : "Copied KHQR string",
        "success",
      );
    } catch {
      // Ignore clipboard error
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      title={isKm ? "ស្កេនបង់ប្រាក់ ABA / Bakong KHQR" : "ABA / Bakong KHQR Payment"}
      subtitle={
        isKm
          ? `ដេប៉ូលក់គ្រឿងសំណង់ សុខលាង • 012 239 140`
          : `Sokleang Depot • 012 239 140`
      }
    >
      <div className="space-y-4">
        {/* Currency Switch USD / KHR */}
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {billNumber && (
              <span className="font-mono font-bold text-slate-700 dark:text-slate-200">
                #{billNumber}
              </span>
            )}
            {customerName && <span> • {customerName}</span>}
          </div>
          <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
            {["USD", "KHR"].map((cur) => (
              <button
                key={cur}
                type="button"
                onClick={() => setCurrency(cur)}
                className={`px-3 py-1 rounded-lg text-xs font-extrabold cursor-pointer transition-colors ${
                  currency === cur
                    ? "bg-amber-600 text-white shadow-sm"
                    : "text-slate-600 dark:text-slate-300"
                }`}
              >
                {cur === "USD" ? "$ USD" : "៛ រៀល"}
              </button>
            ))}
          </div>
        </div>

        {/* Missing Bakong ID Guard */}
        {!khqrConfig?.bakong_account_id ? (
          <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 space-y-2 text-center">
            <FiAlertTriangle size={26} className="mx-auto text-amber-600 dark:text-amber-400" />
            <div className="text-sm font-extrabold text-slate-900 dark:text-white">
              {isKm
                ? "មិនទាន់បានកំណត់ Bakong / ABA KHQR នៅឡើយទេ"
                : "Bakong / ABA KHQR Not Configured Yet"}
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {isKm
                ? "សូមប្តូរទៅផ្ទាំង «ម៉ាត → ការកំណត់ (Settings) → បង្ហោះរូប KHQR» តែម្តងគត់ — ប្រព័ន្ធនឹងប្រើរួមគ្នាដោយស្វ័យប្រវត្តិទាំង Sophea Mart និង ដេប៉ូ សុខលាង!"
                : "Configure your Bakong/ABA ID once in Mart → Settings → KHQR — Sokleang Depot automatically shares the same account!"}
            </p>
          </div>
        ) : qrResult.error ? (
          <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-xs text-rose-700 dark:text-rose-300 font-semibold text-center">
            {qrResult.error}
          </div>
        ) : (
          /* Official KHQR Red-Header Scannable Card */
          <div className="mx-auto max-w-[295px] rounded-3xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-white shadow-lg">
            <div className="bg-[#E1232E] text-white px-5 py-3 flex items-center justify-between">
              <span className="font-black tracking-wider text-base">KHQR</span>
              <span className="text-[11px] font-bold opacity-95">ABA / Bakong</span>
            </div>

            <div className="px-5 pt-4 pb-3 border-b border-dashed border-slate-200 text-left">
              <div className="text-xs font-bold text-slate-500 uppercase tracking-wide truncate">
                {khqrConfig.merchant_name || "SOKLEANG DEPOT"}
              </div>
              <div className="text-2xl font-black text-slate-900 mt-0.5 tabular-nums">
                {currency === "USD" ? `$${cleanUsd.toFixed(2)}` : fmtKHR(cleanUsd)}
              </div>
              <div className="text-[11px] font-semibold text-slate-400">
                {currency === "USD" ? `≈ ${fmtKHR(cleanUsd)}` : `≈ $${cleanUsd.toFixed(2)}`}
              </div>
            </div>

            <div className="p-5 flex flex-col items-center justify-center bg-white">
              <div className="p-2.5 rounded-2xl bg-white border border-slate-100 shadow-inner">
                <QRCodeSVG
                  value={qrResult.qr}
                  size={212}
                  level="M"
                  includeMargin={false}
                  bgColor="#ffffff"
                  fgColor="#0f172a"
                />
              </div>
              <div className="mt-3 text-[11px] font-semibold text-slate-500 flex items-center gap-1">
                <FiSmartphone size={12} />{" "}
                {isKm
                  ? "ស្កេនបានគ្រប់ធនាគារ (ABA, ACLEDA, Wing, Bakong)"
                  : "Scan with ABA, ACLEDA, Wing, Bakong"}
              </div>
            </div>
          </div>
        )}

        {/* Verification status banner */}
        {verifyInfo && (
          <div
            className={`p-2.5 rounded-xl text-xs font-semibold text-center ${
              verifyInfo.type === "paid"
                ? "bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                : verifyInfo.type === "warn"
                  ? "bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
            }`}
          >
            {verifyInfo.text}
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
          {qrResult?.qr ? (
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="secondary"
                small
                onClick={() => checkBakongStatus({ silent: false })}
                disabled={checking}
              >
                <FiRefreshCw size={13} className={checking ? "animate-spin" : ""} />{" "}
                {isKm ? "ពិនិត្យប្រាក់ចូល" : "Check Status"}
              </Button>
              <button
                type="button"
                onClick={handleCopyPayload}
                title={isKm ? "ចម្លងកូដ KHQR" : "Copy KHQR"}
                className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <FiCopy size={14} />
              </button>
            </div>
          ) : (
            <div />
          )}

          <div className="flex items-center gap-2">
            <Button type="button" variant="secondary" small onClick={onClose}>
              {isKm ? "បិទ" : "Close"}
            </Button>
            {onConfirmPaid && (
              <Button
                type="button"
                variant="success"
                small
                onClick={() => {
                  onConfirmPaid();
                  onClose?.();
                }}
              >
                <FiCheckCircle size={14} />{" "}
                {isKm ? "បញ្ជាក់បានទទួលប្រាក់" : "Confirm Paid"}
              </Button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
