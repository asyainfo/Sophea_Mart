import { useState, useMemo, lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import {
  FiUsers,
  FiPlus,
  FiSearch,
  FiEdit2,
  FiTrash2,
  FiPrinter,
  FiDollarSign,
  FiAlertTriangle,
  FiSend,
  FiSmartphone,
  FiImage,
  FiClock,
  FiFileText,
  FiPhone,
  FiCheckCircle,
  FiMapPin,
  FiZap,
  FiShoppingCart,
  FiPhoneCall,
  FiUserPlus,
  FiDatabase,
  FiTruck,
} from "react-icons/fi";
import Button from "../../../shared/components/ui/Button";
import Modal from "../../../shared/components/ui/Modal";
import ConfirmModal from "../../../shared/components/ui/ConfirmModal";
import CambodiaLocationPicker from "../components/CambodiaLocationPicker";
import DepotKhqrModal from "../modals/DepotKhqrModal";

const DepotMonthlyPackModal = lazy(() => import("../modals/DepotMonthlyPackModal"));
import {
  allocateFifoPayment,
  computeContractorAccountSummary,
  embedCustomerPersonalDeliveryFeeTag,
  extractCustomerPersonalDeliveryFee,
  findUnsavedHistoryCustomers,
  isDepotRefundPayment,
  round2,
  stripCustomerPersonalDeliveryFeeTag,
} from "../utils/depot";
import {
  formatContractorBalanceTelegram,
  printContractorStatement,
  shareOrDownloadContractorStatementImage,
} from "../utils/printer/creditBook";
import {
  printDepotOrderDocument,
} from "../utils/printer/invoices";
import { sendTelegramDetailed } from "../../../shared/services/telegram";
import { depotApi } from "../services/depotApi";
import { fmt, fmtKHR } from "../../../shared/utils/currency";
import { formatCambodiaDateTime } from "../../mart/utils/product";

const EMPTY_CUSTOMER = {
  name: "",
  phone: "",
  customer_type: "contractor",
  site_location: "",
  credit_limit_usd: "0",
  personal_delivery_fee_usd: "",
  notes: "",
};

export default function DepotContractorsTab({
  customers = [],
  orders = [],
  payments = [],
  depotSettings = null,
  isAdmin = false,
  actorEmail = "",
  onOpenCreditBook,
  onQuickStartPos,
  onQuickStartBooking,
  onReload,
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");

  const [search, setSearch] = useState("");
  const [onlyDebtors, setOnlyDebtors] = useState(false);
  const [sortBy, setSortBy] = useState("debt_desc"); // "debt_desc" | "billed_desc" | "name_asc"

  const [formOpen, setFormOpen] = useState(false);
  const [editingCust, setEditingCust] = useState(null);
  const [form, setForm] = useState(EMPTY_CUSTOMER);
  const [saving, setSaving] = useState(false);

  const [deletingCust, setDeletingCust] = useState(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  // Unified Contractor Account Ledger & FIFO Settlement Modal
  const [ledgerCustId, setLedgerCustId] = useState(null);
  const [ledgerTab, setLedgerTab] = useState("invoices"); // "invoices" | "payments" | "settle"
  const [settleMode, setSettleMode] = useState("fifo"); // "fifo" | "single"
  const [settleOrderId, setSettleOrderId] = useState("");
  const [settleAmount, setSettleAmount] = useState("");
  const [settleMethod, setSettleMethod] = useState("cash");
  const [settleNote, setSettleNote] = useState("");
  const [settleBusy, setSettleBusy] = useState(false);
  const [khqrOpen, setKhqrOpen] = useState(false);
  const [sendingTgId, setSendingTgId] = useState(null);
  const [sharingPngId, setSharingPngId] = useState(null);
  const [packModalOpen, setPackModalOpen] = useState(false);
  const [syncingHistory, setSyncingHistory] = useState(false);

  const unsavedHistoryCustomers = useMemo(
    () => findUnsavedHistoryCustomers(customers, orders),
    [customers, orders],
  );

  const handleSyncHistoryToDirectory = async () => {
    if (syncingHistory || unsavedHistoryCustomers.length === 0) return;
    setSyncingHistory(true);
    try {
      const res = await depotApi.syncHistoryCustomersToDirectory(unsavedHistoryCustomers);
      if (res.error) {
        triggerToast?.(
          res.error.message ||
            (isKm
              ? "មិនអាចរក្សាទុកអតិថិជនពីប្រវត្តិបានទេ"
              : "Failed to sync history customers"),
          "error",
        );
        return;
      }
      const syncedCount = Number(res.savedCount ?? res.createdCount ?? 0);
      triggerToast?.(
        isKm
          ? `បានរក្សាទុកអតិថិជន ${syncedCount} នាក់ពីប្រវត្តិចូលបញ្ជីអតិថិជនរួចរាល់!`
          : `Saved ${syncedCount} customers from order history into directory!`,
        "success",
      );
      onReload?.(true);
    } finally {
      setSyncingHistory(false);
    }
  };

  const enriched = useMemo(() => {
    return customers.map((c) => ({
      customer: c,
      summary: computeContractorAccountSummary(c, orders),
    }));
  }, [customers, orders]);

  const totals = useMemo(() => {
    let totalDebt = 0;
    let totalBilled = 0;
    let overLimitCount = 0;
    let aging30Count = 0;
    for (const row of enriched) {
      totalDebt = round2(totalDebt + row.summary.balanceDueUsd);
      totalBilled = round2(totalBilled + row.summary.totalBilledUsd);
      if (row.summary.isOverLimit) overLimitCount += 1;
      if (row.summary.oldestUnpaidDays >= 30) aging30Count += 1;
    }
    return { totalDebt, totalBilled, overLimitCount, aging30Count };
  }, [enriched]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = enriched.filter(({ customer, summary }) => {
      if (onlyDebtors && summary.balanceDueUsd <= 0.009) return false;
      if (!q) return true;
      return `${customer.name} ${customer.phone || ""} ${customer.site_location || ""}`
        .toLowerCase()
        .includes(q);
    });
    return [...list].sort((a, b) => {
      if (sortBy === "billed_desc") {
        return b.summary.totalBilledUsd - a.summary.totalBilledUsd;
      }
      if (sortBy === "name_asc") {
        return String(a.customer.name || "").localeCompare(String(b.customer.name || ""));
      }
      // Default: highest unpaid balance first, then highest billed
      if (b.summary.balanceDueUsd !== a.summary.balanceDueUsd) {
        return b.summary.balanceDueUsd - a.summary.balanceDueUsd;
      }
      return b.summary.totalBilledUsd - a.summary.totalBilledUsd;
    });
  }, [enriched, search, onlyDebtors, sortBy]);

  // Live Ledger View data (automatically refreshes after payment!)
  const activeLedger = useMemo(() => {
    if (!ledgerCustId) return null;
    const row = enriched.find((e) => Number(e.customer.id) === Number(ledgerCustId));
    if (!row) return null;
    const custOrders = orders
      .filter(
        (o) =>
          o.doc_type === "invoice" &&
          o.status !== "voided" &&
          Number(o.customer_id) === Number(row.customer.id),
      )
      .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
    const orderIdSet = new Set(custOrders.map((o) => o.id));
    const unpaidOrders = custOrders
      .filter((o) => Number(o.total_usd || 0) - Number(o.paid_usd || 0) > 0.009)
      .sort((a, b) => new Date(a.created_at || 0) - new Date(b.created_at || 0));
    const custPayments = (payments || [])
      .filter(
        (p) =>
          Number(p.customer_id) === Number(row.customer.id) ||
          (p.order_id && orderIdSet.has(p.order_id)),
      )
      .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));

    return {
      customer: row.customer,
      summary: row.summary,
      custOrders,
      unpaidOrders,
      custPayments,
    };
  }, [ledgerCustId, enriched, orders, payments]);

  const fifoPreview = useMemo(() => {
    if (!activeLedger || settleMode !== "fifo") return null;
    return allocateFifoPayment(activeLedger.unpaidOrders, Number(settleAmount || 0));
  }, [activeLedger, settleMode, settleAmount]);

  const openLedgerModal = (customer, initialTab = "invoices") => {
    const custUnpaid = orders
      .filter(
        (o) =>
          o.doc_type === "invoice" &&
          o.status !== "voided" &&
          Number(o.customer_id) === Number(customer.id) &&
          Number(o.total_usd || 0) - Number(o.paid_usd || 0) > 0.009,
      )
      .sort((a, b) => new Date(a.created_at || 0) - new Date(b.created_at || 0));
    const totalDue = round2(
      custUnpaid.reduce(
        (s, o) => s + Math.max(0, Number(o.total_usd || 0) - Number(o.paid_usd || 0)),
        0,
      ),
    );
    setLedgerCustId(customer.id);
    setLedgerTab(initialTab);
    setSettleMode(custUnpaid.length > 1 ? "fifo" : "single");
    setSettleOrderId(custUnpaid[0]?.id || "");
    setSettleAmount(
      custUnpaid.length > 1
        ? String(totalDue)
        : custUnpaid[0]
          ? String(round2(Number(custUnpaid[0].total_usd || 0) - Number(custUnpaid[0].paid_usd || 0)))
          : "",
    );
    setSettleMethod("cash");
    setSettleNote("");
  };

  const handleConfirmSettlePayment = async (overrideNote = "") => {
    if (!activeLedger || settleBusy) return;
    const payAmt = round2(Number(settleAmount || 0));
    if (payAmt <= 0) {
      triggerToast?.(isKm ? "សូមបញ្ចូលចំនួនប្រាក់ត្រឹមត្រូវ!" : "Enter a valid payment amount!", "warning");
      return;
    }

    setSettleBusy(true);
    try {
      if (settleMode === "fifo") {
        const res = await depotApi.recordContractorLumpSumPayment({
          unpaidOrders: activeLedger.unpaidOrders,
          amountUsd: payAmt,
          paymentMethod: settleMethod,
          referenceNote: settleNote || overrideNote || "FIFO Lump-Sum",
          actorEmail,
        });
        if (res.error) {
          triggerToast?.(res.error.message || "Settlement failed", "error");
          return;
        }
        triggerToast?.(
          isKm
            ? `បានកត់ត្រាការបង់ ${fmt(res.appliedUsd)} ចូល ${res.allocations.length} វិក្កយបត្រ (FIFO)!`
            : `Applied ${fmt(res.appliedUsd)} across ${res.allocations.length} invoice(s)!`,
          "success",
        );
      } else {
        const target = activeLedger.unpaidOrders.find((o) => o.id === settleOrderId);
        if (!target) {
          triggerToast?.(isKm ? "សូមជ្រើសវិក្កយបត្រ!" : "Please select an invoice!", "warning");
          return;
        }
        const { error } = await depotApi.recordPayment({
          order: target,
          amountUsd: payAmt,
          paymentMethod: settleMethod,
          referenceNote: settleNote || overrideNote,
          actorEmail,
        });
        if (error) {
          triggerToast?.(error.message || "Payment failed", "error");
          return;
        }
        triggerToast?.(
          isKm ? "បានកត់ត្រាការសងបំណុលរួចរាល់!" : "Payment recorded!",
          "success",
        );
      }
      setSettleNote("");
      setLedgerTab("payments");
      onReload?.(true);
    } finally {
      setSettleBusy(false);
    }
  };

  const openEditor = (cust = null) => {
    setEditingCust(cust);
    if (cust) {
      const savedFee = extractCustomerPersonalDeliveryFee(cust.notes);
      setForm({
        name: cust.name || "",
        phone: cust.phone || "",
        customer_type: cust.customer_type || "contractor",
        site_location: cust.site_location || "",
        credit_limit_usd: String(cust.credit_limit_usd ?? 0),
        personal_delivery_fee_usd: savedFee !== null ? String(savedFee) : "",
        notes: stripCustomerPersonalDeliveryFeeTag(cust.notes || ""),
      });
    } else {
      setForm(EMPTY_CUSTOMER);
    }
    setFormOpen(true);
  };

  const handleSaveCustomer = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) {
      triggerToast?.(isKm ? "សូមបញ្ចូលឈ្មោះមេជាង / អតិថិជន!" : "Name is required!", "error");
      return;
    }
    setSaving(true);
    const { error } = await depotApi.saveCustomer(
      {
        name: form.name.trim(),
        phone: form.phone.trim(),
        customer_type: form.customer_type,
        site_location: form.site_location.trim(),
        credit_limit_usd: Math.max(0, round2(Number(form.credit_limit_usd || 0))),
        notes: embedCustomerPersonalDeliveryFeeTag(
          form.notes.trim(),
          form.personal_delivery_fee_usd,
        ),
      },
      editingCust?.id || null,
    );
    setSaving(false);
    if (error) {
      triggerToast?.(error.message || "Save failed", "error");
      return;
    }
    setFormOpen(false);
    triggerToast?.(
      editingCust
        ? isKm
          ? "បានធ្វើបច្ចុប្បន្នភាពគណនីមេជាង!"
          : "Contractor updated!"
        : isKm
          ? "បានបន្ថែមមេជាង / អតិថិជនថ្មី!"
          : "Contractor added!",
      "success",
    );
    onReload?.(true);
  };

  const handleShareStatementPng = async (customer, summary) => {
    if (sharingPngId) return;
    setSharingPngId(customer.id);
    try {
      const res = await shareOrDownloadContractorStatementImage(
        customer,
        orders,
        summary,
        depotSettings,
      );
      if (res.shared) {
        triggerToast?.(
          isKm ? "បានបើកផ្ទាំងចែករំលែកតារាងបំណុល PNG!" : "Opened share sheet for statement PNG!",
          "success",
        );
      } else if (res.downloaded) {
        triggerToast?.(
          isKm ? `បានទាញយករូបតារាងបំណុល (${customer.name})!` : `Downloaded statement PNG (${customer.name})!`,
          "success",
        );
      }
    } finally {
      setSharingPngId(null);
    }
  };

  const handleSendStatementTg = async (customer, summary) => {
    if (sendingTgId) return;
    setSendingTgId(customer.id);
    try {
      const msg = formatContractorBalanceTelegram(customer, summary, depotSettings);
      const res = await sendTelegramDetailed(msg, "HTML");
      triggerToast?.(
        res.ok
          ? isKm
            ? "បានផ្ញើតារាងសរុបបំណុលទៅ Telegram!"
            : "Statement sent to Telegram!"
          : `Telegram failed: ${res.error || "Check config"}`,
        res.ok ? "success" : "error",
      );
    } finally {
      setSendingTgId(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
            <FiUsers className="text-slate-700 dark:text-slate-300" />
            {isKm ? "អតិថិជន & មេជាង (Customers)" : "Customers & Contractors"}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            {isKm
              ? "រក្សាទុកឈ្មោះ លេខទូរស័ព្ទ និងទីតាំងអតិថិជនទាំងអស់ • ចុច «លក់ (POS)» ឬ «កក់ទំនិញ» ដើម្បីចេញវិក្កយបត្រភ្លាមៗដោយមិនបាច់វាយឈ្មោះឡើងវិញ"
              : "Store repeat customers, contractors & delivery addresses • Launch POS or Phone Booking in 1 tap without retyping details"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button small variant="secondary" onClick={() => setPackModalOpen(true)}>
            <FiFileText size={14} /> {isKm ? "បិទបញ្ជីមេជាងប្រចាំខែ" : "Monthly Pack"}
          </Button>
          {onOpenCreditBook && (
            <Button small variant="secondary" onClick={onOpenCreditBook}>
              <FiDollarSign size={14} /> {isKm ? "បើកបញ្ជីជំពាក់ (១–៥ ឆ្នាំ)" : "Open Credit Book"}
            </Button>
          )}
          <Button
            small
            onClick={() => openEditor(null)}
            className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
          >
            <FiPlus size={15} /> {isKm ? "បន្ថែមអតិថិជន / មេជាង" : "Add Customer / Contractor"}
          </Button>
        </div>
      </div>

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
          <div className="text-xs font-bold text-slate-500">
            {isKm ? "បំណុលមេជាងមិនទាន់សងសរុប" : "Total Unpaid Receivables"}
          </div>
          <div className="text-2xl font-black text-rose-600 dark:text-rose-400 mt-1 tabular-nums">
            {fmt(totals.totalDebt)}
          </div>
          <div className="text-xs font-semibold text-slate-400">{fmtKHR(totals.totalDebt)}</div>
        </div>
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
          <div className="text-xs font-bold text-slate-500">
            {isKm ? "ការលក់តាមគណនីមេជាងសរុប" : "Total Contractor Billed"}
          </div>
          <div className="text-2xl font-black text-slate-900 dark:text-white mt-1 tabular-nums">
            {fmt(totals.totalBilled)}
          </div>
          <div className="text-xs font-semibold text-slate-400">
            {customers.length} {isKm ? "គណនី" : "accounts"}
          </div>
        </div>
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
          <div className="text-xs font-bold text-slate-500">
            {isKm ? "លើសកម្រិត / ជំពាក់ ≥ ៣០ ថ្ងៃ" : "Over Limit / 30+ Days Due"}
          </div>
          <div className="text-2xl font-black text-amber-600 dark:text-amber-400 mt-1 tabular-nums">
            {totals.overLimitCount}
            <span className="text-sm font-bold text-slate-400 ml-2">
              • {totals.aging30Count} {isKm ? "≥30ថ្ងៃ" : "30d+"}
            </span>
          </div>
          <div className="text-xs font-semibold text-slate-400">
            {isKm ? "គណនីត្រូវតាមដាន" : "accounts to follow up"}
          </div>
        </div>
      </div>

      {/* 1-Tap Import Unsaved Customers Found in Past Orders / Bookings / Credit History */}
      {unsavedHistoryCustomers.length > 0 && (
        <div className="rounded-2xl bg-amber-50/90 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1.5 min-w-0">
            <div className="text-xs sm:text-sm font-extrabold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
              <FiDatabase size={15} className="shrink-0" />
              {isKm
                ? `រកឃើញអតិថិជនពីប្រវត្តិលក់/ជំពាក់ចំនួន ${unsavedHistoryCustomers.length} នាក់ ដែលមិនទាន់រក្សាទុកក្នុងបញ្ជី`
                : `Found ${unsavedHistoryCustomers.length} repeat customer(s) in order history not yet saved`}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {unsavedHistoryCustomers.slice(0, 6).map((hc) => (
                <button
                  key={hc.key}
                  type="button"
                  onClick={() => onQuickStartPos?.(hc)}
                  title={
                    isKm
                      ? "ចុចដើម្បីបើក POS លក់ឱ្យអតិថិជននេះភ្លាម"
                      : "Tap to start POS sale for this customer"
                  }
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white/90 dark:bg-slate-900/90 border border-amber-200 dark:border-amber-500/30 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:border-slate-900 dark:hover:border-white transition cursor-pointer"
                >
                  <span>{hc.name}</span>
                  {hc.site_location && (
                    <span className="text-[10px] font-medium text-slate-400 truncate max-w-[120px]">
                      • {hc.site_location}
                    </span>
                  )}
                </button>
              ))}
              {unsavedHistoryCustomers.length > 6 && (
                <span className="text-[11px] font-bold text-amber-700 dark:text-amber-300">
                  +{unsavedHistoryCustomers.length - 6} {isKm ? "នាក់ទៀត" : "more"}
                </span>
              )}
            </div>
          </div>
          <Button
            small
            loading={syncingHistory}
            onClick={handleSyncHistoryToDirectory}
            className="shrink-0 !bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
          >
            <FiUserPlus size={14} />{" "}
            {isKm
              ? `រក្សាទុកទាំង ${unsavedHistoryCustomers.length} នាក់ចូលបញ្ជី`
              : `Save All ${unsavedHistoryCustomers.length} to Directory`}
          </Button>
        </div>
      )}

      {/* Search, Sort & Filter */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-52 max-w-96">
          <FiSearch
            size={15}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              isKm ? "ស្វែងរកឈ្មោះមេជាង ទូរស័ព្ទ ឬការដ្ឋាន..." : "Search name, phone, or site..."
            }
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-sm outline-none focus:border-slate-900 dark:focus:border-slate-400"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-xs font-bold text-slate-700 dark:text-slate-200 outline-none"
          >
            <option value="debt_desc">{isKm ? "តម្រៀប៖ ជំពាក់ច្រើនជាងគេ" : "Sort: Highest Debt"}</option>
            <option value="billed_desc">{isKm ? "តម្រៀប៖ ទិញច្រើនជាងគេ" : "Sort: Highest Billed"}</option>
            <option value="name_asc">{isKm ? "តម្រៀប៖ ឈ្មោះ A–Z" : "Sort: Name A–Z"}</option>
          </select>

          <label className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer">
            <input
              type="checkbox"
              checked={onlyDebtors}
              onChange={(e) => setOnlyDebtors(e.target.checked)}
              className="accent-slate-900 dark:accent-white"
            />
            {isKm ? "បង្ហាញតែអ្នកនៅជំពាក់" : "Unpaid only"}
          </label>
        </div>
      </div>

      {/* Contractors Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {filtered.map(({ customer, summary }) => {
          const limitPct =
            summary.creditLimitUsd > 0
              ? Math.min(100, Math.round((summary.balanceDueUsd / summary.creditLimitUsd) * 100))
              : 0;
          const barColor = summary.isOverLimit
            ? "bg-rose-500"
            : limitPct >= 80
              ? "bg-amber-500"
              : "bg-slate-900 dark:bg-white";
          const cleanTel = String(customer.phone || "").replace(/[^\d+]/g, "");
          const personalFee = extractCustomerPersonalDeliveryFee(customer.notes);

          return (
            <div
              key={customer.id}
              className={`rounded-2xl bg-white dark:bg-slate-900 border p-4 shadow-sm space-y-3 ${
                summary.isOverLimit
                  ? "border-rose-300 dark:border-rose-500/40"
                  : "border-slate-200 dark:border-slate-800"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
                      {customer.name}
                    </h3>
                    <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[10.5px] font-bold">
                      {customer.customer_type === "contractor"
                        ? isKm
                          ? "មេជាង"
                          : "Contractor"
                        : isKm
                          ? "ទូទៅ"
                          : "Retail"}
                    </span>
                    {summary.oldestUnpaidDays > 0 && (
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-extrabold ${
                          summary.oldestUnpaidDays >= 30
                            ? "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
                            : summary.oldestUnpaidDays >= 7
                              ? "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                              : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                        }`}
                      >
                        <FiClock size={10} />
                        {isKm
                          ? `ជំពាក់ ${summary.oldestUnpaidDays} ថ្ងៃ`
                          : `${summary.oldestUnpaidDays}d due`}
                      </span>
                    )}
                    {summary.isOverLimit && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300 text-[10px] font-extrabold">
                        <FiAlertTriangle size={11} />{" "}
                        {isKm ? "លើសកម្រិត" : "Over Limit"}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                    {customer.phone && (
                      <a
                        href={`tel:${cleanTel}`}
                        className="inline-flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-300 hover:underline"
                      >
                        <FiPhone size={11} /> {customer.phone}
                      </a>
                    )}
                    {customer.site_location && (
                      <span className="inline-flex items-center gap-1">
                        <FiMapPin size={11} className="shrink-0" /> {customer.site_location}
                      </span>
                    )}
                    {personalFee !== null && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 font-bold text-[10.5px]">
                        <FiTruck size={10} /> {isKm ? "ថ្លៃដឹក" : "Deliv"}: {fmt(personalFee)}
                      </span>
                    )}
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <div
                    className={`text-base sm:text-lg font-black tabular-nums ${
                      summary.balanceDueUsd > 0
                        ? "text-rose-600 dark:text-rose-400"
                        : "text-emerald-600 dark:text-emerald-400"
                    }`}
                  >
                    {fmt(summary.balanceDueUsd)}
                  </div>
                  <div className="text-[10.5px] text-slate-400 font-semibold">
                    {summary.balanceDueUsd > 0
                      ? isKm
                        ? `នៅជំពាក់ (${summary.unpaidCount})`
                        : `Unpaid (${summary.unpaidCount})`
                      : isKm
                        ? "គ្មានបំណុល"
                        : "Settled"}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs">
                <div>
                  <div className="text-[10px] text-slate-400 font-bold">
                    {isKm ? "សរុបទិញ" : "Billed"}
                  </div>
                  <div className="font-extrabold tabular-nums">{fmt(summary.totalBilledUsd)}</div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400 font-bold">
                    {isKm ? "បានសង" : "Paid"}
                  </div>
                  <div className="font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums">
                    {fmt(summary.totalPaidUsd)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400 font-bold">
                    {isKm ? "កម្រិតជំពាក់" : "Limit"}
                  </div>
                  <div className="font-extrabold tabular-nums">
                    {summary.creditLimitUsd > 0 ? fmt(summary.creditLimitUsd) : "∞"}
                  </div>
                </div>
              </div>

              {/* Credit Limit Utilization Progress Bar */}
              {summary.creditLimitUsd > 0 && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10.5px] font-bold text-slate-500">
                    <span>{isKm ? "ការប្រើប្រាស់កម្រិតជំពាក់" : "Credit Limit Used"}</span>
                    <span
                      className={
                        summary.isOverLimit
                          ? "text-rose-600 dark:text-rose-400"
                          : "text-slate-700 dark:text-slate-300"
                      }
                    >
                      {limitPct}% ({fmt(summary.balanceDueUsd)} / {fmt(summary.creditLimitUsd)})
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${barColor}`}
                      style={{ width: `${limitPct}%` }}
                    />
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-1.5">
                  {onQuickStartPos && (
                    <Button
                      small
                      onClick={() => onQuickStartPos(customer)}
                      className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
                      title={
                        isKm
                          ? "បើក POS លក់ឱ្យអតិថិជននេះភ្លាម (បំពេញឈ្មោះ & ទីតាំងស្វ័យប្រវត្តិ)"
                          : "Start POS sale with this customer pre-filled"
                      }
                    >
                      <FiShoppingCart size={12} /> {isKm ? "លក់ (POS)" : "Quick POS"}
                    </Button>
                  )}
                  {onQuickStartBooking && (
                    <Button
                      small
                      variant="secondary"
                      onClick={() => onQuickStartBooking(customer)}
                      title={
                        isKm
                          ? "បង្កើតការកក់ទំនិញឱ្យអតិថិជននេះភ្លាម"
                          : "Start phone booking for this customer"
                      }
                    >
                      <FiPhoneCall size={12} /> {isKm ? "កក់ទំនិញ" : "Book"}
                    </Button>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-end gap-1.5">
                  {summary.balanceDueUsd > 0.009 && (
                    <Button
                      small
                      variant="success"
                      onClick={() => openLedgerModal(customer, "settle")}
                    >
                      <FiDollarSign size={13} /> {isKm ? "បង់សងបំណុល" : "Pay Debt"}
                    </Button>
                  )}
                  <Button
                    small
                    variant="secondary"
                    onClick={() => openLedgerModal(customer, "invoices")}
                  >
                    <FiFileText size={13} /> {isKm ? "ប្រវត្តិគណនី" : "Ledger"} ({summary.ordersCount})
                  </Button>
                  <Button
                    small
                    variant="secondary"
                    disabled={sharingPngId === customer.id}
                    onClick={() => handleShareStatementPng(customer, summary)}
                    title={isKm ? "ផ្ញើរូបតារាងបំណុល + KHQR" : "Share Statement PNG + KHQR"}
                  >
                    <FiImage size={13} /> {sharingPngId === customer.id ? "..." : "PNG"}
                  </Button>
                  <Button
                    small
                    variant="secondary"
                    onClick={() =>
                      printContractorStatement(customer, orders, summary, depotSettings)
                    }
                    title={isKm ? "បោះពុម្ពតារាងបំណុល A4" : "Print A4 Statement"}
                  >
                    <FiPrinter size={13} />
                  </Button>
                  <Button
                    small
                    variant="secondary"
                    loading={sendingTgId === customer.id}
                    onClick={() => handleSendStatementTg(customer, summary)}
                    title="Telegram"
                  >
                    <FiSend size={13} />
                  </Button>
                  <button
                    type="button"
                    onClick={() => openEditor(customer)}
                    className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-300 cursor-pointer"
                  >
                    <FiEdit2 size={14} />
                  </button>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => setDeletingCust(customer)}
                      className="p-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 dark:bg-rose-500/15 dark:text-rose-400 cursor-pointer"
                    >
                      <FiTrash2 size={14} />
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
        {filtered.length === 0 && (
          <div className="lg:col-span-2 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-10 text-center text-xs sm:text-sm text-slate-400">
            {isKm ? "មិនទាន់មានគណនីមេជាង ឬការដ្ឋានទេ។" : "No contractors or sites found."}
          </div>
        )}
      </div>

      {/* Add / Edit Contractor Modal */}
      <Modal
        open={formOpen}
        onClose={() => !saving && setFormOpen(false)}
        title={
          editingCust
            ? isKm
              ? "កែប្រែគណនីមេជាង / អតិថិជនជំពាក់"
              : "Edit Contractor / Customer"
            : isKm
              ? "បន្ថែមមេជាង / អតិថិជនជំពាក់ថ្មី"
              : "Add Contractor / Customer"
        }
        size="lg"
      >
        <form onSubmit={handleSaveCustomer} className="space-y-3 text-xs sm:text-sm">
          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1">
              {isKm ? "ឈ្មោះមេជាង / ម្ចាស់ផ្ទះ *" : "Contractor / Customer Name *"}
            </label>
            <input
              required
              type="text"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder={isKm ? "ឧ. មេជាង សុខ សាន" : "e.g. Contractor Sok San"}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-semibold"
            />
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {isKm ? "លេខទូរស័ព្ទ" : "Phone"}
              </label>
              <input
                type="text"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="012 / 096..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {isKm ? "ប្រភេទតម្លៃ" : "Price Tier"}
              </label>
              <select
                value={form.customer_type === "retail" ? "retail" : "contractor"}
                onChange={(e) => setForm({ ...form, customer_type: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-bold"
              >
                <option value="contractor">{isKm ? "មេជាង (Contractor)" : "Contractor"}</option>
                <option value="retail">{isKm ? "អតិថិជនទូទៅ (Retail)" : "Retail"}</option>
              </select>
            </div>
          </div>
          <CambodiaLocationPicker
            value={form.site_location}
            onChange={(val) => setForm({ ...form, site_location: val })}
            defaultProvinceId="prey_veng"
            label={
              isKm
                ? "ទីតាំងការដ្ឋាន / អាសយដ្ឋានអតិថិជន (ខេត្ត / ស្រុក / ឃុំ / ភូមិ)"
                : "Customer / Site Location (Province / District / Commune / Village)"
            }
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {isKm ? "កម្រិតជំពាក់អតិបរមា ($ 0=គ្មានកំណត់)" : "Credit Limit ($ 0 = Unlimited)"}
              </label>
              <input
                type="number"
                step="any"
                min="0"
                value={form.credit_limit_usd}
                onChange={(e) => setForm({ ...form, credit_limit_usd: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-bold"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {isKm
                  ? "ថ្លៃដឹកផ្ទាល់ខ្លួន ($ ទុកទំនេរ=តាមតំបន់)"
                  : "Personal Delivery Fee ($ blank = zone)"}
              </label>
              <input
                type="number"
                step="any"
                min="0"
                placeholder={isKm ? "ឧ. 3.00" : "e.g. 3.00"}
                value={form.personal_delivery_fee_usd}
                onChange={(e) =>
                  setForm({ ...form, personal_delivery_fee_usd: e.target.value })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-bold"
              />
            </div>
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1">
              {isKm ? "កំណត់ចំណាំ" : "Notes"}
            </label>
            <input
              type="text"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="secondary"
              type="button"
              onClick={() => setFormOpen(false)}
              disabled={saving}
            >
              {isKm ? "បោះបង់" : "Cancel"}
            </Button>
            <Button
              type="submit"
              loading={saving}
              className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
            >
              {isKm ? "រក្សាទុក" : "Save"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* FULL CONTRACTOR ACCOUNT LEDGER & FIFO SETTLEMENT MODAL */}
      <Modal
        open={Boolean(activeLedger)}
        onClose={() => !settleBusy && setLedgerCustId(null)}
        title={activeLedger?.customer?.name || ""}
        subtitle={
          activeLedger
            ? [
                activeLedger.customer.phone,
                activeLedger.customer.site_location,
              ]
                .filter(Boolean)
                .join(" • ")
            : ""
        }
        size="lg"
      >
        {activeLedger && (
          <div className="space-y-4 text-xs sm:text-sm">
            {/* Account Summary Banner */}
            <div className="grid grid-cols-3 gap-2 p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-center">
              <div>
                <div className="text-[10.5px] font-bold text-slate-400">
                  {isKm ? "ទិញសរុប" : "Total Billed"}
                </div>
                <div className="text-sm sm:text-base font-black text-slate-900 dark:text-white tabular-nums">
                  {fmt(activeLedger.summary.totalBilledUsd)}
                </div>
              </div>
              <div>
                <div className="text-[10.5px] font-bold text-slate-400">
                  {isKm ? "បានសងសរុប" : "Total Paid"}
                </div>
                <div className="text-sm sm:text-base font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {fmt(activeLedger.summary.totalPaidUsd)}
                </div>
              </div>
              <div>
                <div className="text-[10.5px] font-bold text-slate-400">
                  {isKm ? "នៅជំពាក់សរុប" : "Balance Due"}
                </div>
                <div
                  className={`text-sm sm:text-base font-black tabular-nums ${
                    activeLedger.summary.balanceDueUsd > 0
                      ? "text-rose-600 dark:text-rose-400"
                      : "text-emerald-600 dark:text-emerald-400"
                  }`}
                >
                  {fmt(activeLedger.summary.balanceDueUsd)}
                </div>
              </div>
            </div>

            {/* 3 Ledger Tabs */}
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
              {[
                {
                  id: "invoices",
                  label: `${isKm ? "វិក្កយបត្រ" : "Invoices"} (${activeLedger.custOrders.length})`,
                },
                {
                  id: "payments",
                  label: `${isKm ? "ប្រវត្តិបង់" : "Payments"} (${activeLedger.custPayments.length})`,
                },
                {
                  id: "settle",
                  label: isKm ? "សងបំណុល FIFO" : "Pay Debt",
                  Icon: FiDollarSign,
                },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setLedgerTab(t.id)}
                  className={`py-2 px-2 rounded-lg text-[11px] sm:text-xs font-extrabold transition cursor-pointer inline-flex items-center justify-center gap-1 ${
                    ledgerTab === t.id
                      ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-sm"
                      : "text-slate-600 dark:text-slate-300"
                  }`}
                >
                  {t.Icon && <t.Icon size={12} />}
                  <span>{t.label}</span>
                </button>
              ))}
            </div>

            {/* TAB 1: All Invoices */}
            {ledgerTab === "invoices" && (
              <div className="space-y-2 max-h-80 overflow-y-auto custom-scroll pr-1">
                {activeLedger.custOrders.length === 0 ? (
                  <div className="p-6 text-center text-slate-400">
                    {isKm ? "មិនទាន់មានវិក្កយបត្រទេ" : "No invoices yet"}
                  </div>
                ) : (
                  activeLedger.custOrders.map((o) => {
                    const tot = round2(Number(o.total_usd || 0));
                    const pd = round2(Number(o.paid_usd || 0));
                    const bal = round2(Math.max(0, tot - pd));
                    return (
                      <div
                        key={o.id}
                        className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-extrabold text-slate-900 dark:text-white">
                              {o.id}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold ${
                                bal <= 0.009
                                  ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                                  : "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
                              }`}
                            >
                              {bal <= 0.009
                                ? isKm
                                  ? "ទូទាត់រួច"
                                  : "Paid"
                                : isKm
                                  ? `ខ្វះ ${fmt(bal)}`
                                  : `Due ${fmt(bal)}`}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {formatCambodiaDateTime(o.created_at, i18n.language)} •{" "}
                            {(o.items || []).length} {isKm ? "មុខ" : "items"}
                          </div>
                        </div>
                        <div className="flex items-center gap-2.5">
                          <div className="text-right tabular-nums">
                            <div className="font-black text-slate-900 dark:text-white">
                              {fmt(tot)}
                            </div>
                            <div className="text-[10.5px] text-emerald-600 dark:text-emerald-400 font-bold">
                              {isKm ? "បានបង់" : "Paid"}: {fmt(pd)}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              printDepotOrderDocument(o, { paper: "A4", depotSettings })
                            }
                            className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
                            title="Print A4"
                          >
                            <FiPrinter size={13} />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {/* TAB 2: Payment History */}
            {ledgerTab === "payments" && (
              <div className="space-y-2 max-h-80 overflow-y-auto custom-scroll pr-1">
                {activeLedger.custPayments.length === 0 ? (
                  <div className="p-6 text-center text-slate-400">
                    {isKm ? "មិនទាន់មានប្រវត្តិបង់ប្រាក់ទេ" : "No recorded payments yet"}
                  </div>
                ) : (
                  activeLedger.custPayments.map((p) => {
                    const isRefund = isDepotRefundPayment(p);
                    const absAmt = Math.abs(Number(p.amount_usd || 0));
                    return (
                    <div
                      key={p.id || `${p.order_id}-${p.created_at}`}
                      className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                            {p.order_id || "—"}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-[10px] font-bold uppercase text-slate-600 dark:text-slate-300">
                            {p.payment_method === "bank" ? "ABA / KHQR" : isKm ? "សាច់ប្រាក់" : "Cash"}
                          </span>
                          {isRefund && (
                            <span className="px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 text-[10px] font-extrabold">
                              {isKm ? "សងប្រាក់វិញ" : "Refund"}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {formatCambodiaDateTime(p.created_at, i18n.language)}
                          {p.reference_note ? ` • ${p.reference_note}` : ""}
                        </div>
                      </div>
                      <div
                        className={`text-right font-black tabular-nums ${
                          isRefund
                            ? "text-rose-600 dark:text-rose-400"
                            : "text-emerald-600 dark:text-emerald-400"
                        }`}
                      >
                        {isRefund ? `-${fmt(absAmt)}` : `+${fmt(absAmt)}`}
                      </div>
                    </div>
                  );
                  })
                )}
              </div>
            )}

            {/* TAB 3: Pay Debt (FIFO Lump-Sum OR Single Invoice) */}
            {ledgerTab === "settle" && (
              <div className="space-y-3">
                {activeLedger.unpaidOrders.length === 0 ? (
                  <div className="p-6 rounded-2xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 text-center space-y-1">
                    <FiCheckCircle size={26} className="mx-auto text-emerald-600" />
                    <div className="font-extrabold text-emerald-700 dark:text-emerald-300">
                      {isKm ? "គណនីនេះបានទូទាត់រួចរាល់ ១០០%!" : "Account fully settled!"}
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Mode switcher: FIFO Lump-Sum vs Single Invoice */}
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setSettleMode("fifo");
                          setSettleAmount(String(activeLedger.summary.balanceDueUsd));
                        }}
                        className={`py-2 px-3 rounded-xl text-xs font-extrabold border transition cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                          settleMode === "fifo"
                            ? "bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white"
                            : "bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300"
                        }`}
                      >
                        <FiZap size={13} className="shrink-0" />
                        <span>{isKm ? "បង់សរុប FIFO (កាត់វិក្កយបត្រចាស់មុន)" : "Lump-Sum FIFO (Oldest First)"}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSettleMode("single");
                          const first = activeLedger.unpaidOrders[0];
                          if (first) {
                            setSettleOrderId(first.id);
                            setSettleAmount(
                              String(
                                round2(Number(first.total_usd || 0) - Number(first.paid_usd || 0)),
                              ),
                            );
                          }
                        }}
                        className={`py-2 px-3 rounded-xl text-xs font-extrabold border transition cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                          settleMode === "single"
                            ? "bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white"
                            : "bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300"
                        }`}
                      >
                        <FiFileText size={13} className="shrink-0" />
                        <span>{isKm ? "ជ្រើសវិក្កយបត្រ ១" : "Single Invoice"}</span>
                      </button>
                    </div>

                    {settleMode === "single" && (
                      <div>
                        <label className="block text-[11px] font-bold text-slate-500 mb-1">
                          {isKm ? "ជ្រើសវិក្កយបត្រដែលត្រូវសង" : "Select Unpaid Invoice"}
                        </label>
                        <select
                          value={settleOrderId}
                          onChange={(e) => {
                            const id = e.target.value;
                            setSettleOrderId(id);
                            const found = activeLedger.unpaidOrders.find((o) => o.id === id);
                            if (found) {
                              setSettleAmount(
                                String(
                                  round2(
                                    Number(found.total_usd || 0) - Number(found.paid_usd || 0),
                                  ),
                                ),
                              );
                            }
                          }}
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-bold"
                        >
                          {activeLedger.unpaidOrders.map((o) => {
                            const rem = round2(Number(o.total_usd || 0) - Number(o.paid_usd || 0));
                            return (
                              <option key={o.id} value={o.id}>
                                {o.id} — {isKm ? "នៅខ្វះ" : "Due"} {fmt(rem)}
                              </option>
                            );
                          })}
                        </select>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-[11px] font-bold text-slate-500">
                            {isKm ? "ចំនួនប្រាក់បង់ ($ USD)" : "Payment Amount ($ USD)"}
                          </label>
                          {settleMode === "fifo" && (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  setSettleAmount(
                                    String(round2(activeLedger.summary.balanceDueUsd / 2)),
                                  )
                                }
                                className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-bold cursor-pointer"
                              >
                                50%
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setSettleAmount(String(activeLedger.summary.balanceDueUsd))
                                }
                                className="px-1.5 py-0.5 rounded bg-slate-900 text-white dark:bg-white dark:text-slate-900 text-[10px] font-bold cursor-pointer"
                              >
                                100%
                              </button>
                            </div>
                          )}
                        </div>
                        <input
                          type="number"
                          step="any"
                          min="0.01"
                          value={settleAmount}
                          onChange={(e) => setSettleAmount(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm font-extrabold"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-500 mb-1">
                          {isKm ? "វិធីទូទាត់" : "Method"}
                        </label>
                        <select
                          value={settleMethod}
                          onChange={(e) => setSettleMethod(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm font-bold"
                        >
                          <option value="cash">{isKm ? "សាច់ប្រាក់" : "Cash"}</option>
                          <option value="bank">{isKm ? "ABA KHQR / ធនាគារ" : "ABA KHQR / Bank"}</option>
                        </select>
                      </div>
                    </div>

                    {/* Live FIFO Allocation Preview */}
                    {settleMode === "fifo" && fifoPreview && fifoPreview.allocations.length > 0 && (
                      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5">
                        <div className="text-[11px] font-extrabold text-slate-600 dark:text-slate-300">
                          {isKm
                            ? `ប្រព័ន្ធនឹងកាត់បំណុលចូល ${fifoPreview.allocations.length} វិក្កយបត្រ (ចាស់បំផុតមុន)៖`
                            : `Will auto-apply across ${fifoPreview.allocations.length} oldest invoice(s):`}
                        </div>
                        {fifoPreview.allocations.map((al) => (
                          <div
                            key={al.orderId}
                            className="flex items-center justify-between text-[11px] tabular-nums"
                          >
                            <span className="font-mono font-bold text-slate-700 dark:text-slate-300">
                              {al.orderId}
                            </span>
                            <span className="font-bold text-emerald-600 dark:text-emerald-400">
                              +{fmt(al.applyUsd)}{" "}
                              <span className="text-slate-400 font-normal">
                                ({al.willSettle ? (isKm ? "ដាច់" : "Cleared") : isKm ? `សល់ ${fmt(al.remainingAfterUsd)}` : `Left ${fmt(al.remainingAfterUsd)}`})
                              </span>
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {settleMethod === "bank" && Number(settleAmount || 0) > 0 && (
                      <button
                        type="button"
                        onClick={() => setKhqrOpen(true)}
                        className="w-full py-2.5 px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-sm cursor-pointer transition"
                      >
                        <FiSmartphone size={14} />{" "}
                        {isKm
                          ? `បង្ហាញ KHQR ស្កេនសងបំណុល (${fmt(Number(settleAmount || 0))})`
                          : `Show Live KHQR (${fmt(Number(settleAmount || 0))})`}
                      </button>
                    )}

                    <div>
                      <label className="block text-[11px] font-bold text-slate-500 mb-1">
                        {isKm ? "កំណត់ចំណាំ (ជម្រើស)" : "Reference Note (Optional)"}
                      </label>
                      <input
                        type="text"
                        value={settleNote}
                        onChange={(e) => setSettleNote(e.target.value)}
                        placeholder={isKm ? "ឧ. វេរ ABA / សងប្រាក់លើកទី ២..." : "e.g. ABA transfer / Installment #2..."}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </div>

                    <div className="flex justify-end gap-2 pt-1">
                      <Button
                        variant="secondary"
                        onClick={() => setLedgerCustId(null)}
                        disabled={settleBusy}
                      >
                        {isKm ? "បិទ" : "Close"}
                      </Button>
                      <Button
                        variant="success"
                        loading={settleBusy}
                        onClick={() => handleConfirmSettlePayment()}
                      >
                        {isKm ? "បញ្ជាក់ការបង់ប្រាក់" : "Confirm Payment"}
                      </Button>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Delete Contractor Confirm */}
      <ConfirmModal
        open={Boolean(deletingCust)}
        onClose={() => !deletingBusy && setDeletingCust(null)}
        title={isKm ? "លុបគណនីមេជាង" : "Delete Contractor"}
        subtitle={deletingCust?.name || ""}
        message={
          isKm
            ? `តើអ្នកចង់លុប "${deletingCust?.name || ""}" ចេញមែនទេ? (វិក្កយបត្រចាស់ៗនឹងនៅរក្សាទុកដដែល)`
            : `Delete "${deletingCust?.name || ""}"? Past invoices will remain preserved.`
        }
        confirmLabel={isKm ? "លុបចេញ" : "Delete"}
        cancelLabel={isKm ? "បោះបង់" : "Cancel"}
        loading={deletingBusy}
        onConfirm={async () => {
          if (!deletingCust) return;
          setDeletingBusy(true);
          const { error } = await depotApi.deleteCustomer(deletingCust.id);
          setDeletingBusy(false);
          if (error) {
            triggerToast?.(error.message || "Delete failed", "error");
            return;
          }
          setDeletingCust(null);
          onReload?.(true);
        }}
      />

      {/* Live ABA / Bakong KHQR for Contractor Settlement */}
      <DepotKhqrModal
        open={khqrOpen && Boolean(activeLedger)}
        onClose={() => setKhqrOpen(false)}
        amountUsd={Number(settleAmount || 0)}
        billNumber={settleMode === "fifo" ? `FIFO-${activeLedger?.customer?.id || ""}` : settleOrderId || ""}
        customerName={activeLedger?.customer?.name || ""}
        depotSettings={depotSettings}
        onConfirmPaid={() => handleConfirmSettlePayment("ABA / Bakong KHQR")}
        triggerToast={triggerToast}
      />

      {/* Lazy-Loaded 1-Tap Contractor Monthly Statement Pack Modal */}
      {packModalOpen && (
        <Suspense fallback={null}>
          <DepotMonthlyPackModal
            open={packModalOpen}
            onClose={() => setPackModalOpen(false)}
            enrichedContractors={enriched}
            orders={orders}
            depotSettings={depotSettings}
            triggerToast={triggerToast}
          />
        </Suspense>
      )}
    </div>
  );
}
