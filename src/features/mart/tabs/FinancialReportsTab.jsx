import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import {
  FiBarChart2,
  FiCreditCard,
  FiDollarSign,
  FiTrendingUp,
  FiPrinter,
  FiDownload,
  FiPlus,
  FiTrash2,
  FiRefreshCw,
  FiLayers,
  FiUsers,
  FiInfo,
  FiShare2,
} from "react-icons/fi";
import { useTranslation } from "react-i18next";
import { analyticsApi } from "../services/analyticsApi";
import { fmt, fmtKHR } from "../../../shared/utils/currency";
import { sanitizeCsvCell } from "../../../shared/utils/security";
import { toCambodiaDateKey } from "../utils/product";
import {
  printMartFinancialReport,
  shareOrDownloadMartFinancialReportImage,
} from "../utils/martFinancialPrinter";
import { getCategoryLabel } from "../data/categories";
import Button from "../../../shared/components/ui/Button";
import Modal from "../../../shared/components/ui/Modal";
import ConfirmModal from "../../../shared/components/ui/ConfirmModal";

const CATEGORY_COLORS = [
  "bg-blue-500",
  "bg-emerald-500",
  "bg-amber-500",
  "bg-cyan-500",
  "bg-violet-500",
  "bg-rose-500",
  "bg-indigo-500",
  "bg-teal-500",
];

const EXPENSE_CATEGORIES = [
  { id: "rent", en: "Store Rent", km: "ថ្លៃជួលហាង" },
  { id: "utilities", en: "Electricity & Water", km: "ភ្លើង និងទឹក" },
  { id: "salary", en: "Staff Wages", km: "ប្រាក់ខែបុគ្គលិក" },
  { id: "restock", en: "Restock & Freight", km: "ដឹកជញ្ជូន & បន្ថែមស្តុក" },
  { id: "maintenance", en: "Repairs & Equipment", km: "ជួសជុល & សម្ភារៈ" },
  { id: "other", en: "Other Expense", km: "ចំណាយផ្សេងៗ" },
];

function resolvePeriodRange(periodKey) {
  const today = toCambodiaDateKey(new Date());
  if (periodKey === "today") return { startDate: today, endDate: today };
  if (periodKey === "last_30d") {
    const d = new Date();
    d.setDate(d.getDate() - 29);
    return { startDate: toCambodiaDateKey(d), endDate: today };
  }
  if (periodKey === "this_month") {
    return { startDate: `${today.slice(0, 7)}-01`, endDate: today };
  }
  if (/^\d{4}-\d{2}$/.test(periodKey)) {
    const [y, m] = periodKey.split("-").map(Number);
    const lastDay = new Date(y, m, 0).getDate();
    return {
      startDate: `${periodKey}-01`,
      endDate: `${periodKey}-${String(lastDay).padStart(2, "0")}`,
    };
  }
  return { startDate: null, endDate: null };
}

