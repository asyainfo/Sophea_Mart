import { useState, useMemo } from "react";
import { useTranslation } from "react-i18next";
import {
  FiTruck,
  FiPlus,
  FiSearch,
  FiPrinter,
  FiSend,
  FiDownload,
  FiDollarSign,
  FiCheckCircle,
  FiAlertTriangle,
  FiTrash2,
  FiBookOpen,
  FiClock,
} from "react-icons/fi";
import Button from "../../../shared/components/ui/Button";
import Modal from "../../../shared/components/ui/Modal";
import ConfirmModal from "../../../shared/components/ui/ConfirmModal";
import {
  allocateSupplierFifoPayment,
  buildSupplierPayablesBook,
  round2,
} from "../utils/depot";
import {
  formatSupplierPayablesTelegram,
  printSupplierPayableStatement,
} from "../utils/printer/reportsAndCatalog";
import { sendTelegramDetailed } from "../../../shared/services/telegram";
import { depotApi } from "../services/depotApi";
import { fmt, fmtKHR, getRuntimeExchangeRate } from "../../../shared/utils/currency";
import { formatCambodiaDateTime, toCambodiaDateKey } from "../../mart/utils/product";
import { sanitizeCsvCell } from "../../../shared/utils/security";

const EMPTY_BILL = {
  supplierName: "",
  materialName: "",
  unitLabel: "ឡាន / វិក្កយបត្រ",
  qtyReceived: "1",
  totalCostUsd: "",
  paidUsd: "0",
  dueDate: "",
  notes: "",
};

/**
 * Full Supplier Payables Book (បញ្ជីជំពាក់ក្រុមហ៊ុនផ្គត់ផ្គង់ — SCG / Chip Mong / រោងចក្រ)
 * Groups wholesale stock-in receipts & direct factory bills by supplier, highlights overdue due dates,
 * supports dual-currency USD+KHR FIFO partial/full settlement, A4 statement print & Telegram summary.
 */
