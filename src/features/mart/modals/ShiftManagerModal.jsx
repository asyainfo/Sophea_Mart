import { useState, useEffect, useMemo } from "react";
import {
  FiClock,
  FiDollarSign,
  FiCheck,
  FiCopy,
  FiSend,
  FiPlay,
  FiLock,
} from "react-icons/fi";
import { useTranslation } from "react-i18next";
import Modal from "../../../shared/components/ui/Modal";
import Button from "../../../shared/components/ui/Button";
import { analyticsApi } from "../services/analyticsApi";
import { sendTelegramDetailed } from "../../../shared/services/telegram";
import { fmt, fmtKHR } from "../../../shared/utils/currency";
import { formatCambodiaDateTime } from "../utils/product";

const escapeHtml = (val) =>
  String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

function buildShiftReportHtml({ shift, stats, expectedCash, countedCash, notes }) {
  const diff = Math.round((countedCash - expectedCash) * 100) / 100;
  const diffText =
    Math.abs(diff) < 0.01
      ? "ត្រូវគ្នា ($0.00)"
      : `${diff > 0 ? "+" : "-"}$${Math.abs(diff).toFixed(2)} (${diff > 0 ? "លើសប្រាក់" : "ខ្វះប្រាក់"})`;

  const lines = [
    `🛒 <b>[SOPHEA MART] — របាយការណ៍បិទវេនគិតលុយ</b>`,
    `👤 បុគ្គលិក៖ <b>${escapeHtml(shift?.cashier_name || shift?.cashier_email || "បុគ្គលិក")}</b>`,
    `🟢 ម៉ោងបើកវេន៖ ${escapeHtml(formatCambodiaDateTime(shift?.opened_at))}`,
    `🔴 ម៉ោងបិទវេន៖ ${escapeHtml(formatCambodiaDateTime(new Date().toISOString()))}`,
    `----------------------------------------`,
    `💵 ប្រាក់បម្រុងបើកថត៖ $${Number(shift?.opening_float || 0).toFixed(2)}`,
    `🧾 វិក្កយបត្រសរុប៖ <b>${stats.ordersCount}</b>`,
    `  • លក់សាច់ប្រាក់៖ $${Number(stats.cashSales || 0).toFixed(2)}`,
    `  • លក់តាមធនាគារ / KHQR៖ $${Number(stats.bankSales || 0).toFixed(2)}`,
    `  • កត់ជំពាក់៖ $${Number(stats.creditSales || 0).toFixed(2)}`,
    `----------------------------------------`,
    `💰 សាច់ប្រាក់ត្រូវមានក្នុងថត៖ <b>$${expectedCash.toFixed(2)}</b>`,
    `🧮 សាច់ប្រាក់រាប់ជាក់ស្តែង៖ <b>$${Number(countedCash || 0).toFixed(2)}</b>`,
    `⚖️ ភាពខុសគ្នា៖ <b>${diffText}</b>`,
  ];
  if (notes) lines.push(`📝 កំណត់ចំណាំ៖ ${escapeHtml(notes)}`);
  return lines.join("\n");
}

