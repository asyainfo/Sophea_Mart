import { useState, useEffect, useMemo, useCallback } from "react";
import { useTranslation } from "react-i18next";
import {
  FiLayers,
  FiDollarSign,
  FiTrendingUp,
  FiCreditCard,
  FiPackage,
  FiPrinter,
  FiSend,
  FiDownload,
  FiRefreshCw,
  FiCheckCircle,
  FiAlertTriangle,
} from "react-icons/fi";
import Modal from "../ui/Modal";
import Button from "../ui/Button";
import { supabase } from "../../services/supabase";
import { depotApi } from "../../../features/depot/services/depotApi";
import { computeCombinedOwnerSummary } from "../../../features/depot/utils/depot";
import {
  formatOwnerCombinedBriefTelegram,
  printOwnerCombinedBrief,
} from "../../../features/depot/utils/printer/reportsAndCatalog";
import {
  exportCombinedSystemBackup,
  getBackupReminderStatus,
} from "../../utils/backupPrefs";
import { sendTelegramDetailed } from "../../services/telegram";
import { fmt, fmtKHR, getRuntimeExchangeRate } from "../../utils/currency";
import { toCambodiaDateKey } from "../../../features/mart/utils/product";

export default function OwnerCombinedDashboardModal({
  open = false,
  onClose,
  martProducts = [],
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");
  const rate = getRuntimeExchangeRate();
  const todayKey = useMemo(() => toCambodiaDateKey(new Date()), []);

  const [period, setPeriod] = useState("month"); // "today" | "month"
  const [loading, setLoading] = useState(false);
  const [sendingTg, setSendingTg] = useState(false);
  const [martOrders, setMartOrders] = useState([]);
  const [martCredits, setMartCredits] = useState([]);
  const [depotData, setDepotData] = useState({});
  const [backupStatus, setBackupStatus] = useState(() => getBackupReminderStatus());

  const loadCombinedData = useCallback(async (forceRefresh = false) => {
    setLoading(true);
    try {
      const [ordersRes, creditsRes, depotRes] = await Promise.all([
        supabase
          .from("Orders")
          .select("id, created_at, total_usd, status, payment_method")
          .order("created_at", { ascending: false })
          .limit(500),
        supabase
          .from("customer_credits")
          .select("id, customer_name, total_usd, status, due_date")
          .limit(300),
        depotApi.fetchAll(forceRefresh),
      ]);
      setMartOrders(Array.isArray(ordersRes.data) ? ordersRes.data : []);
      setMartCredits(Array.isArray(creditsRes.data) ? creditsRes.data : []);
      setDepotData(depotRes || {});
    } catch {
      // Keep last good snapshot on transient network hiccup
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setBackupStatus(getBackupReminderStatus());
    loadCombinedData(false);
  }, [open, loadCombinedData]);

  useEffect(() => {
    const syncBackup = () => setBackupStatus(getBackupReminderStatus());
    window.addEventListener("sophea-backup-updated", syncBackup);
    return () => window.removeEventListener("sophea-backup-updated", syncBackup);
  }, []);

  const combined = useMemo(
    () =>
      computeCombinedOwnerSummary({
        martOrders,
        martProducts,
        martCredits,
        depotOrders: depotData.orders || [],
        depotPayments: depotData.payments || [],
        depotExpenses: depotData.expenses || [],
        depotMaterials: depotData.materials || [],
        depotStockReceipts: depotData.stockReceipts || [],
        period,
        todayKey,
        toDateKey: toCambodiaDateKey,
      }),
    [martOrders, martProducts, martCredits, depotData, period, todayKey],
  );

  const periodLabel =
    period === "today"
      ? isKm
        ? `ថ្ងៃនេះ (${todayKey})`
        : `Today (${todayKey})`
      : isKm
        ? `ខែនេះ (${todayKey.slice(0, 7)})`
        : `This Month (${todayKey.slice(0, 7)})`;

  const handleSendTelegram = async () => {
    setSendingTg(true);
    try {
      const html = formatOwnerCombinedBriefTelegram(combined, {
        periodLabel,
        depotSettings: depotData.depotSettings || null,
      });
      const res = await sendTelegramDetailed(html, "HTML");
      triggerToast?.(
        res.ok
          ? isKm
            ? "បានផ្ញើរបាយការណ៍សរុបទាំង ២ ហាងទៅ Telegram!"
            : "Combined Mart + Depot brief sent to Telegram!"
          : isKm
            ? `មិនអាចផ្ញើ Telegram៖ ${res.error || "សូមប្រើលើ sopheamart.store"}`
            : `Telegram failed: ${res.error || "Requires live deployment"}`,
        res.ok ? "success" : "error",
      );
    } finally {
      setSendingTg(false);
    }
  };

  const handleExportCombinedBackup = () => {
    const payload = exportCombinedSystemBackup({
      martProducts,
      martOrders,
      martCredits,
      depotData,
      exchangeRate: rate,
    });
    setBackupStatus(getBackupReminderStatus());
    triggerToast?.(
      isKm
        ? `បានទាញយកឯកសារ Backup រួម (Mart ${payload.counts.mart_products} + Depot ${payload.counts.depot_materials} មុខ)!`
        : `Exported combined backup (${payload.counts.mart_products} Mart + ${payload.counts.depot_materials} Depot items)!`,
      "success",
    );
  };

  const c = combined.combined;
  const m = combined.mart;
  const d = combined.depot;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        <span className="flex items-center gap-2">
          <FiLayers className="text-slate-700 dark:text-slate-300" />
          {isKm
            ? "ផ្ទាំងសង្ខេបម្ចាស់អាជីវកម្ម — Sophea Mart + ដេប៉ូ សុខលាង"
            : "Owner Combined Dashboard — Sophea Mart + Sokleang Depot"}
        </span>
      }
      maxWidth="max-w-4xl"
    >
      <div className="space-y-4">
        {/* Top Controls: Period Switcher & Live Refresh */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-xl p-1 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-extrabold">
            {[
              { id: "today", label: isKm ? "ថ្ងៃនេះ" : "Today" },
              { id: "month", label: isKm ? "ខែនេះ" : "This Month" },
            ].map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPeriod(p.id)}
                className={`px-3.5 py-1.5 rounded-lg transition cursor-pointer ${
                  period === p.id
                    ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-sm"
                    : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              small
              variant="secondary"
              disabled={loading}
              onClick={() => loadCombinedData(true)}
            >
              <FiRefreshCw size={13} className={loading ? "animate-spin" : ""} />{" "}
              {isKm ? "ទាញទិន្នន័យថ្មី" : "Refresh"}
            </Button>
            <Button
              small
              variant="secondary"
              onClick={() =>
                printOwnerCombinedBrief(combined, {
                  periodLabel,
                  depotSettings: depotData.depotSettings || null,
                })
              }
            >
              <FiPrinter size={13} /> {isKm ? "ព្រីន A4" : "Print A4"}
            </Button>
            <Button
              small
              loading={sendingTg}
              loadingText={isKm ? "កំពុងផ្ញើ..." : "Sending..."}
              onClick={handleSendTelegram}
              className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:!text-slate-900"
            >
              <FiSend size={13} /> Telegram
            </Button>
          </div>
        </div>

        {/* Hero Combined Cash-In Banner + Revenue Share Bar */}
        <div className="rounded-2xl bg-slate-900 text-white p-5 space-y-4 border border-slate-800">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                {isKm
                  ? `ប្រាក់ប្រមូលបានសរុបទាំង ២ ហាង • ${periodLabel}`
                  : `Combined Cash + Bank Inflow • ${periodLabel}`}
              </div>
              <div className="text-3xl sm:text-4xl font-black text-amber-400 mt-1 tabular-nums">
                {fmt(c.cashInUsd)}
              </div>
              <div className="text-xs font-semibold text-slate-300 mt-0.5 tabular-nums">
                ≈ {fmtKHR(c.cashInUsd, rate)} •{" "}
                {isKm ? "សាច់ប្រាក់" : "Cash"} {fmt(c.cashUsd)} •{" "}
                {isKm ? "ABA / KHQR" : "Bank"} {fmt(c.bankUsd)}
              </div>
            </div>
            <div className="text-right text-xs">
              <div className="text-slate-400 font-bold">
                {isKm ? "ការលក់សរុប (រួមទាំងជំពាក់)" : "Combined Gross Sales"}
              </div>
              <div className="text-xl font-black text-white tabular-nums">
                {fmt(c.salesUsd)}
              </div>
              <div className="text-[11px] text-slate-400">
                Mart {m.ordersCount} + Depot {d.invoicesCount} {isKm ? "វិក្កយបត្រ" : "docs"}
              </div>
            </div>
          </div>

          {/* Revenue Split Progress Bar */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-bold">
              <span className="text-blue-300">
                Sophea Mart ({c.martSharePct}% • {fmt(m.revenueUsd)})
              </span>
              <span className="text-amber-300">
                {isKm ? "ដេប៉ូ សុខលាង" : "Sokleang Depot"} ({c.depotSharePct}% •{" "}
                {fmt(d.collectedUsd)})
              </span>
            </div>
            <div className="w-full h-2.5 rounded-full bg-slate-800 overflow-hidden flex">
              <div
                className="h-full bg-blue-500 transition-all"
                style={{ width: `${Math.min(100, Math.max(0, c.martSharePct))}%` }}
              />
              <div
                className="h-full bg-amber-400 transition-all"
                style={{ width: `${Math.min(100, Math.max(0, c.depotSharePct))}%` }}
              />
            </div>
          </div>
        </div>

        {/* 4 Balance Sheet KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
          <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="text-[10.5px] font-bold text-slate-500 flex items-center gap-1">
              <FiTrendingUp size={12} className="text-emerald-600" />{" "}
              {isKm ? "ចំណេញសុទ្ធដេប៉ូ" : "Depot Net Profit"}
            </div>
            <div
              className={`text-lg font-black mt-1 tabular-nums ${
                d.netProfitUsd < 0
                  ? "text-rose-600 dark:text-rose-400"
                  : "text-emerald-700 dark:text-emerald-400"
              }`}
            >
              {d.netProfitUsd < 0 ? `-${fmt(Math.abs(d.netProfitUsd))}` : fmt(d.netProfitUsd)}
            </div>
            <div className="text-[10.5px] text-slate-400">
              {isKm ? "ចំណាយដេប៉ូ" : "Expenses"}: -{fmt(d.expensesUsd)}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="text-[10.5px] font-bold text-slate-500 flex items-center gap-1">
              <FiCreditCard size={12} className="text-amber-600" />{" "}
              {isKm ? "បំណុលត្រូវទារសរុប" : "Combined Receivables"}
            </div>
            <div className="text-lg font-black text-amber-700 dark:text-amber-300 mt-1 tabular-nums">
              {fmt(c.receivablesUsd)}
            </div>
            <div className="text-[10.5px] text-slate-400">
              Mart {fmt(m.receivablesUsd)} • Depot {fmt(d.receivablesUsd)}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="text-[10.5px] font-bold text-slate-500 flex items-center gap-1">
              <FiDollarSign size={12} className="text-rose-600" />{" "}
              {isKm ? "ជំពាក់រោងចក្រដេប៉ូ" : "Supplier Payables"}
            </div>
            <div className="text-lg font-black text-rose-700 dark:text-rose-400 mt-1 tabular-nums">
              {fmt(c.supplierPayableUsd)}
            </div>
            <div className="text-[10.5px] text-slate-400">
              {isKm ? "វិក្កយបត្រចូលស្តុកមិនទាន់សង" : "Unpaid factory bills"}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="text-[10.5px] font-bold text-slate-500 flex items-center gap-1">
              <FiPackage size={12} className="text-blue-600" />{" "}
              {isKm ? "ទ្រព្យស្តុកសរុប ២ ហាង" : "Combined Stock Assets"}
            </div>
            <div className="text-lg font-black text-slate-900 dark:text-white mt-1 tabular-nums">
              {fmt(c.inventoryUsd)}
            </div>
            <div className="text-[10.5px] text-slate-400">
              Mart {fmt(m.stockValueUsd)} • Depot {fmt(d.stockValueUsd)}
            </div>
          </div>
        </div>

        {/* Side-by-Side Comparison Table */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-white dark:bg-slate-900">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950 text-[11px] font-extrabold uppercase tracking-wider text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <th className="py-2.5 px-4">{isKm ? "សូចនាករហិរញ្ញវត្ថុ" : "Metric"}</th>
                  <th className="py-2.5 px-3 text-right">Sophea Mart</th>
                  <th className="py-2.5 px-3 text-right">
                    {isKm ? "ដេប៉ូ សុខលាង" : "Sokleang Depot"}
                  </th>
                  <th className="py-2.5 px-4 text-right">{isKm ? "សរុបរួម" : "Combined"}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                <tr>
                  <td className="py-2.5 px-4 font-semibold text-slate-700 dark:text-slate-200">
                    {isKm ? "ចំណូលលក់សរុប (Sales)" : "Gross Sales Revenue"}
                  </td>
                  <td className="py-2.5 px-3 text-right">{fmt(m.revenueUsd)}</td>
                  <td className="py-2.5 px-3 text-right">{fmt(d.salesUsd)}</td>
                  <td className="py-2.5 px-4 text-right font-extrabold text-slate-900 dark:text-white">
                    {fmt(c.salesUsd)}
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4 font-semibold text-slate-700 dark:text-slate-200">
                    {isKm ? "ប្រាក់ប្រមូលបានពិត (Cash + Bank)" : "Actual Cash + Bank Collected"}
                  </td>
                  <td className="py-2.5 px-3 text-right">{fmt(m.revenueUsd)}</td>
                  <td className="py-2.5 px-3 text-right">{fmt(d.collectedUsd)}</td>
                  <td className="py-2.5 px-4 text-right font-extrabold text-emerald-700 dark:text-emerald-400">
                    {fmt(c.cashInUsd)}
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4 font-semibold text-slate-700 dark:text-slate-200">
                    {isKm ? "សាច់ប្រាក់ / ABA KHQR" : "Cash / ABA KHQR Split"}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-500">
                    {fmt(m.cashUsd)} / {fmt(m.bankUsd)}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-500">
                    {fmt(d.cashUsd)} / {fmt(d.bankUsd)}
                  </td>
                  <td className="py-2.5 px-4 text-right font-bold">
                    {fmt(c.cashUsd)} / {fmt(c.bankUsd)}
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4 font-semibold text-slate-700 dark:text-slate-200">
                    {isKm ? "បំណុលអតិថិជនមិនទាន់សង" : "Unpaid Customer Receivables"}
                  </td>
                  <td className="py-2.5 px-3 text-right">{fmt(m.receivablesUsd)}</td>
                  <td className="py-2.5 px-3 text-right">{fmt(d.receivablesUsd)}</td>
                  <td className="py-2.5 px-4 text-right font-extrabold text-amber-700 dark:text-amber-300">
                    {fmt(c.receivablesUsd)}
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4 font-semibold text-slate-700 dark:text-slate-200">
                    {isKm ? "តម្លៃស្តុកទំនិញក្នុងឃ្លាំង" : "Inventory Cost Assets"}
                  </td>
                  <td className="py-2.5 px-3 text-right">{fmt(m.stockValueUsd)}</td>
                  <td className="py-2.5 px-3 text-right">{fmt(d.stockValueUsd)}</td>
                  <td className="py-2.5 px-4 text-right font-extrabold text-slate-900 dark:text-white">
                    {fmt(c.inventoryUsd)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* 1-Click Combined JSON Backup Strip (30-Day Reminder Aware) */}
        <div
          className={`rounded-2xl border p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs ${
            backupStatus.isDue
              ? "bg-amber-50/80 dark:bg-amber-500/10 border-amber-200 dark:border-amber-500/30"
              : "bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800"
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {backupStatus.isDue ? (
              <FiAlertTriangle className="text-amber-600 dark:text-amber-400 shrink-0" size={16} />
            ) : (
              <FiCheckCircle className="text-emerald-600 dark:text-emerald-400 shrink-0" size={16} />
            )}
            <div className="min-w-0">
              <div className="font-extrabold text-slate-900 dark:text-white">
                {backupStatus.neverBackedUp
                  ? isKm
                    ? "សូមរក្សាទុកឯកសារ Backup រួម (Mart + Depot JSON)"
                    : "Recommended: Save your first Combined Full Backup (Mart + Depot)"
                  : backupStatus.isDue
                    ? isKm
                      ? `ដល់ពេល Backup ប្រចាំខែហើយ (${backupStatus.daysSinceBackup} ថ្ងៃកន្លងផុត)`
                      : `Monthly Backup Due (${backupStatus.daysSinceBackup} days since last backup)`
                    : isKm
                      ? `បាន Backup ចុងក្រោយ៖ ${backupStatus.lastBackupAt.slice(0, 10)} (${backupStatus.daysSinceBackup} ថ្ងៃមុន)`
                      : `Last Full Backup: ${backupStatus.lastBackupAt.slice(0, 10)} (${backupStatus.daysSinceBackup}d ago)`}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {isKm
                  ? "ទាញយកទិន្នន័យសុវត្ថិភាពទាំង ២ ហាងចូលក្នុងឯកសារ JSON តែមួយ (មិនប្រើទំហំ Supabase ទេ)"
                  : "Downloads 1 offline JSON snapshot covering both Sophea Mart & Sokleang Depot"}
              </div>
            </div>
          </div>
          <Button small variant="secondary" onClick={handleExportCombinedBackup}>
            <FiDownload size={13} />{" "}
            {isKm ? "ទាញយក Backup រួម (JSON)" : "Export Combined JSON"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