export default function FinancialReportsTab({
  products = [],
  onGoToCredits,
  onGoToOrders,
  triggerToast,
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language || "en";
  const isKm = lang.toLowerCase().startsWith("km");

  const [period, setPeriod] = useState("all");
  const [report, setReport] = useState(null);
  const [expenses, setExpenses] = useState([]);
  const [expensesMissingTable, setExpensesMissingTable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const productsRef = useRef(products);
  productsRef.current = products;
  const toastRef = useRef(triggerToast);
  toastRef.current = triggerToast;

  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [savingExpense, setSavingExpense] = useState(false);
  const [confirmDeleteExpense, setConfirmDeleteExpense] = useState(null);
  const [deletingExpense, setDeletingExpense] = useState(false);
  const [sharingPng, setSharingPng] = useState(false);

  const [expForm, setExpForm] = useState({
    title: "",
    category: "utilities",
    amount_usd: "",
    expense_date: toCambodiaDateKey(new Date()),
    notes: "",
  });

  const loadAll = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const range = resolvePeriodRange(period);
      const [finRes, expRes] = await Promise.all([
        analyticsApi.fetchFinancialReport({ ...range, products: productsRef.current }),
        analyticsApi.fetchExpenses(80),
      ]);
      if (finRes.error) throw finRes.error;
      setReport(finRes.data);
      setExpenses(expRes.rows || []);
      setExpensesMissingTable(Boolean(expRes.tableMissing));
    } catch (err) {
      const msg = err?.message || "Error";
      setLoadError(msg);
      toastRef.current?.(
        `Failed to load financial report: ${msg}`,
        "error",
      );
    } finally {
      setLoading(false);
    }
  }, [period]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleSaveExpense = async (e) => {
    e.preventDefault();
    const amount = parseFloat(expForm.amount_usd);
    if (!expForm.title.trim() || !Number.isFinite(amount) || amount <= 0) {
      triggerToast?.(
        isKm
          ? "សូមបញ្ចូលចំណងជើង និងចំនួនប្រាក់ត្រឹមត្រូវ!"
          : "Enter a valid expense title and amount > 0.",
        "error",
      );
      return;
    }

    setSavingExpense(true);
    try {
      const { error } = await analyticsApi.addExpense({
        title: expForm.title.trim(),
        category: expForm.category,
        amount_usd: Math.round(amount * 100) / 100,
        expense_date: expForm.expense_date || toCambodiaDateKey(new Date()),
        notes: expForm.notes.trim() || null,
      });
      if (error) throw error;
      triggerToast?.(
        isKm ? "បានកត់ត្រាការចំណាយដោយជោគជ័យ!" : "Store expense recorded!",
        "success",
      );
      setExpenseModalOpen(false);
      setExpForm({
        title: "",
        category: "utilities",
        amount_usd: "",
        expense_date: toCambodiaDateKey(new Date()),
        notes: "",
      });
      loadAll();
    } catch (err) {
      triggerToast?.(`Failed to save expense: ${err.message}`, "error");
    } finally {
      setSavingExpense(false);
    }
  };

  const handleDeleteExpense = async () => {
    if (!confirmDeleteExpense) return;
    setDeletingExpense(true);
    try {
      const { error } = await analyticsApi.deleteExpense(confirmDeleteExpense.id);
      if (error) throw error;
      triggerToast?.(isKm ? "បានលុបការចំណាយ" : "Expense removed", "info");
      setConfirmDeleteExpense(null);
      loadAll();
    } catch (err) {
      triggerToast?.(`Failed to delete expense: ${err.message}`, "error");
    } finally {
      setDeletingExpense(false);
    }
  };

  const handlePrintFinancialPdf = () => {
    printMartFinancialReport({
      report,
      expenses,
      period,
      lang,
    });
  };

  const handleShareFinancialPng = async () => {
    if (sharingPng || loading) return;
    setSharingPng(true);
    try {
      const res = await shareOrDownloadMartFinancialReportImage({
        report,
        period,
        lang,
      });
      if (res?.downloaded) {
        triggerToast?.(
          isKm ? "បានរក្សាទុករបាយការណ៍ហិរញ្ញវត្ថុ (PNG)!" : "Financial Report PNG saved!",
          "success",
        );
      }
    } catch (err) {
      triggerToast?.(err?.message || "Could not export report PNG", "error");
    } finally {
      setSharingPng(false);
    }
  };

  const handleExportMonthlyCsv = () => {
    const monthly = report?.monthly_series || [];
    if (!monthly.length) return;
    const headers = [
      "Period",
      "Orders",
      "Gross Billed USD",
      "Collected USD",
      "Pending USD",
      "COGS USD",
      "Expenses USD",
      "Net Profit USD",
    ];
    const rows = monthly.map((m) => [
      m.period,
      m.orders,
      Number(m.billed || 0).toFixed(2),
      Number(m.collected || 0).toFixed(2),
      Number(m.pending || 0).toFixed(2),
      Number(m.cogs || 0).toFixed(2),
      Number(m.expenses || 0).toFixed(2),
      Number(m.net_profit || 0).toFixed(2),
    ]);

    const csv =
      "\uFEFF" +
      [headers, ...rows]
        .map((r) => r.map((c) => sanitizeCsvCell(c)).join(","))
        .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `sophea_financial_report_${toCambodiaDateKey(new Date())}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const summary = report?.summary || {};
  const grossBilled = Number(summary.gross_billed || 0);
  const collected = Number(summary.collected || 0);
  const pendingAmount = Number(summary.pending_amount || 0);
  const cogs = Number(summary.cogs || 0);
  const expTotal = Number(summary.expenses || 0);
  const totalOutflow = Math.round((cogs + expTotal) * 100) / 100;
  const netProfit = Number(summary.net_profit || 0);

  const collectedPct =
    grossBilled > 0 ? Math.round((collected / grossBilled) * 100) : 0;
  const marginPct =
    collected > 0 ? Math.round((netProfit / collected) * 100) : 0;

  const categories = report?.category_breakdown || [];
  const totalCatRev = categories.reduce((s, c) => s + Number(c.revenue || 0), 0) || 1;

  const cashRev = Number(summary.cash_revenue || 0);
  const bankRev = Number(summary.bank_revenue || 0);
  const totalPayRev = cashRev + bankRev || 1;

  const monthlySeries = report?.monthly_series || [];
  const monthlyTotals = useMemo(() => {
    return monthlySeries.reduce(
      (acc, m) => ({
        orders: acc.orders + Number(m.orders || 0),
        billed: acc.billed + Number(m.billed || 0),
        collected: acc.collected + Number(m.collected || 0),
        cogs: acc.cogs + Number(m.cogs || 0),
        expenses: acc.expenses + Number(m.expenses || 0),
        net_profit: acc.net_profit + Number(m.net_profit || 0),
      }),
      { orders: 0, billed: 0, collected: 0, cogs: 0, expenses: 0, net_profit: 0 },
    );
  }, [monthlySeries]);

  const aging = report?.aging_receivables || {};
  const totalUnpaid = Number(aging.total_unpaid || 0);
  const agingBuckets = [
    {
      label: isKm ? "មិនទាន់ដល់ថ្ងៃកំណត់" : "Current (not yet due)",
      amount: Number(aging.current_total || 0),
      bar: "bg-amber-400",
    },
    {
      label: isKm ? "ហួសកំណត់ (១–៣០ ថ្ងៃ)" : "Overdue (1–30 days)",
      amount: Number(aging.overdue_1_30_total || 0),
      bar: "bg-orange-500",
    },
    {
      label: isKm ? "ហួសកំណត់ (> ៣០ ថ្ងៃ)" : "Overdue (> 30 days)",
      amount: Number(aging.overdue_over_30_total || 0),
      bar: "bg-rose-600",
    },
  ];

  return (
    <div id="financial-report-print" className="space-y-6">
      {/* Header Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            {t("finance.title", "Financial Reports")}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            {t(
              "finance.subtitle",
              "Live retail accounting calculated from completed orders, COGS, customer credits, and store expenses.",
            )}
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2">
          <select
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
            className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-700 dark:text-slate-200 outline-none"
          >
            <option value="all">{t("finance.period_all", "All periods (All-Time)")}</option>
            <option value="this_month">{t("finance.period_month", "This Month")}</option>
            <option value="last_30d">{t("finance.period_30d", "Last 30 Days")}</option>
            <option value="today">{t("finance.period_today", "Today (Phnom Penh)")}</option>
            {monthlySeries.map((m) => (
              <option key={m.period} value={m.period}>
                {m.period}
              </option>
            ))}
          </select>

          <Button small variant="secondary" disabled={loading} onClick={handlePrintFinancialPdf}>
            <FiPrinter size={13} /> {t("finance.print_pdf", "Print / Save PDF")}
          </Button>
          <Button
            small
            variant="secondary"
            loading={sharingPng}
            disabled={loading}
            onClick={handleShareFinancialPng}
          >
            <FiShare2 size={13} /> PNG
          </Button>
          <Button small variant="secondary" onClick={handleExportMonthlyCsv}>
            <FiDownload size={13} /> {t("finance.monthly_csv", "Monthly Profit CSV")}
          </Button>
          {!expensesMissingTable && (
            <Button small variant="primary" onClick={() => setExpenseModalOpen(true)}>
              <FiPlus size={14} /> {t("finance.add_expense", "Add Expense")}
            </Button>
          )}
          <button
            type="button"
            onClick={loadAll}
            disabled={loading}
            className="h-9 w-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer"
            title="Refresh"
          >
            <FiRefreshCw size={14} className={loading ? "animate-spin" : ""} />
          </button>
        </div>
      </div>

      {loadError && (
        <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 flex items-center justify-between gap-3 text-xs text-rose-700 dark:text-rose-300">
          <span>{loadError}</span>
          <Button small variant="secondary" onClick={loadAll}>
            {isKm ? "សាកល្បងម្តងទៀត" : "Retry"}
          </Button>
        </div>
      )}

      {/* 4 KPI Cards (mirrors Financial Reports card style) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>{t("finance.kpi_billed", "Total Sales (Billed)")}</span>
            <span className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-300">
              <FiBarChart2 size={15} />
            </span>
          </div>
          <div className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white mt-2">
            {fmt(grossBilled)}
          </div>
          <div className="text-xs font-semibold text-slate-400 mt-0.5">
            {fmtKHR(grossBilled)}
          </div>
          <div className="text-xs font-semibold text-rose-600 dark:text-rose-400 mt-2">
            {summary.total_orders || 0} {t("admin.orders_tab.orders_unit", "orders")} •{" "}
            {fmt(pendingAmount)} {t("admin.orders_tab.pending", "pending")}
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>{t("finance.kpi_collected", "Total Collected")}</span>
            <span className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
              <FiCreditCard size={15} />
            </span>
          </div>
          <div className="text-2xl sm:text-3xl font-black text-emerald-600 dark:text-emerald-400 mt-2">
            {fmt(collected)}
          </div>
          <div className="flex items-center gap-2 mt-1 flex-wrap">
            <span className="text-xs font-semibold text-slate-400">
              {fmtKHR(collected)}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold">
              {collectedPct}% {isKm ? "ប្រមូលបាន" : "collected"}
            </span>
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>{t("finance.kpi_costs", "COGS & Store Expenses")}</span>
            <span className="p-2 rounded-xl bg-amber-50 dark:bg-amber-500/15 text-amber-600 dark:text-amber-400">
              <FiLayers size={15} />
            </span>
          </div>
          <div className="text-2xl sm:text-3xl font-black text-amber-600 dark:text-amber-400 mt-2">
            {fmt(totalOutflow)}
          </div>
          <div className="text-xs font-semibold text-slate-400 mt-0.5">
            {fmtKHR(totalOutflow)}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-2">
            COGS {fmt(cogs)} • {t("finance.expenses_short", "Expenses")} {fmt(expTotal)}
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>{t("finance.kpi_net", "Net Profit / Cashflow")}</span>
            <span className="p-2 rounded-xl bg-blue-50 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400">
              <FiTrendingUp size={15} />
            </span>
          </div>
          <div
            className={`text-2xl sm:text-3xl font-black mt-2 ${
              netProfit >= 0
                ? "text-emerald-600 dark:text-emerald-400"
                : "text-rose-600 dark:text-rose-400"
            }`}
          >
            {netProfit < 0 ? `-${fmt(Math.abs(netProfit))}` : fmt(netProfit)}
          </div>
          <div className="flex items-center gap-2 mt-1 flex-wrap">
            <span className="text-xs font-semibold text-slate-400">
              {netProfit < 0 ? `-${fmtKHR(Math.abs(netProfit))}` : fmtKHR(netProfit)}
            </span>
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                netProfit >= 0
                  ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                  : "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
              }`}
            >
              {marginPct}% {isKm ? "ប្រាក់ចំណេញ" : "margin"}
            </span>
          </div>
        </div>
      </div>

      {/* Middle Split: Revenue by Category + Collections by Payment */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {t("finance.rev_composition", "Revenue Composition (Top Categories)")}
            </h3>
            <span className="text-sm font-extrabold text-slate-700 dark:text-slate-200">
              {fmt(collected)}
            </span>
          </div>

          {/* Stacked multi-segment bar */}
          <div className="h-3 rounded-full overflow-hidden bg-slate-100 dark:bg-slate-800 flex">
            {categories.map((cat, idx) => {
              const pct = Math.max(2, Math.round((Number(cat.revenue || 0) / totalCatRev) * 100));
              return (
                <div
                  key={cat.category}
                  className={CATEGORY_COLORS[idx % CATEGORY_COLORS.length]}
                  style={{ width: `${pct}%` }}
                  title={`${getCategoryLabel(cat.category, lang)}: ${fmt(cat.revenue)}`}
                />
              );
            })}
          </div>

          {categories.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">
              {t("admin.charts.no_sales_data", "No sales data yet.")}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {categories.slice(0, 6).map((cat, idx) => {
                const pct = Math.round((Number(cat.revenue || 0) / totalCatRev) * 100);
                return (
                  <div
                    key={cat.category}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-2.5 h-2.5 rounded-full shrink-0 ${CATEGORY_COLORS[idx % CATEGORY_COLORS.length]}`}
                      />
                      <span className="text-xs font-bold text-slate-700 dark:text-slate-200 truncate">
                        {getCategoryLabel(cat.category, lang)}
                      </span>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                        {fmt(cat.revenue)}
                      </div>
                      <div className="text-[10.5px] text-slate-400">
                        {pct}% • {cat.qty} {isKm ? "ឯកតា" : "units"}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <FiDollarSign className="text-emerald-500" />
              {t("finance.collections_method", "Collections by Payment Method")}
            </h3>
            <span className="text-sm font-extrabold text-emerald-600 dark:text-emerald-400">
              {fmt(collected)}
            </span>
          </div>

          <div className="space-y-4 pt-1">
            {[
              {
                label: t("pos.khqr_payment", "ABA KHQR / Bank"),
                count: summary.bank_count || 0,
                amount: bankRev,
                bar: "bg-blue-600",
              },
              {
                label: t("pos.cash_payment", "Cash"),
                count: summary.cash_count || 0,
                amount: cashRev,
                bar: "bg-emerald-500",
              },
            ].map((pm) => {
              const pct = collected > 0 ? Math.round((pm.amount / totalPayRev) * 100) : 0;
              return (
                <div key={pm.label} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-800 dark:text-slate-200">
                      {pm.label} · {pm.count}{" "}
                      {isKm ? "ប្រតិបត្តិការ" : pm.count === 1 ? "payment" : "payments"}
                    </span>
                    <span className="font-extrabold text-slate-900 dark:text-white">
                      {fmt(pm.amount)}{" "}
                      <span className="text-slate-400 font-semibold">({pct}%)</span>
                    </span>
                  </div>
                  <div className="h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${pm.bar} transition-all`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Monthly Profit & Income Table (click a row to filter!) */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {t("finance.monthly_title", "Monthly Profit & Income")}
            </h3>
            <p className="text-xs text-slate-400">
              {t("finance.monthly_hint", "Click any month row to filter cards above")}
            </p>
          </div>
          <Button small variant="secondary" onClick={handleExportMonthlyCsv}>
            <FiDownload size={13} /> {t("finance.monthly_csv", "Monthly Profit CSV")}
          </Button>
        </div>

        <div className="overflow-x-auto custom-scroll">
          <table className="w-full text-left border-collapse text-sm min-w-[720px]">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4">{t("finance.col_period", "Period")}</th>
                <th className="py-3 px-3 text-right">{t("admin.tabs.orders", "Orders")}</th>
                <th className="py-3 px-3 text-right">{t("finance.col_billed", "Billed")}</th>
                <th className="py-3 px-3 text-right">{t("finance.col_collected", "Collected")}</th>
                <th className="py-3 px-3 text-right">{t("finance.col_cogs", "COGS")}</th>
                <th className="py-3 px-3 text-right">{t("finance.col_expenses", "Expenses")}</th>
                <th className="py-3 px-4 text-right">{t("finance.col_net", "Net Profit")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {monthlySeries.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-400 text-xs">
                    {t("admin.charts.no_sales_data", "No monthly history yet.")}
                  </td>
                </tr>
              ) : (
                <>
                  {monthlySeries.map((m) => {
                    const active = period === m.period;
                    const profit = Number(m.net_profit || 0);
                    return (
                      <tr
                        key={m.period}
                        onClick={() => setPeriod(active ? "all" : m.period)}
                        className={`cursor-pointer transition-colors ${
                          active
                            ? "bg-blue-50/80 dark:bg-blue-500/15"
                            : "hover:bg-slate-50 dark:hover:bg-slate-800/40"
                        }`}
                      >
                        <td className="py-3 px-4 font-bold text-slate-900 dark:text-white">
                          {m.period}
                        </td>
                        <td className="py-3 px-3 text-right text-slate-600 dark:text-slate-300">
                          {m.orders}
                        </td>
                        <td className="py-3 px-3 text-right font-semibold text-slate-800 dark:text-slate-200">
                          {fmt(m.billed)}
                        </td>
                        <td className="py-3 px-3 text-right font-bold text-emerald-600 dark:text-emerald-400">
                          {fmt(m.collected)}
                        </td>
                        <td className="py-3 px-3 text-right font-semibold text-amber-600 dark:text-amber-400">
                          {fmt(m.cogs)}
                        </td>
                        <td className="py-3 px-3 text-right font-semibold text-rose-500">
                          {fmt(m.expenses)}
                        </td>
                        <td
                          className={`py-3 px-4 text-right font-extrabold ${
                            profit >= 0
                              ? "text-blue-600 dark:text-blue-400"
                              : "text-rose-600 dark:text-rose-400"
                          }`}
                        >
                          {profit < 0 ? `-${fmt(Math.abs(profit))}` : fmt(profit)}
                        </td>
                      </tr>
                    );
                  })}
                  <tr className="bg-slate-50 dark:bg-slate-950/60 font-extrabold text-slate-900 dark:text-white border-t-2 border-slate-200 dark:border-slate-700">
                    <td className="py-3 px-4">{t("finance.total_row", "Total")}</td>
                    <td className="py-3 px-3 text-right">{monthlyTotals.orders}</td>
                    <td className="py-3 px-3 text-right">{fmt(monthlyTotals.billed)}</td>
                    <td className="py-3 px-3 text-right text-emerald-600 dark:text-emerald-400">
                      {fmt(monthlyTotals.collected)}
                    </td>
                    <td className="py-3 px-3 text-right text-amber-600 dark:text-amber-400">
                      {fmt(monthlyTotals.cogs)}
                    </td>
                    <td className="py-3 px-3 text-right text-rose-500">
                      {fmt(monthlyTotals.expenses)}
                    </td>
                    <td
                      className={`py-3 px-4 text-right ${
                        monthlyTotals.net_profit >= 0
                          ? "text-blue-600 dark:text-blue-400"
                          : "text-rose-600 dark:text-rose-400"
                      }`}
                    >
                      {monthlyTotals.net_profit < 0
                        ? `-${fmt(Math.abs(monthlyTotals.net_profit))}`
                        : fmt(monthlyTotals.net_profit)}
                    </td>
                  </tr>
                </>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Bottom Split: Aging Receivables (Credits) + Store Expenses Ledger */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <FiUsers className="text-rose-500" />
              {t("finance.aging_title", "Aging Receivables (Credits)")}
            </h3>
            <span className="text-sm font-extrabold text-rose-600 dark:text-rose-400">
              {fmt(totalUnpaid)}
            </span>
          </div>

          <div className="space-y-3">
            {agingBuckets.map((b) => {
              const pct = totalUnpaid > 0 ? Math.round((b.amount / totalUnpaid) * 100) : 0;
              return (
                <div key={b.label} className="space-y-1 text-xs">
                  <div className="flex justify-between font-semibold">
                    <span className="text-slate-600 dark:text-slate-300">{b.label}</span>
                    <span className="text-slate-900 dark:text-white font-bold">
                      {fmt(b.amount)}{" "}
                      <span className="text-slate-400 font-normal">({pct}%)</span>
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${b.bar}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="pt-2 flex gap-2">
            {onGoToCredits && (
              <Button small variant="secondary" onClick={onGoToCredits}>
                {t("finance.open_credits", "Open Credits Ledger")}
              </Button>
            )}
            {onGoToOrders && (
              <Button small variant="ghost" onClick={onGoToOrders}>
                {t("finance.open_orders", "View Orders")}
              </Button>
            )}
          </div>
        </div>

        <div className="lg:col-span-7 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-sm space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {t("finance.expenses_ledger", "Store Operating Expenses")}
            </h3>
            {!expensesMissingTable && (
              <Button small variant="secondary" onClick={() => setExpenseModalOpen(true)}>
                <FiPlus size={13} /> {t("finance.add_expense", "Add Expense")}
              </Button>
            )}
          </div>

          {expensesMissingTable ? (
            <div className="p-3.5 rounded-xl bg-blue-50/70 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-500/20 flex items-start gap-2.5 text-xs text-blue-800 dark:text-blue-200">
              <FiInfo size={16} className="shrink-0 mt-0.5 text-blue-600 dark:text-blue-400" />
              <span>
                {isKm
                  ? "សូមដំណើរការ supabase/security_v2.sql (v3.0) ក្នុង Supabase SQL Editor ដើម្បីបើកតារាង store_expenses និងកត់ត្រាចំណាយហាង (ជួលហាង ទឹក ភ្លើង ប្រាក់ខែ)។"
                  : "Run the updated supabase/security_v2.sql in Supabase SQL Editor to enable saving store operating expenses (rent, utilities, wages). Sales & COGS metrics above already run live."}
              </span>
            </div>
          ) : expenses.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              {isKm
                ? "មិនទាន់មានកំណត់ត្រាចំណាយហាងនៅឡើយទេ។ ចុច 'បន្ថែមចំណាយ' ដើម្បីតាមដានប្រាក់ចំណេញសុទ្ធ។"
                : "No store expenses recorded yet. Click 'Add Expense' to track rent, electricity, wages, and delivery costs."}
            </div>
          ) : (
            <div className="max-h-64 overflow-y-auto custom-scroll divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {expenses.map((ex) => {
                const catMeta = EXPENSE_CATEGORIES.find((c) => c.id === ex.category);
                return (
                  <div
                    key={ex.id}
                    className="py-2.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-slate-900 dark:text-white truncate">
                          {ex.title}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[10.5px] font-semibold text-slate-600 dark:text-slate-300">
                          {isKm ? catMeta?.km || ex.category : catMeta?.en || ex.category}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {ex.expense_date}
                        {ex.notes ? ` • ${ex.notes}` : ""}
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      <span className="font-extrabold text-rose-600 dark:text-rose-400">
                        -{fmt(ex.amount_usd)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteExpense(ex)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/15 cursor-pointer"
                        title="Delete expense"
                      >
                        <FiTrash2 size={13} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Add Store Expense Modal */}
      <Modal
        open={expenseModalOpen}
        onClose={() => !savingExpense && setExpenseModalOpen(false)}
        title={t("finance.add_expense", "Add Store Expense")}
        size="sm"
      >
        <form onSubmit={handleSaveExpense} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold uppercase text-slate-500 dark:text-slate-400 mb-1.5">
              {isKm ? "ឈ្មោះចំណាយ *" : "Expense Description *"}
            </label>
            <input
              required
              type="text"
              value={expForm.title}
              onChange={(e) => setExpForm({ ...expForm, title: e.target.value })}
              placeholder={isKm ? "ឧ. ថ្លៃភ្លើងប្រចាំខែ" : "e.g. Monthly Electricity Bill"}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white outline-none focus:border-blue-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold uppercase text-slate-500 dark:text-slate-400 mb-1.5">
                {isKm ? "ប្រភេទ" : "Category"}
              </label>
              <select
                value={expForm.category}
                onChange={(e) => setExpForm({ ...expForm, category: e.target.value })}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white outline-none"
              >
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {isKm ? c.km : c.en}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase text-slate-500 dark:text-slate-400 mb-1.5">
                {isKm ? "ទឹកប្រាក់ ($) *" : "Amount ($) *"}
              </label>
              <input
                required
                type="number"
                step="0.01"
                min="0.01"
                value={expForm.amount_usd}
                onChange={(e) => setExpForm({ ...expForm, amount_usd: e.target.value })}
                placeholder="0.00"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-bold text-slate-900 dark:text-white outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold uppercase text-slate-500 dark:text-slate-400 mb-1.5">
                {isKm ? "កាលបរិច្ឆេទ" : "Date"}
              </label>
              <input
                type="date"
                value={expForm.expense_date}
                onChange={(e) => setExpForm({ ...expForm, expense_date: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase text-slate-500 dark:text-slate-400 mb-1.5">
                {isKm ? "កំណត់ចំណាំ" : "Notes (Optional)"}
              </label>
              <input
                type="text"
                value={expForm.notes}
                onChange={(e) => setExpForm({ ...expForm, notes: e.target.value })}
                placeholder="Receipt #..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white outline-none"
              />
            </div>
          </div>

          <Button type="submit" full loading={savingExpense}>
            {t("finance.save_expense", "Save Expense")}
          </Button>
        </form>
      </Modal>

      <ConfirmModal
        open={Boolean(confirmDeleteExpense)}
        onClose={() => !deletingExpense && setConfirmDeleteExpense(null)}
        onConfirm={handleDeleteExpense}
        loading={deletingExpense}
        title={isKm ? "លុបកំណត់ត្រាចំណាយ" : "Delete Expense"}
        subtitle={confirmDeleteExpense?.title}
        message={
          isKm
            ? "តើអ្នកចង់លុបកំណត់ត្រាចំណាយនេះចេញមែនទេ?"
            : "Permanently delete this expense entry from your financial ledger?"
        }
        confirmLabel={t("admin.confirm_delete.confirm", "Delete")}
        cancelLabel={t("admin.logout_modal.cancel", "Cancel")}
        variant="danger"
        iconType="danger"
      />
    </div>
  );
}