export default function DepotSupplierPayablesSection({
  stockReceipts = [],
  depotSettings = null,
  isAdmin = false,
  actorEmail = "",
  onReload,
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");
  const todayKey = useMemo(() => toCambodiaDateKey(new Date()), []);
  const exchangeRate = getRuntimeExchangeRate();

  const [filterMode, setFilterMode] = useState("unpaid"); // "unpaid" | "overdue" | "all"
  const [search, setSearch] = useState("");
  const [sendingTg, setSendingTg] = useState(false);

  // Add Direct Factory Bill Modal
  const [addOpen, setAddOpen] = useState(false);
  const [billForm, setBillForm] = useState(EMPTY_BILL);
  const [savingBill, setSavingBill] = useState(false);

  // Active Supplier Ledger & FIFO Payment Modal
  const [activeSupKey, setActiveSupKey] = useState(null);
  const [supTab, setSupTab] = useState("bills"); // "bills" | "pay"
  const [payUsd, setPayUsd] = useState("");
  const [payKhr, setPayKhr] = useState("");
  const [payNote, setPayNote] = useState("");
  const [payBusy, setPayBusy] = useState(false);

  // Delete Bill Confirm
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const payablesBook = useMemo(
    () => buildSupplierPayablesBook(stockReceipts, todayKey),
    [stockReceipts, todayKey],
  );

  const filteredSuppliers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return payablesBook.suppliers.filter((s) => {
      if (filterMode === "unpaid" && s.balancePayableUsd <= 0.009) return false;
      if (filterMode === "overdue" && !s.isOverdue) return false;
      if (!q) return true;
      return `${s.supplierName} ${(s.receipts || []).map((r) => r.material_name).join(" ")}`
        .toLowerCase()
        .includes(q);
    });
  }, [payablesBook.suppliers, filterMode, search]);

  const activeSupplier = useMemo(() => {
    if (!activeSupKey) return null;
    return payablesBook.suppliers.find((s) => s.supplierKey === activeSupKey) || null;
  }, [activeSupKey, payablesBook.suppliers]);

  const combinedPayUsd = useMemo(() => {
    const u = Math.max(0, Number(payUsd || 0));
    const k = Math.max(0, Number(payKhr || 0));
    return round2(u + k / Math.max(1000, exchangeRate));
  }, [payUsd, payKhr, exchangeRate]);

  const fifoPreview = useMemo(() => {
    if (!activeSupplier || combinedPayUsd <= 0) return null;
    return allocateSupplierFifoPayment(activeSupplier.unpaidReceipts, combinedPayUsd);
  }, [activeSupplier, combinedPayUsd]);

  const openSupplierModal = (sup, initialTab = "bills") => {
    setActiveSupKey(sup.supplierKey);
    setSupTab(initialTab);
    setPayUsd(sup.balancePayableUsd > 0 ? String(sup.balancePayableUsd) : "");
    setPayKhr("");
    setPayNote("");
  };

  const handleSaveManualBill = async (e) => {
    e.preventDefault();
    if (savingBill) return;
    setSavingBill(true);
    try {
      const { error } = await depotApi.recordManualSupplierBill({
        ...billForm,
        actorEmail,
      });
      if (error) {
        triggerToast?.(error.message || "Failed to save supplier bill", "error");
        return;
      }
      setAddOpen(false);
      setBillForm(EMPTY_BILL);
      triggerToast?.(
        isKm
          ? "បានកត់ត្រាវិក្កយបត្រជំពាក់ក្រុមហ៊ុនរួចរាល់!"
          : "Recorded supplier payable bill!",
        "success",
      );
      onReload?.(true);
    } finally {
      setSavingBill(false);
    }
  };

  const handleConfirmPaySupplier = async () => {
    if (!activeSupplier || payBusy || combinedPayUsd <= 0.009) return;
    setPayBusy(true);
    try {
      const res = await depotApi.settleSupplierAccountFifo({
        unpaidReceipts: activeSupplier.unpaidReceipts,
        amountUsd: combinedPayUsd,
        note: payNote.trim(),
        actorEmail,
      });
      if (res.error) {
        triggerToast?.(res.error.message || "Payment failed", "error");
        return;
      }
      setPayUsd("");
      setPayKhr("");
      setPayNote("");
      setSupTab("bills");
      triggerToast?.(
        isKm
          ? `បានសងប្រាក់ ${fmt(res.appliedUsd)} ទៅក្រុមហ៊ុន ${activeSupplier.supplierName}!`
          : `Paid ${fmt(res.appliedUsd)} to ${activeSupplier.supplierName}!`,
        "success",
      );
      onReload?.(true);
    } finally {
      setPayBusy(false);
    }
  };

  const handleSendTelegram = async () => {
    if (sendingTg) return;
    setSendingTg(true);
    try {
      const html = formatSupplierPayablesTelegram(payablesBook, depotSettings);
      const res = await sendTelegramDetailed(html, "HTML");
      triggerToast?.(
        res.ok
          ? isKm
            ? "បានផ្ញើបញ្ជីជំពាក់រោងចក្រទៅ Telegram!"
            : "Sent Supplier Payables summary to Telegram!"
          : `Telegram: ${res.error || "Check config"}`,
        res.ok ? "success" : "error",
      );
    } finally {
      setSendingTg(false);
    }
  };

  const handleExportCsv = () => {
    if (!payablesBook.suppliers.length) return;
    const headers = [
      "Supplier",
      "Receipts Count",
      "Unpaid Count",
      "Next Due Date",
      "Total Purchased USD",
      "Total Paid USD",
      "Balance Payable USD",
      "Status",
    ];
    const rows = payablesBook.suppliers.map((s) =>
      [
        s.supplierName,
        s.receipts.length,
        s.unpaidReceipts.length,
        s.nextDueDate || "",
        s.totalPurchasedUsd.toFixed(2),
        s.totalPaidUsd.toFixed(2),
        s.balancePayableUsd.toFixed(2),
        s.balancePayableUsd <= 0.009 ? "Paid" : s.isOverdue ? "Overdue" : "Unpaid",
      ]
        .map(sanitizeCsvCell)
        .join(","),
    );
    const blob = new Blob([`\uFEFF${headers.map(sanitizeCsvCell).join(",")}\n${rows.join("\n")}`], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sokleang-depot-supplier-payables-${todayKey}.csv`;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      try {
        document.body.removeChild(a);
      } catch {
        // ignore
      }
      URL.revokeObjectURL(url);
    }, 1000);
  };

  const s = payablesBook.summary;

  return (
    <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 shadow-sm space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <FiTruck className="text-slate-700 dark:text-slate-300" />
            {isKm
              ? `បញ្ជីជំពាក់ក្រុមហ៊ុនផ្គត់ផ្គង់ / រោងចក្រ (${s.totalSuppliersCount})`
              : `Supplier Payables Book (${s.totalSuppliersCount} Suppliers)`}
          </h3>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {isKm
              ? "គ្រប់គ្រងបំណុល SCG, Chip Mong, រោងចក្រដែក និងឡានស្តុកចូល • កំណត់ថ្ងៃសង និងបង់សងរំលស់ FIFO"
              : "Track payables owed to cement/steel factories & truckload stock-ins with due dates & FIFO payments"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            small
            variant="secondary"
            loading={sendingTg}
            loadingText={isKm ? "កំពុងផ្ញើ..." : "Sending..."}
            onClick={handleSendTelegram}
          >
            <FiSend size={13} /> Telegram
          </Button>
          <Button
            small
            variant="secondary"
            disabled={!payablesBook.suppliers.length}
            onClick={handleExportCsv}
          >
            <FiDownload size={13} /> CSV
          </Button>
          <Button
            small
            onClick={() => {
              setBillForm(EMPTY_BILL);
              setAddOpen(true);
            }}
            className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
          >
            <FiPlus size={14} /> {isKm ? "កត់វិក្កយបត្រជំពាក់រោងចក្រ" : "Add Supplier Bill"}
          </Button>
        </div>
      </div>

      {/* 3 Mini KPI Tiles */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs tabular-nums">
        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
          <div className="text-[10.5px] font-bold text-slate-500">
            {isKm ? "ជំពាក់ក្រុមហ៊ុនសរុប" : "Total Payable Owed"}
          </div>
          <div
            className={`text-lg font-black mt-0.5 ${
              s.totalPayableUsd > 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400"
            }`}
          >
            {fmt(s.totalPayableUsd)}
          </div>
          <div className="text-[10.5px] text-slate-400">
            {s.unpaidSuppliersCount} {isKm ? "ក្រុមហ៊ុនមិនទាន់សង" : "unpaid suppliers"}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
          <div className="text-[10.5px] font-bold text-slate-500">
            {isKm ? "ហួសថ្ងៃកំណត់សង" : "Overdue Payables"}
          </div>
          <div
            className={`text-lg font-black mt-0.5 ${
              s.overduePayableUsd > 0 ? "text-rose-600 dark:text-rose-400" : "text-slate-900 dark:text-white"
            }`}
          >
            {fmt(s.overduePayableUsd)}
          </div>
          <div className="text-[10.5px] text-slate-400">
            {s.overdueSuppliersCount} {isKm ? "ក្រុមហ៊ុនត្រូវសងបន្ទាន់" : "overdue suppliers"}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
          <div className="text-[10.5px] font-bold text-slate-500">
            {isKm ? "ជិតដល់ថ្ងៃសង (≤ ៧ ថ្ងៃ)" : "Due Within 7 Days"}
          </div>
          <div className="text-lg font-black text-amber-600 dark:text-amber-400 mt-0.5">
            {s.dueSoonCount}
          </div>
          <div className="text-[10.5px] text-slate-400">
            {stockReceipts.length} {isKm ? "ប័ណ្ណស្តុកចូលសរុប" : "total stock receipts"}
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: "unpaid", label: isKm ? "កំពុងជំពាក់" : "Unpaid" },
            { id: "overdue", label: isKm ? "ហួសថ្ងៃកំណត់" : "Overdue" },
            { id: "all", label: isKm ? "ក្រុមហ៊ុនទាំងអស់" : "All Suppliers" },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setFilterMode(t.id)}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition ${
                filterMode === t.id
                  ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="relative flex-1 min-w-48 max-w-xs">
          <FiSearch size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={isKm ? "ស្វែងរក SCG, Chip Mong, សម្ភារៈ..." : "Search supplier or material..."}
            className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-xs outline-none"
          />
        </div>
      </div>

      {/* Supplier Cards */}
      {filteredSuppliers.length === 0 ? (
        <div className="text-xs text-slate-400 py-6 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
          {stockReceipts.length === 0
            ? isKm
              ? "មិនទាន់មានកំណត់ត្រាជំពាក់ក្រុមហ៊ុនទេ — ចុច «កត់វិក្កយបត្រជំពាក់រោងចក្រ» ឬ «ទទួលស្តុកចូល» ក្នុងផ្ទាំងសម្ភារៈ។"
              : "No supplier bills yet — click Add Supplier Bill or use Stock In in Materials tab."
            : isKm
              ? "មិនមានក្រុមហ៊ុនផ្គត់ផ្គង់ត្រូវនឹងការចម្រោះនេះទេ។"
              : "No suppliers match this filter."}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {filteredSuppliers.map((sup) => (
            <div
              key={sup.supplierKey}
              className={`rounded-2xl p-3.5 border bg-slate-50/70 dark:bg-slate-950/60 space-y-2.5 ${
                sup.isOverdue
                  ? "border-rose-300 dark:border-rose-500/40"
                  : sup.isDueSoon
                    ? "border-amber-300 dark:border-amber-500/40"
                    : "border-slate-200 dark:border-slate-800"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h4 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                      {sup.supplierName}
                    </h4>
                    {sup.isOverdue && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-extrabold">
                        <FiAlertTriangle size={10} /> {isKm ? "ហួសថ្ងៃសង" : "Overdue"}
                      </span>
                    )}
                    {!sup.isOverdue && sup.isDueSoon && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300 text-[10px] font-extrabold">
                        {isKm ? "ជិតដល់ថ្ងៃសង" : "Due Soon"}
                      </span>
                    )}
                    {sup.balancePayableUsd <= 0.009 && (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300 text-[10px] font-extrabold">
                        {isKm ? "សងដាច់" : "Paid"}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap gap-x-2.5">
                    <span>
                      {sup.receipts.length} {isKm ? "ប័ណ្ណ" : "bills"}
                      {sup.unpaidReceipts.length > 0 &&
                        ` (${sup.unpaidReceipts.length} ${isKm ? "នៅជំពាក់" : "unpaid"})`}
                    </span>
                    {sup.nextDueDate && sup.balancePayableUsd > 0.009 && (
                      <span className={`inline-flex items-center gap-1 ${sup.isOverdue ? "text-rose-600 font-bold" : ""}`}>
                        <FiClock size={11} /> {isKm ? "ថ្ងៃសង" : "Due"}: {sup.nextDueDate}
                      </span>
                    )}
                  </div>
                </div>

                <div className="text-right shrink-0 tabular-nums">
                  <div
                    className={`text-base font-black ${
                      sup.balancePayableUsd > 0.009
                        ? "text-rose-600 dark:text-rose-400"
                        : "text-emerald-600 dark:text-emerald-400"
                    }`}
                  >
                    {fmt(sup.balancePayableUsd)}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    {isKm ? "ទិញសរុប" : "Total"}: {fmt(sup.totalPurchasedUsd)}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-1.5 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                {sup.balancePayableUsd > 0.009 && (
                  <Button
                    small
                    variant="success"
                    onClick={() => openSupplierModal(sup, "pay")}
                  >
                    <FiDollarSign size={12} /> {isKm ? "សងប្រាក់ (FIFO)" : "Pay Supplier"}
                  </Button>
                )}
                <Button
                  small
                  variant="secondary"
                  onClick={() => openSupplierModal(sup, "bills")}
                >
                  <FiBookOpen size={12} /> {isKm ? "បញ្ជីវិក្កយបត្រ" : "Bills"}
                </Button>
                <Button
                  small
                  variant="secondary"
                  onClick={() => printSupplierPayableStatement(sup, depotSettings)}
                >
                  <FiPrinter size={12} /> A4
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ADD MANUAL SUPPLIER BILL MODAL */}
      <Modal
        open={addOpen}
        onClose={() => !savingBill && setAddOpen(false)}
        size="md"
        title={isKm ? "កត់ត្រាវិក្កយបត្រជំពាក់ក្រុមហ៊ុនផ្គត់ផ្គង់" : "Record Supplier Payable Bill"}
        subtitle={
          isKm
            ? "សម្រាប់វិក្កយបត្ររោងចក្រ ឬបំណុលចាស់ជំពាក់ក្រុមហ៊ុន (SCG / Chip Mong / ដែក / ខ្សាច់)"
            : "Record a direct factory invoice or opening supplier payable without duplicating stock"
        }
      >
        <form onSubmit={handleSaveManualBill} className="space-y-3 text-xs sm:text-sm">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {isKm ? "ឈ្មោះក្រុមហ៊ុន / អ្នកផ្គត់ផ្គង់ *" : "Supplier / Factory Name *"}
              </label>
              <input
                required
                type="text"
                list="depot-existing-suppliers"
                value={billForm.supplierName}
                onChange={(e) => setBillForm({ ...billForm, supplierName: e.target.value })}
                placeholder={isKm ? "ឧ. SCG Cement / Chip Mong..." : "e.g. SCG Cement, Steel Mill..."}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm font-bold"
              />
              <datalist id="depot-existing-suppliers">
                {payablesBook.suppliers.map((sup) => (
                  <option key={sup.supplierKey} value={sup.supplierName} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {isKm ? "ថ្ងៃកំណត់សងប្រាក់ (Due Date)" : "Due Date"}
              </label>
              <input
                type="date"
                value={billForm.dueDate}
                onChange={(e) => setBillForm({ ...billForm, dueDate: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm font-bold"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1">
              {isKm ? "បរិយាយទំនិញ / លេខវិក្កយបត្ររោងចក្រ *" : "Materials / Factory Invoice Description *"}
            </label>
            <input
              required
              type="text"
              value={billForm.materialName}
              onChange={(e) => setBillForm({ ...billForm, materialName: e.target.value })}
              placeholder={isKm ? "ឧ. ស៊ីម៉ង់ត៍ SCG ៤០០ បាវ (ឡានទី ១)" : "e.g. 400 bags SCG Cement (Truck #1)"}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {isKm ? "ទឹកប្រាក់សរុប ($ USD) *" : "Bill Total ($ USD) *"}
              </label>
              <input
                required
                type="number"
                step="any"
                min="0.01"
                value={billForm.totalCostUsd}
                onChange={(e) => setBillForm({ ...billForm, totalCostUsd: e.target.value })}
                placeholder="2000.00"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm font-black"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {isKm ? "បានកក់ / សងមុន ($ USD)" : "Already Paid ($ USD)"}
              </label>
              <input
                type="number"
                step="any"
                min="0"
                value={billForm.paidUsd}
                onChange={(e) => setBillForm({ ...billForm, paidUsd: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm font-bold text-emerald-600"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1">
              {isKm ? "កំណត់ចំណាំ (ជម្រើស)" : "Notes (Optional)"}
            </label>
            <input
              type="text"
              value={billForm.notes}
              onChange={(e) => setBillForm({ ...billForm, notes: e.target.value })}
              placeholder={isKm ? "ឧ. វេរតាម ABA ក្រុមហ៊ុន..." : "Optional reference..."}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-xs"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" disabled={savingBill} onClick={() => setAddOpen(false)}>
              {isKm ? "បោះបង់" : "Cancel"}
            </Button>
            <Button
              type="submit"
              loading={savingBill}
              className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
            >
              <FiPlus size={14} /> {isKm ? "រក្សាទុកវិក្កយបត្រ" : "Save Supplier Bill"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* SUPPLIER LEDGER & FIFO PAYMENT MODAL */}
      <Modal
        open={Boolean(activeSupplier)}
        onClose={() => !payBusy && setActiveSupKey(null)}
        size="lg"
        title={activeSupplier?.supplierName || ""}
        subtitle={
          activeSupplier
            ? `${activeSupplier.receipts.length} ${isKm ? "ប័ណ្ណស្តុកចូល" : "bills"} • ${isKm ? "ជំពាក់សរុប" : "Payable"}: ${fmt(activeSupplier.balancePayableUsd)}`
            : ""
        }
      >
        {activeSupplier && (
          <div className="space-y-4 text-xs sm:text-sm">
            <div className="grid grid-cols-3 gap-2 p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-center tabular-nums">
              <div>
                <div className="text-[10px] font-bold text-slate-400">
                  {isKm ? "ទិញសរុប" : "Total Purchased"}
                </div>
                <div className="text-base font-black text-slate-900 dark:text-white">
                  {fmt(activeSupplier.totalPurchasedUsd)}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold text-slate-400">
                  {isKm ? "បានសងសរុប" : "Total Paid"}
                </div>
                <div className="text-base font-black text-emerald-600 dark:text-emerald-400">
                  {fmt(activeSupplier.totalPaidUsd)}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold text-slate-400">
                  {isKm ? "នៅជំពាក់រោងចក្រ" : "Balance Payable"}
                </div>
                <div className="text-base font-black text-rose-600 dark:text-rose-400">
                  {fmt(activeSupplier.balancePayableUsd)}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 flex-1 max-w-xs">
                <button
                  type="button"
                  onClick={() => setSupTab("bills")}
                  className={`py-1.5 rounded-lg text-xs font-extrabold cursor-pointer ${
                    supTab === "bills"
                      ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                      : "text-slate-600 dark:text-slate-300"
                  }`}
                >
                  {isKm ? "បញ្ជីវិក្កយបត្រ" : "Bills"}
                </button>
                <button
                  type="button"
                  onClick={() => setSupTab("pay")}
                  className={`py-1.5 rounded-lg text-xs font-extrabold cursor-pointer ${
                    supTab === "pay"
                      ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                      : "text-slate-600 dark:text-slate-300"
                  }`}
                >
                  {isKm ? "សងប្រាក់ FIFO" : "Pay (FIFO)"}
                </button>
              </div>
              <Button
                small
                variant="secondary"
                onClick={() => printSupplierPayableStatement(activeSupplier, depotSettings)}
              >
                <FiPrinter size={13} /> {isKm ? "ព្រីនតារាង A4" : "Print A4"}
              </Button>
            </div>

            {supTab === "bills" && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto max-h-80 custom-scroll">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[10.5px] font-bold text-slate-500">
                      <th className="p-2.5">{isKm ? "កូដ / ថ្ងៃ" : "Code / Date"}</th>
                      <th className="p-2.5">{isKm ? "សម្ភារៈ" : "Material"}</th>
                      <th className="p-2.5 text-right">{isKm ? "សរុប / សង" : "Total / Paid"}</th>
                      <th className="p-2.5 text-right">{isKm ? "នៅជំពាក់" : "Payable"}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                    {activeSupplier.receipts.map((r) => (
                      <tr key={r.id || r.receipt_code}>
                        <td className="p-2.5 whitespace-nowrap">
                          <div className="font-mono font-bold text-slate-800 dark:text-slate-200">
                            {r.receipt_code}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {formatCambodiaDateTime(r.created_at, i18n.language)}
                          </div>
                        </td>
                        <td className="p-2.5">
                          <div className="font-bold text-slate-900 dark:text-white">
                            {r.material_name}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            +{r.qty_received} {r.unit_label}
                            {r.due_date && r.remainingUsd > 0.009 && (
                              <span className={r.isOverdue ? "text-rose-600 font-bold ml-1.5" : "ml-1.5"}>
                                • {isKm ? "សង" : "Due"}: {r.due_date}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="p-2.5 text-right whitespace-nowrap">
                          <div className="font-bold">{fmt(r.totalCostUsd)}</div>
                          <div className="text-[10px] text-emerald-600">{fmt(r.paidUsd)}</div>
                        </td>
                        <td className="p-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {r.remainingUsd > 0.009 ? (
                              <span className="font-black text-rose-600 dark:text-rose-400">
                                {fmt(r.remainingUsd)}
                              </span>
                            ) : (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300 text-[10px] font-bold">
                                {isKm ? "រួច" : "Paid"}
                              </span>
                            )}
                            {isAdmin && (
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(r)}
                                className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/15 cursor-pointer"
                                title={isKm ? "លុបវិក្កយបត្រ" : "Delete bill"}
                              >
                                <FiTrash2 size={12} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {supTab === "pay" && (
              <div className="space-y-3">
                {activeSupplier.unpaidReceipts.length === 0 ? (
                  <div className="p-5 rounded-2xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 text-center space-y-1">
                    <FiCheckCircle size={24} className="mx-auto text-emerald-600" />
                    <div className="font-extrabold text-emerald-700 dark:text-emerald-300">
                      {isKm ? "បានសងដាច់ ១០០% ជូនក្រុមហ៊ុននេះរួចរាល់!" : "Supplier fully paid!"}
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-500">
                        {isKm ? "បង់រំលស់កាត់វិក្កយបត្រចាស់មុនគេ (FIFO)" : "Settles oldest factory bills first (FIFO)"}
                      </span>
                      <div className="flex items-center gap-1">
                        {[0.25, 0.5, 1].map((pct) => (
                          <button
                            key={pct}
                            type="button"
                            onClick={() => {
                              setPayUsd(String(round2(activeSupplier.balancePayableUsd * pct)));
                              setPayKhr("");
                            }}
                            className={`px-2 py-1 rounded-lg text-[10.5px] font-bold cursor-pointer ${
                              pct === 1
                                ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                                : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                            }`}
                          >
                            {Math.round(pct * 100)}%
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-500 mb-1">
                          {isKm ? "ទឹកប្រាក់សង ($ USD)" : "Pay Amount ($ USD)"}
                        </label>
                        <input
                          type="number"
                          step="any"
                          min="0"
                          value={payUsd}
                          onChange={(e) => setPayUsd(e.target.value)}
                          placeholder="0.00"
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm font-black"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-500 mb-1">
                          {isKm ? "បូកប្រាក់រៀលបន្ថែម (៛ KHR)" : "Plus KHR (៛ Optional)"}
                        </label>
                        <input
                          type="number"
                          step="100"
                          min="0"
                          value={payKhr}
                          onChange={(e) => setPayKhr(e.target.value)}
                          placeholder="0"
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm font-bold"
                        />
                      </div>
                    </div>

                    {combinedPayUsd > 0 && fifoPreview && (
                      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5 text-xs tabular-nums">
                        <div className="flex justify-between font-extrabold">
                          <span>{isKm ? "សរុបប្រាក់សងលើកនេះ" : "Total Payment"}</span>
                          <span className="text-emerald-600 dark:text-emerald-400">
                            {fmt(fifoPreview.appliedUsd)} ({fmtKHR(fifoPreview.appliedUsd)})
                          </span>
                        </div>
                        {fifoPreview.allocations.map((al) => (
                          <div key={al.receiptId} className="flex justify-between text-[11px] text-slate-500">
                            <span className="font-mono font-bold">{al.receiptCode}</span>
                            <span>
                              -{fmt(al.applyUsd)} ({al.willSettle ? (isKm ? "ដាច់" : "Paid") : `${isKm ? "សល់" : "Left"} ${fmt(al.remainingAfterUsd)}`})
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    <input
                      type="text"
                      value={payNote}
                      onChange={(e) => setPayNote(e.target.value)}
                      placeholder={isKm ? "ចំណាំ (ឧ. វេរ ABA ជូនរោងចក្រ...)" : "Note (e.g. ABA transfer ref...)"}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-xs"
                    />

                    <div className="flex justify-end gap-2">
                      <Button variant="secondary" disabled={payBusy} onClick={() => setActiveSupKey(null)}>
                        {isKm ? "បិទ" : "Close"}
                      </Button>
                      <Button variant="success" loading={payBusy} onClick={handleConfirmPaySupplier}>
                        {isKm ? "បញ្ជាក់ការសងក្រុមហ៊ុន" : "Confirm Supplier Payment"}
                      </Button>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </Modal>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        onClose={() => !deleteBusy && setDeleteTarget(null)}
        variant="danger"
        iconType="danger"
        loading={deleteBusy}
        title={isKm ? "លុបវិក្កយបត្រអ្នកផ្គត់ផ្គង់?" : "Delete Supplier Bill?"}
        message={
          deleteTarget
            ? isKm
              ? `លុបវិក្កយបត្រ ${deleteTarget.receipt_code} (${deleteTarget.supplier_name} • ${fmt(deleteTarget.total_cost_usd)}) ចេញពីបញ្ជីជំពាក់រោងចក្រ?`
              : `Delete ${deleteTarget.receipt_code} (${deleteTarget.supplier_name} • ${fmt(deleteTarget.total_cost_usd)})?`
            : ""
        }
        confirmLabel={isKm ? "លុប" : "Delete"}
        cancelLabel={isKm ? "បោះបង់" : "Cancel"}
        onConfirm={async () => {
          if (!deleteTarget || deleteBusy) return;
          setDeleteBusy(true);
          const { error } = await depotApi.deleteStockReceipt(deleteTarget, actorEmail);
          setDeleteBusy(false);
          if (error) {
            triggerToast?.(error.message || "Delete failed", "error");
            return;
          }
          setDeleteTarget(null);
          triggerToast?.(
            isKm ? "បានលុបវិក្កយបត្ររោងចក្ររួចរាល់!" : "Deleted supplier bill!",
            "success",
          );
          onReload?.(true);
        }}
      />
    </div>
  );
}
