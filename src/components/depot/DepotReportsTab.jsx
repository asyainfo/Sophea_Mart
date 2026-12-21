import { useState, useMemo, lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import {
  FiBarChart2,
  FiSend,
  FiAlertTriangle,
  FiPackage,
  FiTruck,
  FiDollarSign,
  FiCopy,
  FiCheck,
  FiCheckCircle,
  FiPlus,
  FiTrash2,
  FiPrinter,
  FiDownload,
  FiCalendar,
  FiTrendingUp,
  FiAward,
} from "react-icons/fi";
import Button from "../ui/Button";
import {
  computeDepotAnalytics,
  computeDepotExpenseTotals,
  DEPOT_EXPENSE_CATEGORIES,
  getDepotStockHealth,
  getSignedDepotPaymentAmount,
  isLegacyCreditOrder,
  round2,
} from "../../utils/depot";
import {
  formatDepotDailyClosingTelegram,
  printDepotFinancialReport,
} from "../../utils/depotPrinter";
import { sendTelegramDetailed } from "../../services/telegram";
import { depotApi } from "../../services/depotApi";
import { fmt, fmtKHR } from "../../utils/currency";
import { toCambodiaDateKey, formatCambodiaDateTime } from "../../utils/product";
import { sanitizeCsvCell } from "../../utils/security";

const DepotAnalyticsChart = lazy(() => import("./DepotAnalyticsChart"));

function fmtSignedUsd(val) {
  const n = Number(val || 0);
  if (Math.abs(n) < 0.005) return fmt(0);
  return n < 0 ? `-${fmt(Math.abs(n))}` : fmt(n);
}

export default function DepotReportsTab({
  materials = [],
  orders = [],
  deliveries = [],
  payments = [],
  stockReceipts = [],
  expenses = [],
  depotSettings = null,
  actorEmail = "",
  onReload,
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");
  const [sendingTg, setSendingTg] = useState(false);
  const [copiedTg, setCopiedTg] = useState(false);
  const [settlingReceiptId, setSettlingReceiptId] = useState(null);

  const todayKey = useMemo(() => toCambodiaDateKey(new Date()), []);
  const [period, setPeriod] = useState("month"); // "today" | "7d" | "month" | "custom_month" | "all"
  const [selectedMonth, setSelectedMonth] = useState(() => todayKey.slice(0, 7));

  // Quick Operating Expense Form (Fuel / Loading Labor / Truck Maintenance)
  const [expCategory, setExpCategory] = useState(DEPOT_EXPENSE_CATEGORIES[0].km);
  const [expAmount, setExpAmount] = useState("");
  const [expDesc, setExpDesc] = useState("");
  const [expDate, setExpDate] = useState(() => toCambodiaDateKey(new Date()));
  const [savingExp, setSavingExp] = useState(false);
  const [deletingExpId, setDeletingExpId] = useState(null);

  const periodLabel = useMemo(() => {
    if (period === "today") return isKm ? `ថ្ងៃនេះ (${todayKey})` : `Today (${todayKey})`;
    if (period === "7d") return isKm ? "៧ ថ្ងៃចុងក្រោយ" : "Last 7 Days";
    if (period === "month") return isKm ? `ខែនេះ (${todayKey.slice(0, 7)})` : `This Month (${todayKey.slice(0, 7)})`;
    if (period === "custom_month") return isKm ? `ខែ ${selectedMonth}` : `Month ${selectedMonth}`;
    return isKm ? "ទិន្នន័យសរុបទាំងអស់" : "All Time";
  }, [period, selectedMonth, todayKey, isKm]);

  // Period-aware Executive P&L, Daily Chart, Top Materials & Top Contractors
  const analytics = useMemo(
    () =>
      computeDepotAnalytics({
        orders,
        payments,
        expenses,
        period,
        selectedMonth,
        todayKey,
        toDateKey: toCambodiaDateKey,
      }),
    [orders, payments, expenses, period, selectedMonth, todayKey],
  );

  // Live Today & Yard Balance Sheet stats (always live regardless of P&L period!)
  const stats = useMemo(() => {
    const activeInvoices = orders.filter(
      (o) => o.doc_type === "invoice" && o.status !== "voided",
    );

    let totalReceivablesUsd = 0;
    let todaySalesUsd = 0;
    let todayOrdersCount = 0;
    let pendingDeliveriesCount = 0;
    let heldStockValueUsd = 0;

    for (const o of activeInvoices) {
      const tot = round2(Number(o.total_usd || 0));
      const paid = round2(Number(o.paid_usd || 0));
      const bal = round2(Math.max(0, tot - paid));
      totalReceivablesUsd = round2(totalReceivablesUsd + bal);

      if (!isLegacyCreditOrder(o) && toCambodiaDateKey(o.created_at) === todayKey) {
        todaySalesUsd = round2(todaySalesUsd + tot);
        todayOrdersCount += 1;
      }

      if (o.delivery_status === "pending" || o.delivery_status === "partial") {
        pendingDeliveriesCount += 1;
        heldStockValueUsd = round2(heldStockValueUsd + tot);
      }
    }

    let todayCollectedUsd = 0;
    let todayCashUsd = 0;
    let todayBankUsd = 0;
    for (const p of payments) {
      if (toCambodiaDateKey(p.created_at) === todayKey) {
        const amt = getSignedDepotPaymentAmount(p);
        todayCollectedUsd = round2(todayCollectedUsd + amt);
        if (p.payment_method === "bank") todayBankUsd = round2(todayBankUsd + amt);
        else todayCashUsd = round2(todayCashUsd + amt);
      }
    }

    const todayTripsCount = deliveries.filter(
      (d) => toCambodiaDateKey(d.created_at) === todayKey,
    ).length;

    const inventoryCostValueUsd = round2(
      materials.reduce(
        (s, m) => s + Number(m.stock_qty || 0) * Number(m.cost_usd || 0),
        0,
      ),
    );
    const lowStockItems = materials.filter((m) => {
      const h = getDepotStockHealth(m);
      return h.status === "low" || h.status === "out";
    });

    let totalSupplierPayableUsd = 0;
    let unpaidReceiptsCount = 0;
    for (const r of stockReceipts || []) {
      const rem = round2(Math.max(0, Number(r.total_cost_usd || 0) - Number(r.paid_usd || 0)));
      if (rem > 0.009) {
        totalSupplierPayableUsd = round2(totalSupplierPayableUsd + rem);
        unpaidReceiptsCount += 1;
      }
    }

    const expTotals = computeDepotExpenseTotals(expenses, todayKey);

    return {
      totalExpensesUsd: expTotals.totalExpensesUsd,
      todayExpensesUsd: expTotals.todayExpensesUsd,
      totalReceivablesUsd,
      todaySalesUsd,
      todayOrdersCount,
      todayCollectedUsd,
      todayCashUsd,
      todayBankUsd,
      todayTripsCount,
      pendingDeliveriesCount,
      heldStockValueUsd,
      inventoryCostValueUsd,
      lowStockItems,
      lowOrOutCount: lowStockItems.length,
      totalSupplierPayableUsd,
      unpaidReceiptsCount,
    };
  }, [materials, orders, deliveries, payments, stockReceipts, expenses, todayKey]);

  const handleExportReportCsv = () => {
    const lines = [];
    lines.push(["Section", "Metric / Name", "Qty / Count", "Amount USD", "Notes"].map(sanitizeCsvCell).join(","));
    lines.push(["P&L Summary", "Period", "", "", periodLabel].map(sanitizeCsvCell).join(","));
    lines.push(["P&L Summary", "Total Sales Revenue", analytics.invoicesCount, analytics.salesUsd.toFixed(2), "Active Invoices"].map(sanitizeCsvCell).join(","));
    lines.push(["P&L Summary", "Cost of Goods Sold", "", (-analytics.costUsd).toFixed(2), ""].map(sanitizeCsvCell).join(","));
    lines.push(["P&L Summary", "Gross Profit", "", analytics.grossProfitUsd.toFixed(2), `Margin ${analytics.grossMarginPct}%`].map(sanitizeCsvCell).join(","));
    lines.push(["P&L Summary", "Operating Expenses", "", (-analytics.expensesUsd).toFixed(2), ""].map(sanitizeCsvCell).join(","));
    lines.push(["P&L Summary", "Net Profit", "", analytics.netProfitUsd.toFixed(2), ""].map(sanitizeCsvCell).join(","));
    lines.push(["P&L Summary", "Cash Collected", "", analytics.cashUsd.toFixed(2), ""].map(sanitizeCsvCell).join(","));
    lines.push(["P&L Summary", "Bank / KHQR Collected", "", analytics.bankUsd.toFixed(2), ""].map(sanitizeCsvCell).join(","));
    lines.push(["Balance Sheet", "Contractor Receivables", "", stats.totalReceivablesUsd.toFixed(2), ""].map(sanitizeCsvCell).join(","));
    lines.push(["Balance Sheet", "Yard Stock Cost Value", materials.length, stats.inventoryCostValueUsd.toFixed(2), ""].map(sanitizeCsvCell).join(","));
    lines.push(["Balance Sheet", "Supplier Payable", stats.unpaidReceiptsCount, stats.totalSupplierPayableUsd.toFixed(2), ""].map(sanitizeCsvCell).join(","));
    for (const m of analytics.topMaterials) {
      lines.push(
        ["Top Material", m.name, `${m.baseQty} ${m.baseUnit}`, m.revenueUsd.toFixed(2), `Gross Profit ${fmtSignedUsd(m.profitUsd)}`]
          .map(sanitizeCsvCell)
          .join(","),
      );
    }
    for (const c of analytics.topCustomers) {
      lines.push(
        ["Top Contractor", c.name, `${c.ordersCount} invoices`, c.billedUsd.toFixed(2), `Due ${fmt(c.unpaidUsd)}`]
          .map(sanitizeCsvCell)
          .join(","),
      );
    }

    const blob = new Blob([`\uFEFF${lines.join("\n")}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sokleang-depot-pnl-${period === "custom_month" ? selectedMonth : todayKey}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    triggerToast?.(
      isKm ? "បានទាញយករបាយការណ៍ P&L (CSV)!" : "Exported P&L report CSV!",
      "success",
    );
  };

  const handleAddExpense = async (e) => {
    e.preventDefault();
    const amt = Number(expAmount || 0);
    if (amt <= 0 || savingExp) {
      triggerToast?.(
        isKm ? "សូមបញ្ចូលចំនួនទឹកប្រាក់ចំណាយលើសពី ០" : "Enter expense amount > 0",
        "warning",
      );
      return;
    }
    setSavingExp(true);
    const { error } = await depotApi.addExpense({
      category: expCategory,
      amountUsd: amt,
      description: expDesc,
      expenseDate: expDate || todayKey,
      actorEmail,
    });
    setSavingExp(false);
    if (error) {
      triggerToast?.(error.message || "Failed to log expense", "error");
      return;
    }
    setExpAmount("");
    setExpDesc("");
    triggerToast?.(
      isKm ? `បានកត់ចំណាយ ${fmt(amt)} រួចរាល់!` : `Logged ${fmt(amt)} operating expense!`,
      "success",
    );
    onReload?.(true);
  };

  const handleDeleteExpense = async (exp) => {
    if (!exp?.id || deletingExpId) return;
    setDeletingExpId(exp.id);
    const { error } = await depotApi.deleteExpense(exp.id);
    setDeletingExpId(null);
    if (error) {
      triggerToast?.(error.message || "Delete failed", "error");
      return;
    }
    onReload?.(true);
  };

  const handleSettleSupplier = async (receipt) => {
    const remaining = round2(
      Math.max(0, Number(receipt.total_cost_usd || 0) - Number(receipt.paid_usd || 0)),
    );
    if (remaining <= 0 || settlingReceiptId) return;
    setSettlingReceiptId(receipt.id);
    const { error } = await depotApi.settleSupplierPayable(receipt, remaining);
    setSettlingReceiptId(null);
    if (error) {
      triggerToast?.(error.message || "Failed to settle supplier payable", "error");
      return;
    }
    triggerToast?.(
      isKm
        ? `បានសងបំណុលអ្នកផ្គត់ផ្គង់ ${receipt.supplier_name} (${fmt(remaining)}) រួចរាល់!`
        : `Settled ${fmt(remaining)} payable to ${receipt.supplier_name}`,
      "success",
    );
    onReload?.(true);
  };

  const handleCopyDailyClosing = async () => {
    try {
      const plain = formatDepotDailyClosingTelegram({
        dateKey: todayKey,
        stats,
        depotSettings,
      }).replace(/<[^>]*>/g, "");
      await navigator.clipboard.writeText(plain);
      setCopiedTg(true);
      setTimeout(() => setCopiedTg(false), 1800);
      triggerToast?.(
        isKm ? "បានចម្លងរបាយការណ៍ដេប៉ូ សុខលាង!" : "Sokleang Depot report copied!",
        "success",
      );
    } catch {
      triggerToast?.("Clipboard unavailable", "error");
    }
  };

  const handleSendDailyClosing = async () => {
    if (sendingTg) return;
    setSendingTg(true);
    try {
      const html = formatDepotDailyClosingTelegram({
        dateKey: todayKey,
        stats,
        depotSettings,
      });
      const res = await sendTelegramDetailed(html, "HTML");
      triggerToast?.(
        res.ok
          ? isKm
            ? "បានផ្ញើរបាយការណ៍ដេប៉ូ សុខលាង ទៅ Telegram!"
            : "Sokleang Depot daily report sent to Telegram!"
          : isKm
            ? `មិនអាចផ្ញើ Telegram៖ ${res.error || "សូមប្រើលើ sopheamart.store"}`
            : `Telegram failed: ${res.error || "Requires live Vercel deployment"}`,
        res.ok ? "success" : "error",
      );
    } finally {
      setSendingTg(false);
    }
  };

  const topMatMax = Math.max(1, ...(analytics.topMaterials || []).map((m) => m.revenueUsd));
  const totalColl = Math.max(0.01, analytics.cashUsd + analytics.bankUsd);
  const cashPct = Math.round((analytics.cashUsd / totalColl) * 100);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
            <FiBarChart2 className="text-slate-700 dark:text-slate-300" />
            {isKm
              ? "របាយការណ៍ហិរញ្ញវត្ថុ — ដេប៉ូ សុខលាង"
              : "Sokleang Depot — Financial Reports"}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            {isKm
              ? `តារាងចំណេញ-ខាត (P&L) ក្រាហ្វិកប្រចាំថ្ងៃ សម្ភារៈលក់ដាច់ និងបំណុលការដ្ឋាន (${todayKey})`
              : `Executive P&L statement, daily revenue chart, top materials & yard balance sheet (${todayKey} ICT)`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            small
            variant="secondary"
            onClick={() =>
              printDepotFinancialReport({
                periodLabel,
                analytics,
                stockStats: {
                  stockCostValue: stats.inventoryCostValueUsd,
                  materialsCount: materials.length,
                  totalReceivablesUsd: stats.totalReceivablesUsd,
                  totalSupplierPayable: stats.totalSupplierPayableUsd,
                },
                depotSettings,
              })
            }
          >
            <FiPrinter size={14} /> {isKm ? "ព្រីន A4 P&L" : "Print A4 P&L"}
          </Button>
          <Button small variant="secondary" onClick={handleExportReportCsv}>
            <FiDownload size={14} /> CSV
          </Button>
          <Button small variant="secondary" onClick={handleCopyDailyClosing}>
            {copiedTg ? <FiCheck size={14} /> : <FiCopy size={14} />}{" "}
            {copiedTg ? (isKm ? "បានចម្លង" : "Copied") : isKm ? "ចម្លង" : "Copy"}
          </Button>
          <Button
            small
            disabled={sendingTg}
            onClick={handleSendDailyClosing}
            className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
          >
            <FiSend size={14} />{" "}
            {isKm ? "ផ្ញើ Telegram" : "Send Telegram"}
          </Button>
        </div>
      </div>

      {/* Today Banner (Sleek Monochrome Dark Slate Executive Card) */}
      <div className="rounded-2xl bg-slate-900 dark:bg-slate-900 border border-slate-800 text-white p-5 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
            {isKm ? `សកម្មភាពដេប៉ូថ្ងៃនេះ (${todayKey})` : `Today's Depot Activity (${todayKey})`}
          </div>
          <div className="text-3xl font-black text-amber-400 mt-1 tabular-nums">
            {fmt(stats.todaySalesUsd)}
          </div>
          <div className="text-xs font-semibold text-slate-300">
            ≈ {fmtKHR(stats.todaySalesUsd)} • {stats.todayOrdersCount}{" "}
            {isKm ? "វិក្កយបត្រ" : "invoices"}
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2.5 text-xs">
          <div className="px-3.5 py-2.5 rounded-xl bg-white/10 border border-white/10">
            <div className="text-slate-400 text-[10.5px] font-bold">
              {isKm ? "ប្រមូលបានថ្ងៃនេះ" : "Collected Today"}
            </div>
            <div className="text-base font-black tabular-nums">{fmt(stats.todayCollectedUsd)}</div>
          </div>
          <div className="px-3.5 py-2.5 rounded-xl bg-white/10 border border-white/10">
            <div className="text-slate-400 text-[10.5px] font-bold">
              {isKm ? "សាច់ប្រាក់ / ធនាគារ" : "Cash / Bank"}
            </div>
            <div className="text-sm font-extrabold tabular-nums">
              {fmt(stats.todayCashUsd)} / {fmt(stats.todayBankUsd)}
            </div>
          </div>
          <div className="px-3.5 py-2.5 rounded-xl bg-white/10 border border-white/10">
            <div className="text-slate-400 text-[10.5px] font-bold">
              {isKm ? "ចំណាយដេប៉ូថ្ងៃនេះ" : "Expenses Today"}
            </div>
            <div className="text-base font-black text-rose-300 tabular-nums">
              -{fmt(stats.todayExpensesUsd)}
            </div>
          </div>
        </div>
      </div>

      {/* Period / Month Selector Bar */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 flex flex-wrap items-center justify-between gap-2.5 shadow-sm">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-bold text-slate-500 px-1 flex items-center gap-1.5">
            <FiCalendar size={13} /> {isKm ? "ចន្លោះពេលរបាយការណ៍៖" : "Report Period:"}
          </span>
          {[
            { id: "today", label: isKm ? "ថ្ងៃនេះ" : "Today" },
            { id: "7d", label: isKm ? "៧ ថ្ងៃ" : "7 Days" },
            { id: "month", label: isKm ? "ខែនេះ" : "This Month" },
            { id: "all", label: isKm ? "ទាំងអស់" : "All Time" },
          ].map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPeriod(p.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                period === p.id
                  ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-sm"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <label className="text-[11px] font-bold text-slate-400">
            {isKm ? "ជ្រើសខែ៖" : "Pick Month:"}
          </label>
          <input
            type="month"
            value={selectedMonth}
            onChange={(e) => {
              const v = e.target.value;
              setSelectedMonth(v);
              setPeriod(v ? "custom_month" : "month");
            }}
            className={`px-2.5 py-1.5 rounded-xl border text-base sm:text-xs font-bold outline-none ${
              period === "custom_month"
                ? "border-slate-900 dark:border-white bg-slate-900/5 dark:bg-white/10 text-slate-900 dark:text-white"
                : "border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300"
            }`}
          />
        </div>
      </div>

      {/* 4 Main KPI Cards (Period Sales/Profit + Live Receivables/Deliveries/Stock) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>{isKm ? "ការលក់ក្នុងចន្លោះពេល" : "Period Sales Billed"}</span>
            <FiDollarSign className="text-slate-400" />
          </div>
          <div className="text-2xl font-black text-slate-900 dark:text-white mt-2 tabular-nums">
            {fmt(analytics.salesUsd)}
          </div>
          <div
            className={`text-xs font-bold mt-1 tabular-nums ${
              analytics.netProfitUsd < 0
                ? "text-rose-600 dark:text-rose-400"
                : "text-emerald-600 dark:text-emerald-400"
            }`}
          >
            {isKm ? "ចំណេញសុទ្ធ" : "Net Profit"}: {fmtSignedUsd(analytics.netProfitUsd)}
            {analytics.expensesUsd > 0 && (
              <span className="text-slate-400 font-semibold ml-1">
                ({isKm ? "ចំណាយ" : "Exp"} -{fmt(analytics.expensesUsd)})
              </span>
            )}
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>{isKm ? "បំណុលមេជាងមិនទាន់សង" : "Contractor Receivables"}</span>
            <FiAlertTriangle className="text-slate-400" />
          </div>
          <div className="text-2xl font-black text-rose-600 dark:text-rose-400 mt-2 tabular-nums">
            {fmt(stats.totalReceivablesUsd)}
          </div>
          <div className="text-xs text-slate-400 font-semibold mt-1">
            {fmtKHR(stats.totalReceivablesUsd)}
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>{isKm ? "វិក្កយបត្រត្រូវដឹកជញ្ជូន" : "Pending Deliveries"}</span>
            <FiTruck className="text-slate-400" />
          </div>
          <div className="text-2xl font-black text-slate-900 dark:text-white mt-2 tabular-nums">
            {stats.pendingDeliveriesCount} {isKm ? "វិក្កយបត្រ" : "orders"}
          </div>
          <div className="text-xs text-slate-400 font-semibold mt-1">
            {isKm ? "តម្លៃសរុបត្រូវដឹក" : "Pending value"}: {fmt(stats.heldStockValueUsd)}
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>{isKm ? "តម្លៃស្តុកក្នុងដេប៉ូ (Cost)" : "Yard Stock Value (Cost)"}</span>
            <FiPackage className="text-slate-400" />
          </div>
          <div className="text-2xl font-black text-slate-900 dark:text-white mt-2 tabular-nums">
            {fmt(stats.inventoryCostValueUsd)}
          </div>
          <div className="text-xs text-slate-400 font-semibold mt-1">
            {materials.length} {isKm ? "មុខសម្ភារៈ" : "materials"}
            {stats.totalSupplierPayableUsd > 0 && (
              <span className="text-rose-500 font-bold ml-1.5">
                • {isKm ? "ជំពាក់រោងចក្រ" : "Payable"}: {fmt(stats.totalSupplierPayableUsd)}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Executive Profit & Loss (P&L) Statement + Lazy Daily Trend Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Structured P&L Card */}
        <div className="lg:col-span-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 shadow-sm flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <FiTrendingUp className="text-slate-600 dark:text-slate-300" />
                {isKm ? "តារាងចំណេញ-ខាត (P&L)" : "Profit & Loss Statement"}
              </h3>
              <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[10.5px] font-bold text-slate-600 dark:text-slate-300">
                {periodLabel}
              </span>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                <span className="font-semibold text-slate-600 dark:text-slate-300">
                  {isKm ? `ការលក់សរុប (${analytics.invoicesCount} វិក្កយបត្រ)` : `Sales Revenue (${analytics.invoicesCount} inv.)`}
                </span>
                <span className="font-extrabold text-slate-900 dark:text-white tabular-nums">
                  {fmt(analytics.salesUsd)}
                </span>
              </div>
              <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500">
                  {isKm ? "ដក៖ ថ្លៃដើមទំនិញលក់ (COGS)" : "Less: Cost of Goods Sold"}
                </span>
                <span className="font-bold text-slate-700 dark:text-slate-300 tabular-nums">
                  -{fmt(analytics.costUsd)}
                </span>
              </div>
              <div className="flex items-center justify-between py-1.5 px-2.5 rounded-xl bg-slate-50 dark:bg-slate-950">
                <span className="font-extrabold text-slate-800 dark:text-slate-200">
                  {isKm ? "ចំណេញដុល (Gross Profit)" : "Gross Profit"}{" "}
                  <span className="ml-1 px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-[10px]">
                    {analytics.grossMarginPct}%
                  </span>
                </span>
                <span
                  className={`font-black tabular-nums ${
                    analytics.grossProfitUsd < 0
                      ? "text-rose-600 dark:text-rose-400"
                      : "text-emerald-600 dark:text-emerald-400"
                  }`}
                >
                  {fmtSignedUsd(analytics.grossProfitUsd)}
                </span>
              </div>
              <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500">
                  {isKm ? "ដក៖ ចំណាយប្រតិបត្តិការដេប៉ូ" : "Less: Operating Expenses"}
                </span>
                <span className="font-bold text-rose-600 dark:text-rose-400 tabular-nums">
                  -{fmt(analytics.expensesUsd)}
                </span>
              </div>
              <div className="flex items-center justify-between pt-2">
                <div>
                  <div className="text-sm font-black text-slate-900 dark:text-white">
                    {isKm ? "ចំណេញសុទ្ធ (NET PROFIT)" : "NET PROFIT"}
                  </div>
                  <div className="text-[10.5px] text-slate-400 font-semibold">
                    {analytics.netProfitUsd < 0 ? "-" : ""}
                    {fmtKHR(Math.abs(analytics.netProfitUsd))}
                  </div>
                </div>
                <div
                  className={`text-xl font-black tabular-nums ${
                    analytics.netProfitUsd < 0
                      ? "text-rose-600 dark:text-rose-400"
                      : "text-emerald-600 dark:text-emerald-400"
                  }`}
                >
                  {fmtSignedUsd(analytics.netProfitUsd)}
                </div>
              </div>
            </div>
          </div>

          {/* Cash vs Bank Collection Split Bar */}
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-1.5 text-[11px]">
            <div className="flex items-center justify-between font-bold text-slate-500">
              <span>{isKm ? "សាច់ប្រាក់ទទួលបានក្នុងចន្លោះពេល" : "Period Collections Split"}</span>
              <span className="text-slate-900 dark:text-white font-extrabold tabular-nums">
                {fmt(analytics.collectedUsd)}
              </span>
            </div>
            <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
              <div
                className="bg-slate-900 dark:bg-white h-full transition-all"
                style={{ width: `${analytics.collectedUsd > 0 ? cashPct : 50}%` }}
              />
              <div
                className="bg-emerald-500 h-full flex-1"
              />
            </div>
            <div className="flex items-center justify-between text-[10.5px] font-bold text-slate-500 tabular-nums">
              <span>💵 {isKm ? "សាច់ប្រាក់" : "Cash"}: {fmt(analytics.cashUsd)}</span>
              <span>🏦 ABA / KHQR: {fmt(analytics.bankUsd)}</span>
            </div>
          </div>
        </div>

        {/* Right: Lazy-loaded Daily Trend Chart */}
        <div className="lg:col-span-7 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                {isKm ? "ក្រាហ្វិកការលក់ ចំណេញដុល និងចំណាយប្រចាំថ្ងៃ" : "Daily Sales, Gross Profit & Expenses"}
              </h3>
              <p className="text-[11px] text-slate-500">
                {isKm ? "បង្ហាញ ១៤ ថ្ងៃចុងក្រោយក្នុងចន្លោះពេលដែលបានជ្រើស" : "Showing up to 14 active days in selected period"}
              </p>
            </div>
            <div className="flex items-center gap-3 text-[10.5px] font-bold text-slate-500">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-sm bg-slate-900 dark:bg-slate-200" />
                {isKm ? "លក់" : "Sales"}
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" />
                {isKm ? "ចំណេញដុល" : "Gross"}
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-sm bg-rose-500" />
                {isKm ? "ចំណាយ" : "Exp."}
              </span>
            </div>
          </div>

          <Suspense
            fallback={
              <div className="h-60 flex items-center justify-center text-xs text-slate-400">
                {isKm ? "កំពុងដំណើរការក្រាហ្វិក..." : "Loading chart..."}
              </div>
            }
          >
            <DepotAnalyticsChart dailySeries={analytics.dailySeries} isKm={isKm} />
          </Suspense>
        </div>
      </div>

      {/* Top Selling Materials & Top Contractors Rankings */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Top 6 Materials */}
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 shadow-sm space-y-3">
          <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <FiAward className="text-amber-500" />
            {isKm ? "សម្ភារៈលក់ដាច់ជាងគេ (Top 6)" : "Top Selling Materials (Top 6)"}
          </h3>
          {analytics.topMaterials.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-400">
              {isKm ? "មិនទាន់មានទិន្នន័យលក់ក្នុងចន្លោះពេលនេះទេ" : "No material sales in this period"}
            </div>
          ) : (
            <div className="space-y-2.5">
              {analytics.topMaterials.map((m, idx) => {
                const pct = Math.max(6, Math.round((m.revenueUsd / topMatMax) * 100));
                return (
                  <div key={m.key} className="space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 truncate font-bold text-slate-800 dark:text-slate-100">
                        <span className="text-slate-400 mr-1.5">#{idx + 1}</span>
                        {m.name}
                      </div>
                      <div className="shrink-0 text-right tabular-nums">
                        <span className="font-black text-slate-900 dark:text-white">
                          {fmt(m.revenueUsd)}
                        </span>
                        <span className="text-[10.5px] text-slate-400 ml-1.5">
                          ({round2(m.baseQty)} {m.baseUnit})
                        </span>
                      </div>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-slate-900 dark:bg-white"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Top 6 Contractors / Customers */}
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 shadow-sm space-y-3">
          <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <FiAward className="text-slate-600 dark:text-slate-300" />
            {isKm ? "មេជាង / អតិថិជនទិញច្រើនជាងគេ (Top 6)" : "Top Contractors & Customers (Top 6)"}
          </h3>
          {analytics.topCustomers.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-400">
              {isKm ? "មិនទាន់មានទិន្នន័យអតិថិជនក្នុងចន្លោះពេលនេះទេ" : "No customer orders in this period"}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {analytics.topCustomers.map((c, idx) => (
                <div key={c.key} className="py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 dark:text-white truncate">
                      <span className="text-slate-400 mr-1.5">#{idx + 1}</span>
                      {c.name}
                    </div>
                    <div className="text-[10.5px] text-slate-500">
                      {c.ordersCount} {isKm ? "វិក្កយបត្រ" : "invoices"}
                      {c.phone ? ` • ${c.phone}` : ""}
                    </div>
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    <div className="font-black text-slate-900 dark:text-white">
                      {fmt(c.billedUsd)}
                    </div>
                    {c.unpaidUsd > 0.009 ? (
                      <div className="text-[10.5px] font-bold text-rose-600 dark:text-rose-400">
                        {isKm ? "ជំពាក់" : "Due"}: {fmt(c.unpaidUsd)}
                      </div>
                    ) : (
                      <div className="text-[10.5px] font-bold text-emerald-600 dark:text-emerald-400">
                        {isKm ? "ទូទាត់រួច" : "Settled"}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Daily Operating Expenses Quick Log (Fuel / Labor / Truck Maintenance) */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 shadow-sm space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <FiDollarSign className="text-slate-600 dark:text-slate-300" />
              {isKm
                ? "ចំណាយប្រតិបត្តិការដេប៉ូ (សាំងឡាន / កម្មករ / ជួសជុល)"
                : "Depot Operating Expenses (Fuel, Labor & Truck)"}
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {isKm
                ? "កត់ត្រាថ្លៃសាំងឡាន កម្មករលើកដាក់ និងចំណាយប្រចាំថ្ងៃ ដើម្បីដឹងចំណេញសុទ្ធពិតប្រាកដ"
                : "Log daily truck fuel, loading labor, and repairs to calculate true net profit"}
            </p>
          </div>
          <div className="text-right">
            <div className="text-[10.5px] font-bold text-slate-500">
              {isKm ? "ចំណាយសរុបទាំងអស់" : "Total Operating Expenses"}
            </div>
            <div className="text-lg font-black text-rose-600 dark:text-rose-400 tabular-nums">
              -{fmt(stats.totalExpensesUsd)}
            </div>
          </div>
        </div>

        {/* Inline Quick Expense Form */}
        <form onSubmit={handleAddExpense} className="grid grid-cols-1 sm:grid-cols-12 gap-2 text-xs">
          <select
            value={expCategory}
            onChange={(e) => setExpCategory(e.target.value)}
            className="sm:col-span-3 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-xs font-bold outline-none"
          >
            {DEPOT_EXPENSE_CATEGORIES.map((c) => (
              <option key={c.id} value={c.km}>
                {isKm ? c.km : c.en}
              </option>
            ))}
          </select>
          <input
            type="number"
            step="0.01"
            min="0.01"
            required
            value={expAmount}
            onChange={(e) => setExpAmount(e.target.value)}
            placeholder={isKm ? "ទឹកប្រាក់ ($)" : "Amount ($)"}
            className="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-xs font-extrabold outline-none"
          />
          <input
            type="text"
            value={expDesc}
            onChange={(e) => setExpDesc(e.target.value)}
            placeholder={isKm ? "បរិយាយ (ឧ. ចាក់ម៉ាស៊ូតឡាន 2.5T...)" : "Description (e.g. Diesel for 2.5T truck)"}
            className="sm:col-span-3 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-xs outline-none"
          />
          <input
            type="date"
            value={expDate}
            onChange={(e) => setExpDate(e.target.value)}
            className="sm:col-span-2 px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-xs outline-none"
          />
          <Button
            type="submit"
            small
            disabled={savingExp}
            className="sm:col-span-2 !bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
          >
            <FiPlus size={14} /> {isKm ? "កត់ចំណាយ" : "Log Expense"}
          </Button>
        </form>

        {expenses.length > 0 && (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200/80 dark:border-slate-800 rounded-xl overflow-hidden text-xs">
            {expenses.slice(0, 12).map((exp) => (
              <div
                key={exp.id}
                className="px-3 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[10.5px] font-bold">
                      {exp.category}
                    </span>
                    <span className="text-[10.5px] text-slate-400 font-mono">
                      {exp.expense_date || String(exp.created_at || "").slice(0, 10)}
                    </span>
                  </div>
                  {exp.description && (
                    <div className="text-slate-600 dark:text-slate-300 mt-0.5 truncate">
                      {exp.description}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-black text-rose-600 dark:text-rose-400 tabular-nums">
                    -{fmt(exp.amount_usd)}
                  </span>
                  <button
                    type="button"
                    disabled={deletingExpId === exp.id}
                    onClick={() => handleDeleteExpense(exp)}
                    title={isKm ? "លុបចេញ" : "Delete"}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/15 cursor-pointer"
                  >
                    <FiTrash2 size={13} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Supplier Payables & Wholesale Stock-In History */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <FiTruck className="text-emerald-600 dark:text-emerald-400" />
              {isKm
                ? `បំណុលជំពាក់រោងចក្រ / ប្រវត្តិទទួលស្តុកចូល (${stockReceipts.length})`
                : `Supplier Payables & Wholesale Stock-In (${stockReceipts.length})`}
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {isKm
                ? "តាមដានឡានទំនិញទិញចូលដេប៉ូ ថ្លៃដើមមធ្យម និងប្រាក់នៅជំពាក់អ្នកផ្គត់ផ្គង់"
                : "Track bulk truckload purchases, moving average costs, and supplier credit balances"}
            </p>
          </div>
          <div className="text-right">
            <div className="text-[10.5px] font-bold text-slate-500">
              {isKm ? "ជំពាក់រោងចក្រសរុប" : "Total Supplier Payable"}
            </div>
            <div
              className={`text-lg font-black tabular-nums ${
                stats.totalSupplierPayableUsd > 0
                  ? "text-rose-600 dark:text-rose-400"
                  : "text-emerald-600 dark:text-emerald-400"
              }`}
            >
              {fmt(stats.totalSupplierPayableUsd)}
            </div>
          </div>
        </div>

        {stockReceipts.length === 0 ? (
          <div className="text-xs text-slate-400 py-5 text-center">
            {isKm
              ? "មិនទាន់មានកំណត់ត្រាទទួលស្តុកចូលឡានធំនៅឡើយទេ — ចូលផ្ទាំង «សម្ភារៈ & តម្លៃ» រួចចុច «ទទួលស្តុកចូល (ឡាន)»។"
              : "No wholesale stock-in receipts yet — use Stock In (Truck) in the Materials tab."}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[10.5px] font-bold uppercase text-slate-500">
                  <th className="py-2.5 px-3">{isKm ? "កូដ / កាលបរិច្ឆេទ" : "Code / Date"}</th>
                  <th className="py-2.5 px-3">{isKm ? "សម្ភារៈ & ចំនួនចូល" : "Material & Qty"}</th>
                  <th className="py-2.5 px-3">{isKm ? "រោងចក្រ / អ្នកផ្គត់ផ្គង់" : "Supplier"}</th>
                  <th className="py-2.5 px-3 text-right">{isKm ? "សរុប / បានសង" : "Total / Paid"}</th>
                  <th className="py-2.5 px-3 text-right">{isKm ? "នៅជំពាក់" : "Payable"}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {stockReceipts.slice(0, 20).map((r) => {
                  const total = round2(Number(r.total_cost_usd || 0));
                  const paid = round2(Number(r.paid_usd || 0));
                  const rem = round2(Math.max(0, total - paid));
                  return (
                    <tr key={r.id || r.receipt_code}>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="font-mono font-bold text-slate-800 dark:text-slate-200">
                          {r.receipt_code}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {formatCambodiaDateTime(r.created_at, i18n.language)}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-bold text-slate-900 dark:text-white">
                          {r.material_name}
                        </div>
                        <div className="text-[10.5px] text-emerald-700 dark:text-emerald-400 font-semibold">
                          +{r.qty_received} {r.unit_label} ({r.base_qty_added} base)
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-800 dark:text-slate-200">
                          {r.supplier_name || "-"}
                        </div>
                        {r.due_date && rem > 0.009 && (
                          <div className="text-[10px] font-bold text-rose-500">
                            {isKm ? "កំណត់សង" : "Due"}: {r.due_date}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap tabular-nums">
                        <div className="font-extrabold text-slate-900 dark:text-white">
                          {fmt(total)}
                        </div>
                        <div className="text-[10.5px] text-emerald-600 dark:text-emerald-400">
                          {isKm ? "សង" : "Paid"}: {fmt(paid)}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        {rem > 0.009 ? (
                          <div className="inline-flex items-center gap-2">
                            <span className="font-black text-rose-600 dark:text-rose-400 tabular-nums">
                              {fmt(rem)}
                            </span>
                            <Button
                              small
                              variant="success"
                              disabled={settlingReceiptId === r.id}
                              onClick={() => handleSettleSupplier(r)}
                            >
                              <FiCheckCircle size={12} />{" "}
                              {isKm ? "សងរួច" : "Mark Paid"}
                            </Button>
                          </div>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-[10.5px] font-bold">
                            {isKm ? "សងពេញ" : "Paid"}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Low Stock Watchlist */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 shadow-sm space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <FiAlertTriangle className="text-amber-500" />
            {isKm
              ? `សម្ភារៈស្តុកទាប / អស់ស្តុក (${stats.lowOrOutCount})`
              : `Low / Out-of-Stock Materials (${stats.lowOrOutCount})`}
          </h3>
        </div>

        {stats.lowStockItems.length === 0 ? (
          <div className="text-xs text-emerald-600 dark:text-emerald-400 font-bold py-4 text-center">
            {isKm
              ? "សម្ភារៈគ្រឿងសំណង់ទាំងអស់មានស្តុកគ្រប់គ្រាន់!"
              : "All construction materials have healthy yard stock!"}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
            {stats.lowStockItems.map((m) => (
              <div
                key={m.id}
                className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="font-bold text-slate-900 dark:text-white truncate">
                    {m.name}
                  </div>
                  <div className="text-[10.5px] text-slate-500">
                    {isKm ? "ព្រមាន ≤" : "Alert ≤"} {m.low_stock_threshold} {m.base_unit}
                  </div>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-lg font-extrabold shrink-0 ${
                    Number(m.stock_qty || 0) <= 0
                      ? "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
                      : "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                  }`}
                >
                  {m.stock_qty} {m.base_unit}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