export default function ShiftManagerModal({
  open,
  onClose,
  activeShift,
  onShiftChanged,
  user,
  profile,
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");

  const [openingFloat, setOpeningFloat] = useState("25");
  const [openingBusy, setOpeningBusy] = useState(false);

  const [liveStats, setLiveStats] = useState({
    cashSales: 0,
    bankSales: 0,
    creditSales: 0,
    ordersCount: 0,
  });
  const [loadingStats, setLoadingStats] = useState(false);
  const [countedCash, setCountedCash] = useState("");
  const [notes, setNotes] = useState("");
  const [closingBusy, setClosingBusy] = useState(false);
  const [sendingTg, setSendingTg] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open || !activeShift?.opened_at) return;
    setLoadingStats(true);
    setCountedCash("");
    setNotes("");
    analyticsApi
      .fetchShiftLiveStats({ openedAt: activeShift.opened_at })
      .then((res) => setLiveStats(res))
      .finally(() => setLoadingStats(false));
  }, [open, activeShift?.opened_at]);

  const expectedCash = useMemo(() => {
    if (!activeShift) return 0;
    return (
      Math.round(
        (Number(activeShift.opening_float || 0) + Number(liveStats.cashSales || 0)) *
          100,
      ) / 100
    );
  }, [activeShift, liveStats.cashSales]);

  const hasCounted = countedCash !== "" && Number.isFinite(parseFloat(countedCash));
  const countedNum = hasCounted ? Math.max(0, parseFloat(countedCash)) : 0;
  const variance = hasCounted ? Math.round((countedNum - expectedCash) * 100) / 100 : 0;

  const telegramHtml = useMemo(() => {
    if (!activeShift) return "";
    return buildShiftReportHtml({
      shift: activeShift,
      stats: liveStats,
      expectedCash,
      countedCash: hasCounted ? countedNum : expectedCash,
      notes,
    });
  }, [activeShift, liveStats, expectedCash, hasCounted, countedNum, notes]);

  const handleOpenShift = async (e) => {
    e.preventDefault();
    if (openingBusy) return;
    setOpeningBusy(true);
    try {
      const { shift, error } = await analyticsApi.openShift({
        userId: user?.id,
        email: user?.email,
        name: profile?.full_name || user?.email?.split("@")[0],
        openingFloat: parseFloat(openingFloat) || 0,
      });
      if (error) throw error;
      onShiftChanged?.(shift);
      triggerToast?.(
        isKm ? "បានបើកវេនគិតលុយដោយជោគជ័យ!" : "Cashier shift opened!",
        "success",
      );
      onClose?.();
    } catch (err) {
      triggerToast?.(`Failed to open shift: ${err.message}`, "error");
    } finally {
      setOpeningBusy(false);
    }
  };

  const handleCloseShift = async () => {
    if (!activeShift || closingBusy) return;
    if (!hasCounted) {
      triggerToast?.(
        isKm ? "សូមបញ្ចូលចំនួនសាច់ប្រាក់រាប់ជាក់ស្តែង!" : "Please enter actual counted cash first.",
        "error",
      );
      return;
    }

    setClosingBusy(true);
    try {
      const { error } = await analyticsApi.closeShift({
        shiftId: activeShift.id,
        cashSales: liveStats.cashSales,
        bankSales: liveStats.bankSales,
        creditSales: liveStats.creditSales,
        ordersCount: liveStats.ordersCount,
        expectedCash,
        countedCash: countedNum,
        notes,
      });
      if (error) throw error;

      onShiftChanged?.(null);
      triggerToast?.(
        isKm ? "បានបិទវេនគិតលុយរួចរាល់!" : "Shift closed & drawer recorded!",
        "success",
      );
      onClose?.();
    } catch (err) {
      triggerToast?.(`Failed to close shift: ${err.message}`, "error");
    } finally {
      setClosingBusy(false);
    }
  };

  const handleSendTelegram = async () => {
    if (!telegramHtml || sendingTg) return;
    setSendingTg(true);
    try {
      const res = await sendTelegramDetailed(telegramHtml, "HTML");
      triggerToast?.(
        res.ok
          ? isKm
            ? "បានផ្ញើរបាយការណ៍វេនទៅ Telegram!"
            : "Shift report sent to Telegram!"
          : `Telegram failed: ${res.error || "Check Vercel env config"}`,
        res.ok ? "success" : "error",
      );
    } finally {
      setSendingTg(false);
    }
  };

  const handleCopy = async () => {
    if (!telegramHtml) return;
    try {
      await navigator.clipboard.writeText(telegramHtml.replace(/<[^>]*>/g, ""));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
      triggerToast?.(isKm ? "បានចម្លងអត្ថបទ!" : "Shift summary copied!", "success");
    } catch {
      triggerToast?.("Clipboard unavailable", "error");
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        activeShift
          ? isKm
            ? "បិទវេន & ប្រគល់ថតលុយ"
            : "Active Shift & Cash Handover"
          : isKm
            ? "បើកវេនគិតលុយថ្មី"
            : "Start Cashier Shift"
      }
      subtitle={
        activeShift
          ? `${activeShift.cashier_name || activeShift.cashier_email} • ${formatCambodiaDateTime(activeShift.opened_at, i18n.language)}`
          : isKm
            ? "កំណត់ប្រាក់បម្រុងបើកថតមុនចាប់ផ្តើមលក់"
            : "Record your opening drawer float before ringing sales"
      }
      size="md"
    >
      {!activeShift ? (
        <form onSubmit={handleOpenShift} className="space-y-4">
          <div>
            <label className="block text-xs font-bold uppercase text-slate-500 dark:text-slate-400 mb-1.5">
              {isKm ? "ប្រាក់បម្រុងបើកថត ($ USD)" : "Opening Cash Float ($ USD)"}
            </label>
            <input
              type="number"
              step="0.50"
              min="0"
              value={openingFloat}
              onChange={(e) => setOpeningFloat(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base font-extrabold text-slate-900 dark:text-white outline-none focus:border-blue-500"
            />
            <div className="flex flex-wrap gap-1.5 mt-2">
              {[0, 20, 25, 50, 100].map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setOpeningFloat(String(v))}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  ${v}
                </button>
              ))}
            </div>
          </div>

          <Button type="submit" full loading={openingBusy}>
            <FiPlay size={14} />{" "}
            {isKm ? "ចាប់ផ្តើមវេនឥឡូវនេះ" : "Open Cashier Shift"}
          </Button>
        </form>
      ) : (
        <div className="space-y-4 text-xs sm:text-sm">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] font-bold text-slate-400">
                {isKm ? "បើកថត" : "Float"}
              </div>
              <div className="text-base font-extrabold text-slate-900 dark:text-white mt-0.5">
                {fmt(activeShift.opening_float)}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/25">
              <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                {isKm ? "លក់សាច់ប្រាក់" : "Cash Sales"}
              </div>
              <div className="text-base font-extrabold text-emerald-700 dark:text-emerald-300 mt-0.5">
                {loadingStats ? "..." : fmt(liveStats.cashSales)}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-500/25">
              <div className="text-[11px] font-bold text-blue-700 dark:text-blue-300">
                KHQR / Bank
              </div>
              <div className="text-base font-extrabold text-blue-700 dark:text-blue-300 mt-0.5">
                {loadingStats ? "..." : fmt(liveStats.bankSales)}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/25">
              <div className="text-[11px] font-bold text-amber-700 dark:text-amber-300">
                {isKm ? "ជំពាក់ / បញ្ជា" : "Credit / Orders"}
              </div>
              <div className="text-sm font-extrabold text-amber-800 dark:text-amber-300 mt-0.5">
                {fmt(liveStats.creditSales)} • {liveStats.ordersCount}
              </div>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                <FiDollarSign className="text-emerald-500" />
                {isKm ? "សាច់ប្រាក់ត្រូវមានក្នុងថត" : "Expected Cash in Drawer"}
              </span>
              <span className="text-base font-black text-slate-900 dark:text-white">
                {fmt(expectedCash)} ({fmtKHR(expectedCash)})
              </span>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1">
                {isKm ? "ប្រាក់រាប់ជាក់ស្តែង ($)" : "Actual Counted Cash ($)"} *
              </label>
              <input
                type="number"
                step="0.05"
                min="0"
                value={countedCash}
                onChange={(e) => setCountedCash(e.target.value)}
                placeholder={expectedCash.toFixed(2)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-base font-black text-slate-900 dark:text-white outline-none focus:border-blue-500"
              />
            </div>

            {hasCounted && (
              <div
                className={`px-3 py-2 rounded-xl text-xs font-bold flex justify-between ${
                  Math.abs(variance) < 0.01
                    ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300"
                    : variance > 0
                      ? "bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-300"
                      : "bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300"
                }`}
              >
                <span>
                  {Math.abs(variance) < 0.01
                    ? isKm
                      ? "✓ សាច់ប្រាក់ត្រូវគ្នា"
                      : "✓ Balanced"
                    : variance > 0
                      ? isKm
                        ? "លើសប្រាក់ (Over)"
                        : "Cash Over"
                      : isKm
                        ? "ខ្វះប្រាក់ (Short)"
                        : "Cash Short"}
                </span>
                <span>
                  {variance > 0 ? "+" : variance < 0 ? "-" : ""}
                  {fmt(Math.abs(variance))}
                </span>
              </div>
            )}

            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={isKm ? "កំណត់ចំណាំប្រគល់វេន..." : "Shift handover note (optional)..."}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-2">
              <Button small variant="secondary" onClick={handleCopy}>
                {copied ? <FiCheck size={13} /> : <FiCopy size={13} />}
                {isKm ? "ចម្លង" : "Copy"}
              </Button>
              <Button small variant="secondary" onClick={handleSendTelegram} loading={sendingTg}>
                <FiSend size={13} /> Telegram
              </Button>
            </div>
            <Button variant="danger" onClick={handleCloseShift} loading={closingBusy}>
              <FiLock size={14} /> {isKm ? "បិទវេន" : "Close Shift"}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
