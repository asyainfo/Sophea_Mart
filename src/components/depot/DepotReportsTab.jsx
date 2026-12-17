import { useState, useMemo } from "react";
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
} from "react-icons/fi";
import Button from "../ui/Button";
import {
  computeDepotExpenseTotals,
  DEPOT_EXPENSE_CATEGORIES,
  getDepotStockHealth,
  round2,
} from "../../utils/depot";
import { formatDepotDailyClosingTelegram } from "../../utils/depotPrinter";
import { sendTelegramDetailed } from "../../services/telegram";
import { depotApi } from "../../services/depotApi";
import { fmt, fmtKHR } from "../../utils/currency";
import { toCambodiaDateKey, formatCambodiaDateTime } from "../../utils/product";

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

  // Quick Operating Expense Form (Fuel / Loading Labor / Truck Maintenance)
  const [expCategory, setExpCategory] = useState(DEPOT_EXPENSE_CATEGORIES[0].km);
  const [expAmount, setExpAmount] = useState("");
  const [expDesc, setExpDesc] = useState("");
  const [expDate, setExpDate] = useState(() => toCambodiaDateKey(new Date()));
  const [savingExp, setSavingExp] = useState(false);
  const [deletingExpId, setDeletingExpId] = useState(null);

  const stats = useMemo(() => {
    const activeInvoices = orders.filter(
      (o) => o.doc_type === "invoice" && o.status !== "voided",
    );

    let totalSalesUsd = 0;
    let totalCollectedUsd = 0;
    let totalCostUsd = 0;
    let totalReceivablesUsd = 0;
    let todaySalesUsd = 0;
    let todayOrdersCount = 0;
    let pendingDeliveriesCount = 0;
    let heldStockValueUsd = 0;

    for (const o of activeInvoices) {
      const tot = round2(Number(o.total_usd || 0));
      const paid = round2(Number(o.paid_usd || 0));
      const bal = round2(Math.max(0, tot - paid));
      totalSalesUsd = round2(totalSalesUsd + tot);
      totalCollectedUsd = round2(totalCollectedUsd + paid);
      totalReceivablesUsd = round2(totalReceivablesUsd + bal);

      const orderCost = (o.items || []).reduce((s, it) => {
        const baseQty =
          Number(it.base_qty_ordered || 0) ||
          Number(it.qty_ordered || 0) * Math.max(1, Number(it.conversion || 1));
        return s + baseQty * Number(it.base_cost_usd || 0);
      }, 0);
      totalCostUsd = round2(totalCostUsd + orderCost);

      if (toCambodiaDateKey(o.created_at) === todayKey) {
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
        const amt = round2(Number(p.amount_usd || 0));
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
    const grossProfitUsd = round2(totalSalesUsd - totalCostUsd);
    const netProfitUsd = round2(grossProfitUsd - expTotals.totalExpensesUsd);

    return {
      totalSalesUsd,
      totalCollectedUsd,
      totalCostUsd,
      grossProfitUsd,
      totalExpensesUsd: expTotals.totalExpensesUsd,
      todayExpensesUsd: expTotals.todayExpensesUsd,
      netProfitUsd,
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
              ? `សង្ខេបការលក់ បំណុលមេជាង វិក្កយបត្រត្រូវដឹក និងតម្លៃស្តុក (${todayKey} ភ្នំពេញ)`
              : `Live sales, contractor receivables, pending deliveries & stock valuation (${todayKey} ICT)`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
            {isKm ? "ផ្ញើរបាយការណ៍ទៅ Telegram" : "Send Closing to Telegram"}
          </Button>
        </div>
      </div>

      {/* Today Banner (Sleek Monochrome Dark Slate Executive Card) */}
      <div className="rounded-2xl bg-slate-900 dark:bg-slate-900 border border-slate-800 text-white p-5 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
            {isKm ? `សកម្មភាពដេប៉ូថ្ងៃនេះ (${todayKey})` : `Today's Depot Activity (${todayKey})`}
          </div>
          <div className="text-3xl font-black text-amber-400 mt-1">{fmt(stats.todaySalesUsd)}</div>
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
            <div className="text-base font-black">{fmt(stats.todayCollectedUsd)}</div>
          </div>
          <div className="px-3.5 py-2.5 rounded-xl bg-white/10 border border-white/10">
            <div className="text-slate-400 text-[10.5px] font-bold">
              {isKm ? "សាច់ប្រាក់ / ធនាគារ" : "Cash / Bank"}
            </div>
            <div className="text-sm font-extrabold">
              {fmt(stats.todayCashUsd)} / {fmt(stats.todayBankUsd)}
            </div>
          </div>
          <div className="px-3.5 py-2.5 rounded-xl bg-white/10 border border-white/10">
            <div className="text-slate-400 text-[10.5px] font-bold">
              {isKm ? "ចំណាយដេប៉ូថ្ងៃនេះ" : "Expenses Today"}
            </div>
            <div className="text-base font-black text-rose-300">
              -{fmt(stats.todayExpensesUsd)}
            </div>
          </div>
        </div>
      </div>

      {/* 4 Main KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>{isKm ? "ការលក់សរុប (Billed)" : "Total Sales Billed"}</span>
            <FiDollarSign className="text-slate-400" />
          </div>
          <div className="text-2xl font-black text-slate-900 dark:text-white mt-2">
            {fmt(stats.totalSalesUsd)}
          </div>
          <div className="text-xs text-emerald-600 dark:text-emerald-400 font-bold mt-1">
            {isKm ? "ចំណេញសុទ្ធ" : "Net Profit"}: {fmt(stats.netProfitUsd)}
            {stats.totalExpensesUsd > 0 && (
              <span className="text-slate-400 font-semibold ml-1">
                ({isKm ? "ចំណាយ" : "Exp"} -{fmt(stats.totalExpensesUsd)})
              </span>
            )}
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>{isKm ? "បំណុលមេជាងមិនទាន់សង" : "Contractor Receivables"}</span>
            <FiAlertTriangle className="text-slate-400" />
          </div>
          <div className="text-2xl font-black text-rose-600 dark:text-rose-400 mt-2">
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
          <div className="text-2xl font-black text-slate-900 dark:text-white mt-2">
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
          <div className="text-2xl font-black text-slate-900 dark:text-white mt-2">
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

      {/* Daily Operating Expenses Quick Log (Fuel / Labor / Truck Maintenance) */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 shadow-sm space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <FiDollarSign className="text-slate-600 dark:text-slate-300" />
              {isKm
                ? `ចំណាយប្រតិបត្តិការដេប៉ូ (សាំងឡាន / កម្មករ / ជួសជុល)`
                : `Depot Operating Expenses (Fuel, Labor & Truck)`}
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
            <div className="text-lg font-black text-rose-600 dark:text-rose-400">
              -{fmt(stats.totalExpensesUsd)}
            </div>
          </div>
        </div>

        {/* Inline Quick Expense Form */}
        <form onSubmit={handleAddExpense} className="grid grid-cols-1 sm:grid-cols-12 gap-2 text-xs">
          <select
            value={expCategory}
            onChange={(e) => setExpCategory(e.target.value)}
            className="sm:col-span-3 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-bold outline-none"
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
            className="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-extrabold outline-none"
          />
          <input
            type="text"
            value={expDesc}
            onChange={(e) => setExpDesc(e.target.value)}
            placeholder={isKm ? "បរិយាយ (ឧ. ចាក់ម៉ាស៊ូតឡាន 2.5T...)" : "Description (e.g. Diesel for 2.5T truck)"}
            className="sm:col-span-3 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 outline-none"
          />
          <input
            type="date"
            value={expDate}
            onChange={(e) => setExpDate(e.target.value)}
            className="sm:col-span-2 px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 outline-none"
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
                  <span className="font-black text-rose-600 dark:text-rose-400">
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
              className={`text-lg font-black ${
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
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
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
                            <span className="font-black text-rose-600 dark:text-rose-400">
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
