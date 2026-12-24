import { useState, useEffect, useMemo, useCallback } from "react";
import {
  FiFileText,
  FiRefreshCw,
  FiSend,
  FiCopy,
  FiCheck,
  FiDollarSign,
  FiCreditCard,
  FiAlertTriangle,
  FiClock,
  FiPackage,
} from "react-icons/fi";
import Modal from "../../../shared/components/ui/Modal";
import Button from "../../../shared/components/ui/Button";
import { analyticsApi } from "../services/analyticsApi";
import { sendTelegramDetailed } from "../../../shared/services/telegram";
import { fmt, fmtKHR } from "../../../shared/utils/currency";
import {
  getExpiryHealth,
  getStockHealth,
  toCambodiaDateKey,
} from "../utils/product";
import { useTranslation } from "react-i18next";

function buildDailyReportHtml({ summary, inventoryStats, reconciliation }) {
  if (!summary) return "";
  const totalUsd = Number(summary.total_revenue || 0);
  const cashUsd = Number(summary.cash_revenue || 0);
  const bankUsd = Number(summary.bank_revenue || 0);
  const khrLabel = fmtKHR(totalUsd);

  const lines = [
    `🛒 <b>[SOPHEA MART] — របាយការណ៍បិទបញ្ជីប្រចាំថ្ងៃ</b>`,
    `📅 កាលបរិច្ឆេទ៖ <b>${summary.date}</b> (ភ្នំពេញ)`,
    `----------------------------------------`,
    `💵 ចំណូលសរុប៖ <b>$${totalUsd.toFixed(2)}</b> (${khrLabel})`,
    `  • សាច់ប្រាក់៖ $${cashUsd.toFixed(2)}`,
    `  • ធនាគារ / KHQR៖ $${bankUsd.toFixed(2)}`,
    `🧾 វិក្កយបត្របានបញ្ចប់៖ <b>${summary.completed_orders ?? 0}</b>`,
    `⏳ វិក្កយបត្រកំពុងរង់ចាំ៖ ${summary.pending_orders ?? 0}`,
    `📦 ចំនួនទំនិញលក់បាន៖ ${summary.items_sold ?? 0}`,
    `💳 ប្រាក់ជំពាក់មិនទាន់សង៖ $${Number(summary.unpaid_credits_total || 0).toFixed(2)}`,
  ];

  if (reconciliation?.hasCounted) {
    const sign = reconciliation.diff > 0.005 ? "+" : reconciliation.diff < -0.005 ? "-" : "";
    const diffLabel =
      Math.abs(reconciliation.diff) < 0.01
        ? "ត្រូវគ្នា ($0.00)"
        : `${sign}$${Math.abs(reconciliation.diff).toFixed(2)} (${reconciliation.diff > 0 ? "លើសប្រាក់" : "ខ្វះប្រាក់"})`;
    lines.push(
      `💰 ផ្ទៀងផ្ទាត់ថតលុយ៖ បើកថត $${reconciliation.floatUsd.toFixed(2)} + លក់សាច់ប្រាក់ $${cashUsd.toFixed(2)} = ត្រូវមាន $${reconciliation.expectedCash.toFixed(2)} | រាប់ជាក់ស្តែង $${reconciliation.countedUsd.toFixed(2)} (${diffLabel})`,
    );
  }

  if (summary.estimated_profit != null && Number(summary.estimated_cost || 0) > 0) {
    lines.push(
      `📈 ប្រាក់ចំណេញប៉ាន់ស្មាន៖ <b>$${Number(summary.estimated_profit || 0).toFixed(2)}</b>`,
    );
  }

  lines.push(`----------------------------------------`);
  lines.push(
    `⚠️ ស្តុកទាប / អស់ស្តុក៖ ${inventoryStats.lowStockCount + inventoryStats.outOfStockCount} មុខ (អស់ស្តុក ${inventoryStats.outOfStockCount} មុខ)`,
  );
  if (inventoryStats.expiringSoonCount + inventoryStats.expiredCount > 0) {
    lines.push(
      `⏰ ផុតកំណត់ / ជិតផុត ≤30ថ្ងៃ៖ ជិតផុត ${inventoryStats.expiringSoonCount} មុខ, ផុតកំណត់ ${inventoryStats.expiredCount} មុខ`,
    );
  }

  return lines.join("\n");
}

const OPENING_FLOAT_KEY = "sophea_opening_float_v2";

