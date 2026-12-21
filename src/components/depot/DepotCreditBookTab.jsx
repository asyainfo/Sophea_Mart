import { useState, useMemo } from "react";
import { useTranslation } from "react-i18next";
import {
  FiBookOpen,
  FiPlus,
  FiSearch,
  FiDollarSign,
  FiClock,
  FiAlertTriangle,
  FiPhone,
  FiPrinter,
  FiImage,
  FiSend,
  FiCopy,
  FiCheck,
  FiFileText,
  FiCalendar,
  FiUserCheck,
  FiDownload,
  FiSmartphone,
  FiCheckCircle,
} from "react-icons/fi";
import Button from "../ui/Button";
import Modal from "../ui/Modal";
import CambodiaLocationPicker from "./CambodiaLocationPicker";
import DepotKhqrModal from "./DepotKhqrModal";
import {
  allocateFifoPayment,
  buildDepotCreditBook,
  CREDIT_AGING_BUCKETS,
  formatDebtAgeHuman,
  round2,
} from "../../utils/depot";
import {
  formatKhmerCreditReminderText,
  printDepotDebtAgreement,
  printDepotRunningCreditLedger,
  shareOrDownloadContractorStatementImage,
} from "../../utils/depotPrinter";
import { sendTelegramDetailed } from "../../services/telegram";
import { depotApi } from "../../services/depotApi";
import { fmt, fmtKHR, getRuntimeExchangeRate } from "../../utils/currency";
import { toCambodiaDateKey } from "../../utils/product";
import { sanitizeCsvCell } from "../../utils/security";

const EMPTY_LEGACY_FORM = {
  customerId: "",
  customerName: "",
  customerPhone: "",
  siteLocation: "",
  description: "",
  amountUsd: "",
  paidUsd: "0",
  purchaseDate: new Date().toISOString().slice(0, 10),
  dueDate: "",
  guarantorName: "",
  guarantorPhone: "",
  interestRateMonthly: "0",
  repaymentNote: "",
  notes: "",
};

/**
 * Dedicated Cambodian Construction Depot Credit & Multi-Year Debt Book (បញ្ជីជំពាក់ ១–៥ ឆ្នាំ).
 * Separated cleanly from Contractors & Sites Directory so long-term rural/homeowner/contractor
 * debts spanning 1 to 5+ years have full Debit/Credit running statements, aging buckets,
 * legacy paper-book entry, guarantors, promise-date reminders, dual USD+KHR FIFO settlement,
 * and printable Formal Debt Confirmation Agreements (លិខិតទទួលស្គាល់បំណុល).
 */
