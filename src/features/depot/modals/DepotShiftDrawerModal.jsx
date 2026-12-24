import { useState, useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import {
  FiClock,
  FiDollarSign,
  FiCheckCircle,
  FiAlertTriangle,
  FiPrinter,
  FiSend,
  FiPlay,
  FiLock,
  FiChevronDown,
  FiChevronUp,
  FiCreditCard,
  FiFileText,
  FiUser,
} from "react-icons/fi";
import Modal from "../../../shared/components/ui/Modal";
import Button from "../../../shared/components/ui/Button";
import {
  depotApi,
  loadLocalDepotShift,
  loadLocalDepotShiftHistory,
} from "../services/depotApi";
import { computeDepotShiftDrawerSummary, round2 } from "../utils/depot";
import {
  formatDepotShiftClosingTelegram,
  printDepotShiftHandoverSlip,
} from "../utils/printer/posReceipts";
import { sendTelegramDetailed } from "../../../shared/services/telegram";
import { fmt, fmtKHR, getRuntimeExchangeRate } from "../../../shared/utils/currency";
import { formatCambodiaDateTime, toCambodiaDateKey } from "../../mart/utils/product";

const FLOAT_PRESETS = [25, 50, 100, 200];

export default function DepotShiftDrawerModal({
  open = false,
  onClose,
  orders = [],
  payments = [],
  expenses = [],
  depotSettings = null,
  actorEmail = "",
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");
  const rate = getRuntimeExchangeRate();

  const [activeShift, setActiveShift] = useState(() => loadLocalDepotShift());
  const [history, setHistory] = useState(() => loadLocalDepotShiftHistory());
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  // Open shift form
  const [openingFloat, setOpeningFloat] = useState("50");
  const [cashierName, setCashierName] = useState(() =>
    actorEmail ? String(actorEmail).split("@")[0] : "",
  );

  // Close shift form
  const [includeExpenses, setIncludeExpenses] = useState(true);
  const [countedUsd, setCountedUsd] = useState("");
  const [countedKhr, setCountedKhr] = useState("");
  const [notes, setNotes] = useState("");

  // Post-close confirmation & history
  const [justClosed, setJustClosed] = useState(null);
  const [sendingTgId, setSendingTgId] = useState("");
  const [showHistory, setShowHistory] = useState(false);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setLoading(true);
    setJustClosed(null);
    depotApi
      .fetchDepotShiftState()
      .then((res) => {
        if (!alive) return;
        setActiveShift(res.activeShift || null);
        setHistory(Array.isArray(res.history) ? res.history : []);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [open]);

  const summary = useMemo(() => {
    if (!activeShift) return null;
    return computeDepotShiftDrawerSummary({
      shift: activeShift,
      orders,
      payments,
      expenses,
      includeExpensesInDrawer: includeExpenses,
      countedUsd: Number(countedUsd || 0),
      countedKhr: Number(countedKhr || 0),
      exchangeRate: rate,
      toDateKey: toCambodiaDateKey,
    });
  }, [activeShift, orders, payments, expenses, includeExpenses, countedUsd, countedKhr, rate]);

  const handleOpenShift = async () => {
    setSaving(true);
    try {
      const floatVal = Math.max(0, Number(openingFloat || 0));
      const { data, error } = await depotApi.openDepotShift({
        openingFloatUsd: floatVal,
        cashierName: cashierName.trim() || (actorEmail ? actorEmail.split("@")[0] : "Staff"),
        cashierEmail: actorEmail,
      });
      if (error) {
        triggerToast?.(error.message || "Failed to open shift", "error");
        return;
      }
      setActiveShift(data);
      setJustClosed(null);
      setCountedUsd("");
      setCountedKhr("");
      setNotes("");
      triggerToast?.(
        isKm
          ? `បានបើកវេនថតលុយ ${data.id} (ប្រាក់បម្រុង ${fmt(data.opening_float_usd)})`
          : `Opened Depot shift ${data.id} (Float ${fmt(data.opening_float_usd)})`,
        "success",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleCloseShift = async () => {
    if (!activeShift || !summary) return;
    setSaving(true);
    try {
      const { data, history: nextHist, error } = await depotApi.closeDepotShift({
        shift: activeShift,
        summary,
        countedUsd: Number(countedUsd || 0),
        countedKhr: Number(countedKhr || 0),
        notes,
        actorEmail,
      });
      if (error) {
        triggerToast?.(error.message || "Failed to close shift", "error");
        return;
      }
      setActiveShift(null);
      setHistory(nextHist || []);
      setJustClosed(data);
      setCountedUsd("");
      setCountedKhr("");
      setNotes("");
      triggerToast?.(
        isKm
          ? `បានបិទវេនថតលុយ ${data.id} ជោគជ័យ!`
          : `Closed Depot shift ${data.id} successfully!`,
        "success",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSendShiftTelegram = async (record) => {
    if (!record) return;
    setSendingTgId(record.id || "current");
    try {
      const html = formatDepotShiftClosingTelegram(record, depotSettings);
      const res = await sendTelegramDetailed(html, "HTML");
      triggerToast?.(
        res.ok
          ? isKm
            ? "បានផ្ញើរបាយការណ៍បិទវេនទៅ Telegram!"
            : "Shift closing brief sent to Telegram!"
          : isKm
            ? `មិនអាចផ្ញើ Telegram៖ ${res.error || "សូមប្រើលើ sopheamart.store"}`
            : `Telegram failed: ${res.error || "Requires live deployment"}`,
        res.ok ? "success" : "error",
      );
    } finally {
      setSendingTgId("");
    }
  };

  const hasCountInput = countedUsd !== "" || countedKhr !== "";
  const variance = summary ? round2(summary.varianceUsd) : 0;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        <span className="flex items-center gap-2">
          <FiClock className="text-slate-700 dark:text-slate-300" />
          {isKm ? "វេនបុគ្គលិក & ផ្ទៀងផ្ទាត់ថតលុយដេប៉ូ" : "Depot Counter Shift & Cash Drawer"}
        </span>
      }
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4">
        {/* Post-close confirmation card */}
        {justClosed && !activeShift && (
          <div className="rounded-2xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-500/10 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <FiCheckCircle className="text-emerald-600 dark:text-emerald-400" size={18} />
                <div>
                  <div className="text-sm font-extrabold text-emerald-900 dark:text-emerald-200">
                    {isKm
                      ? `បានបិទវេន ${justClosed.id} រួចរាល់`
                      : `Shift ${justClosed.id} Closed & Recorded`}
                  </div>
                  <div className="text-[11px] text-emerald-700 dark:text-emerald-300">
                    {isKm ? "ត្រូវមានក្នុងថត" : "Expected"}: {fmt(justClosed.expected_cash_usd)} •{" "}
                    {isKm ? "រាប់ជាក់ស្តែង" : "Counted"}: {fmt(justClosed.counted_total_usd)} •{" "}
                    {isKm ? "ភាពខុសគ្នា" : "Variance"}:{" "}
                    <strong>
                      {justClosed.variance_usd > 0 ? "+" : ""}
                      {fmt(justClosed.variance_usd)}
                    </strong>
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  small
                  variant="secondary"
                  onClick={() => printDepotShiftHandoverSlip(justClosed, depotSettings)}
                >
                  <FiPrinter size={13} /> {isKm ? "ព្រីនបង្កាន់ដៃ A5" : "Print A5 Slip"}
                </Button>
                <Button
                  small
                  loading={sendingTgId === justClosed.id}
                  loadingText={isKm ? "កំពុងផ្ញើ..." : "Sending..."}
                  onClick={() => handleSendShiftTelegram(justClosed)}
                  className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:!text-slate-900"
                >
                  <FiSend size={13} /> Telegram
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* Active Shift View OR Open New Shift Form */}
        {loading ? (
          <div className="py-10 text-center text-xs font-semibold text-slate-500">
            {isKm ? "កំពុងពិនិត្យស្ថានភាពវេនថតលុយ..." : "Checking shift drawer status..."}
          </div>
        ) : !activeShift ? (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 p-4 sm:p-5 space-y-4">
            <div>
              <div className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <FiPlay size={15} className="text-emerald-600" />
                {isKm ? "បើកវេនថតលុយថ្មី (ដេប៉ូ សុខលាង)" : "Open New Depot Counter Shift"}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {isKm
                  ? "បញ្ចូលប្រាក់អាប់បម្រុងពេលព្រឹក ដើម្បីឱ្យប្រព័ន្ធគណនាប្រាក់សាច់ត្រូវមានក្នុងថតដោយស្វ័យប្រវត្តិ។"
                  : "Enter opening cash float so the drawer automatically reconciles cash collections & expenses."}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  {isKm ? "ប្រាក់បម្រុងបើកថត ($ USD)" : "Opening Cash Float ($ USD)"}
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={openingFloat}
                  onChange={(e) => setOpeningFloat(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-base sm:text-sm font-bold text-slate-900 dark:text-white outline-none focus:border-slate-900 dark:focus:border-slate-400"
                />
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {FLOAT_PRESETS.map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setOpeningFloat(String(amt))}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                        Number(openingFloat) === amt
                          ? "bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white"
                          : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-400"
                      }`}
                    >
                      ${amt}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  {isKm ? "ឈ្មោះបុគ្គលិកប្រចាំវេន" : "Cashier / Staff Name"}
                </label>
                <div className="relative">
                  <FiUser
                    size={14}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                  />
                  <input
                    type="text"
                    value={cashierName}
                    onChange={(e) => setCashierName(e.target.value)}
                    placeholder={isKm ? "ឧ. សុខា / អ្នកគិតលុយ..." : "e.g. Sokha / Counter 1"}
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-base sm:text-sm text-slate-900 dark:text-white outline-none focus:border-slate-900 dark:focus:border-slate-400"
                  />
                </div>
                <div className="text-[11px] text-slate-500 mt-2">
                  ≈ {fmtKHR(Number(openingFloat || 0), rate)}
                </div>
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <Button
                disabled={saving}
                onClick={handleOpenShift}
                className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
              >
                <FiPlay size={14} />{" "}
                {saving
                  ? isKm
                    ? "កំពុងបើកវេន..."
                    : "Opening..."
                  : isKm
                    ? "បើកវេនថតលុយឥឡូវ"
                    : "Open Counter Shift"}
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Active Shift Header Strip */}
            <div className="rounded-2xl bg-slate-900 text-white p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  <span className="text-xs font-extrabold uppercase tracking-wider text-emerald-300">
                    {isKm ? `វេនកំពុងដំណើរការ • ${activeShift.id}` : `Active Shift • ${activeShift.id}`}
                  </span>
                </div>
                <div className="text-xs text-slate-300 mt-1">
                  {activeShift.cashier_name} • {isKm ? "បើកម៉ោង" : "Opened"}{" "}
                  {formatCambodiaDateTime(activeShift.opened_at, "en")}
                </div>
              </div>
              <div className="text-right">
                <div className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
                  {isKm ? "ប្រាក់ត្រូវមានក្នុងថត" : "Expected In Drawer"}
                </div>
                <div className="text-2xl font-black text-amber-400 tabular-nums">
                  {fmt(summary?.expectedCashInDrawerUsd || 0)}
                </div>
                <div className="text-[11px] text-slate-300 tabular-nums">
                  ≈ {fmtKHR(summary?.expectedCashInDrawerUsd || 0, rate)}
                </div>
              </div>
            </div>

            {/* Live Shift Breakdown Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div className="text-[10.5px] font-bold text-slate-500 flex items-center gap-1">
                  <FiDollarSign size={11} /> {isKm ? "ប្រាក់បើកថត" : "Opening Float"}
                </div>
                <div className="text-sm font-black text-slate-900 dark:text-white mt-1 tabular-nums">
                  {fmt(summary?.openingFloatUsd || 0)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div className="text-[10.5px] font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                  <FiDollarSign size={11} /> {isKm ? "សាច់ប្រាក់ចូល" : "Cash Collected"}
                </div>
                <div className="text-sm font-black text-emerald-700 dark:text-emerald-300 mt-1 tabular-nums">
                  +{fmt(summary?.cashCollectedUsd || 0)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div className="text-[10.5px] font-bold text-rose-600 dark:text-rose-400 flex items-center gap-1">
                  <FiFileText size={11} /> {isKm ? "ចំណាយក្នុងវេន" : "Shift Expenses"}
                </div>
                <div className="text-sm font-black text-rose-700 dark:text-rose-300 mt-1 tabular-nums">
                  -{fmt(summary?.expensesUsd || 0)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div className="text-[10.5px] font-bold text-slate-500 flex items-center gap-1">
                  <FiCreditCard size={11} /> {isKm ? "ABA / KHQR" : "Bank / KHQR"}
                </div>
                <div className="text-sm font-black text-slate-900 dark:text-white mt-1 tabular-nums">
                  {fmt(summary?.bankCollectedUsd || 0)}
                </div>
              </div>
            </div>

            {/* Expense Toggle + Shift Orders Info */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs">
              <label className="inline-flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeExpenses}
                  onChange={(e) => setIncludeExpenses(e.target.checked)}
                  className="rounded border-slate-300 text-slate-900"
                />
                {isKm
                  ? "ដកចំណាយសាច់ប្រាក់ក្នុងវេនចេញពីថតលុយ (ប្រេងឡាន/កម្មករ)"
                  : "Deduct shift cash expenses from drawer total"}
              </label>
              <span className="text-[11px] font-bold text-slate-500">
                {summary?.ordersCount || 0} {isKm ? "វិក្កយបត្រ" : "invoices"} •{" "}
                {isKm ? "លក់សរុប" : "Sales"} {fmt(summary?.salesUsd || 0)}
              </span>
            </div>

            {/* Physical Cash Count Form (USD + KHR) */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                  {isKm ? "រាប់សាច់ប្រាក់ជាក់ស្តែងក្នុងថត (ដុល្លារ + រៀល)" : "Count Physical Cash in Drawer (USD + KHR)"}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setCountedUsd(String(summary?.expectedCashInDrawerUsd || 0));
                    setCountedKhr("0");
                  }}
                  className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  {isKm ? "បំពេញគ្រប់ចំនួន" : "Fill Exact"}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">
                    {isKm ? "ប្រាក់ដុល្លាររាប់បាន ($ USD)" : "Counted Cash ($ USD)"}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={countedUsd}
                    onChange={(e) => setCountedUsd(e.target.value)}
                    placeholder="0.00"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-base sm:text-sm font-bold text-slate-900 dark:text-white outline-none focus:border-slate-900 dark:focus:border-slate-400"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">
                    {isKm ? `ប្រាក់រៀលរាប់បាន (៛ KHR • 1$ = ៛${rate.toLocaleString()})` : `Counted Cash (KHR • 1$ = ${rate.toLocaleString()})`}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="100"
                    value={countedKhr}
                    onChange={(e) => setCountedKhr(e.target.value)}
                    placeholder="0"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-base sm:text-sm font-bold text-slate-900 dark:text-white outline-none focus:border-slate-900 dark:focus:border-slate-400"
                  />
                </div>
              </div>

              {/* Live Variance Strip */}
              <div
                className={`rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-bold border ${
                  !hasCountInput
                    ? "bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300"
                    : Math.abs(variance) < 0.01
                      ? "bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300"
                      : variance > 0
                        ? "bg-amber-50 dark:bg-amber-500/10 border-amber-200 dark:border-amber-500/30 text-amber-800 dark:text-amber-300"
                        : "bg-rose-50 dark:bg-rose-500/10 border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300"
                }`}
              >
                <span className="flex items-center gap-1.5">
                  {Math.abs(variance) < 0.01 && hasCountInput ? (
                    <FiCheckCircle size={14} />
                  ) : (
                    <FiAlertTriangle size={14} />
                  )}
                  {isKm ? "សរុបរាប់ជាក់ស្តែង" : "Total Counted"}:{" "}
                  <strong className="tabular-nums">{fmt(summary?.countedTotalUsd || 0)}</strong>
                </span>
                <span className="tabular-nums">
                  {isKm ? "ភាពខុសគ្នា" : "Variance"}:{" "}
                  <strong>
                    {Math.abs(variance) < 0.01
                      ? isKm
                        ? "ត្រូវគ្នា ($0.00)"
                        : "Exact ($0.00)"
                      : `${variance > 0 ? "+" : "-"}${fmt(Math.abs(variance))} (${
                          variance > 0
                            ? isKm
                              ? "លើស"
                              : "Over"
                            : isKm
                              ? "ខ្វះ"
                              : "Short"
                        })`}
                  </strong>
                </span>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">
                  {isKm ? "កំណត់ចំណាំបិទវេន (ជម្រើស)" : "Closing Notes (optional)"}
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={
                    isKm
                      ? "ឧ. ប្រគល់ប្រាក់ឱ្យម្ចាស់ដេប៉ូរួចរាល់..."
                      : "e.g. Handed over drawer cash to owner..."
                  }
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-base sm:text-xs text-slate-900 dark:text-white outline-none focus:border-slate-900 dark:focus:border-slate-400"
                />
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <Button small variant="secondary" onClick={onClose}>
                  {isKm ? "បិទផ្ទាំង" : "Cancel"}
                </Button>
                <Button
                  small
                  disabled={saving}
                  onClick={handleCloseShift}
                  className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
                >
                  <FiLock size={13} />{" "}
                  {saving
                    ? isKm
                      ? "កំពុងបិទវេន..."
                      : "Closing..."
                    : isKm
                      ? "បិទវេន & រក្សាទុកការផ្ទៀងផ្ទាត់"
                      : "Close Shift & Save Handover"}
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* Collapsible Shift History (Last 20 Closed Shifts) */}
        <div className="border-t border-slate-200 dark:border-slate-800 pt-3">
          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            className="w-full flex items-center justify-between text-xs font-extrabold text-slate-700 dark:text-slate-200 py-1 cursor-pointer"
          >
            <span>
              {isKm
                ? `ប្រវត្តិបិទវេនថតលុយចុងក្រោយ (${history.length})`
                : `Recent Closed Shift History (${history.length})`}
            </span>
            {showHistory ? <FiChevronUp size={15} /> : <FiChevronDown size={15} />}
          </button>

          {showHistory && (
            <div className="mt-2.5 space-y-2 max-h-60 overflow-y-auto pr-1 custom-scroll">
              {history.length === 0 ? (
                <div className="text-xs text-slate-400 text-center py-4">
                  {isKm ? "មិនទាន់មានប្រវត្តិបិទវេននៅឡើយទេ" : "No closed Depot shifts yet."}
                </div>
              ) : (
                history.map((h) => {
                  const hv = round2(Number(h.variance_usd || 0));
                  return (
                    <div
                      key={h.id}
                      className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                          <span className="font-mono">{h.id}</span>
                          <span className="text-slate-500 font-semibold">{h.cashier_name}</span>
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {formatCambodiaDateTime(h.closed_at || h.opened_at, "en")} •{" "}
                          {isKm ? "ត្រូវមាន" : "Exp"} {fmt(h.expected_cash_usd)} →{" "}
                          {isKm ? "រាប់បាន" : "Cnt"} {fmt(h.counted_total_usd)}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`px-2 py-0.5 rounded-lg text-[10.5px] font-extrabold tabular-nums ${
                            Math.abs(hv) < 0.01
                              ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                              : hv > 0
                                ? "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                                : "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
                          }`}
                        >
                          {hv > 0 ? "+" : ""}
                          {fmt(hv)}
                        </span>
                        <button
                          type="button"
                          onClick={() => printDepotShiftHandoverSlip(h, depotSettings)}
                          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                          title={isKm ? "ព្រីនបង្កាន់ដៃ A5" : "Print A5 Slip"}
                        >
                          <FiPrinter size={13} />
                        </button>
                        <button
                          type="button"
                          disabled={sendingTgId === h.id}
                          onClick={() => handleSendShiftTelegram(h)}
                          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                          title="Telegram"
                        >
                          <FiSend size={13} />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