export default function DailyClosingModal({
  open,
  onClose,
  products = [],
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");

  const [dateKey, setDateKey] = useState(() => toCambodiaDateKey(new Date()));
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(false);
  const [sendingTelegram, setSendingTelegram] = useState(false);
  const [copied, setCopied] = useState(false);
  const [openingFloat, setOpeningFloat] = useState(() => {
    try {
      return localStorage.getItem(OPENING_FLOAT_KEY) || "0";
    } catch {
      return "0";
    }
  });
  const [countedCash, setCountedCash] = useState("");

  const inventoryStats = useMemo(() => {
    let lowStockCount = 0;
    let outOfStockCount = 0;
    let expiringSoonCount = 0;
    let expiredCount = 0;

    for (const p of products) {
      const sh = getStockHealth(p);
      if (sh.status === "out") outOfStockCount += 1;
      else if (sh.status === "low") lowStockCount += 1;

      const exp = getExpiryHealth(p.expiry_date);
      if (exp.status === "expired") expiredCount += 1;
      else if (exp.status === "soon") expiringSoonCount += 1;
    }

    return {
      lowStockCount,
      outOfStockCount,
      expiringSoonCount,
      expiredCount,
    };
  }, [products]);

  const loadSummary = useCallback(async (targetDate) => {
    setLoading(true);
    try {
      const { data, error } = await analyticsApi.fetchDailyClosingSummary(targetDate);
      if (error) throw error;
      setSummary(data);
    } catch (err) {
      triggerToast?.(
        `Failed to load closing report: ${err.message || "Error"}`,
        "error",
      );
    } finally {
      setLoading(false);
    }
  }, [triggerToast]);

  useEffect(() => {
    if (!open) return;
    loadSummary(dateKey);
  }, [open, dateKey, loadSummary]);

  const reconciliation = useMemo(() => {
    const floatUsd = Math.max(0, parseFloat(openingFloat) || 0);
    const cashRev = Number(summary?.cash_revenue || 0);
    const expectedCash = Math.round((floatUsd + cashRev) * 100) / 100;
    const hasCounted = countedCash !== "" && Number.isFinite(parseFloat(countedCash));
    const countedUsd = hasCounted ? Math.max(0, parseFloat(countedCash)) : 0;
    const diff = hasCounted ? Math.round((countedUsd - expectedCash) * 100) / 100 : 0;
    return { floatUsd, expectedCash, countedUsd, diff, hasCounted };
  }, [openingFloat, countedCash, summary]);

  const handleFloatChange = (val) => {
    if (val !== "" && (!Number.isFinite(parseFloat(val)) || parseFloat(val) < 0)) {
      return;
    }
    setOpeningFloat(val);
    try {
      localStorage.setItem(OPENING_FLOAT_KEY, val);
    } catch {
      // Ignore storage quota issues
    }
  };

  const htmlMessage = useMemo(
    () => buildDailyReportHtml({ summary, inventoryStats, reconciliation }),
    [summary, inventoryStats, reconciliation],
  );

  const plainMessage = useMemo(
    () => htmlMessage.replace(/<[^>]*>/g, ""),
    [htmlMessage],
  );

  const handleCopy = async () => {
    if (!plainMessage) return;
    try {
      await navigator.clipboard.writeText(plainMessage);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
      triggerToast?.(
        isKm ? "បានចម្លងរបាយការណ៍ប្រចាំថ្ងៃ" : "Daily report copied to clipboard",
        "success",
      );
    } catch {
      triggerToast?.("Clipboard permission denied", "error");
    }
  };

  const handleSendTelegram = async () => {
    if (!htmlMessage || sendingTelegram) return;
    setSendingTelegram(true);
    try {
      const res = await sendTelegramDetailed(htmlMessage, "HTML");
      if (res.ok) {
        triggerToast?.(
          isKm
            ? "បានផ្ញើរបាយការណ៍ប្រចាំថ្ងៃទៅកាន់ Telegram!"
            : "Daily closing report sent to Telegram!",
          "success",
        );
      } else {
        triggerToast?.(
          isKm
            ? `មិនអាចផ្ញើ Telegram៖ ${res.error || "សូមពិនិត្យ Vercel Env"}`
            : `Telegram failed: ${res.error || "Check Vercel server config"}`,
          "error",
        );
      }
    } finally {
      setSendingTelegram(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isKm ? "របាយការណ៍បិទបញ្ជីប្រចាំថ្ងៃ" : "Daily Closing Report"}
      size="lg"
    >
      <div className="space-y-4">
        {/* Date picker & reload */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <FiFileText className="text-blue-600 dark:text-blue-400" size={18} />
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {isKm ? "កាលបរិច្ឆេទ (ភ្នំពេញ)" : "Business Date (ICT)"}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="date"
              value={dateKey}
              onChange={(e) => setDateKey(e.target.value)}
              className="px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white outline-none focus:border-blue-500"
            />
            <button
              type="button"
              onClick={() => loadSummary(dateKey)}
              disabled={loading}
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              title="Refresh report"
            >
              <FiRefreshCw size={14} className={loading ? "animate-spin" : ""} />
            </button>
          </div>
        </div>

        {loading && !summary ? (
          <div className="py-12 text-center text-sm text-slate-500">
            {isKm ? "កំពុងគណនារបាយការណ៍..." : "Calculating daily summary..."}
          </div>
        ) : summary ? (
          <>
            {/* Revenue Hero */}
            <div className="rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-700 text-white p-4 shadow-md">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-blue-100">
                    {isKm ? "ចំណូលសរុបប្រចាំថ្ងៃ" : "Total Completed Revenue"}
                  </div>
                  <div className="text-2xl sm:text-3xl font-black mt-1">
                    {fmt(summary.total_revenue || 0)}
                  </div>
                  <div className="text-xs font-semibold text-blue-100 mt-0.5">
                    ≈ {fmtKHR(summary.total_revenue || 0)}
                  </div>
                </div>
                <div className="text-right text-xs space-y-1">
                  <div className="px-2.5 py-1 rounded-lg bg-white/15 font-bold">
                    {summary.completed_orders ?? 0}{" "}
                    {isKm ? "វិក្កយបត្របញ្ចប់" : "completed"}
                  </div>
                  {Number(summary.pending_orders || 0) > 0 && (
                    <div className="px-2.5 py-1 rounded-lg bg-amber-400/25 text-amber-100 font-bold">
                      {summary.pending_orders} {isKm ? "រង់ចាំ" : "pending"}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Breakdown grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/25">
                <div className="flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                  <FiDollarSign size={12} /> {isKm ? "សាច់ប្រាក់" : "Cash"}
                </div>
                <div className="text-base font-extrabold text-slate-900 dark:text-white mt-1">
                  {fmt(summary.cash_revenue || 0)}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-indigo-50 dark:bg-indigo-500/10 border border-indigo-200 dark:border-indigo-500/25">
                <div className="flex items-center gap-1 text-[11px] font-bold text-indigo-700 dark:text-indigo-300">
                  <FiCreditCard size={12} /> {isKm ? "ធនាគារ / KHQR" : "Bank / KHQR"}
                </div>
                <div className="text-base font-extrabold text-slate-900 dark:text-white mt-1">
                  {fmt(summary.bank_revenue || 0)}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                <div className="flex items-center gap-1 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  <FiPackage size={12} /> {isKm ? "ចំនួនលក់" : "Items Sold"}
                </div>
                <div className="text-base font-extrabold text-slate-900 dark:text-white mt-1">
                  {summary.items_sold ?? 0}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/25">
                <div className="text-[11px] font-bold text-amber-700 dark:text-amber-300 truncate">
                  {isKm ? "ជំពាក់មិនទាន់សង" : "Unpaid Credits"}
                </div>
                <div className="text-base font-extrabold text-amber-800 dark:text-amber-200 mt-1">
                  {fmt(summary.unpaid_credits_total || 0)}
                </div>
              </div>
            </div>

            {summary.estimated_profit != null && Number(summary.estimated_cost || 0) > 0 && (
              <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20 flex items-center justify-between text-xs">
                <span className="font-semibold text-emerald-800 dark:text-emerald-300">
                  {isKm ? "ប្រាក់ចំណេញប៉ាន់ស្មាន (ថ្ងៃនេះ)" : "Estimated Gross Profit (Cost Tracked)"}
                </span>
                <span className="font-black text-emerald-700 dark:text-emerald-300 text-sm">
                  {fmt(summary.estimated_profit)}
                </span>
              </div>
            )}

            {/* Cash Drawer Reconciliation */}
            <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                  <FiDollarSign className="text-emerald-500" size={14} />
                  {isKm ? "ផ្ទៀងផ្ទាត់ថតលុយសុទ្ធ (Cash Drawer)" : "Cash Drawer Reconciliation"}
                </span>
                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  {isKm ? "លុយត្រូវមាន" : "Expected"}:{" "}
                  <strong className="text-slate-900 dark:text-white">
                    {fmt(reconciliation.expectedCash)}
                  </strong>
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                    {isKm ? "ប្រាក់បម្រុងបើកហាង ($)" : "Opening Cash Float ($)"}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.50"
                    value={openingFloat}
                    onChange={(e) => handleFloatChange(e.target.value)}
                    placeholder="0.00"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-bold text-slate-900 dark:text-white outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                    {isKm ? "ប្រាក់រាប់ជាក់ស្តែង ($)" : "Actual Counted Cash ($)"}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.05"
                    value={countedCash}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (v !== "" && (!Number.isFinite(parseFloat(v)) || parseFloat(v) < 0)) {
                        return;
                      }
                      setCountedCash(v);
                    }}
                    placeholder={reconciliation.expectedCash.toFixed(2)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-bold text-slate-900 dark:text-white outline-none focus:border-blue-500"
                  />
                </div>
              </div>
              {reconciliation.hasCounted && (
                <div
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center justify-between ${
                    Math.abs(reconciliation.diff) < 0.01
                      ? "bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                      : reconciliation.diff > 0
                        ? "bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300"
                        : "bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300"
                  }`}
                >
                  <span>
                    {Math.abs(reconciliation.diff) < 0.01
                      ? isKm
                        ? "✓ សាច់ប្រាក់ត្រូវគ្នា ១០០%"
                        : "✓ Cash Drawer Balanced"
                      : reconciliation.diff > 0
                        ? isKm
                          ? "លើសប្រាក់ក្នុងថត (Over)"
                          : "Cash Over"
                        : isKm
                          ? "ខ្វះប្រាក់ក្នុងថត (Short)"
                          : "Cash Short"}
                  </span>
                  <span>
                    {Math.abs(reconciliation.diff) < 0.01
                      ? "$0.00"
                      : `${reconciliation.diff > 0 ? "+" : "-"}${fmt(Math.abs(reconciliation.diff))}`}
                  </span>
                </div>
              )}
            </div>

            {/* Live Inventory Risks */}
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
              <div className="font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                <FiAlertTriangle className="text-amber-500" size={14} />
                {isKm ? "សុខភាពស្តុកបច្ចុប្បន្ន" : "Current Inventory Health"}
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11.5px]">
                <div className="text-slate-600 dark:text-slate-300">
                  • {isKm ? "អស់ស្តុក / ស្តុកទាប" : "Out / Low Stock"}:{" "}
                  <strong className="text-rose-600 dark:text-rose-400">
                    {inventoryStats.outOfStockCount} {isKm ? "អស់ស្តុក" : "out"}
                  </strong>
                  ,{" "}
                  <strong className="text-amber-600 dark:text-amber-400">
                    {inventoryStats.lowStockCount} {isKm ? "ស្តុកទាប" : "low"}
                  </strong>
                </div>
                <div className="text-slate-600 dark:text-slate-300 flex items-center gap-1">
                  <FiClock size={12} className="text-amber-500 shrink-0" />
                  <span>
                    {isKm ? "ផុតកំណត់" : "Expiry"}:{" "}
                    <strong>{inventoryStats.expiredCount}</strong>{" "}
                    {isKm ? "ផុតកំណត់" : "expired"},{" "}
                    <strong>{inventoryStats.expiringSoonCount}</strong>{" "}
                    {isKm ? "≤30ថ្ងៃ" : "≤30d"}
                  </span>
                </div>
              </div>
            </div>

            {/* Actions */}
            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <Button variant="secondary" small onClick={handleCopy}>
                {copied ? <FiCheck size={14} /> : <FiCopy size={14} />}
                {copied
                  ? isKm
                    ? "បានចម្លង"
                    : "Copied"
                  : isKm
                    ? "ចម្លងអត្ថបទ"
                    : "Copy Text"}
              </Button>
              <Button
                variant="primary"
                small
                onClick={handleSendTelegram}
                loading={sendingTelegram}
              >
                <FiSend size={14} />
                {isKm ? "ផ្ញើទៅ Telegram" : "Send to Telegram"}
              </Button>
            </div>
          </>
        ) : (
          <div className="py-10 text-center text-sm text-slate-400">
            {isKm ? "គ្មានទិន្នន័យសម្រាប់កាលបរិច្ឆេទនេះ" : "No closing data available."}
          </div>
        )}
      </div>
    </Modal>
  );
}