export default function DepotCreditBookTab({
  customers = [],
  orders = [],
  payments = [],
  depotSettings = null,
  actorEmail = "",
  onReload,
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");
  const todayKey = useMemo(() => toCambodiaDateKey(new Date()), []);
  const exchangeRate = getRuntimeExchangeRate();

  const [search, setSearch] = useState("");
  const [agingFilter, setAgingFilter] = useState("all"); // "all" | "0_30" | "31_90" | "3_12m" | "1_2y" | "2_5y"
  const [statusFilter, setStatusFilter] = useState("unpaid"); // "unpaid" | "overdue_promise" | "legacy" | "settled" | "all"
  const [yearFilter, setYearFilter] = useState("all");

  // Record Old Paper-Book / Manual Credit Entry Modal
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [legacyForm, setLegacyForm] = useState(EMPTY_LEGACY_FORM);
  const [savingLegacy, setSavingLegacy] = useState(false);

  // Full Debtor Book & Dual-Currency FIFO Settlement Modal
  const [activeAccKey, setActiveAccKey] = useState(null);
  const [bookTab, setBookTab] = useState("ledger"); // "ledger" | "pay" | "terms" | "docs"
  const [payUsdInput, setPayUsdInput] = useState("");
  const [payKhrInput, setPayKhrInput] = useState("");
  const [payMethod, setPayMethod] = useState("cash");
  const [payNote, setPayNote] = useState("");
  const [payBusy, setPayBusy] = useState(false);
  const [khqrOpen, setKhqrOpen] = useState(false);

  // Promise Date & Guarantor follow-up editor state
  const [termDueDate, setTermDueDate] = useState("");
  const [termGuarantorName, setTermGuarantorName] = useState("");
  const [termGuarantorPhone, setTermGuarantorPhone] = useState("");
  const [termInterestPct, setTermInterestPct] = useState("0");
  const [termRepaymentNote, setTermRepaymentNote] = useState("");
  const [termFollowUpNote, setTermFollowUpNote] = useState("");
  const [savingTerm, setSavingTerm] = useState(false);

  const [sharingPngKey, setSharingPngKey] = useState(null);
  const [sendingTgKey, setSendingTgKey] = useState(null);
  const [copiedReminder, setCopiedReminder] = useState(false);

  const creditBook = useMemo(
    () =>
      buildDepotCreditBook({
        customers,
        orders,
        payments,
        todayKey,
      }),
    [customers, orders, payments, todayKey],
  );

  const filteredAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return creditBook.accounts.filter((acc) => {
      if (statusFilter === "unpaid" && acc.balanceDueUsd <= 0.009) return false;
      if (statusFilter === "settled" && acc.balanceDueUsd > 0.009) return false;
      if (statusFilter === "overdue_promise" && !acc.isPromiseOverdue) return false;
      if (statusFilter === "legacy" && !acc.hasLegacyDebt) return false;

      if (agingFilter !== "all") {
        if (acc.balanceDueUsd <= 0.009 || acc.agingBucket.id !== agingFilter) return false;
      }
      if (yearFilter !== "all") {
        const hasYear = acc.allOrders.some((o) =>
          String(o.created_at || "").startsWith(yearFilter),
        );
        if (!hasYear) return false;
      }
      if (!q) return true;
      return `${acc.name} ${acc.phone} ${acc.siteLocation} ${acc.guarantorName} ${acc.repaymentNote}`
        .toLowerCase()
        .includes(q);
    });
  }, [creditBook.accounts, search, statusFilter, agingFilter, yearFilter]);

  const activeAccount = useMemo(() => {
    if (!activeAccKey) return null;
    return creditBook.accounts.find((a) => a.accountKey === activeAccKey) || null;
  }, [activeAccKey, creditBook.accounts]);

  // Combined USD + KHR Payment Total
  const combinedPayUsd = useMemo(() => {
    const u = Math.max(0, Number(payUsdInput || 0));
    const k = Math.max(0, Number(payKhrInput || 0));
    return round2(u + k / Math.max(1000, exchangeRate));
  }, [payUsdInput, payKhrInput, exchangeRate]);

  const fifoPreview = useMemo(() => {
    if (!activeAccount || combinedPayUsd <= 0) return null;
    return allocateFifoPayment(activeAccount.unpaidOrders, combinedPayUsd);
  }, [activeAccount, combinedPayUsd]);

  const openDebtorBook = (acc, initialTab = "ledger") => {
    setActiveAccKey(acc.accountKey);
    setBookTab(initialTab);
    setPayUsdInput(acc.balanceDueUsd > 0 ? String(acc.balanceDueUsd) : "");
    setPayKhrInput("");
    setPayMethod("cash");
    setPayNote("");
    setTermDueDate(acc.nextDueDate || "");
    setTermGuarantorName(acc.guarantorName || "");
    setTermGuarantorPhone(acc.guarantorPhone || "");
    const firstMeta = acc.unpaidOrders[0]?.items?.[0]?.credit_meta || acc.allOrders[0]?.items?.[0]?.credit_meta || {};
    setTermInterestPct(String(firstMeta.interestRateMonthly || 0));
    setTermRepaymentNote(acc.repaymentNote || "");
    setTermFollowUpNote("");
    setCopiedReminder(false);
  };

  const handleConfirmDualCurrencyPay = async (overrideNote = "") => {
    if (!activeAccount || payBusy) return;
    if (combinedPayUsd <= 0.009) {
      triggerToast?.(
        isKm ? "សូមបញ្ចូលទឹកប្រាក់ USD ឬ រៀល ដើម្បីបង់សង!" : "Enter USD or KHR payment amount!",
        "warning",
      );
      return;
    }
    setPayBusy(true);
    try {
      const kNum = Math.max(0, Number(payKhrInput || 0));
      const uNum = Math.max(0, Number(payUsdInput || 0));
      const mixLabel =
        kNum > 0
          ? `[${uNum > 0 ? `$${uNum.toFixed(2)} + ` : ""}${Math.round(kNum).toLocaleString()}៛]`
          : "";
      const fullNote = [payNote.trim() || overrideNote, mixLabel].filter(Boolean).join(" ");

      const res = await depotApi.recordContractorLumpSumPayment({
        unpaidOrders: activeAccount.unpaidOrders,
        amountUsd: combinedPayUsd,
        paymentMethod: payMethod,
        referenceNote: fullNote || "បង់សងបំណុល FIFO",
        actorEmail,
      });
      if (res.error) {
        triggerToast?.(res.error.message || "Payment failed", "error");
        return;
      }
      setPayUsdInput("");
      setPayKhrInput("");
      setPayNote("");
      setBookTab("ledger");
      triggerToast?.(
        isKm
          ? `✅ បានកត់ត្រាការបង់សង ${fmt(res.appliedUsd)} ចូល ${res.settledCount} បំណុល (FIFO)!`
          : `✅ Settled ${fmt(res.appliedUsd)} across ${res.settledCount} credit(s)!`,
        "success",
      );
      onReload?.(true);
    } finally {
      setPayBusy(false);
    }
  };

  const handleSaveTermsAndFollowUp = async (e) => {
    e.preventDefault();
    if (!activeAccount || savingTerm) return;
    const targetOrder = activeAccount.unpaidOrders[0] || activeAccount.allOrders[0];
    if (!targetOrder) return;
    setSavingTerm(true);
    try {
      const { error } = await depotApi.updateCreditMetadata(
        targetOrder,
        {
          dueDate: termDueDate,
          guarantorName: termGuarantorName.trim(),
          guarantorPhone: termGuarantorPhone.trim(),
          interestRateMonthly: Math.max(0, Number(termInterestPct || 0)),
          repaymentNote: termRepaymentNote.trim(),
        },
        termFollowUpNote,
      );
      if (error) {
        triggerToast?.(error.message || "Update failed", "error");
        return;
      }
      setTermFollowUpNote("");
      triggerToast?.(
        isKm ? "បានរក្សាទុកថ្ងៃសន្យាសង និងកំណត់ត្រាទាក់ទង!" : "Saved promise date & follow-up log!",
        "success",
      );
      onReload?.(true);
    } finally {
      setSavingTerm(false);
    }
  };

  const handleCreateLegacyCredit = async (e) => {
    e.preventDefault();
    if (savingLegacy) return;
    setSavingLegacy(true);
    try {
      const { error } = await depotApi.recordLegacyCreditEntry({
        customerId: legacyForm.customerId || null,
        customerName: legacyForm.customerName,
        customerPhone: legacyForm.customerPhone,
        siteLocation: legacyForm.siteLocation,
        description: legacyForm.description,
        amountUsd: Number(legacyForm.amountUsd || 0),
        paidUsd: Number(legacyForm.paidUsd || 0),
        purchaseDate: legacyForm.purchaseDate,
        dueDate: legacyForm.dueDate,
        guarantorName: legacyForm.guarantorName,
        guarantorPhone: legacyForm.guarantorPhone,
        interestRateMonthly: Number(legacyForm.interestRateMonthly || 0),
        repaymentNote: legacyForm.repaymentNote,
        notes: legacyForm.notes,
        actorEmail,
      });
      if (error) {
        triggerToast?.(error.message || "Failed to save credit entry", "error");
        return;
      }
      setAddModalOpen(false);
      setLegacyForm(EMPTY_LEGACY_FORM);
      triggerToast?.(
        isKm
          ? "✅ បានកត់បញ្ចូលបំណុលទៅក្នុងសៀវភៅជំពាក់រួចរាល់!"
          : "✅ Credit entry added to Debt Book!",
        "success",
      );
      onReload?.(true);
    } finally {
      setSavingLegacy(false);
    }
  };

  const handleSharePng = async (acc) => {
    if (sharingPngKey) return;
    setSharingPngKey(acc.accountKey);
    try {
      const fakeCustomer = acc.customer || {
        id: acc.customerId || acc.accountKey,
        name: acc.name,
        phone: acc.phone,
        site_location: acc.siteLocation,
      };
      const fakeSummary = {
        ordersCount: acc.allOrders.length,
        unpaidCount: acc.unpaidOrders.length,
        totalBilledUsd: acc.totalDebitUsd,
        totalPaidUsd: acc.totalCreditPaidUsd,
        balanceDueUsd: acc.balanceDueUsd,
      };
      // Pass this account's orders directly mapped to customer_id match
      const mappedOrders = acc.allOrders.map((o) => ({
        ...o,
        customer_id: fakeCustomer.id,
      }));
      const res = await shareOrDownloadContractorStatementImage(
        fakeCustomer,
        mappedOrders,
        fakeSummary,
        depotSettings,
      );
      if (res.shared || res.downloaded) {
        triggerToast?.(
          isKm ? "បានបង្កើតរូបតារាងបំណុល PNG + KHQR!" : "Generated Statement PNG + KHQR!",
          "success",
        );
      }
    } finally {
      setSharingPngKey(null);
    }
  };

  const handleSendTg = async (acc) => {
    if (sendingTgKey) return;
    setSendingTgKey(acc.accountKey);
    try {
      const esc = (v) =>
        String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      const msg = [
        `📒 <b>[ដេប៉ូ សុខលាង] — សៀវភៅជំពាក់ (បំណុល ${formatDebtAgeHuman(acc.oldestUnpaidDays, true)})</b>`,
        `👤 កូនបំណុល៖ <b>${esc(acc.name)}</b>${acc.phone ? ` (${esc(acc.phone)})` : ""}`,
        acc.siteLocation ? `📍 ទីតាំង៖ ${esc(acc.siteLocation)}` : null,
        acc.guarantorName ? `🛡️ អ្នកធានា៖ ${esc(acc.guarantorName)} ${esc(acc.guarantorPhone || "")}` : null,
        acc.oldestUnpaidDate ? `📅 ជំពាក់តាំងពី៖ ${esc(acc.oldestUnpaidDate)}` : null,
        acc.nextDueDate ? `⏰ ថ្ងៃសន្យាសង៖ ${esc(acc.nextDueDate)}` : null,
        `----------------------------------------`,
        `➕ ឥណពន្ធសរុប (Debit)៖ ${fmt(acc.totalDebitUsd)}`,
        `➖ បានសងសរុប (Credit)៖ ${fmt(acc.totalCreditPaidUsd)}`,
        `🚨 នៅជំពាក់សរុប៖ <b>${fmt(acc.balanceDueUsd)}</b> (${fmtKHR(acc.balanceDueUsd)})`,
      ]
        .filter(Boolean)
        .join("\n");
      const res = await sendTelegramDetailed(msg, "HTML");
      triggerToast?.(
        res.ok
          ? isKm
            ? "បានផ្ញើព័ត៌មានបំណុលទៅ Telegram!"
            : "Sent debt summary to Telegram!"
          : `Telegram: ${res.error || "Check config"}`,
        res.ok ? "success" : "error",
      );
    } finally {
      setSendingTgKey(null);
    }
  };

  const handleExportCsv = () => {
    if (!filteredAccounts.length) return;
    const headers = [
      "Debtor Name",
      "Phone",
      "Location",
      "Guarantor",
      "Oldest Unpaid Date",
      "Debt Age",
      "Aging Bucket",
      "Promised Pay Date",
      "Total Debit USD",
      "Total Paid USD",
      "Balance Due USD",
      "Accrued Interest USD",
    ];
    const rows = filteredAccounts.map((a) =>
      [
        a.name,
        a.phone,
        a.siteLocation,
        [a.guarantorName, a.guarantorPhone].filter(Boolean).join(" "),
        a.oldestUnpaidDate,
        formatDebtAgeHuman(a.oldestUnpaidDays, false),
        a.agingBucket.en,
        a.nextDueDate,
        a.totalDebitUsd.toFixed(2),
        a.totalCreditPaidUsd.toFixed(2),
        a.balanceDueUsd.toFixed(2),
        a.accruedInterestUsd.toFixed(2),
      ]
        .map(sanitizeCsvCell)
        .join(","),
    );
    const csv = `\uFEFF${headers.map(sanitizeCsvCell).join(",")}\n${rows.join("\n")}`;
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sokleang-depot-credit-book-${todayKey}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
            <FiBookOpen className="text-slate-700 dark:text-slate-300" />
            {isKm
              ? "បញ្ជីជំពាក់ & សៀវភៅបំណុល (១–៥ ឆ្នាំ+)"
              : "Credit & Multi-Year Debt Book (1–5+ Years)"}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            {isKm
              ? "គ្រប់គ្រងបំណុលអតិថិជនរយៈពេលវែង (1–5 ឆ្នាំ) បញ្ចូលបំណុលសៀវភៅចាស់ អ្នកធានា ថ្ងៃសន្យាសង បង់ប្រាក់ USD+រៀល និងលិខិតទទួលស្គាល់បំណុល"
              : "Manage 1–5+ year construction credits, old paper-book balances, guarantors, promise dates, dual USD+KHR payments & formal debt agreements"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button small variant="secondary" onClick={handleExportCsv} disabled={!filteredAccounts.length}>
            <FiDownload size={14} /> CSV
          </Button>
          <Button
            small
            onClick={() => {
              setLegacyForm(EMPTY_LEGACY_FORM);
              setAddModalOpen(true);
            }}
            className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
          >
            <FiPlus size={15} />{" "}
            {isKm ? "កត់បំណុលចាស់ / ជំពាក់ថ្មី" : "Record Old / Manual Credit"}
          </Button>
        </div>
      </div>

      {/* 4 Multi-Year Credit KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
          <div className="text-xs font-bold text-slate-500">
            {isKm ? "បំណុលសរុបមិនទាន់សង" : "Total Active Receivables"}
          </div>
          <div className="text-2xl font-black text-rose-600 dark:text-rose-400 mt-1 tabular-nums">
            {fmt(creditBook.summary.totalReceivablesUsd)}
          </div>
          <div className="text-[11px] font-semibold text-slate-400">
            {fmtKHR(creditBook.summary.totalReceivablesUsd)} • {creditBook.summary.unpaidAccountsCount}{" "}
            {isKm ? "គណនី" : "accounts"}
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
          <div className="text-xs font-bold text-slate-500">
            {isKm ? "បំណុលរយៈពេលវែង (១–៥ ឆ្នាំ+)" : "Long-Term Debt (1–5+ Years)"}
          </div>
          <div className="text-2xl font-black text-amber-600 dark:text-amber-400 mt-1 tabular-nums">
            {fmt(creditBook.summary.longTerm1YrPlusUsd)}
          </div>
          <div className="text-[11px] font-semibold text-slate-400">
            {creditBook.summary.longTerm1YrPlusCount}{" "}
            {isKm ? "គណនីជំពាក់លើស ១ ឆ្នាំ" : "accounts over 1 year"}
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
          <div className="text-xs font-bold text-slate-500">
            {isKm ? "ហួសថ្ងៃសន្យាសង (ត្រូវតាមទារ)" : "Missed Promised Pay Date"}
          </div>
          <div className="text-2xl font-black text-slate-900 dark:text-white mt-1 tabular-nums">
            {creditBook.summary.overduePromiseCount}
          </div>
          <div className="text-[11px] font-semibold text-slate-400">
            {isKm ? "គណនីត្រូវទាក់ទងរំលឹក" : "accounts to follow up"}
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
          <div className="text-xs font-bold text-slate-500">
            {isKm ? "ការប្រាក់តាមកិច្ចព្រមព្រៀង" : "Agreed Accrued Interest"}
          </div>
          <div className="text-2xl font-black text-slate-900 dark:text-white mt-1 tabular-nums">
            {fmt(creditBook.summary.totalInterestUsd)}
          </div>
          <div className="text-[11px] font-semibold text-slate-400">
            {isKm ? "លំនាំដើម 0% (គ្មានការប្រាក់)" : "0% default unless agreed"}
          </div>
        </div>
      </div>

      {/* Multi-Year Aging Buckets (1-Tap Filter from 0 Days up to 5+ Years!) */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 space-y-3 shadow-sm">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          <button
            type="button"
            onClick={() => setAgingFilter("all")}
            className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
              agingFilter === "all"
                ? "bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white"
                : "bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"
            }`}
          >
            <div className="text-[10.5px] font-bold opacity-75">
              {isKm ? "គ្រប់អាយុបំណុល" : "All Ages"}
            </div>
            <div className="text-sm font-black tabular-nums mt-0.5">
              {fmt(creditBook.summary.totalReceivablesUsd)}
            </div>
          </button>

          {CREDIT_AGING_BUCKETS.map((b) => {
            const st = creditBook.summary.buckets[b.id] || { count: 0, totalUsd: 0 };
            const active = agingFilter === b.id;
            return (
              <button
                key={b.id}
                type="button"
                onClick={() => {
                  setAgingFilter(b.id);
                  setStatusFilter("unpaid");
                }}
                className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                  active
                    ? "bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white"
                    : "bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-400"
                }`}
              >
                <div className="flex items-center justify-between text-[10.5px] font-bold">
                  <span className={active ? "opacity-80" : b.tone === "rose" ? "text-rose-600 dark:text-rose-400" : "text-slate-500"}>
                    {isKm ? b.km : b.en}
                  </span>
                  <span className="opacity-70">({st.count})</span>
                </div>
                <div className="text-sm font-black tabular-nums mt-0.5">{fmt(st.totalUsd)}</div>
              </button>
            );
          })}
        </div>

        {/* Status Tabs + Year Picker + Search */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2.5 border-t border-slate-100 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: "unpaid", label: isKm ? "កំពុងជំពាក់" : "Unpaid" },
              { id: "overdue_promise", label: isKm ? "ហួសថ្ងៃសន្យាសង" : "Missed Promise" },
              { id: "legacy", label: isKm ? "សៀវភៅចាស់ (1–5ឆ្នាំ)" : "Paper-Book / Legacy" },
              { id: "settled", label: isKm ? "សងដាច់ហើយ" : "Settled" },
              { id: "all", label: isKm ? "ទាំងអស់" : "All" },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setStatusFilter(t.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                  statusFilter === t.id
                    ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                    : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-56 max-w-md justify-end">
            <select
              value={yearFilter}
              onChange={(e) => setYearFilter(e.target.value)}
              className="px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-xs font-bold outline-none"
            >
              <option value="all">{isKm ? "គ្រប់ឆ្នាំ" : "All Years"}</option>
              {creditBook.summary.years.map((yr) => (
                <option key={yr} value={yr}>
                  {isKm ? `ឆ្នាំ ${yr}` : `Year ${yr}`}
                </option>
              ))}
            </select>
            <div className="relative flex-1 min-w-44">
              <FiSearch size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={isKm ? "ស្វែងរកឈ្មោះ ទូរស័ព្ទ ភូមិ ឬអ្នកធានា..." : "Search debtor, phone, village, guarantor..."}
                className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-xs outline-none focus:border-slate-900 dark:focus:border-slate-400"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Credit Accounts List */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {filteredAccounts.map((acc) => {
          const cleanTel = String(acc.phone || "").replace(/[^\d+]/g, "");
          const isLongTerm = acc.oldestUnpaidDays > 365;

          return (
            <div
              key={acc.accountKey}
              className={`rounded-2xl bg-white dark:bg-slate-900 border p-4 shadow-sm space-y-3 ${
                acc.isPromiseOverdue || isLongTerm
                  ? "border-rose-300 dark:border-rose-500/40"
                  : "border-slate-200 dark:border-slate-800"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
                      {acc.name}
                    </h3>
                    {acc.balanceDueUsd > 0.009 && (
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-extrabold ${
                          isLongTerm
                            ? "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
                            : acc.oldestUnpaidDays > 30
                              ? "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                              : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                        }`}
                      >
                        <FiClock size={10} />{" "}
                        {isKm ? "ជំពាក់" : "Age"}: {formatDebtAgeHuman(acc.oldestUnpaidDays, isKm)}
                      </span>
                    )}
                    {acc.isPromiseOverdue && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-600 text-white text-[10px] font-extrabold">
                        <FiAlertTriangle size={10} /> {isKm ? "ហួសថ្ងៃសន្យា" : "Overdue"}
                      </span>
                    )}
                    {acc.hasLegacyDebt && (
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-bold">
                        {isKm ? "សៀវភៅចាស់" : "Legacy Book"}
                      </span>
                    )}
                  </div>

                  <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                    {acc.phone && (
                      <a
                        href={`tel:${cleanTel}`}
                        className="inline-flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-300 hover:underline"
                      >
                        <FiPhone size={11} /> {acc.phone}
                      </a>
                    )}
                    {acc.siteLocation && <span>📍 {acc.siteLocation}</span>}
                  </div>

                  {(acc.guarantorName || acc.nextDueDate || acc.oldestUnpaidDate) && (
                    <div className="text-[11px] text-slate-500 flex flex-wrap gap-x-3 gap-y-0.5">
                      {acc.oldestUnpaidDate && (
                        <span>
                          📅 {isKm ? "តាំងពី" : "Since"}: <strong>{acc.oldestUnpaidDate}</strong>
                        </span>
                      )}
                      {acc.nextDueDate && (
                        <span className={acc.isPromiseOverdue ? "text-rose-600 dark:text-rose-400 font-bold" : ""}>
                          ⏰ {isKm ? "សន្យាសង" : "Due"}: <strong>{acc.nextDueDate}</strong>
                        </span>
                      )}
                      {acc.guarantorName && (
                        <span>
                          🛡️ {isKm ? "អ្នកធានា" : "Guarantor"}: <strong>{acc.guarantorName}</strong>
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <div className="text-right shrink-0">
                  <div
                    className={`text-base sm:text-lg font-black tabular-nums ${
                      acc.balanceDueUsd > 0.009
                        ? "text-rose-600 dark:text-rose-400"
                        : "text-emerald-600 dark:text-emerald-400"
                    }`}
                  >
                    {fmt(acc.balanceDueUsd)}
                  </div>
                  <div className="text-[10.5px] font-semibold text-slate-400">
                    {fmtKHR(acc.balanceDueUsd)}
                  </div>
                  {acc.accruedInterestUsd > 0.009 && (
                    <div className="text-[10px] font-bold text-amber-600 dark:text-amber-400">
                      +{fmt(acc.accruedInterestUsd)} {isKm ? "ការប្រាក់" : "int."}
                    </div>
                  )}
                </div>
              </div>

              {/* Debit / Credit / Balance Summary Box */}
              <div className="grid grid-cols-3 gap-2 text-center p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs tabular-nums">
                <div>
                  <div className="text-[10px] text-slate-400 font-bold">
                    {isKm ? "ឥណពន្ធ (ទិញជំពាក់)" : "Debit (Billed)"}
                  </div>
                  <div className="font-extrabold text-slate-900 dark:text-white">
                    {fmt(acc.totalDebitUsd)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400 font-bold">
                    {isKm ? "ឥណទាន (បានសង)" : "Credit (Paid)"}
                  </div>
                  <div className="font-extrabold text-emerald-600 dark:text-emerald-400">
                    {fmt(acc.totalCreditPaidUsd)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400 font-bold">
                    {isKm ? "សមតុល្យនៅសល់" : "Balance Due"}
                  </div>
                  <div className="font-extrabold text-rose-600 dark:text-rose-400">
                    {fmt(acc.balanceDueUsd)}
                  </div>
                </div>
              </div>

              {/* Actions */}
              <div className="flex flex-wrap items-center justify-end gap-1.5 pt-1 border-t border-slate-100 dark:border-slate-800">
                {acc.balanceDueUsd > 0.009 && (
                  <Button
                    small
                    variant="success"
                    onClick={() => openDebtorBook(acc, "pay")}
                  >
                    <FiDollarSign size={13} /> {isKm ? "បង់សងប្រាក់" : "Pay Debt"}
                  </Button>
                )}
                <Button
                  small
                  variant="secondary"
                  onClick={() => openDebtorBook(acc, "ledger")}
                >
                  <FiBookOpen size={13} /> {isKm ? "សៀវភៅបំណុល" : "Debit/Credit"}
                </Button>
                <Button
                  small
                  variant="secondary"
                  onClick={() => printDepotDebtAgreement(acc, depotSettings)}
                  title={isKm ? "បោះពុម្ពលិខិតទទួលស្គាល់បំណុល (ស្នាមមេដៃ)" : "Print Debt Agreement"}
                >
                  <FiFileText size={13} /> {isKm ? "លិខិតបំណុល" : "Agreement"}
                </Button>
                <Button
                  small
                  variant="secondary"
                  disabled={sharingPngKey === acc.accountKey}
                  onClick={() => handleSharePng(acc)}
                  title="Share PNG + KHQR"
                >
                  <FiImage size={13} /> {sharingPngKey === acc.accountKey ? "..." : "PNG"}
                </Button>
                <Button
                  small
                  variant="secondary"
                  loading={sendingTgKey === acc.accountKey}
                  onClick={() => handleSendTg(acc)}
                  title="Telegram"
                >
                  <FiSend size={13} />
                </Button>
              </div>
            </div>
          );
        })}

        {filteredAccounts.length === 0 && (
          <div className="lg:col-span-2 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-10 text-center space-y-2 text-xs sm:text-sm text-slate-400">
            <div>
              {isKm
                ? "មិនមានបញ្ជីជំពាក់ត្រូវនឹងការស្វែងរកនេះទេ — ចុច «កត់បំណុលចាស់ / ជំពាក់ថ្មី» ដើម្បីបញ្ចូលបំណុលពីសៀវភៅក្រដាស (១–៥ ឆ្នាំ)។"
                : "No credit accounts match this filter — click Record Old / Manual Credit to import 1–5 year paper-book debts."}
            </div>
          </div>
        )}
      </div>

      {/* RECORD OLD PAPER-BOOK / MANUAL MULTI-YEAR CREDIT MODAL */}
      <Modal
        open={addModalOpen}
        onClose={() => !savingLegacy && setAddModalOpen(false)}
        size="lg"
        title={
          isKm
            ? "កត់បញ្ចូលបំណុលសៀវភៅចាស់ / ជំពាក់ថ្មី (១–៥ ឆ្នាំ)"
            : "Record Old Paper-Book / Manual Credit Entry"
        }
        subtitle={
          isKm
            ? "អាចជ្រើសថ្ងៃទិញកាលពី ១ ដល់ ៥ ឆ្នាំមុន (មិនប៉ះពាល់ការលក់ថ្ងៃនេះទេ តែតាមដានអាយុបំណុល និងការសងប្រាក់ ១០០%!)"
            : "Backdate 1–5 years ago cleanly (tracked in Receivables & Credit Book without distorting today's sales)"
        }
      >
        <form onSubmit={handleCreateLegacyCredit} className="space-y-3 text-xs sm:text-sm">
          {/* Optional Link Existing Customer */}
          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1">
              {isKm ? "ជ្រើសពីបញ្ជីអតិថិជនមានស្រាប់ (ជម្រើស — ឬវាយឈ្មោះថ្មីខាងក្រោម)" : "Pick Existing Customer (Optional)"}
            </label>
            <select
              value={legacyForm.customerId}
              onChange={(e) => {
                const cid = e.target.value;
                const found = customers.find((c) => String(c.id) === String(cid));
                setLegacyForm((prev) => ({
                  ...prev,
                  customerId: cid,
                  customerName: found ? found.name : prev.customerName,
                  customerPhone: found ? found.phone || "" : prev.customerPhone,
                  siteLocation: found ? found.site_location || "" : prev.siteLocation,
                }));
              }}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-xs font-bold"
            >
              <option value="">{isKm ? "-- វាយឈ្មោះអតិថិជនជំពាក់ថ្មី --" : "-- Type new debtor below --"}</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} {c.phone ? `(${c.phone})` : ""}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {isKm ? "ឈ្មោះអតិថិជន / កូនបំណុល *" : "Debtor / Customer Name *"}
              </label>
              <input
                required
                type="text"
                value={legacyForm.customerName}
                onChange={(e) => setLegacyForm({ ...legacyForm, customerName: e.target.value })}
                placeholder={isKm ? "ឧ. ពូ សុខ ហេង (ធ្វើផ្ទះ)" : "e.g. Sok Heng (House Build)"}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm font-bold"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {isKm ? "លេខទូរស័ព្ទ" : "Phone Number"}
              </label>
              <input
                type="text"
                value={legacyForm.customerPhone}
                onChange={(e) => setLegacyForm({ ...legacyForm, customerPhone: e.target.value })}
                placeholder="012 / 096..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm"
              />
            </div>
          </div>

          <CambodiaLocationPicker
            value={legacyForm.siteLocation}
            onChange={(val) => setLegacyForm({ ...legacyForm, siteLocation: val })}
            defaultProvinceId="prey_veng"
            label={isKm ? "ទីតាំងភូមិ / ឃុំ / ស្រុក របស់អតិថិជន" : "Debtor Village / Commune / District"}
          />

          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1">
              {isKm ? "បរិយាយសម្ភារៈដែលបានទិញជំពាក់ *" : "Credit Materials Description *"}
            </label>
            <input
              required
              type="text"
              value={legacyForm.description}
              onChange={(e) => setLegacyForm({ ...legacyForm, description: e.target.value })}
              placeholder={
                isKm
                  ? "ឧ. បំណុលសៀវភៅឆ្នាំ ២០២៣៖ ស៊ីម៉ង់ត៍ ១០០ បាវ + ដែក ១២លី + ស័ង្កសី..."
                  : "e.g. 2023 Paper Book: 100 bags cement + rebar 12mm + roofing..."
              }
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {isKm ? "ទឹកប្រាក់ជំពាក់ដើម ($ USD) *" : "Original Credit ($ USD) *"}
              </label>
              <input
                required
                type="number"
                step="any"
                min="0.01"
                value={legacyForm.amountUsd}
                onChange={(e) => setLegacyForm({ ...legacyForm, amountUsd: e.target.value })}
                placeholder="1500.00"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm font-black"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {isKm ? "ធ្លាប់បានសងមុនខ្លះ ($ USD)" : "Already Paid Before ($)"}
              </label>
              <input
                type="number"
                step="any"
                min="0"
                value={legacyForm.paidUsd}
                onChange={(e) => setLegacyForm({ ...legacyForm, paidUsd: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm font-bold text-emerald-600"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {isKm ? "ថ្ងៃទិញជំពាក់ដើម (អាច ១–៥ ឆ្នាំមុន)" : "Original Purchase Date"}
              </label>
              <input
                type="date"
                value={legacyForm.purchaseDate}
                onChange={(e) => setLegacyForm({ ...legacyForm, purchaseDate: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm font-bold"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div>
              <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
                {isKm ? "ថ្ងៃសន្យាសង (ជម្រើស)" : "Promised Pay Date"}
              </label>
              <input
                type="date"
                value={legacyForm.dueDate}
                onChange={(e) => setLegacyForm({ ...legacyForm, dueDate: e.target.value })}
                className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs font-bold"
              />
            </div>
            <div>
              <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
                {isKm ? "ឈ្មោះអ្នកធានា (ជម្រើស)" : "Guarantor Name (Opt)"}
              </label>
              <input
                type="text"
                value={legacyForm.guarantorName}
                onChange={(e) => setLegacyForm({ ...legacyForm, guarantorName: e.target.value })}
                placeholder={isKm ? "ឧ. មេភូមិ / បងប្អូន..." : "Guarantor name..."}
                className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs"
              />
            </div>
            <div>
              <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
                {isKm ? "ទូរស័ព្ទអ្នកធានា" : "Guarantor Phone"}
              </label>
              <input
                type="text"
                value={legacyForm.guarantorPhone}
                onChange={(e) => setLegacyForm({ ...legacyForm, guarantorPhone: e.target.value })}
                placeholder="012..."
                className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
                {isKm ? "លក្ខខណ្ឌសង (ឧ. ក្រោយច្រូតកាត់ស្រូវ / បង់រំលស់ប្រចាំខែ)" : "Repayment Term (e.g. After Harvest / Monthly)"}
              </label>
              <input
                type="text"
                value={legacyForm.repaymentNote}
                onChange={(e) => setLegacyForm({ ...legacyForm, repaymentNote: e.target.value })}
                placeholder={isKm ? "ឧ. សងក្រោយច្រូតកាត់ស្រូវ ឬបង់ $100/ខែ" : "e.g. After rice harvest or $100/month"}
                className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs"
              />
            </div>
            <div>
              <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
                {isKm ? "ការប្រាក់ %/ខែ (0=គ្មាន)" : "Monthly Int. % (0=None)"}
              </label>
              <input
                type="number"
                step="0.1"
                min="0"
                max="15"
                value={legacyForm.interestRateMonthly}
                onChange={(e) =>
                  setLegacyForm({ ...legacyForm, interestRateMonthly: e.target.value })
                }
                className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs font-bold"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              disabled={savingLegacy}
              onClick={() => setAddModalOpen(false)}
            >
              {isKm ? "បោះបង់" : "Cancel"}
            </Button>
            <Button
              type="submit"
              disabled={savingLegacy}
              className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
            >
              <FiPlus size={14} />{" "}
              {savingLegacy
                ? isKm
                  ? "កំពុងរក្សាទុក..."
                  : "Saving..."
                : isKm
                  ? "រក្សាទុកចូលសៀវភៅជំពាក់"
                  : "Save to Credit Book"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* FULL CAMBODIAN DEBIT / CREDIT BOOK & DUAL-CURRENCY SETTLEMENT MODAL */}
      <Modal
        open={Boolean(activeAccount)}
        onClose={() => !payBusy && !savingTerm && setActiveAccKey(null)}
        size="xl"
        title={activeAccount?.name || ""}
        subtitle={
          activeAccount
            ? [
                activeAccount.phone,
                activeAccount.siteLocation,
                activeAccount.oldestUnpaidDays > 0
                  ? `${isKm ? "អាយុបំណុល" : "Age"}: ${formatDebtAgeHuman(activeAccount.oldestUnpaidDays, isKm)}`
                  : null,
              ]
                .filter(Boolean)
                .join(" • ")
            : ""
        }
      >
        {activeAccount && (
          <div className="space-y-4 text-xs sm:text-sm">
            {/* Top Summary Banner */}
            <div className="grid grid-cols-3 gap-2 p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-center tabular-nums">
              <div>
                <div className="text-[10.5px] font-bold text-slate-400">
                  {isKm ? "ឥណពន្ធសរុប (Debit)" : "Total Debit"}
                </div>
                <div className="text-base font-black text-slate-900 dark:text-white">
                  {fmt(activeAccount.totalDebitUsd)}
                </div>
              </div>
              <div>
                <div className="text-[10.5px] font-bold text-slate-400">
                  {isKm ? "បានសងសរុប (Credit)" : "Total Credit Paid"}
                </div>
                <div className="text-base font-black text-emerald-600 dark:text-emerald-400">
                  {fmt(activeAccount.totalCreditPaidUsd)}
                </div>
              </div>
              <div>
                <div className="text-[10.5px] font-bold text-slate-400">
                  {isKm ? "សមតុល្យនៅជំពាក់" : "Balance Due"}
                </div>
                <div
                  className={`text-base font-black ${
                    activeAccount.balanceDueUsd > 0.009
                      ? "text-rose-600 dark:text-rose-400"
                      : "text-emerald-600 dark:text-emerald-400"
                  }`}
                >
                  {fmt(activeAccount.balanceDueUsd)}
                </div>
              </div>
            </div>

            {/* 4 Tabs */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
              {[
                { id: "ledger", label: isKm ? "📒 ឥណពន្ធ / ឥណទាន" : "📒 Debit/Credit" },
                { id: "pay", label: isKm ? "💵 បង់សង USD+រៀល" : "💵 Pay (USD+KHR)" },
                { id: "terms", label: isKm ? "📅 ថ្ងៃសន្យា & អ្នកធានា" : "📅 Promise & Notes" },
                { id: "docs", label: isKm ? "📄 លិខិត & ទារបំណុល" : "📄 Docs & Remind" },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setBookTab(t.id)}
                  className={`py-2 px-2 rounded-lg text-[11px] sm:text-xs font-extrabold transition cursor-pointer ${
                    bookTab === t.id
                      ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-sm"
                      : "text-slate-600 dark:text-slate-300"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* TAB 1: TRUE RUNNING DEBIT / CREDIT BALANCE TABLE */}
            {bookTab === "ledger" && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto max-h-80 custom-scroll">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[10.5px] font-bold text-slate-500 sticky top-0">
                      <th className="p-2.5">{isKm ? "ថ្ងៃខែឆ្នាំ" : "Date"}</th>
                      <th className="p-2.5">{isKm ? "បរិយាយ (ទំនិញ / ការសង)" : "Description"}</th>
                      <th className="p-2.5 text-right">{isKm ? "ឥណពន្ធ (+)" : "Debit (+)"}</th>
                      <th className="p-2.5 text-right">{isKm ? "ឥណទាន (−)" : "Credit (−)"}</th>
                      <th className="p-2.5 text-right">{isKm ? "សមតុល្យ" : "Balance"}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                    {activeAccount.ledgerEntries.map((ev) => (
                      <tr key={ev.id}>
                        <td className="p-2.5 whitespace-nowrap font-mono text-[11px] text-slate-500">
                          {String(ev.at || "").slice(0, 10)}
                        </td>
                        <td className="p-2.5">
                          <div className="font-bold text-slate-900 dark:text-white">
                            {ev.description}
                          </div>
                          <div className="text-[10px] font-mono text-slate-400">{ev.refCode}</div>
                        </td>
                        <td className="p-2.5 text-right font-bold text-slate-900 dark:text-white">
                          {ev.debitUsd > 0 ? `+${fmt(ev.debitUsd)}` : "—"}
                        </td>
                        <td className="p-2.5 text-right font-bold text-emerald-600 dark:text-emerald-400">
                          {ev.creditUsd > 0 ? `-${fmt(ev.creditUsd)}` : "—"}
                        </td>
                        <td className="p-2.5 text-right font-black text-slate-900 dark:text-white">
                          {fmt(ev.runningBalanceUsd)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* TAB 2: DUAL-CURRENCY USD + KHR FIFO SETTLEMENT */}
            {bookTab === "pay" && (
              <div className="space-y-3">
                {activeAccount.unpaidOrders.length === 0 ? (
                  <div className="p-6 rounded-2xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 text-center space-y-1">
                    <FiCheckCircle size={26} className="mx-auto text-emerald-600" />
                    <div className="font-extrabold text-emerald-700 dark:text-emerald-300">
                      {isKm ? "គណនីនេះបានសងដាច់ ១០០% រួចរាល់!" : "Debt fully settled!"}
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                        {isKm
                          ? `អាចបង់លាយគ្នាទាំង ដុល្លារ ($) និង រៀល (៛) — អត្រា $1 = ${exchangeRate.toLocaleString()}៛`
                          : `Supports mixed USD + KHR payment ($1 = ${exchangeRate.toLocaleString()}៛)`}
                      </span>
                      <div className="flex items-center gap-1">
                        {[0.25, 0.5, 1].map((pct) => (
                          <button
                            key={pct}
                            type="button"
                            onClick={() => {
                              setPayUsdInput(String(round2(activeAccount.balanceDueUsd * pct)));
                              setPayKhrInput("");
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

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-500 mb-1">
                          {isKm ? "ទទួលប្រាក់ដុល្លារ ($ USD)" : "Amount USD ($)"}
                        </label>
                        <input
                          type="number"
                          step="any"
                          min="0"
                          value={payUsdInput}
                          onChange={(e) => setPayUsdInput(e.target.value)}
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
                          value={payKhrInput}
                          onChange={(e) => setPayKhrInput(e.target.value)}
                          placeholder="0"
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm font-extrabold"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-500 mb-1">
                          {isKm ? "វិធីទូទាត់" : "Method"}
                        </label>
                        <select
                          value={payMethod}
                          onChange={(e) => setPayMethod(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm font-bold"
                        >
                          <option value="cash">{isKm ? "សាច់ប្រាក់ (Cash)" : "Cash"}</option>
                          <option value="bank">{isKm ? "ABA KHQR / ធនាគារ" : "ABA KHQR / Bank"}</option>
                        </select>
                      </div>
                    </div>

                    {combinedPayUsd > 0 && (
                      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5 text-xs">
                        <div className="flex items-center justify-between font-extrabold">
                          <span>{isKm ? "សរុបទឹកប្រាក់បង់លើកនេះ" : "Total Payment Applied"}</span>
                          <span className="text-emerald-600 dark:text-emerald-400 text-sm tabular-nums">
                            {fmt(combinedPayUsd)} ({fmtKHR(combinedPayUsd)})
                          </span>
                        </div>
                        {fifoPreview?.allocations?.map((al) => (
                          <div
                            key={al.orderId}
                            className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums"
                          >
                            <span className="font-mono font-bold">{al.orderId}</span>
                            <span>
                              +{fmt(al.applyUsd)} ({al.willSettle ? (isKm ? "ដាច់" : "Cleared") : `${isKm ? "សល់" : "Left"} ${fmt(al.remainingAfterUsd)}`})
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {payMethod === "bank" && combinedPayUsd > 0 && (
                      <button
                        type="button"
                        onClick={() => setKhqrOpen(true)}
                        className="w-full py-2.5 px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer transition"
                      >
                        <FiSmartphone size={14} />{" "}
                        {isKm
                          ? `បង្ហាញ KHQR ស្កេនសងបំណុល (${fmt(combinedPayUsd)})`
                          : `Show Live KHQR (${fmt(combinedPayUsd)})`}
                      </button>
                    )}

                    <input
                      type="text"
                      value={payNote}
                      onChange={(e) => setPayNote(e.target.value)}
                      placeholder={isKm ? "ចំណាំ (ឧ. សងក្រោយលក់ស្រូវ / វេរ ABA...)" : "Note (e.g. Harvest installment / ABA ref...)"}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-xs"
                    />

                    <div className="flex justify-end gap-2">
                      <Button variant="secondary" onClick={() => setActiveAccKey(null)} disabled={payBusy}>
                        {isKm ? "បិទ" : "Close"}
                      </Button>
                      <Button
                        variant="success"
                        loading={payBusy}
                        onClick={() => handleConfirmDualCurrencyPay()}
                      >
                        {isKm ? "បញ្ជាក់ការបង់សង (FIFO)" : "Confirm FIFO Payment"}
                      </Button>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* TAB 3: PROMISE DATE, GUARANTOR & FOLLOW-UP LOG */}
            {bookTab === "terms" && (
              <form onSubmit={handleSaveTermsAndFollowUp} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 mb-1 flex items-center gap-1">
                      <FiCalendar size={12} /> {isKm ? "ថ្ងៃសន្យាសងប្រាក់ (Promise Date)" : "Promised Pay Date"}
                    </label>
                    <input
                      type="date"
                      value={termDueDate}
                      onChange={(e) => setTermDueDate(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 mb-1">
                      {isKm ? "ការប្រាក់ព្រមព្រៀង %/ខែ (0 = គ្មាន)" : "Agreed Monthly Interest % (0 = None)"}
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      max="15"
                      value={termInterestPct}
                      onChange={(e) => setTermInterestPct(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 mb-1 flex items-center gap-1">
                      <FiUserCheck size={12} /> {isKm ? "ឈ្មោះអ្នកធានា" : "Guarantor Name"}
                    </label>
                    <input
                      type="text"
                      value={termGuarantorName}
                      onChange={(e) => setTermGuarantorName(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 mb-1">
                      {isKm ? "លេខទូរស័ព្ទអ្នកធានា" : "Guarantor Phone"}
                    </label>
                    <input
                      type="text"
                      value={termGuarantorPhone}
                      onChange={(e) => setTermGuarantorPhone(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">
                    {isKm ? "លក្ខខណ្ឌសង" : "Repayment Agreement Note"}
                  </label>
                  <input
                    type="text"
                    value={termRepaymentNote}
                    onChange={(e) => setTermRepaymentNote(e.target.value)}
                    placeholder={isKm ? "ឧ. សងក្រោយច្រូតកាត់ស្រូវ..." : "e.g. Repay after harvest..."}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">
                    {isKm ? "បន្ថែមកំណត់ត្រាការទាក់ទងថ្ងៃនេះ (Call / Visit Follow-Up)" : "Log Today's Follow-Up Note"}
                  </label>
                  <input
                    type="text"
                    value={termFollowUpNote}
                    onChange={(e) => setTermFollowUpNote(e.target.value)}
                    placeholder={isKm ? "ឧ. បានទូរស័ព្ទរំលឹក — គាត់សន្យាសងថ្ងៃទី ១៥ ខែក្រោយ..." : "e.g. Called customer — promised next month..."}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm"
                  />
                </div>
                <div className="flex justify-end">
                  <Button
                    type="submit"
                    disabled={savingTerm}
                    className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
                  >
                    {savingTerm ? "..." : isKm ? "រក្សាទុកព័ត៌មាន & ការទាក់ទង" : "Save Terms & Follow-Up"}
                  </Button>
                </div>
              </form>
            )}

            {/* TAB 4: OFFICIAL DOCUMENTS & POLITE KHMER REMINDER */}
            {bookTab === "docs" && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <Button
                    variant="secondary"
                    onClick={() => printDepotRunningCreditLedger(activeAccount, depotSettings)}
                  >
                    <FiPrinter size={14} />{" "}
                    {isKm ? "បោះពុម្ពតារាង ឥណពន្ធ-ឥណទាន A4" : "Print A4 Debit/Credit Ledger"}
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => printDepotDebtAgreement(activeAccount, depotSettings)}
                  >
                    <FiFileText size={14} />{" "}
                    {isKm ? "បោះពុម្ពលិខិតទទួលស្គាល់បំណុល (ស្នាមមេដៃ)" : "Print Debt Agreement (Thumbprint)"}
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={sharingPngKey === activeAccount.accountKey}
                    onClick={() => handleSharePng(activeAccount)}
                  >
                    <FiImage size={14} />{" "}
                    {isKm ? "ផ្ញើរូបតារាងបំណុល PNG + KHQR" : "Share Statement PNG + KHQR"}
                  </Button>
                  <Button
                    variant="secondary"
                    loading={sendingTgKey === activeAccount.accountKey}
                    onClick={() => handleSendTg(activeAccount)}
                  >
                    <FiSend size={14} /> {isKm ? "ផ្ញើសង្ខេបទៅ Telegram" : "Send Summary to Telegram"}
                  </Button>
                </div>

                {/* Polite Khmer Payment Reminder Preview + 1-Tap Copy */}
                <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-slate-800 dark:text-slate-200">
                      {isKm ? "សាររំលឹកបំណុលគួរសម (សម្រាប់ផ្ញើ Messenger / Telegram / SMS)" : "Polite Khmer Reminder Text"}
                    </span>
                    <Button
                      small
                      variant="secondary"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(
                            formatKhmerCreditReminderText(activeAccount, depotSettings),
                          );
                          setCopiedReminder(true);
                          setTimeout(() => setCopiedReminder(false), 1800);
                          triggerToast?.(
                            isKm ? "បានចម្លងសាររំលឹកបំណុល!" : "Copied reminder text!",
                            "success",
                          );
                        } catch {
                          triggerToast?.("Clipboard unavailable", "error");
                        }
                      }}
                    >
                      {copiedReminder ? <FiCheck size={13} /> : <FiCopy size={13} />}{" "}
                      {copiedReminder ? (isKm ? "បានចម្លង" : "Copied") : isKm ? "ចម្លងសារ" : "Copy"}
                    </Button>
                  </div>
                  <pre className="text-[11.5px] whitespace-pre-wrap font-sans text-slate-700 dark:text-slate-300 leading-relaxed">
                    {formatKhmerCreditReminderText(activeAccount, depotSettings)}
                  </pre>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Live KHQR Modal for Credit Settlement */}
      <DepotKhqrModal
        open={khqrOpen && Boolean(activeAccount)}
        onClose={() => setKhqrOpen(false)}
        amountUsd={combinedPayUsd}
        billNumber={`CR-PAY-${activeAccount?.customerId || "DEBT"}`}
        customerName={activeAccount?.name || ""}
        depotSettings={depotSettings}
        onConfirmPaid={() => handleConfirmDualCurrencyPay("ABA / Bakong KHQR")}
        triggerToast={triggerToast}
      />
    </div>
  );
}
