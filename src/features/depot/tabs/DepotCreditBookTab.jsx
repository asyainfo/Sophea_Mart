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
  FiEdit2,
  FiTrash2,
  FiCamera,
  FiPaperclip,
  FiBluetooth,
  FiX,
  FiMapPin,
  FiShield,
  FiLock,
} from "react-icons/fi";
import Button from "../../../shared/components/ui/Button";
import Modal from "../../../shared/components/ui/Modal";
import ConfirmModal from "../../../shared/components/ui/ConfirmModal";
import CambodiaLocationPicker from "../components/CambodiaLocationPicker";
import DepotCustomerPicker from "../components/DepotCustomerPicker";
import DepotFontSizePicker from "../components/DepotFontSizePicker";
import DepotKhqrModal from "../modals/DepotKhqrModal";
import DepotDebtAgreementModal from "../modals/DepotDebtAgreementModal";
import {
  buildDepotCreditBook,
  CAMBODIA_CREDIT_PERIOD_PRESETS,
  CAMBODIA_GRACE_PERIOD_OPTIONS,
  computeCreditBookMonthlyCollections,
  computeCreditRepaymentPlan,
  computeDueDateFromCreditPeriod,
  CREDIT_AGING_BUCKETS,
  extractDepotCreditMeta,
  formatDebtAgeHuman,
  isLegacyCreditOrder,
  round2,
} from "../utils/depot";
import {
  formatDepotCreditAccountTelegram,
  formatDepotCreditBookSummaryTelegram,
  formatDepotCreditReminderPlainText,
  formatKhmerCreditReminderText,
  printDepotCreditPaymentReceipt,
  printDepotCreditPaymentReceiptBluetooth,
  printDepotRunningCreditLedger,
  shareOrDownloadContractorStatementImage,
  shareOrDownloadCreditPaymentReceiptImage,
  shareOrDownloadDebtAgreementImage,
} from "../utils/printer/creditBook";
import { normalizeDepotSettings } from "../utils/depotSettings";
import {
  connectBluetoothPrinter,
  getPrinterStatus,
  isWebBluetoothSupported,
} from "../../../shared/utils/thermalPrinter";
import { sendTelegramDetailed } from "../../../shared/services/telegram";
import { depotApi } from "../services/depotApi";
import { fmt, fmtKHR, getRuntimeExchangeRate } from "../../../shared/utils/currency";
import { normalizeImageUrl, toCambodiaDateKey } from "../../mart/utils/product";
import { sanitizeCsvCell } from "../../../shared/utils/security";

const PROOF_PHOTO_LABELS = [
  { id: "paper_book", km: "សៀវភៅជំពាក់ចាស់", en: "Old Paper Book" },
  { id: "id_card", km: "អត្តសញ្ញាណប័ណ្ណ", en: "National ID Card" },
  { id: "agreement", km: "លិខិតស្នាមមេដៃ", en: "Thumbprint Agreement" },
  { id: "other", km: "ភស្តុតាងផ្សេងៗ", en: "Other Proof" },
];

function formatInterestRuleBadge(acc, isKm) {
  if (!acc) return "";
  if (acc.interestMode === "fixed_monthly" && acc.interestFixedUsd > 0) {
    return isKm ? `${fmt(acc.interestFixedUsd)}/ខែ` : `${fmt(acc.interestFixedUsd)}/mo`;
  }
  if (acc.interestMode === "custom_usd" && acc.interestFixedUsd > 0) {
    return isKm ? `ការប្រាក់ថេរ ${fmt(acc.interestFixedUsd)}` : `Fixed Int. ${fmt(acc.interestFixedUsd)}`;
  }
  if (acc.interestRateMonthly > 0) {
    return isKm ? `${acc.interestRateMonthly}%/ខែ` : `${acc.interestRateMonthly}%/mo`;
  }
  return "";
}

const EMPTY_LEGACY_FORM = {
  customerId: "",
  customerName: "",
  customerPhone: "",
  siteLocation: "",
  nationalId: "",
  description: "",
  amountUsd: "",
  paidUsd: "0",
  purchaseDate: new Date().toISOString().slice(0, 10),
  dueDate: "",
  creditTermLabel: "",
  gracePeriodDays: "0",
  guarantorName: "",
  guarantorPhone: "",
  interestMode: "percent",
  interestRateMonthly: "0",
  interestFixedUsd: "0",
  repaymentNote: "",
  proofPhotos: [],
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
  isAdmin = false,
  actorEmail = "",
  onSettingsUpdated,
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

  // Record or Edit Old Paper-Book / Manual Credit Entry Modal
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [editingCreditOrder, setEditingCreditOrder] = useState(null);
  const [legacyForm, setLegacyForm] = useState(EMPTY_LEGACY_FORM);
  const [savingLegacy, setSavingLegacy] = useState(false);

  // Edit Debtor Contact Profile Modal (Name / Phone / Village)
  const [editingProfileAccount, setEditingProfileAccount] = useState(null);
  const [profileForm, setProfileForm] = useState({
    customerName: "",
    customerPhone: "",
    siteLocation: "",
  });
  const [savingProfile, setSavingProfile] = useState(false);

  // Safe Delete Confirmation Modal (credit entry, entire legacy account, or payment undo)
  const [deleteConfirm, setDeleteConfirm] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  // Full Debtor Book & Dual-Currency FIFO Settlement Modal
  const [activeAccKey, setActiveAccKey] = useState(null);
  const [bookTab, setBookTab] = useState("ledger"); // "ledger" | "pay" | "terms" | "docs"
  const [payUsdInput, setPayUsdInput] = useState("");
  const [payKhrInput, setPayKhrInput] = useState("");
  const [payDateInput, setPayDateInput] = useState(() => toCambodiaDateKey(new Date()));
  const [payMethod, setPayMethod] = useState("cash");
  const [payNote, setPayNote] = useState("");
  const [includeInterestOnPay, setIncludeInterestOnPay] = useState(false);
  const [payInterestOverride, setPayInterestOverride] = useState("0");
  const [payAllocationMode, setPayAllocationMode] = useState("interest_first"); // "interest_first" | "principal_first" | "interest_only"
  const [payBusy, setPayBusy] = useState(false);
  const [khqrOpen, setKhqrOpen] = useState(false);
  const [agreementModalState, setAgreementModalState] = useState(null);

  const openAgreementModal = (acc, docMode = "agreement", settlementContext = null) => {
    if (!acc) return;
    setAgreementModalState({
      accountKey: acc.accountKey,
      fallbackAccount: acc,
      docMode,
      settlementContext,
    });
  };

  // Promise Date, Cambodian Credit Period, Grace Period, National ID, Flexible Per-Customer Interest & Guarantor
  const [termDueDate, setTermDueDate] = useState("");
  const [termCreditPeriodLabel, setTermCreditPeriodLabel] = useState("");
  const [termNationalId, setTermNationalId] = useState("");
  const [termGraceDays, setTermGraceDays] = useState("0");
  const [termGuarantorName, setTermGuarantorName] = useState("");
  const [termGuarantorPhone, setTermGuarantorPhone] = useState("");
  const [termInterestMode, setTermInterestMode] = useState("percent");
  const [termInterestPct, setTermInterestPct] = useState("0");
  const [termInterestFixedUsd, setTermInterestFixedUsd] = useState("0");
  const [termLockAccruedInterest, setTermLockAccruedInterest] = useState(true);
  const [termRepaymentNote, setTermRepaymentNote] = useState("");
  const [termFollowUpNote, setTermFollowUpNote] = useState("");
  const [savingTerm, setSavingTerm] = useState(false);

  const [sharingPngKey, setSharingPngKey] = useState(null);
  const [sharingAgreementKey, setSharingAgreementKey] = useState(null);
  const [sendingTgKey, setSendingTgKey] = useState(null);
  const [sendingMonthlyTg, setSendingMonthlyTg] = useState(false);
  const [copiedReminder, setCopiedReminder] = useState(false);

  // Instant Installment Payment Receipt Modal + Bluetooth Thermal / PNG Share
  const [paymentReceipt, setPaymentReceipt] = useState(null);
  const [receiptPngBusy, setReceiptPngBusy] = useState(false);
  const [receiptBtBusy, setReceiptBtBusy] = useState(false);
  const btSupported = isWebBluetoothSupported();

  // Proof Photos (Paper Book / ID Card / Thumbprint Agreement) Upload & Lightbox
  const [proofLabel, setProofLabel] = useState(PROOF_PHOTO_LABELS[0].km);
  const [uploadingProof, setUploadingProof] = useState(false);
  const [lightboxPhoto, setLightboxPhoto] = useState(null);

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

  const statusCounts = useMemo(() => {
    let unpaid = 0;
    let overdue_promise = 0;
    let legacy = 0;
    let settled = 0;
    for (const acc of creditBook.accounts) {
      const openBal = Number(acc.totalPayableWithInterestUsd ?? acc.balanceDueUsd ?? 0);
      if (openBal > 0.009) unpaid += 1;
      else settled += 1;
      if (acc.isPromiseOverdue) overdue_promise += 1;
      if (acc.hasLegacyDebt) legacy += 1;
    }
    return {
      unpaid,
      overdue_promise,
      legacy,
      settled,
      all: creditBook.accounts.length,
    };
  }, [creditBook.accounts]);

  const filteredAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return creditBook.accounts.filter((acc) => {
      const openBal = Number(acc.totalPayableWithInterestUsd ?? acc.balanceDueUsd ?? 0);
      if (statusFilter === "unpaid" && openBal <= 0.009) return false;
      if (statusFilter === "settled" && openBal > 0.009) return false;
      if (statusFilter === "overdue_promise" && !acc.isPromiseOverdue) return false;
      if (statusFilter === "legacy" && !acc.hasLegacyDebt) return false;

      if (agingFilter !== "all") {
        if (openBal <= 0.009 || acc.agingBucket.id !== agingFilter) return false;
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

  const resolvedAgreementAccount = useMemo(() => {
    if (!agreementModalState) return null;
    return (
      creditBook.accounts.find((a) => a.accountKey === agreementModalState.accountKey) ||
      agreementModalState.fallbackAccount ||
      null
    );
  }, [agreementModalState, creditBook.accounts]);

  // Combined USD + KHR Payment Total + Optional Agreed Interest Breakdown
  const combinedPayUsd = useMemo(() => {
    const u = Math.max(0, Number(payUsdInput || 0));
    const k = Math.max(0, Number(payKhrInput || 0));
    return round2(u + k / Math.max(1000, exchangeRate));
  }, [payUsdInput, payKhrInput, exchangeRate]);

  const effectiveInterestToPay = useMemo(() => {
    if (!includeInterestOnPay) return 0;
    return round2(Math.max(0, Number(payInterestOverride || 0)));
  }, [includeInterestOnPay, payInterestOverride]);

  const targetPayTotalUsd = useMemo(() => {
    if (!activeAccount) return 0;
    return round2(activeAccount.balanceDueUsd + effectiveInterestToPay);
  }, [activeAccount, effectiveInterestToPay]);

  const quickPctBaseUsd = useMemo(() => {
    if (!activeAccount) return 0;
    if (payAllocationMode === "interest_only") return effectiveInterestToPay;
    if (payAllocationMode === "principal_first") return activeAccount.balanceDueUsd;
    return targetPayTotalUsd;
  }, [activeAccount, payAllocationMode, effectiveInterestToPay, targetPayTotalUsd]);

  const repayPlan = useMemo(() => {
    if (!activeAccount) return null;
    return computeCreditRepaymentPlan({
      unpaidOrders: activeAccount.unpaidOrders,
      amountUsd: combinedPayUsd,
      agreedInterestUsd: effectiveInterestToPay,
      allocationMode: payAllocationMode,
    });
  }, [activeAccount, combinedPayUsd, effectiveInterestToPay, payAllocationMode]);

  const openDebtorBook = (acc, initialTab = "ledger") => {
    setActiveAccKey(acc.accountKey);
    setBookTab(initialTab);
    const hasAccruedInt = Number(acc.accruedInterestUsd || 0) > 0.009;
    setIncludeInterestOnPay(hasAccruedInt);
    setPayInterestOverride(hasAccruedInt ? String(acc.accruedInterestUsd) : "0");
    setPayAllocationMode(hasAccruedInt ? "interest_first" : "principal_first");
    // Leave pay input empty so staff intentionally pick 25%/50%/100% or custom partial amount (prevents accidental 100% payoff!)
    setPayUsdInput("");
    setPayKhrInput("");
    setPayDateInput(todayKey);
    setPayMethod("cash");
    setPayNote("");
    setTermDueDate(acc.nextDueDate || "");
    setTermCreditPeriodLabel(acc.creditTermLabel || "");
    setTermNationalId(acc.nationalId || "");
    setTermGraceDays(String(acc.gracePeriodDays || 0));
    setTermGuarantorName(acc.guarantorName || "");
    setTermGuarantorPhone(acc.guarantorPhone || "");
    setTermInterestMode(acc.interestMode || "percent");
    setTermInterestPct(String(acc.interestRateMonthly || 0));
    setTermInterestFixedUsd(String(acc.interestFixedUsd || 0));
    setTermLockAccruedInterest(true);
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
    if (payAllocationMode === "interest_only" && effectiveInterestToPay <= 0.009) {
      triggerToast?.(
        isKm
          ? "គ្មានការប្រាក់សម្រាប់បង់ទេ — សូមជ្រើស «កាត់ប្រាក់ដើមមុន» ឬបញ្ចូលតម្លៃការប្រាក់!"
          : "No interest amount to pay — choose Principal First or enter agreed interest!",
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
      const accruedBeforeUsd = round2(Number(activeAccount.accruedInterestUsd || 0));
      const interestWaivedUsd =
        accruedBeforeUsd > 0.009 && effectiveInterestToPay < accruedBeforeUsd - 0.009
          ? round2(accruedBeforeUsd - effectiveInterestToPay)
          : 0;
      const waiverLabel =
        interestWaivedUsd > 0.009 ? `[អនុគ្រោះការប្រាក់ -$${interestWaivedUsd.toFixed(2)}]` : "";
      const fullNote = [payNote.trim() || overrideNote, mixLabel, waiverLabel]
        .filter(Boolean)
        .join(" ");
      const chosenPayDate = /^\d{4}-\d{2}-\d{2}$/.test(String(payDateInput || "").trim())
        ? String(payDateInput).trim()
        : todayKey;

      const prevTotalDueUsd = round2(activeAccount.balanceDueUsd + effectiveInterestToPay);
      const res = await depotApi.recordCreditSettlementWithInterest({
        unpaidOrders: activeAccount.unpaidOrders,
        amountUsd: combinedPayUsd,
        agreedInterestUsd: effectiveInterestToPay,
        allocationMode: payAllocationMode,
        settlementDateKey: chosenPayDate,
        paymentMethod: payMethod,
        referenceNote: fullNote || "បង់សងបំណុល FIFO",
        actorEmail,
      });
      if (res.error) {
        triggerToast?.(res.error.message || "Payment failed", "error");
        return;
      }
      const interestPaid = Number(res.interestPaidUsd || 0);
      const principalPaid = Number(res.principalPaidUsd || 0);
      const nextRemainingPrincipal = Number(res.remainingPrincipalAfterUsd ?? Math.max(0, activeAccount.balanceDueUsd - principalPaid));
      const nextRemainingInterest = Number(res.nextCarriedInterestUsd ?? Math.max(0, effectiveInterestToPay - interestPaid));
      const nextRemainingTotal = round2(nextRemainingPrincipal + nextRemainingInterest);
      const settledAll = nextRemainingTotal <= 0.009;
      const receiptObj = {
        receiptId: `CRPAY-${Date.now().toString().slice(-6)}`,
        accountKey: activeAccount.accountKey,
        accountSnapshot: activeAccount,
        paidAt:
          chosenPayDate !== todayKey
            ? `${chosenPayDate}T05:00:00.000Z`
            : new Date().toISOString(),
        customerName: activeAccount.name,
        customerPhone: activeAccount.phone,
        siteLocation: activeAccount.siteLocation,
        paymentMethod: payMethod,
        allocationMode: payAllocationMode,
        note: [
          fullNote || (isKm ? "បង់សងបំណុល FIFO" : "FIFO Credit Payment"),
          interestPaid > 0.009 ? `(${isKm ? "ការប្រាក់" : "interest"} ${fmt(interestPaid)})` : "",
        ]
          .filter(Boolean)
          .join(" "),
        previousBalanceUsd: prevTotalDueUsd,
        paidUsd: Number(res.appliedUsd || 0),
        interestPaidUsd: interestPaid,
        principalPaidUsd: principalPaid,
        interestWaivedUsd,
        remainingPrincipalUsd: nextRemainingPrincipal,
        remainingInterestUsd: nextRemainingInterest,
        remainingBalanceUsd: nextRemainingTotal,
        settledAll,
        allocations: res.allocations || [],
      };
      setPayUsdInput("");
      setPayKhrInput("");
      setPayNote("");
      setPayInterestOverride(String(nextRemainingInterest));
      setIncludeInterestOnPay(nextRemainingInterest > 0.009);
      setBookTab("ledger");
      setPaymentReceipt(receiptObj);
      triggerToast?.(
        settledAll
          ? isKm
            ? `${activeAccount.name} បានសងផ្តាច់ ១០០% (${fmt(res.appliedUsd)}) — ផ្ទេរទៅផ្ទាំង «សងដាច់ហើយ»!`
            : `${activeAccount.name} settled 100% (${fmt(res.appliedUsd)}) — moved to Settled tab!`
          : isKm
            ? `បានកត់ត្រាសង ${fmt(res.appliedUsd)} (ការប្រាក់ ${fmt(interestPaid)} + ប្រាក់ដើម ${fmt(principalPaid)}) → នៅជំពាក់សរុប ${fmt(nextRemainingTotal)}!`
            : `Recorded ${fmt(res.appliedUsd)} (Interest ${fmt(interestPaid)} + Principal ${fmt(principalPaid)}) → Remaining ${fmt(nextRemainingTotal)}!`,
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
    const targetOrders = activeAccount.unpaidOrders.length
      ? activeAccount.unpaidOrders
      : activeAccount.allOrders;
    if (!targetOrders.length) return;
    setSavingTerm(true);
    try {
      const safeMode =
        termInterestMode === "fixed_monthly" || termInterestMode === "custom_usd"
          ? termInterestMode
          : "percent";
      const nextPct = safeMode === "percent" ? Math.max(0, Number(termInterestPct || 0)) : 0;
      const nextFixed = safeMode !== "percent" ? Math.max(0, round2(Number(termInterestFixedUsd || 0))) : 0;
      const interestChanged =
        safeMode !== (activeAccount.interestMode || "percent") ||
        Math.abs(nextPct - Number(activeAccount.interestRateMonthly || 0)) > 0.001 ||
        Math.abs(nextFixed - Number(activeAccount.interestFixedUsd || 0)) > 0.009;
      const freezeInterestCheckpoint =
        termLockAccruedInterest &&
        interestChanged &&
        Number(activeAccount.accruedInterestUsd || 0) > 0.009
          ? {
              dateKey: todayKey,
              carriedInterestUsd: Number(activeAccount.accruedInterestUsd || 0),
            }
          : null;

      const { error } = await depotApi.updateAccountCreditTerms(
        targetOrders,
        {
          dueDate: termDueDate,
          creditTermLabel: termCreditPeriodLabel.trim(),
          nationalId: termNationalId.trim(),
          gracePeriodDays: Math.max(0, Math.min(365, Math.floor(Number(termGraceDays || 0)))),
          guarantorName: termGuarantorName.trim(),
          guarantorPhone: termGuarantorPhone.trim(),
          interestMode: safeMode,
          interestRateMonthly: nextPct,
          interestFixedUsd: nextFixed,
          repaymentNote: termRepaymentNote.trim(),
        },
        termFollowUpNote,
        { freezeInterestCheckpoint },
      );
      if (error) {
        triggerToast?.(error.message || "Update failed", "error");
        return;
      }
      setTermFollowUpNote("");
      triggerToast?.(
        freezeInterestCheckpoint
          ? isKm
            ? `បានចាក់សោការប្រាក់ ${fmt(freezeInterestCheckpoint.carriedInterestUsd)} ដល់ថ្ងៃនេះ និងអនុវត្តអត្រាថ្មីពីថ្ងៃនេះតទៅ!`
            : `Locked ${fmt(freezeInterestCheckpoint.carriedInterestUsd)} accrued interest to today and applied new rate going forward!`
          : isKm
            ? `បានរក្សាទុកលក្ខខណ្ឌ និងការប្រាក់លើគ្រប់បំណុល (${targetOrders.length}) របស់អតិថិជននេះ!`
            : `Saved interest terms & promise date across ${targetOrders.length} credit(s)!`,
        "success",
      );
      onReload?.(true);
    } finally {
      setSavingTerm(false);
    }
  };

  // 1-Tap Freeze Future Interest: keeps all interest accrued up to today in carriedInterestUsd & sets future monthly rate to 0%
  const handleFreezeFutureInterestNow = async () => {
    if (!activeAccount || savingTerm) return;
    const targetOrders = activeAccount.unpaidOrders.length
      ? activeAccount.unpaidOrders
      : activeAccount.allOrders;
    if (!targetOrders.length) return;
    setSavingTerm(true);
    try {
      const frozenUsd = round2(Number(activeAccount.accruedInterestUsd || 0));
      const { error } = await depotApi.updateAccountCreditTerms(
        targetOrders,
        {
          interestMode: "percent",
          interestRateMonthly: 0,
          interestFixedUsd: 0,
        },
        `ផ្អាកគិតការប្រាក់ថ្មី 0%/ខែ ចាប់ពីថ្ងៃ ${todayKey} (ចាក់សោការប្រាក់ចាស់ ${fmt(frozenUsd)})`,
        {
          freezeInterestCheckpoint: {
            dateKey: todayKey,
            carriedInterestUsd: frozenUsd,
          },
        },
      );
      if (error) {
        triggerToast?.(error.message || "Freeze failed", "error");
        return;
      }
      setTermInterestMode("percent");
      setTermInterestPct("0");
      setTermInterestFixedUsd("0");
      triggerToast?.(
        isKm
          ? `បានផ្អាកការប្រាក់ថ្មី (0%/ខែ) ចាប់ពីថ្ងៃនេះ — រក្សាការប្រាក់ចាស់ ${fmt(frozenUsd)} ទុកដដែល!`
          : `Frozen future interest at 0%/mo from today — kept ${fmt(frozenUsd)} accrued interest intact!`,
        "success",
      );
      onReload?.(true);
    } finally {
      setSavingTerm(false);
    }
  };

  const openAddCreditModal = (prefillAcc = null) => {
    setEditingCreditOrder(null);
    setLegacyForm({
      ...EMPTY_LEGACY_FORM,
      purchaseDate: new Date().toISOString().slice(0, 10),
      customerId: prefillAcc?.customerId ? String(prefillAcc.customerId) : "",
      customerName: prefillAcc?.name || "",
      customerPhone: prefillAcc?.phone || "",
      siteLocation: prefillAcc?.siteLocation || "",
      nationalId: prefillAcc?.nationalId || "",
      creditTermLabel: prefillAcc?.creditTermLabel || "",
      gracePeriodDays: String(prefillAcc?.gracePeriodDays || 0),
      guarantorName: prefillAcc?.guarantorName || "",
      guarantorPhone: prefillAcc?.guarantorPhone || "",
      interestMode: prefillAcc?.interestMode || "percent",
      interestRateMonthly: String(prefillAcc?.interestRateMonthly || 0),
      interestFixedUsd: String(prefillAcc?.interestFixedUsd || 0),
      repaymentNote: prefillAcc?.repaymentNote || "",
    });
    setAddModalOpen(true);
  };

  const openEditCreditEntry = (order) => {
    if (!order) return;
    const meta = extractDepotCreditMeta(order);
    const firstItem = (Array.isArray(order.items) && order.items[0]) || {};
    setEditingCreditOrder(order);
    setLegacyForm({
      customerId: order.customer_id ? String(order.customer_id) : "",
      customerName: order.customer_name || "",
      customerPhone: order.customer_phone || "",
      siteLocation: order.site_location || "",
      nationalId: meta.nationalId || "",
      description: firstItem.name || "",
      amountUsd: String(order.total_usd ?? ""),
      paidUsd: String(order.paid_usd ?? "0"),
      purchaseDate: String(order.created_at || "").slice(0, 10) || new Date().toISOString().slice(0, 10),
      dueDate: meta.dueDate || "",
      creditTermLabel: meta.creditTermLabel || "",
      gracePeriodDays: String(meta.gracePeriodDays || 0),
      guarantorName: meta.guarantorName || "",
      guarantorPhone: meta.guarantorPhone || "",
      interestMode: meta.interestMode || "percent",
      interestRateMonthly: String(meta.interestRateMonthly || 0),
      interestFixedUsd: String(meta.interestFixedUsd || 0),
      repaymentNote: meta.repaymentNote || "",
      proofPhotos: meta.proofPhotos || [],
      notes: order.notes || "",
    });
    setAddModalOpen(true);
  };

  // Upload compressed proof photo inside Add/Edit Credit Entry modal
  const handleUploadFormProofPhoto = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || uploadingProof) return;
    if ((legacyForm.proofPhotos || []).length >= 4) {
      triggerToast?.(
        isKm ? "អាចភ្ជាប់រូបភាពបានអតិបរមា ៤ រូបក្នុង ១ កំណត់ត្រា!" : "Maximum 4 proof photos per entry.",
        "warning",
      );
      return;
    }
    setUploadingProof(true);
    try {
      const { url, error } = await depotApi.uploadCreditProofPhoto(file);
      if (error || !url) {
        triggerToast?.(error?.message || "Photo upload failed", "error");
        return;
      }
      setLegacyForm((prev) => ({
        ...prev,
        proofPhotos: [
          ...(prev.proofPhotos || []),
          { url, label: proofLabel, addedAt: todayKey },
        ],
      }));
      triggerToast?.(
        isKm ? "បានបង្ហោះរូបភស្តុតាងរួចរាល់!" : "Proof photo uploaded!",
        "success",
      );
    } finally {
      setUploadingProof(false);
    }
  };

  const handleRemoveFormProofPhoto = async (idx) => {
    const target = legacyForm.proofPhotos?.[idx];
    setLegacyForm((prev) => ({
      ...prev,
      proofPhotos: (prev.proofPhotos || []).filter((_, i) => i !== idx),
    }));
    if (target?.url && !editingCreditOrder) {
      await depotApi.deleteCreditProofPhotoFromStorage(target.url).catch(() => {});
    }
  };

  // Upload or remove proof photo directly inside an existing Debtor's Credit Book (Tab 3)
  const handleAttachProofToActiveAccount = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !activeAccount || uploadingProof) return;
    const targetOrder = activeAccount.unpaidOrders[0] || activeAccount.allOrders[0];
    if (!targetOrder) return;
    const existing = extractDepotCreditMeta(targetOrder).proofPhotos || [];
    if (existing.length >= 4) {
      triggerToast?.(
        isKm ? "អាចភ្ជាប់រូបភាពបានអតិបរមា ៤ រូប!" : "Maximum 4 proof photos attached.",
        "warning",
      );
      return;
    }
    setUploadingProof(true);
    try {
      const { url, error } = await depotApi.uploadCreditProofPhoto(file);
      if (error || !url) {
        triggerToast?.(error?.message || "Photo upload failed", "error");
        return;
      }
      const nextPhotos = [...existing, { url, label: proofLabel, addedAt: todayKey }];
      const { error: saveErr } = await depotApi.updateCreditMetadata(targetOrder, {
        proofPhotos: nextPhotos,
      });
      if (saveErr) {
        triggerToast?.(saveErr.message || "Failed to link proof photo", "error");
        return;
      }
      triggerToast?.(
        isKm ? "បានភ្ជាប់រូបភស្តុតាងចូលសៀវភៅបំណុលរួចរាល់!" : "Attached proof photo to debt book!",
        "success",
      );
      onReload?.(true);
    } finally {
      setUploadingProof(false);
    }
  };

  const handleDeleteAccountProofPhoto = async (photo) => {
    if (!photo?.url || !activeAccount || !isAdmin) return;
    const targetOrder =
      activeAccount.allOrders.find((o) => o.id === photo.orderId) || activeAccount.allOrders[0];
    if (!targetOrder) return;
    const existing = extractDepotCreditMeta(targetOrder).proofPhotos || [];
    const nextPhotos = existing.filter((p) => p.url !== photo.url);
    const { error } = await depotApi.updateCreditMetadata(targetOrder, {
      proofPhotos: nextPhotos,
    });
    if (error) {
      triggerToast?.(error.message || "Remove failed", "error");
      return;
    }
    await depotApi.deleteCreditProofPhotoFromStorage(photo.url).catch(() => {});
    if (lightboxPhoto?.url === photo.url) setLightboxPhoto(null);
    triggerToast?.(
      isKm ? "បានលុបរូបភស្តុតាងរួចរាល់!" : "Proof photo removed!",
      "success",
    );
    onReload?.(true);
  };

  // Print Installment Payment Receipt via Wireless Bluetooth ESC/POS Printer
  const handlePrintReceiptBluetooth = async (receipt) => {
    if (!receipt || receiptBtBusy) return;
    if (!btSupported) {
      printDepotCreditPaymentReceipt(receipt, { paper: "80mm", depotSettings });
      return;
    }
    setReceiptBtBusy(true);
    try {
      if (!getPrinterStatus().connected) {
        await connectBluetoothPrinter();
      }
      await printDepotCreditPaymentReceiptBluetooth(receipt, { depotSettings });
      triggerToast?.(
        isKm ? "បានបោះពុម្ពបង្កាន់ដៃតាម Bluetooth រួចរាល់!" : "Printed receipt via Bluetooth!",
        "success",
      );
    } catch (err) {
      if (err?.name !== "NotFoundError") {
        triggerToast?.(err?.message || "Bluetooth print failed", "error");
      }
    } finally {
      setReceiptBtBusy(false);
    }
  };

  // Send 1-Tap Monthly Credit Book Executive Summary Report to Telegram
  const handleSendMonthlyCreditSummaryTg = async () => {
    if (sendingMonthlyTg) return;
    setSendingMonthlyTg(true);
    try {
      const monthKey = todayKey.slice(0, 7);
      const monthlyCollections = computeCreditBookMonthlyCollections({
        accounts: creditBook.accounts,
        payments,
        monthKey,
      });
      const text = formatDepotCreditBookSummaryTelegram({
        creditBook,
        monthlyCollections,
        monthKey,
        depotSettings,
      });
      const res = await sendTelegramDetailed(text, "HTML");
      triggerToast?.(
        res.ok
          ? isKm
            ? "បានផ្ញើរបាយការណ៍បញ្ជីជំពាក់ប្រចាំខែទៅ Telegram!"
            : "Sent Monthly Credit Summary to Telegram!"
          : `Telegram: ${res.error || "Check config"}`,
        res.ok ? "success" : "error",
      );
    } finally {
      setSendingMonthlyTg(false);
    }
  };

  const openEditDebtorAction = (acc) => {
    if (!acc) return;
    // If account has a single manual Credit Book entry (CR-...), open full edit immediately!
    if (acc.allOrders.length === 1 && isLegacyCreditOrder(acc.allOrders[0])) {
      openEditCreditEntry(acc.allOrders[0]);
      return;
    }
    setEditingProfileAccount(acc);
    setProfileForm({
      customerName: acc.name || "",
      customerPhone: acc.phone || "",
      siteLocation: acc.siteLocation || "",
    });
  };

  const handleSaveDebtorProfile = async (e) => {
    e.preventDefault();
    if (!editingProfileAccount || savingProfile) return;
    setSavingProfile(true);
    try {
      const { error } = await depotApi.updateDebtorProfileInfo(
        editingProfileAccount,
        profileForm,
        actorEmail,
      );
      if (error) {
        triggerToast?.(error.message || "Update failed", "error");
        return;
      }
      if (!editingProfileAccount.customerId && activeAccKey === editingProfileAccount.accountKey) {
        setActiveAccKey(`name:${String(profileForm.customerName || "").trim().toLowerCase()}`);
      }
      setEditingProfileAccount(null);
      triggerToast?.(
        isKm ? "បានកែសម្រួលព័ត៌មានអតិថិជនរួចរាល់!" : "Updated debtor contact info!",
        "success",
      );
      onReload?.(true);
    } finally {
      setSavingProfile(false);
    }
  };

  const requestDeleteAccountCard = (acc) => {
    if (!acc || !isAdmin) return;
    const onlyLegacy = acc.allOrders.every((o) => isLegacyCreditOrder(o));
    if (onlyLegacy) {
      setDeleteConfirm({
        kind: "orders",
        orders: acc.allOrders,
        title: isKm ? `លុបបញ្ជីជំពាក់របស់ "${acc.name}"?` : `Delete credit book for "${acc.name}"?`,
        message: isKm
          ? `សកម្មភាពនេះនឹងលុបកំណត់ត្រាជំពាក់ ${acc.allOrders.length} ជួរ (សរុប ${fmt(acc.totalDebitUsd)}) និងប្រវត្តិសងប្រាក់ពាក់ព័ន្ធចេញពីបញ្ជីជំពាក់។ មិនប៉ះពាល់វិក្កយបត្រលក់ទេ!`
          : `This permanently deletes ${acc.allOrders.length} manual credit record(s) (${fmt(acc.totalDebitUsd)}) and linked payments. Sales invoices are NOT affected.`,
      });
      return;
    }
    if (acc.allOrders.length === 1) {
      const ord = acc.allOrders[0];
      setDeleteConfirm({
        kind: "orders",
        orders: [ord],
        title: isKm ? `លុបវិក្កយបត្រជំពាក់ #${ord.id}?` : `Delete Credit Invoice #${ord.id}?`,
        message: isKm
          ? `បំណុលនេះភ្ជាប់ជាមួយវិក្កយបត្រលក់ពិត (#${ord.id} • ${fmt(ord.total_usd)})។ ការលុបនឹងលុបទាំងនៅក្នុង «សម្រង់តម្លៃ & វិក្កយបត្រលក់» ផងដែរ!`
          : `This debt is linked to Sales Invoice #${ord.id} (${fmt(ord.total_usd)}). Deleting it removes that invoice from Sales Invoices as well.`,
      });
      return;
    }
    // Multiple mixed entries -> open Ledger so admin picks exact row safely
    openDebtorBook(acc, "ledger");
    triggerToast?.(
      isKm
        ? "គណនីនេះមានច្រើនកំណត់ត្រា — សូមជ្រើសលុបតាមជួរនីមួយៗក្នុងតារាងសៀវភៅបំណុល!"
        : "This account has multiple entries — delete the specific row inside the ledger.",
      "info",
    );
  };

  const requestDeleteSingleOrder = (order) => {
    if (!order || !isAdmin) return;
    const isLegacy = isLegacyCreditOrder(order);
    setDeleteConfirm({
      kind: "orders",
      orders: [order],
      title: isKm
        ? isLegacy
          ? `លុបបំណុលសៀវភៅជំពាក់ #${order.id}?`
          : `លុបវិក្កយបត្រលក់ #${order.id}?`
        : `Delete ${isLegacy ? "Credit Entry" : "Sales Invoice"} #${order.id}?`,
      message: isKm
        ? isLegacy
          ? `លុបបំណុល "${order.customer_name}" ចំនួន ${fmt(order.total_usd)} ចេញពីសៀវភៅជំពាក់ (មិនប៉ះពាល់វិក្កយបត្រលក់ និងស្តុកឃ្លាំងទេ)។`
          : `នេះជាវិក្កយបត្រលក់ពិត (${fmt(order.total_usd)}) — ការលុបនឹងលុបទាំងនៅក្នុង «វិក្កយបត្រលក់» ផងដែរ!`
        : isLegacy
          ? `Delete manual credit entry (${fmt(order.total_usd)}) from Credit Book. Does not touch Sales Invoices or stock.`
          : `This is a real Sales Invoice (${fmt(order.total_usd)}) — deleting removes it from Sales Invoices too.`,
    });
  };

  const requestDeletePayment = (payment) => {
    if (!payment || !activeAccount || !isAdmin) return;
    const linkedOrder = activeAccount.allOrders.find((o) => o.id === payment.order_id);
    if (!linkedOrder) return;
    setDeleteConfirm({
      kind: "payment",
      payment,
      order: linkedOrder,
      title: isKm ? "លុបប្រវត្តិការបង់សងប្រាក់នេះ?" : "Reverse / Delete Payment Record?",
      message: isKm
        ? `លុបការបង់សង ${fmt(payment.amount_usd)} លើ #${linkedOrder.id} — សមតុល្យជំពាក់របស់ "${activeAccount.name}" នឹងត្រឡប់បូកបន្ថែមវិញស្វ័យប្រវត្តិ!`
        : `Delete payment of ${fmt(payment.amount_usd)} on #${linkedOrder.id} — the debtor's balance due will automatically restore.`,
    });
  };

  const handleConfirmDelete = async () => {
    if (!deleteConfirm || deleteBusy) return;
    setDeleteBusy(true);
    try {
      if (deleteConfirm.kind === "payment") {
        const { error } = await depotApi.deleteCreditPayment(
          deleteConfirm.payment,
          deleteConfirm.order,
          actorEmail,
        );
        if (error) {
          triggerToast?.(error.message || "Failed to reverse payment", "error");
          return;
        }
        triggerToast?.(
          isKm
            ? "បានលុបការបង់សង និងស្តារសមតុល្យបំណុលវិញរួចរាល់!"
            : "Payment reversed & balance restored!",
          "success",
        );
      } else if (deleteConfirm.kind === "orders") {
        const targetList = deleteConfirm.orders || [];
        for (const ord of targetList) {
          const { error } = await depotApi.deleteCreditEntry(ord, actorEmail);
          if (error) {
            triggerToast?.(error.message || "Delete failed", "error");
            return;
          }
        }
        if (
          activeAccount &&
          activeAccount.allOrders.every((o) => targetList.some((d) => d.id === o.id))
        ) {
          setActiveAccKey(null);
        }
        triggerToast?.(
          isKm ? "បានលុបកំណត់ត្រាបំណុលរួចរាល់!" : "Credit entry deleted!",
          "success",
        );
      }
      setDeleteConfirm(null);
      onReload?.(true);
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleCreateLegacyCredit = async (e) => {
    e.preventDefault();
    if (savingLegacy) return;
    setSavingLegacy(true);
    try {
      const safeIntMode =
        legacyForm.interestMode === "fixed_monthly" || legacyForm.interestMode === "custom_usd"
          ? legacyForm.interestMode
          : "percent";
      const payload = {
        customerId: legacyForm.customerId || null,
        customerName: legacyForm.customerName,
        customerPhone: legacyForm.customerPhone,
        siteLocation: legacyForm.siteLocation,
        description: legacyForm.description,
        amountUsd: Number(legacyForm.amountUsd || 0),
        paidUsd: Number(legacyForm.paidUsd || 0),
        purchaseDate: legacyForm.purchaseDate,
        dueDate: legacyForm.dueDate,
        nationalId: legacyForm.nationalId,
        creditTermLabel: legacyForm.creditTermLabel,
        gracePeriodDays: Math.max(0, Math.min(365, Math.floor(Number(legacyForm.gracePeriodDays || 0)))),
        guarantorName: legacyForm.guarantorName,
        guarantorPhone: legacyForm.guarantorPhone,
        interestMode: safeIntMode,
        interestRateMonthly: safeIntMode === "percent" ? Number(legacyForm.interestRateMonthly || 0) : 0,
        interestFixedUsd: safeIntMode !== "percent" ? Number(legacyForm.interestFixedUsd || 0) : 0,
        repaymentNote: legacyForm.repaymentNote,
        proofPhotos: legacyForm.proofPhotos || [],
        notes: legacyForm.notes,
        actorEmail,
      };

      const { error } = editingCreditOrder
        ? await depotApi.updateLegacyCreditEntry(editingCreditOrder, payload, actorEmail)
        : await depotApi.recordLegacyCreditEntry(payload);

      if (error) {
        triggerToast?.(error.message || "Failed to save credit entry", "error");
        return;
      }
      const wasEditing = Boolean(editingCreditOrder);
      if (
        wasEditing &&
        !editingCreditOrder.customer_id &&
        activeAccKey === `name:${String(editingCreditOrder.customer_name || "").trim().toLowerCase()}`
      ) {
        setActiveAccKey(`name:${String(legacyForm.customerName || "").trim().toLowerCase()}`);
      }
      setAddModalOpen(false);
      setEditingCreditOrder(null);
      setLegacyForm(EMPTY_LEGACY_FORM);
      triggerToast?.(
        wasEditing
          ? isKm
            ? "បានកែសម្រួលព័ត៌មានបំណុលរួចរាល់!"
            : "Credit entry updated!"
          : isKm
            ? "បានកត់បញ្ចូលបំណុលទៅក្នុងសៀវភៅជំពាក់រួចរាល់!"
            : "Credit entry added to Debt Book!",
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
        accruedInterestUsd: acc.accruedInterestUsd,
        interestRuleLabel: formatInterestRuleBadge(acc, true),
        totalPayableWithInterestUsd: acc.totalPayableWithInterestUsd,
        guarantorName: acc.guarantorName,
        nextDueDate: acc.nextDueDate,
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

  const handleShareAgreementPng = async (acc) => {
    if (!acc || sharingAgreementKey) return;
    setSharingAgreementKey(acc.accountKey);
    try {
      const res = await shareOrDownloadDebtAgreementImage(acc, depotSettings);
      if (res.shared || res.downloaded) {
        triggerToast?.(
          isKm ? "បានបង្កើតរូបលិខិតទទួលស្គាល់បំណុល PNG!" : "Debt Agreement PNG ready!",
          "success",
        );
      }
    } finally {
      setSharingAgreementKey(null);
    }
  };

  const handleSendTg = async (acc) => {
    if (sendingTgKey) return;
    setSendingTgKey(acc.accountKey);
    try {
      const msg = formatDepotCreditAccountTelegram(acc, {
        ageLabel: formatDebtAgeHuman(acc.oldestUnpaidDays, true),
        interestRuleLabel: formatInterestRuleBadge(acc, true),
      });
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

  const [copiedCardReminderKey, setCopiedCardReminderKey] = useState(null);

  const handleCopyCardReminder = async (acc) => {
    if (!acc) return;
    const text = formatDepotCreditReminderPlainText(acc, depotSettings);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCardReminderKey(acc.accountKey);
      setTimeout(() => {
        setCopiedCardReminderKey((prev) => (prev === acc.accountKey ? null : prev));
      }, 2200);
      triggerToast?.(
        isKm
          ? `បានចម្លងសាររំលឹកបំណុល + គណនី ABA (${acc.name}) រួចរាល់ — អាចបិទភ្ជាប់ក្នុង Telegram/Messenger!`
          : `Copied Khmer payment reminder + ABA details (${acc.name})!`,
        "success",
      );
    } catch {
      triggerToast?.(
        isKm ? "មិនអាចចម្លងសារបានទេ សូមសាកម្តងទៀត!" : "Could not copy message to clipboard",
        "error",
      );
    }
  };

  const handleQuickFontScaleChange = async (nextScale) => {
    const merged = normalizeDepotSettings({
      ...(depotSettings || {}),
      print_font_scale: nextScale,
    });
    const res = await depotApi.saveDepotSettings(merged, actorEmail);
    onSettingsUpdated?.(res.settings);
    triggerToast?.(
      isKm
        ? `បានប្តូរទំហំអក្សរលិខិតបំណុល & វិក្កយបត្រជា ${Math.round(nextScale * 100)}%`
        : `Print font size set to ${Math.round(nextScale * 100)}%`,
      "success",
    );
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
          <DepotFontSizePicker
            compact
            value={depotSettings?.print_font_scale}
            onChange={handleQuickFontScaleChange}
          />
          <Button
            small
            variant="secondary"
            loading={sendingMonthlyTg}
            loadingText={isKm ? "កំពុងផ្ញើ..." : "Sending..."}
            onClick={handleSendMonthlyCreditSummaryTg}
            title={isKm ? "ផ្ញើរបាយការណ៍បំណុលប្រចាំខែទៅ Telegram" : "Send Monthly Credit Report to Telegram"}
          >
            <FiSend size={14} /> {isKm ? "របាយការណ៍ប្រចាំខែ TG" : "Monthly Report TG"}
          </Button>
          <Button small variant="secondary" onClick={handleExportCsv} disabled={!filteredAccounts.length}>
            <FiDownload size={14} /> CSV
          </Button>
          <Button
            small
            onClick={() => openAddCreditModal(null)}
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

        {/* Status Tabs + Year Picker + Search (Mobile-Safe) */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 pt-2.5 border-t border-slate-100 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: "unpaid", label: isKm ? "កំពុងជំពាក់" : "Unpaid", count: statusCounts.unpaid },
              { id: "overdue_promise", label: isKm ? "ហួសថ្ងៃសន្យាសង" : "Missed Promise", count: statusCounts.overdue_promise },
              { id: "legacy", label: isKm ? "សៀវភៅចាស់ (1–5ឆ្នាំ)" : "Paper-Book / Legacy", count: statusCounts.legacy },
              { id: "settled", label: isKm ? "សងដាច់ហើយ" : "Settled", count: statusCounts.settled },
              { id: "all", label: isKm ? "ទាំងអស់" : "All", count: statusCounts.all },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setStatusFilter(t.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer inline-flex items-center gap-1.5 ${
                  statusFilter === t.id
                    ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                    : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                }`}
              >
                <span>{t.label}</span>
                <span
                  className={`px-1.5 py-0.2 rounded-md text-[10px] font-black tabular-nums ${
                    statusFilter === t.id
                      ? "bg-white/20 dark:bg-slate-900/15"
                      : t.id === "settled" && t.count > 0
                        ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                        : "bg-slate-200/80 dark:bg-slate-700 text-slate-600 dark:text-slate-300"
                  }`}
                >
                  {t.count}
                </span>
              </button>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full lg:w-auto lg:flex-1 lg:max-w-md justify-end">
            <select
              value={yearFilter}
              onChange={(e) => setYearFilter(e.target.value)}
              className="w-full sm:w-auto min-w-0 px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-xs font-bold outline-none"
            >
              <option value="all">{isKm ? "គ្រប់ឆ្នាំ" : "All Years"}</option>
              {creditBook.summary.years.map((yr) => (
                <option key={yr} value={yr}>
                  {isKm ? `ឆ្នាំ ${yr}` : `Year ${yr}`}
                </option>
              ))}
            </select>
            <div className="relative flex-1 min-w-0">
              <FiSearch size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={isKm ? "ស្វែងរកឈ្មោះ ទូរស័ព្ទ ភូមិ ឬអ្នកធានា..." : "Search debtor, phone, village, guarantor..."}
                className="w-full min-w-0 pl-8 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-xs outline-none focus:border-slate-900 dark:focus:border-slate-400"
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
          const intBadge = formatInterestRuleBadge(acc, isKm);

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
                    {acc.totalPayableWithInterestUsd <= 0.009 && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300 text-[10px] font-extrabold">
                        <FiCheckCircle size={10} /> {isKm ? "សងដាច់ ១០០%" : "Settled 100%"}
                      </span>
                    )}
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
                    {acc.proofPhotos?.length > 0 && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                        <FiPaperclip size={10} /> {acc.proofPhotos.length}{" "}
                        {isKm ? "រូបភស្តុតាង" : "proof"}
                      </span>
                    )}
                    {intBadge && acc.balanceDueUsd > 0.009 && (
                      <span className="px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-500/30 text-[10px] font-extrabold">
                        {intBadge}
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
                    {acc.siteLocation && (
                      <span className="inline-flex items-center gap-1">
                        <FiMapPin size={11} className="shrink-0" /> {acc.siteLocation}
                      </span>
                    )}
                  </div>

                  {(acc.guarantorName || acc.nextDueDate || acc.oldestUnpaidDate) && (
                    <div className="text-[11px] text-slate-500 flex flex-wrap gap-x-3 gap-y-0.5">
                      {acc.oldestUnpaidDate && (
                        <span className="inline-flex items-center gap-1">
                          <FiCalendar size={11} className="shrink-0" /> {isKm ? "តាំងពី" : "Since"}: <strong>{acc.oldestUnpaidDate}</strong>
                        </span>
                      )}
                      {acc.nextDueDate && (
                        <span className={`inline-flex items-center gap-1 ${acc.isPromiseOverdue ? "text-rose-600 dark:text-rose-400 font-bold" : ""}`}>
                          <FiClock size={11} className="shrink-0" /> {isKm ? "សន្យាសង" : "Due"}: <strong>{acc.nextDueDate}</strong>
                        </span>
                      )}
                      {acc.guarantorName && (
                        <span className="inline-flex items-center gap-1">
                          <FiShield size={11} className="shrink-0" /> {isKm ? "អ្នកធានា" : "Guarantor"}: <strong>{acc.guarantorName}</strong>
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
                    <div className="mt-0.5 space-y-0.5">
                      <div className="text-[10px] font-bold text-amber-600 dark:text-amber-400">
                        +{fmt(acc.accruedInterestUsd)} {isKm ? "ការប្រាក់" : "int."}
                      </div>
                      <div className="text-[10px] font-extrabold text-slate-700 dark:text-slate-300 tabular-nums">
                        {isKm ? "រួមការប្រាក់" : "Total"}: {fmt(acc.totalPayableWithInterestUsd)}
                      </div>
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
                    {fmt(acc.totalAllPaidUsd ?? acc.totalCreditPaidUsd)}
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
                {acc.totalPayableWithInterestUsd > 0.009 && (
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
                  onClick={() => openAgreementModal(acc, "agreement")}
                  title={isKm ? "លិខិតទទួលស្គាល់បំណុលដំបូង (អាចលាក់តម្លៃសរុប & ការប្រាក់)" : "Initial Debt Agreement (with option to hide totals & interest)"}
                >
                  <FiFileText size={13} /> {isKm ? "លិខិតបំណុល" : "Agreement"}
                </Button>
                {((acc.totalAllPaidUsd ?? acc.totalCreditPaidUsd) > 0.009 ||
                  acc.totalPayableWithInterestUsd <= 0.009) && (
                  <Button
                    small
                    variant="secondary"
                    onClick={() => openAgreementModal(acc, "settlement")}
                    title={
                      isKm
                        ? "លិខិតសងបំណុល / បិទបំណុល A4 (បង្ហាញថ្ងៃទិញដើម ការប្រាក់ ប្រាក់សង និងផ្តិតមេដៃ)"
                        : "Print A4 Partial Settlement / Full Payoff Thumbprint Certificate"
                    }
                  >
                    <FiCheckCircle size={13} />{" "}
                    {acc.totalPayableWithInterestUsd <= 0.009
                      ? isKm
                        ? "លិខិតបិទបំណុល"
                        : "Payoff Doc"
                      : isKm
                        ? "លិខិតសងប្រាក់"
                        : "Settlement"}
                  </Button>
                )}
                {acc.totalPayableWithInterestUsd > 0.009 && (
                  <Button
                    small
                    variant="secondary"
                    onClick={() => handleCopyCardReminder(acc)}
                    title={
                      isKm
                        ? "ចម្លងសាររំលឹកបំណុល + លេខគណនី ABA សម្រាប់ផ្ញើ Telegram / Messenger"
                        : "Copy Khmer payment reminder + ABA account details"
                    }
                  >
                    {copiedCardReminderKey === acc.accountKey ? (
                      <FiCheck size={13} className="text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <FiCopy size={13} />
                    )}{" "}
                    {copiedCardReminderKey === acc.accountKey
                      ? isKm
                        ? "បានចម្លង"
                        : "Copied"
                      : isKm
                        ? "សាររំលឹក"
                        : "Remind"}
                  </Button>
                )}
                <Button
                  small
                  variant="secondary"
                  loading={sharingPngKey === acc.accountKey}
                  loadingText={isKm ? "កំពុងបង្កើត..." : "PNG..."}
                  onClick={() => handleSharePng(acc)}
                  title="Share PNG + KHQR"
                >
                  <FiImage size={13} /> PNG
                </Button>
                <Button
                  small
                  variant="secondary"
                  loading={sendingTgKey === acc.accountKey}
                  loadingText={isKm ? "កំពុងផ្ញើ..." : "Sending..."}
                  onClick={() => handleSendTg(acc)}
                  title="Telegram"
                >
                  <FiSend size={13} />
                </Button>
                <Button
                  small
                  variant="secondary"
                  onClick={() => openEditDebtorAction(acc)}
                  title={isKm ? "កែសម្រួលព័ត៌មាន" : "Edit Credit / Debtor Info"}
                >
                  <FiEdit2 size={13} />
                </Button>
                {isAdmin && (
                  <Button
                    small
                    variant="secondary"
                    onClick={() => requestDeleteAccountCard(acc)}
                    className="!text-rose-600 dark:!text-rose-400 hover:!bg-rose-50 dark:hover:!bg-rose-500/15"
                    title={isKm ? "លុបបំណុល" : "Delete Credit Entry"}
                  >
                    <FiTrash2 size={13} />
                  </Button>
                )}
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

      {/* RECORD OR EDIT OLD PAPER-BOOK / MANUAL MULTI-YEAR CREDIT MODAL */}
      <Modal
        open={addModalOpen}
        onClose={() => {
          if (savingLegacy) return;
          setAddModalOpen(false);
          setEditingCreditOrder(null);
        }}
        size="lg"
        title={
          editingCreditOrder
            ? isKm
              ? `កែសម្រួលបំណុល #${editingCreditOrder.id}`
              : `Edit Credit Entry #${editingCreditOrder.id}`
            : isKm
              ? "កត់បញ្ចូលបំណុលសៀវភៅចាស់ / ជំពាក់ថ្មី (១–៥ ឆ្នាំ)"
              : "Record Old Paper-Book / Manual Credit Entry"
        }
        subtitle={
          editingCreditOrder
            ? isKm
              ? "កែឈ្មោះ ទូរស័ព្ទ ភូមិ ទឹកប្រាក់ជំពាក់ដើម ថ្ងៃទិញ អ្នកធានា ឬថ្ងៃសន្យាសង (ដាច់ដោយឡែកពីវិក្កយបត្រលក់)"
              : "Edit debtor info, original credit amount, backdated purchase date, guarantor, or terms"
            : isKm
              ? "អាចជ្រើសថ្ងៃទិញកាលពី ១ ដល់ ៥ ឆ្នាំមុន (រក្សាដាច់ដោយឡែកក្នុងបញ្ជីជំពាក់ — មិនបង្ហាញក្នុងវិក្កយបត្រលក់ទេ!)"
              : "Backdate 1–5 years ago cleanly (kept strictly in Credit Book — separate from Sales Invoices)"
        }
      >
        <form onSubmit={handleCreateLegacyCredit} className="space-y-3 text-xs sm:text-sm min-w-0 max-w-full overflow-x-hidden">
          {/* Optional Link Existing Customer */}
          <DepotCustomerPicker
            customers={customers}
            orders={orders}
            selectedCustomerId={legacyForm.customerId}
            customerName={legacyForm.customerName}
            customerPhone={legacyForm.customerPhone}
            siteLocation={legacyForm.siteLocation}
            label={
              isKm
                ? "ជ្រើសពីបញ្ជីអតិថិជន / ប្រវត្តិ (បំពេញឈ្មោះ លេខទូរស័ព្ទ និងទីតាំងស្វ័យប្រវត្តិ)"
                : "Pick from Saved / History Customers (Auto-fills Name, Phone & Location)"
            }
            onSelectCustomer={(entry) => {
              const existingAcc = creditBook.accounts.find(
                (a) =>
                  (entry.id && Number(a.customerId) === Number(entry.id)) ||
                  String(a.name || "").trim().toLowerCase() ===
                    String(entry.name || "").trim().toLowerCase(),
              );
              setLegacyForm((prev) => ({
                ...prev,
                customerId: entry.id ? String(entry.id) : "",
                customerName: entry.name || prev.customerName,
                customerPhone: entry.phone || prev.customerPhone,
                siteLocation: entry.site_location || prev.siteLocation,
                nationalId: existingAcc?.nationalId || prev.nationalId,
                guarantorName: existingAcc?.guarantorName || prev.guarantorName,
                guarantorPhone: existingAcc?.guarantorPhone || prev.guarantorPhone,
                interestMode: existingAcc?.interestMode || prev.interestMode,
                interestRateMonthly: existingAcc
                  ? String(existingAcc.interestRateMonthly || 0)
                  : prev.interestRateMonthly,
                interestFixedUsd: existingAcc
                  ? String(existingAcc.interestFixedUsd || 0)
                  : prev.interestFixedUsd,
                repaymentNote: existingAcc?.repaymentNote || prev.repaymentNote,
              }));
            }}
            onClearCustomer={() =>
              setLegacyForm((prev) => ({
                ...prev,
                customerId: "",
                customerName: "",
                customerPhone: "",
                siteLocation: "",
              }))
            }
            onCustomerSaved={() => onReload?.(true)}
            triggerToast={triggerToast}
          />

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
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {isKm
                  ? "លេខអត្តសញ្ញាណប័ណ្ណកូនបំណុល (ជម្រើស — បង្ហាញលើលិខិតកិច្ចសន្យាផ្លូវការ)"
                  : "Debtor National ID No. (Optional — Printed on Official Debt Agreement)"}
              </label>
              <input
                type="text"
                value={legacyForm.nationalId}
                onChange={(e) => setLegacyForm({ ...legacyForm, nationalId: e.target.value })}
                placeholder={isKm ? "ឧ. ០១២៣៤៥៦៧៨ (ទុកទំនេរដើម្បីសរសេរដៃលើក្រដាសបាន)" : "e.g. 012345678 (optional)"}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm font-mono"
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

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 min-w-0">
            <div className="min-w-0">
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
                className="w-full min-w-0 max-w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm font-black"
              />
            </div>
            <div className="min-w-0">
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {editingCreditOrder
                  ? isKm
                    ? "បានសងរួច ($ USD)"
                    : "Already Paid ($)"
                  : isKm
                    ? "ធ្លាប់បានសងមុនខ្លះ ($ USD)"
                    : "Already Paid Before ($)"}
              </label>
              <input
                type="number"
                step="any"
                min="0"
                disabled={Boolean(editingCreditOrder)}
                value={legacyForm.paidUsd}
                onChange={(e) => setLegacyForm({ ...legacyForm, paidUsd: e.target.value })}
                className={`w-full min-w-0 max-w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-base sm:text-sm font-bold text-emerald-600 ${
                  editingCreditOrder
                    ? "bg-slate-100 dark:bg-slate-800/70 opacity-75 cursor-not-allowed"
                    : "bg-white dark:bg-slate-950"
                }`}
              />
            </div>
            <div className="min-w-0 overflow-hidden">
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {isKm ? "ថ្ងៃទិញជំពាក់ដើម (អាច ១–៥ ឆ្នាំមុន)" : "Original Purchase Date"}
              </label>
              <input
                type="date"
                value={legacyForm.purchaseDate}
                onChange={(e) => setLegacyForm({ ...legacyForm, purchaseDate: e.target.value })}
                className="block w-full min-w-0 max-w-full appearance-none px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm font-bold"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 min-w-0 overflow-hidden">
            {/* Standard Cambodian Credit Period Quick Chips (Auto-computes Due Date) */}
            <div className="sm:col-span-3 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <span className="text-[10.5px] font-extrabold text-slate-600 dark:text-slate-300">
                  {isKm ? "ជ្រើសរយៈពេលជំពាក់ស្តង់ដារកម្ពុជា (គណនាថ្ងៃសងស្វ័យប្រវត្តិ)៖" : "Standard Cambodian Credit Period (Auto-sets Due Date):"}
                </span>
                {legacyForm.creditTermLabel && (
                  <span className="text-[10px] font-bold text-amber-700 dark:text-amber-400">
                    {legacyForm.creditTermLabel}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {CAMBODIA_CREDIT_PERIOD_PRESETS.map((p) => {
                  const active = legacyForm.creditTermLabel === (isKm ? p.km : p.en) || legacyForm.creditTermLabel === p.km;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() =>
                        setLegacyForm((prev) => ({
                          ...prev,
                          creditTermLabel: p.km,
                          dueDate: computeDueDateFromCreditPeriod(prev.purchaseDate, p.days),
                        }))
                      }
                      className={`px-2 py-1 rounded-lg text-[10.5px] font-bold border transition cursor-pointer ${
                        active
                          ? "bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white"
                          : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-slate-400"
                      }`}
                    >
                      {isKm ? p.km : p.en}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="min-w-0 overflow-hidden">
              <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
                {isKm ? "ថ្ងៃសន្យាសង (ជម្រើស)" : "Promised Pay Date"}
              </label>
              <input
                type="date"
                value={legacyForm.dueDate}
                onChange={(e) => setLegacyForm({ ...legacyForm, dueDate: e.target.value })}
                className="block w-full min-w-0 max-w-full appearance-none px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs font-bold"
              />
            </div>
            <div className="min-w-0">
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
            <div className="sm:col-span-3">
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

            {/* Flexible Per-Customer Interest Rate / Custom Price */}
            <div className="sm:col-span-3 pt-2 border-t border-slate-200/80 dark:border-slate-800 space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
                    {isKm ? "របៀបគិតការប្រាក់ (តាមអតិថិជនម្នាក់ៗ)" : "Interest Type (Per Customer)"}
                  </label>
                  <select
                    value={legacyForm.interestMode}
                    onChange={(e) =>
                      setLegacyForm({
                        ...legacyForm,
                        interestMode: e.target.value,
                      })
                    }
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs font-bold"
                  >
                    <option value="percent">
                      {isKm ? "គិតជា % ប្រចាំខែ (0% = គ្មានការប្រាក់)" : "Monthly % (0% = Interest-Free)"}
                    </option>
                    <option value="fixed_monthly">
                      {isKm ? "តម្លៃការប្រាក់ថេរ $/ខែ (Fixed $/Month)" : "Fixed Monthly $ / Month"}
                    </option>
                    <option value="custom_usd">
                      {isKm ? "កំណត់តម្លៃការប្រាក់សរុប ($ Fixed)" : "Custom Lump-Sum Interest ($)"}
                    </option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
                    {legacyForm.interestMode === "percent"
                      ? isKm
                        ? "អត្រាការប្រាក់ (%/ខែ)"
                        : "Monthly Rate (%/mo)"
                      : legacyForm.interestMode === "fixed_monthly"
                        ? isKm
                          ? "តម្លៃការប្រាក់ក្នុង ១ ខែ ($ USD)"
                          : "Fixed Interest / Month ($)"
                        : isKm
                          ? "តម្លៃការប្រាក់សរុបព្រមព្រៀង ($ USD)"
                          : "Agreed Total Interest ($)"}
                  </label>
                  {legacyForm.interestMode === "percent" ? (
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      max="30"
                      value={legacyForm.interestRateMonthly}
                      onChange={(e) =>
                        setLegacyForm({ ...legacyForm, interestRateMonthly: e.target.value })
                      }
                      className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs font-extrabold"
                    />
                  ) : (
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={legacyForm.interestFixedUsd}
                      onChange={(e) =>
                        setLegacyForm({ ...legacyForm, interestFixedUsd: e.target.value })
                      }
                      placeholder="0.00"
                      className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs font-extrabold"
                    />
                  )}
                </div>
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
                    {isKm ? "ថ្ងៃអនុគ្រោះគ្មានការប្រាក់" : "Interest-Free Grace Period"}
                  </label>
                  <select
                    value={legacyForm.gracePeriodDays}
                    onChange={(e) =>
                      setLegacyForm({ ...legacyForm, gracePeriodDays: e.target.value })
                    }
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs font-bold"
                  >
                    {CAMBODIA_GRACE_PERIOD_OPTIONS.map((g) => (
                      <option key={g.days} value={String(g.days)}>
                        {isKm ? g.km : g.en}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] font-bold text-slate-400">
                  {isKm ? "ជ្រើសរហ័ស៖" : "Quick:"}
                </span>
                {legacyForm.interestMode === "percent"
                  ? [0, 1, 1.5, 2, 3].map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() =>
                          setLegacyForm({ ...legacyForm, interestRateMonthly: String(r) })
                        }
                        className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold cursor-pointer transition ${
                          Number(legacyForm.interestRateMonthly) === r
                            ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                            : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                        }`}
                      >
                        {r === 0 ? (isKm ? "0% គ្មាន" : "0% Free") : `${r}%`}
                      </button>
                    ))
                  : [0, 5, 10, 20, 50].map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() =>
                          setLegacyForm({ ...legacyForm, interestFixedUsd: String(v) })
                        }
                        className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold cursor-pointer transition ${
                          Number(legacyForm.interestFixedUsd) === v
                            ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                            : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                        }`}
                      >
                        {v === 0 ? (isKm ? "$0 គ្មាន" : "$0 Free") : `$${v}`}
                      </button>
                    ))}
              </div>
            </div>
          </div>

          {/* Photo Proof Attachment (Old Paper Book / ID Card / Thumbprint Agreement) */}
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-extrabold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <FiCamera size={13} />{" "}
                {isKm
                  ? `រូបភាពភស្តុតាង (សៀវភៅចាស់ / អត្តសញ្ញាណប័ណ្ណ / ស្នាមមេដៃ) (${(legacyForm.proofPhotos || []).length}/4)`
                  : `Proof Photos (Paper Book / ID / Thumbprint) (${(legacyForm.proofPhotos || []).length}/4)`}
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <select
                  value={proofLabel}
                  onChange={(e) => setProofLabel(e.target.value)}
                  className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-[11px] font-bold"
                >
                  {PROOF_PHOTO_LABELS.map((l) => (
                    <option key={l.id} value={isKm ? l.km : l.en}>
                      {isKm ? l.km : l.en}
                    </option>
                  ))}
                </select>
                <label
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition ${
                    uploadingProof || (legacyForm.proofPhotos || []).length >= 4
                      ? "bg-slate-200 dark:bg-slate-800 text-slate-400 pointer-events-none"
                      : "bg-slate-900 text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900"
                  }`}
                >
                  <FiCamera size={13} />
                  {uploadingProof
                    ? isKm
                      ? "កំពុងបង្ហោះ..."
                      : "Uploading..."
                    : isKm
                      ? "ថត / ជ្រើសរូប"
                      : "Add Photo"}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleUploadFormProofPhoto}
                    className="hidden"
                    disabled={uploadingProof || (legacyForm.proofPhotos || []).length >= 4}
                  />
                </label>
              </div>
            </div>

            {(legacyForm.proofPhotos || []).length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                {(legacyForm.proofPhotos || []).map((ph, idx) => {
                  const safeSrc = normalizeImageUrl(ph.url);
                  if (!safeSrc) return null;
                  return (
                    <div
                      key={ph.url}
                      className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 group"
                    >
                      <button
                        type="button"
                        onClick={() => setLightboxPhoto(ph)}
                        className="block w-full h-24 overflow-hidden cursor-pointer"
                      >
                        <img
                          src={safeSrc}
                          alt={ph.label || "Proof"}
                          className="w-full h-full object-cover"
                        />
                      </button>
                      <div className="px-1.5 py-1 text-[10px] font-bold truncate text-slate-600 dark:text-slate-300">
                        {ph.label || (isKm ? "ភស្តុតាង" : "Proof")}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveFormProofPhoto(idx)}
                        className="absolute top-1 right-1 p-1 rounded-full bg-slate-900/80 text-white hover:bg-rose-600 cursor-pointer"
                        title={isKm ? "ដករូបចេញ" : "Remove photo"}
                      >
                        <FiX size={11} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              disabled={savingLegacy}
              onClick={() => {
                setAddModalOpen(false);
                setEditingCreditOrder(null);
              }}
            >
              {isKm ? "បោះបង់" : "Cancel"}
            </Button>
            <Button
              type="submit"
              loading={savingLegacy}
              loadingText={isKm ? "កំពុងរក្សាទុក..." : "Saving..."}
              className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
            >
              {editingCreditOrder ? <FiCheck size={14} /> : <FiPlus size={14} />}{" "}
              {editingCreditOrder
                ? isKm
                  ? "រក្សាទុកការកែសម្រួល"
                  : "Save Changes"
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
            <div className="rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3 space-y-2 tabular-nums">
              <div className="grid grid-cols-3 gap-2 text-center">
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
                    {fmt(activeAccount.totalAllPaidUsd ?? activeAccount.totalCreditPaidUsd)}
                  </div>
                  {Number(activeAccount.totalInterestPaidUsd || 0) > 0.009 && (
                    <div className="text-[10px] font-bold text-amber-600 dark:text-amber-400">
                      {isKm ? "ការប្រាក់" : "Int."}: {fmt(activeAccount.totalInterestPaidUsd)}
                    </div>
                  )}
                </div>
                <div>
                  <div className="text-[10.5px] font-bold text-slate-400">
                    {isKm ? "ប្រាក់ដើមនៅជំពាក់" : "Principal Due"}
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

              {(activeAccount.accruedInterestUsd > 0.009 || formatInterestRuleBadge(activeAccount, isKm)) &&
                activeAccount.totalPayableWithInterestUsd > 0.009 && (
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 font-extrabold text-[10.5px]">
                        {formatInterestRuleBadge(activeAccount, isKm) || (isKm ? "ការប្រាក់" : "Interest")}
                      </span>
                      <span className="font-bold text-amber-700 dark:text-amber-400">
                        {isKm ? "ការប្រាក់កើនឡើង" : "Accrued"}: +{fmt(activeAccount.accruedInterestUsd)}
                      </span>
                    </div>
                    <div className="font-black text-slate-900 dark:text-white">
                      {isKm ? "សរុបរួមការប្រាក់" : "Total w/ Interest"}:{" "}
                      <span className="text-rose-600 dark:text-rose-400">
                        {fmt(activeAccount.totalPayableWithInterestUsd)}
                      </span>
                    </div>
                  </div>
                )}
            </div>

            {/* Quick Actions Row inside Debtor Book: + Add More Debt / Edit Debtor Info */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-slate-500">
                {activeAccount.allOrders.length}{" "}
                {isKm ? "កំណត់ត្រាបំណុល" : "credit entries"} •{" "}
                {activeAccount.accountPayments.length}{" "}
                {isKm ? "ដងបានសង" : "payments"}
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  small
                  variant="secondary"
                  onClick={() => openAddCreditModal(activeAccount)}
                >
                  <FiPlus size={12} /> {isKm ? "ជំពាក់បន្ថែម" : "Add Debt"}
                </Button>
                <Button
                  small
                  variant="secondary"
                  onClick={() => {
                    setEditingProfileAccount(activeAccount);
                    setProfileForm({
                      customerName: activeAccount.name || "",
                      customerPhone: activeAccount.phone || "",
                      siteLocation: activeAccount.siteLocation || "",
                    });
                  }}
                >
                  <FiEdit2 size={12} /> {isKm ? "កែព័ត៌មាន" : "Edit Info"}
                </Button>
              </div>
            </div>

            {/* 4 Tabs */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
              {[
                { id: "ledger", label: isKm ? "ឥណពន្ធ / ឥណទាន" : "Debit/Credit", Icon: FiBookOpen },
                { id: "pay", label: isKm ? "បង់សង USD+រៀល" : "Pay (USD+KHR)", Icon: FiDollarSign },
                { id: "terms", label: isKm ? "ថ្ងៃសន្យា & រូបភស្តុតាង" : "Terms & Proofs", Icon: FiCalendar },
                { id: "docs", label: isKm ? "លិខិត & ទារបំណុល" : "Docs & Remind", Icon: FiFileText },
              ].map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setBookTab(id)}
                  className={`py-2 px-2 rounded-lg text-[11px] sm:text-xs font-extrabold transition cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                    bookTab === id
                      ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-sm"
                      : "text-slate-600 dark:text-slate-300"
                  }`}
                >
                  <Icon size={13} className="shrink-0" />
                  <span className="truncate">{label}</span>
                </button>
              ))}
            </div>

            {/* TAB 1: TRUE RUNNING DEBIT / CREDIT BALANCE TABLE WITH ROW EDIT & DELETE */}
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
                      <th className="p-2.5 text-right">{isKm ? "កែ / លុប" : "Actions"}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                    {activeAccount.ledgerEntries.map((ev) => (
                      <tr key={ev.id}>
                        <td className="p-2.5 whitespace-nowrap font-mono text-[11px] text-slate-500">
                          {String(ev.at || "").slice(0, 10)}
                        </td>
                        <td className="p-2.5">
                          <div className="font-bold text-slate-900 dark:text-white flex flex-wrap items-center gap-1.5">
                            <span>{ev.description}</span>
                            {ev.type === "debit" && (
                              <span
                                className={`px-1.5 py-0.5 rounded text-[9.5px] font-extrabold ${
                                  ev.isLegacy
                                    ? "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                                    : "bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300"
                                }`}
                              >
                                {ev.isLegacy
                                  ? isKm
                                    ? "សៀវភៅជំពាក់"
                                    : "Credit Book"
                                  : isKm
                                    ? "វិក្កយបត្រលក់"
                                    : "Sales Invoice"}
                              </span>
                            )}
                            {ev.isInterestPayment && (
                              <span className="px-1.5 py-0.5 rounded text-[9.5px] font-extrabold bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300">
                                {isKm ? "បង់ការប្រាក់" : "Interest Paid"}
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] font-mono text-slate-400">{ev.refCode}</div>
                        </td>
                        <td className="p-2.5 text-right font-bold text-slate-900 dark:text-white whitespace-nowrap">
                          {ev.debitUsd > 0 ? `+${fmt(ev.debitUsd)}` : "—"}
                        </td>
                        <td className="p-2.5 text-right font-bold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                          {ev.creditUsd > 0 ? `-${fmt(ev.creditUsd)}` : "—"}
                        </td>
                        <td className="p-2.5 text-right font-black text-slate-900 dark:text-white whitespace-nowrap">
                          {fmt(ev.runningBalanceUsd)}
                        </td>
                        <td className="p-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {ev.type === "debit" && ev.order && ev.isLegacy && (
                              <button
                                type="button"
                                onClick={() => openEditCreditEntry(ev.order)}
                                className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
                                title={isKm ? "កែសម្រួលបំណុលនេះ" : "Edit this credit entry"}
                              >
                                <FiEdit2 size={12} />
                              </button>
                            )}
                            {ev.type === "debit" && ev.order && !ev.isLegacy && (
                              <button
                                type="button"
                                onClick={() => setBookTab("terms")}
                                className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
                                title={isKm ? "កែថ្ងៃសន្យា / អ្នកធានា" : "Edit promise date / guarantor"}
                              >
                                <FiEdit2 size={12} />
                              </button>
                            )}
                            {isAdmin && ev.type === "debit" && ev.order && (
                              <button
                                type="button"
                                onClick={() => requestDeleteSingleOrder(ev.order)}
                                className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-500/15 dark:hover:bg-rose-500/25 text-rose-600 dark:text-rose-400 cursor-pointer"
                                title={isKm ? "លុបកំណត់ត្រានេះ" : "Delete this entry"}
                              >
                                <FiTrash2 size={12} />
                              </button>
                            )}
                            {ev.type === "credit" && ev.payment && (
                              <button
                                type="button"
                                onClick={() =>
                                  setPaymentReceipt({
                                    receiptId: `PAY-${ev.payment.id || String(ev.at || "").slice(0, 10)}`,
                                    paidAt: ev.at,
                                    customerName: activeAccount.name,
                                    customerPhone: activeAccount.phone,
                                    siteLocation: activeAccount.siteLocation,
                                    paymentMethod: ev.method || "cash",
                                    note: ev.description || "",
                                    previousBalanceUsd: ev.isInterestPayment
                                      ? round2(
                                          ev.runningBalanceUsd +
                                            Number(activeAccount.accruedInterestUsd || 0) +
                                            ev.creditUsd,
                                        )
                                      : round2(ev.runningBalanceUsd + ev.creditUsd),
                                    paidUsd: ev.creditUsd,
                                    interestPaidUsd: ev.isInterestPayment ? ev.creditUsd : 0,
                                    principalPaidUsd: ev.isInterestPayment ? 0 : ev.creditUsd,
                                    remainingPrincipalUsd: ev.runningBalanceUsd,
                                    remainingInterestUsd: ev.isInterestPayment
                                      ? Number(activeAccount.accruedInterestUsd || 0)
                                      : undefined,
                                    remainingBalanceUsd: ev.isInterestPayment
                                      ? round2(ev.runningBalanceUsd + Number(activeAccount.accruedInterestUsd || 0))
                                      : ev.runningBalanceUsd,
                                    allocations: ev.refCode
                                      ? [
                                          {
                                            orderId: ev.isInterestPayment
                                              ? `${ev.refCode} (ការប្រាក់)`
                                              : ev.refCode,
                                            applyUsd: ev.creditUsd,
                                            remainingAfterUsd: ev.runningBalanceUsd,
                                            willSettle:
                                              !ev.isInterestPayment && ev.runningBalanceUsd <= 0.009,
                                          },
                                        ]
                                      : [],
                                  })
                                }
                                className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
                                title={isKm ? "បោះពុម្ព / ផ្ញើបង្កាន់ដៃសងប្រាក់" : "Print / Share Payment Receipt"}
                              >
                                <FiPrinter size={12} />
                              </button>
                            )}
                            {isAdmin && ev.type === "credit" && ev.payment?.id && (
                              <button
                                type="button"
                                onClick={() => requestDeletePayment(ev.payment)}
                                className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-500/15 dark:hover:bg-rose-500/25 text-rose-600 dark:text-rose-400 cursor-pointer"
                                title={isKm ? "លុបការបង់សងនេះវិញ" : "Reverse/delete payment"}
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

            {/* TAB 2: DUAL-CURRENCY USD + KHR CAMBODIAN REPAYMENT (INTEREST / PRINCIPAL / FIFO) */}
            {bookTab === "pay" && (
              <div className="space-y-3">
                {activeAccount.totalPayableWithInterestUsd <= 0.009 ? (
                  <div className="p-6 rounded-2xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 text-center space-y-2">
                    <FiCheckCircle size={26} className="mx-auto text-emerald-600" />
                    <div className="font-extrabold text-emerald-700 dark:text-emerald-300">
                      {isKm ? "គណនីនេះបានសងដាច់ ១០០% រួចរាល់!" : "Debt fully settled!"}
                    </div>
                    <Button
                      small
                      variant="secondary"
                      onClick={() => openAgreementModal(activeAccount, "settlement")}
                    >
                      <FiFileText size={13} />{" "}
                      {isKm ? "បោះពុម្ពលិខិតបិទបំណុល ១០០% A4 (ផ្តិតមេដៃ)" : "Print A4 Full Payoff Certificate"}
                    </Button>
                  </div>
                ) : (
                  <>
                    {/* 3 Authentic Cambodian Repayment Allocation Modes */}
                    {(activeAccount.accruedInterestUsd > 0.009 || includeInterestOnPay) && (
                      <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5">
                        <div className="text-[11px] font-extrabold text-slate-700 dark:text-slate-200">
                          {isKm ? "របៀបកាត់ប្រាក់សងបំណុល (ស្តង់ដារកម្ពុជា)៖" : "Cambodian Repayment Allocation Mode:"}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                          {[
                            {
                              id: "interest_first",
                              km: "កាត់ការប្រាក់មុន → ប្រាក់ដើម",
                              en: "Interest First -> Principal",
                              subKm: "សងការប្រាក់មុន សល់ទើបកាត់ដើម",
                              subEn: "Standard: settle interest, rest cuts principal",
                            },
                            {
                              id: "principal_first",
                              km: "កាត់ប្រាក់ដើមមុន (ការប្រាក់ទុកក្រោយ)",
                              en: "Principal First (Carry Interest)",
                              subKm: "បន្ថយប្រាក់ដើមឱ្យការប្រាក់ខែក្រោយចុះ",
                              subEn: "Reduces principal so next month interest drops",
                            },
                            {
                              id: "interest_only",
                              km: "បង់តែការប្រាក់ (ទុកដើមដដែល)",
                              en: "Interest Only (Keep Principal)",
                              subKm: "បង់កាត់តែការប្រាក់ មិនប៉ះពាល់ប្រាក់ដើម",
                              subEn: "Pays interest only without changing principal",
                            },
                          ].map((m) => {
                            const active = payAllocationMode === m.id;
                            return (
                              <button
                                key={m.id}
                                type="button"
                                onClick={() => {
                                  setPayAllocationMode(m.id);
                                  if (m.id !== "principal_first" && !includeInterestOnPay && activeAccount.accruedInterestUsd > 0.009) {
                                    setIncludeInterestOnPay(true);
                                    setPayInterestOverride(String(activeAccount.accruedInterestUsd));
                                  }
                                }}
                                className={`p-2 rounded-xl border text-left transition cursor-pointer ${
                                  active
                                    ? "bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white"
                                    : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-400"
                                }`}
                              >
                                <div className="text-[11px] font-extrabold leading-snug">
                                  {isKm ? m.km : m.en}
                                </div>
                                <div className="text-[10px] opacity-75 leading-tight mt-0.5">
                                  {isKm ? m.subKm : m.subEn}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Quick Amount + Percentage Fill Bar (Dynamic active highlight!) */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                        {isKm
                          ? `អាចបង់លាយគ្នាទាំង ដុល្លារ ($) និង រៀល (៛) — អត្រា $1 = ${exchangeRate.toLocaleString()}៛`
                          : `Supports mixed USD + KHR payment ($1 = ${exchangeRate.toLocaleString()}៛)`}
                      </span>
                      <div className="flex flex-wrap items-center gap-1">
                        {[100, 200, 500].map((fixedAmt) => {
                          const isSelected =
                            combinedPayUsd > 0 && Math.abs(combinedPayUsd - fixedAmt) < 0.02;
                          return (
                            <button
                              key={fixedAmt}
                              type="button"
                              onClick={() => {
                                setPayUsdInput(String(fixedAmt));
                                setPayKhrInput("");
                              }}
                              className={`px-2 py-1 rounded-lg text-[10.5px] font-bold cursor-pointer transition ${
                                isSelected
                                  ? "bg-emerald-600 text-white"
                                  : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
                              }`}
                            >
                              ${fixedAmt}
                            </button>
                          );
                        })}
                        {[0.25, 0.5, 1].map((pct) => {
                          const targetVal = round2(quickPctBaseUsd * pct);
                          const isSelected =
                            targetVal > 0 && Math.abs(combinedPayUsd - targetVal) < 0.02;
                          return (
                            <button
                              key={pct}
                              type="button"
                              onClick={() => {
                                setPayUsdInput(targetVal > 0 ? String(targetVal) : "");
                                setPayKhrInput("");
                              }}
                              className={`px-2.5 py-1 rounded-lg text-[10.5px] font-bold cursor-pointer transition ${
                                isSelected
                                  ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-sm"
                                  : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
                              }`}
                            >
                              {Math.round(pct * 100)}%
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Optional Agreed Interest Adjustment Box (Charge, Discount/Waive, or Override) */}
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={includeInterestOnPay}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setIncludeInterestOnPay(checked);
                              if (checked && Number(payInterestOverride || 0) <= 0 && activeAccount.accruedInterestUsd > 0) {
                                setPayInterestOverride(String(activeAccount.accruedInterestUsd));
                              }
                            }}
                            className="w-4 h-4 rounded accent-slate-900 dark:accent-white"
                          />
                          <span className="text-xs font-extrabold text-slate-800 dark:text-slate-200">
                            {isKm ? "គិតការប្រាក់ព្រមព្រៀងដល់ថ្ងៃនេះ" : "Include Agreed Interest to Today"}
                            {formatInterestRuleBadge(activeAccount, isKm) && (
                              <span className="ml-1.5 text-[10.5px] font-bold text-amber-600 dark:text-amber-400">
                                ({formatInterestRuleBadge(activeAccount, isKm)})
                              </span>
                            )}
                          </span>
                        </label>

                        <div className="flex items-center gap-2">
                          {includeInterestOnPay && (
                            <div className="flex items-center gap-1.5">
                              <span className="text-[11px] font-bold text-slate-500">
                                {isKm ? "ការប្រាក់ ($):" : "Int ($):"}
                              </span>
                              <input
                                type="number"
                                step="any"
                                min="0"
                                value={payInterestOverride}
                                onChange={(e) => setPayInterestOverride(e.target.value)}
                                className="w-24 px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs font-black text-amber-700 dark:text-amber-400 tabular-nums"
                              />
                            </div>
                          )}
                          <span className="text-[11px] font-bold text-slate-500 tabular-nums">
                            {isKm ? "សរុបត្រូវសង" : "Total Due"}:{" "}
                            <strong className="text-slate-900 dark:text-white">{fmt(targetPayTotalUsd)}</strong>
                          </span>
                        </div>
                      </div>

                      {/* 1-Tap Cambodian Interest Waiver / Discount Chips */}
                      {activeAccount.accruedInterestUsd > 0.009 && (
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-200/70 dark:border-slate-800">
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="text-[10px] font-bold text-slate-400 mr-0.5">
                              {isKm ? "អនុគ្រោះការប្រាក់៖" : "Interest Waiver:"}
                            </span>
                            {[
                              { pct: 1, km: "គិតពេញ 100%", en: "Full 100%" },
                              { pct: 0.75, km: "បញ្ចុះ 25%", en: "-25%" },
                              { pct: 0.5, km: "បញ្ចុះ 50%", en: "-50%" },
                              { pct: 0, km: "អនុគ្រោះ $0", en: "Waive $0" },
                            ].map((opt) => {
                              const val = round2(activeAccount.accruedInterestUsd * opt.pct);
                              const activeChip =
                                opt.pct === 0
                                  ? !includeInterestOnPay || effectiveInterestToPay <= 0.009
                                  : includeInterestOnPay && Math.abs(effectiveInterestToPay - val) < 0.02;
                              return (
                                <button
                                  key={opt.pct}
                                  type="button"
                                  onClick={() => {
                                    if (opt.pct === 0) {
                                      setIncludeInterestOnPay(false);
                                      setPayInterestOverride("0");
                                    } else {
                                      setIncludeInterestOnPay(true);
                                      setPayInterestOverride(String(val));
                                    }
                                  }}
                                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold cursor-pointer transition ${
                                    activeChip
                                      ? "bg-emerald-600 text-white"
                                      : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-emerald-400"
                                  }`}
                                >
                                  {isKm ? opt.km : opt.en}
                                </button>
                              );
                            })}
                          </div>
                          {effectiveInterestToPay < activeAccount.accruedInterestUsd - 0.009 && (
                            <span className="text-[10.5px] font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums">
                              {isKm ? "អនុគ្រោះ/បញ្ចុះ" : "Waived"}: -
                              {fmt(round2(activeAccount.accruedInterestUsd - effectiveInterestToPay))}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 min-w-0">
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
                          placeholder={isKm ? "ឧ. 500 ឬចុច 25%/50%/100%" : "e.g. 500 or tap 25%/50%/100%"}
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
                      <div className="min-w-0 overflow-hidden">
                        <label className="block text-[11px] font-bold text-slate-500 mb-1">
                          {isKm ? "ថ្ងៃទទួលប្រាក់ (អាចកែថ្ងៃចាស់)" : "Payment Date"}
                        </label>
                        <input
                          type="date"
                          value={payDateInput}
                          max={todayKey}
                          onChange={(e) => setPayDateInput(e.target.value || todayKey)}
                          className="block w-full min-w-0 max-w-full appearance-none px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm font-bold"
                        />
                      </div>
                    </div>

                    {combinedPayUsd > 0 && repayPlan && (
                      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5 text-xs tabular-nums">
                        <div className="flex items-center justify-between font-extrabold">
                          <span>{isKm ? "សរុបទឹកប្រាក់បង់លើកនេះ" : "Total Payment Applied"}</span>
                          <span className="text-emerald-600 dark:text-emerald-400 text-sm">
                            {fmt(repayPlan.totalAppliedUsd)} ({fmtKHR(repayPlan.totalAppliedUsd)})
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[11px] font-bold text-amber-700 dark:text-amber-400">
                          <span>{isKm ? "• កាត់ចូលការប្រាក់" : "• Applied to Interest"}</span>
                          <span>{fmt(repayPlan.interestPaidUsd)}</span>
                        </div>
                        <div className="flex items-center justify-between text-[11px] font-bold text-slate-700 dark:text-slate-300">
                          <span>{isKm ? "• កាត់ចូលប្រាក់ដើម (FIFO)" : "• Applied to Principal (FIFO)"}</span>
                          <span>{fmt(repayPlan.principalPaidUsd)}</span>
                        </div>
                        {repayPlan.fifoAllocations.map((al) => (
                          <div
                            key={al.orderId}
                            className="flex items-center justify-between text-[10.5px] text-slate-500 pl-2"
                          >
                            <span className="font-mono font-bold">{al.orderId}</span>
                            <span>
                              +{fmt(al.applyUsd)} ({al.willSettle ? (isKm ? "ដាច់ដើម" : "Cleared") : `${isKm ? "សល់ដើម" : "Left"} ${fmt(al.remainingAfterUsd)}`})
                            </span>
                          </div>
                        ))}
                        <div className="pt-2 mt-1 border-t border-slate-200 dark:border-slate-800 grid grid-cols-3 gap-2 text-center">
                          <div>
                            <div className="text-[10px] text-slate-400 font-bold">
                              {isKm ? "ប្រាក់ដើមនៅសល់" : "Principal Left"}
                            </div>
                            <div className="font-extrabold text-slate-900 dark:text-white">
                              {fmt(repayPlan.remainingPrincipalAfterUsd)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] text-amber-600 font-bold">
                              {isKm ? "ការប្រាក់នៅសល់" : "Interest Left"}
                            </div>
                            <div className="font-extrabold text-amber-600 dark:text-amber-400">
                              {fmt(repayPlan.nextCarriedInterestUsd)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] text-slate-400 font-bold">
                              {isKm ? "នៅជំពាក់សរុបថ្មី" : "New Total Due"}
                            </div>
                            <div
                              className={`font-black ${
                                repayPlan.willFullySettle
                                  ? "text-emerald-600 dark:text-emerald-400"
                                  : "text-rose-600 dark:text-rose-400"
                              }`}
                            >
                              {repayPlan.willFullySettle
                                ? isKm
                                  ? "សងដាច់ ១០០%"
                                  : "100% PAID"
                                : fmt(repayPlan.remainingTotalAfterUsd)}
                            </div>
                          </div>
                        </div>
                        {repayPlan.overpayChangeUsd > 0.009 && (
                          <div className="pt-1.5 mt-1 border-t border-dashed border-amber-300 dark:border-amber-500/40 flex flex-wrap items-center justify-between gap-2 text-[11px] font-extrabold text-amber-700 dark:text-amber-400">
                            <span>
                              {payAllocationMode === "interest_only"
                                ? isKm
                                  ? "លើសការប្រាក់ — ប្រាក់សល់អាប់វិញ ឬប្តូរទៅកាត់ដើមផង"
                                  : "Exceeds interest — return change or apply excess to principal"
                                : isKm
                                  ? "ប្រាក់អាប់ជូនអតិថិជនវិញ (លើសបំណុល)"
                                  : "Change to Return (Overpaid)"}
                            </span>
                            <div className="flex items-center gap-2">
                              <span>{fmt(repayPlan.overpayChangeUsd)} ({fmtKHR(repayPlan.overpayChangeUsd)})</span>
                              {payAllocationMode === "interest_only" && activeAccount.balanceDueUsd > 0.009 && (
                                <button
                                  type="button"
                                  onClick={() => setPayAllocationMode("interest_first")}
                                  className="px-2 py-0.5 rounded-md bg-slate-900 text-white dark:bg-white dark:text-slate-900 text-[10px] font-extrabold cursor-pointer"
                                >
                                  {isKm ? "កាត់ដើមបន្ត" : "Apply to Principal"}
                                </button>
                              )}
                            </div>
                          </div>
                        )}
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

            {/* TAB 3: PROMISE DATE, CAMBODIAN PERIOD & GRACE RULES, GUARANTOR & FOLLOW-UP LOG */}
            {bookTab === "terms" && (
              <form onSubmit={handleSaveTermsAndFollowUp} className="space-y-3 min-w-0 max-w-full overflow-x-hidden">
                {/* 1-Tap Standard Cambodian Credit Periods */}
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5">
                  <div className="text-[10.5px] font-extrabold text-slate-600 dark:text-slate-300">
                    {isKm ? "ជ្រើសរយៈពេលសងស្តង់ដារកម្ពុជា (គិតពីថ្ងៃជំពាក់ដំបូង ឬថ្ងៃនេះ)៖" : "Standard Credit Period Presets:"}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {CAMBODIA_CREDIT_PERIOD_PRESETS.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          const anchorDate = activeAccount?.oldestUnpaidDate || todayKey;
                          setTermCreditPeriodLabel(p.km);
                          setTermDueDate(computeDueDateFromCreditPeriod(anchorDate, p.days));
                        }}
                        className={`px-2 py-1 rounded-lg text-[10.5px] font-bold border transition cursor-pointer ${
                          termCreditPeriodLabel === p.km
                            ? "bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white"
                            : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-slate-400"
                        }`}
                      >
                        {isKm ? p.km : p.en}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 min-w-0">
                  <div className="min-w-0 overflow-hidden">
                    <label className="block text-[11px] font-bold text-slate-500 mb-1 flex items-center gap-1">
                      <FiCalendar size={12} /> {isKm ? "ថ្ងៃសន្យាសងប្រាក់ (Promise Date)" : "Promised Pay Date"}
                    </label>
                    <input
                      type="date"
                      value={termDueDate}
                      onChange={(e) => setTermDueDate(e.target.value)}
                      className="block w-full min-w-0 max-w-full appearance-none px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm font-bold"
                    />
                  </div>
                  <div className="min-w-0">
                    <label className="block text-[11px] font-bold text-slate-500 mb-1">
                      {isKm ? "លេខអត្តសញ្ញាណប័ណ្ណកូនបំណុល" : "Debtor National ID No."}
                    </label>
                    <input
                      type="text"
                      value={termNationalId}
                      onChange={(e) => setTermNationalId(e.target.value)}
                      placeholder={isKm ? "ឧ. ០១២៣៤៥៦៧៨" : "e.g. 012345678"}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm font-mono"
                    />
                  </div>
                  <div className="min-w-0">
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
                  <div className="min-w-0">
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

                {/* Per-Customer Interest Rate & Grace Period Box */}
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span className="text-[11px] font-extrabold text-slate-700 dark:text-slate-200">
                      {isKm
                        ? "កំណត់អត្រា ឬតម្លៃការប្រាក់ & ថ្ងៃអនុគ្រោះ (អនុវត្តលើគ្រប់បំណុល)"
                        : "Per-Customer Interest Rate & Free Grace Period"}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
                        {isKm ? "របៀបគិតការប្រាក់" : "Interest Mode"}
                      </label>
                      <select
                        value={termInterestMode}
                        onChange={(e) => setTermInterestMode(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs font-bold"
                      >
                        <option value="percent">
                          {isKm ? "គិតជា % ប្រចាំខែ (0% = គ្មាន)" : "Monthly % (0% = Free)"}
                        </option>
                        <option value="fixed_monthly">
                          {isKm ? "តម្លៃការប្រាក់ថេរ $/ខែ" : "Fixed $ / Month"}
                        </option>
                        <option value="custom_usd">
                          {isKm ? "កំណត់តម្លៃការប្រាក់សរុប ($ Fixed)" : "Custom Fixed Total ($)"}
                        </option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
                        {termInterestMode === "percent"
                          ? isKm
                            ? "អត្រាការប្រាក់ (%/ខែ)"
                            : "Monthly Interest (%)"
                          : termInterestMode === "fixed_monthly"
                            ? isKm
                              ? "តម្លៃការប្រាក់ $/ខែ"
                              : "Fixed $/Month"
                            : isKm
                              ? "តម្លៃការប្រាក់សរុប ($)"
                              : "Fixed Total Interest ($)"}
                      </label>
                      {termInterestMode === "percent" ? (
                        <input
                          type="number"
                          step="0.1"
                          min="0"
                          max="30"
                          value={termInterestPct}
                          onChange={(e) => setTermInterestPct(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-sm font-black"
                        />
                      ) : (
                        <input
                          type="number"
                          step="any"
                          min="0"
                          value={termInterestFixedUsd}
                          onChange={(e) => setTermInterestFixedUsd(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-sm font-black"
                        />
                      )}
                    </div>
                    <div>
                      <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
                        {isKm ? "ថ្ងៃអនុគ្រោះគ្មានការប្រាក់" : "Free Grace Period"}
                      </label>
                      <select
                        value={termGraceDays}
                        onChange={(e) => setTermGraceDays(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs font-bold"
                      >
                        {CAMBODIA_GRACE_PERIOD_OPTIONS.map((g) => (
                          <option key={g.days} value={String(g.days)}>
                            {isKm ? g.km : g.en}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] font-bold text-slate-400">
                      {isKm ? "ជ្រើសរហ័ស៖" : "Quick:"}
                    </span>
                    {termInterestMode === "percent"
                      ? [0, 1, 1.5, 2, 3].map((r) => (
                          <button
                            key={r}
                            type="button"
                            onClick={() => setTermInterestPct(String(r))}
                            className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold cursor-pointer transition ${
                              Number(termInterestPct) === r
                                ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                                : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                            }`}
                          >
                            {r === 0 ? (isKm ? "0% គ្មាន" : "0% Free") : `${r}%`}
                          </button>
                        ))
                      : [0, 5, 10, 20, 50].map((v) => (
                          <button
                            key={v}
                            type="button"
                            onClick={() => setTermInterestFixedUsd(String(v))}
                            className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold cursor-pointer transition ${
                              Number(termInterestFixedUsd) === v
                                ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                                : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                            }`}
                          >
                            {v === 0 ? (isKm ? "$0 គ្មាន" : "$0 Free") : `$${v}`}
                          </button>
                        ))}
                  </div>
                  {/* Checkpoint Protection & 1-Tap Stop/Freeze Future Interest (Real-life Cambodian Debt Negotiation!) */}
                  {activeAccount.accruedInterestUsd > 0.009 && (
                    <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                      <label className="flex items-start gap-2 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={termLockAccruedInterest}
                          onChange={(e) => setTermLockAccruedInterest(e.target.checked)}
                          className="w-4 h-4 mt-0.5 rounded accent-slate-900 dark:accent-white"
                        />
                        <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 leading-snug">
                          {isKm
                            ? `ចាក់សោការប្រាក់ចាស់ (${fmt(activeAccount.accruedInterestUsd)}) ដល់ថ្ងៃនេះ — កែអត្រាការប្រាក់ថ្មីគិតតែពីថ្ងៃនេះតទៅ (មិនលុបការប្រាក់ចាស់)`
                            : `Lock accrued interest (${fmt(activeAccount.accruedInterestUsd)}) to today — new rate applies going forward only`}
                        </span>
                      </label>
                      {(activeAccount.interestRateMonthly > 0 || activeAccount.interestFixedUsd > 0) && (
                        <div className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-lg bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30">
                          <span className="text-[10.5px] font-bold text-amber-800 dark:text-amber-300">
                            {isKm
                              ? "អតិថិជនសុំផ្អាកការប្រាក់ខែក្រោយ (រក្សាការប្រាក់ចាស់ដដែល)?"
                              : "Customer requested freezing future interest while keeping accrued balance?"}
                          </span>
                          <Button
                            type="button"
                            small
                            variant="secondary"
                            loading={savingTerm}
                            onClick={handleFreezeFutureInterestNow}
                          >
                            <FiLock size={12} />{" "}
                            {isKm ? "ផ្អាកការប្រាក់ថ្មី (0% ពីថ្ងៃនេះ)" : "Freeze Future Interest (0%)"}
                          </Button>
                        </div>
                      )}
                    </div>
                  )}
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
                    loading={savingTerm}
                    loadingText={isKm ? "កំពុងរក្សាទុក..." : "Saving..."}
                    className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
                  >
                    {isKm ? "រក្សាទុកព័ត៌មាន & ការទាក់ទង" : "Save Terms & Follow-Up"}
                  </Button>
                </div>

                {/* Attached Proof Photos Gallery (Old Paper Book / National ID / Signed Thumbprint) */}
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                      <FiCamera size={14} />{" "}
                      {isKm
                        ? `រូបភាពភស្តុតាងសៀវភៅចាស់ / អត្តសញ្ញាណប័ណ្ណ / ស្នាមមេដៃ (${(activeAccount.proofPhotos || []).length}/4)`
                        : `Attached Proof Photos (${(activeAccount.proofPhotos || []).length}/4)`}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <select
                        value={proofLabel}
                        onChange={(e) => setProofLabel(e.target.value)}
                        className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-xs font-bold"
                      >
                        {PROOF_PHOTO_LABELS.map((l) => (
                          <option key={l.id} value={isKm ? l.km : l.en}>
                            {isKm ? l.km : l.en}
                          </option>
                        ))}
                      </select>
                      <label
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition ${
                          uploadingProof || (activeAccount.proofPhotos || []).length >= 4
                            ? "bg-slate-200 dark:bg-slate-800 text-slate-400 pointer-events-none"
                            : "bg-slate-900 text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900"
                        }`}
                      >
                        <FiCamera size={13} />
                        {uploadingProof
                          ? isKm
                            ? "កំពុងបង្ហោះ..."
                            : "Uploading..."
                          : isKm
                            ? "+ ថត / ភ្ជាប់រូប"
                            : "+ Attach Photo"}
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleAttachProofToActiveAccount}
                          className="hidden"
                          disabled={uploadingProof || (activeAccount.proofPhotos || []).length >= 4}
                        />
                      </label>
                    </div>
                  </div>

                  {(activeAccount.proofPhotos || []).length === 0 ? (
                    <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-dashed border-slate-300 dark:border-slate-700 text-center text-xs text-slate-400">
                      {isKm
                        ? "មិនទាន់មានរូបភស្តុតាងទេ — ថតរូបទំព័រសៀវភៅចាស់ អត្តសញ្ញាណប័ណ្ណ ឬលិខិតផ្តិតស្នាមមេដៃទុកជាភស្តុតាងសុវត្ថិភាព!"
                        : "No proof photos attached yet — snap old paper-book pages, ID card, or signed thumbprint agreement."}
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      {(activeAccount.proofPhotos || []).map((ph) => {
                        const safeSrc = normalizeImageUrl(ph.url);
                        if (!safeSrc) return null;
                        return (
                          <div
                            key={ph.url}
                            className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                          >
                            <button
                              type="button"
                              onClick={() => setLightboxPhoto(ph)}
                              className="block w-full h-28 overflow-hidden cursor-pointer"
                            >
                              <img
                                src={safeSrc}
                                alt={ph.label || "Proof"}
                                className="w-full h-full object-cover hover:scale-105 transition"
                              />
                            </button>
                            <div className="px-2 py-1.5 text-[10.5px] font-bold truncate text-slate-700 dark:text-slate-300">
                              {ph.label || (isKm ? "ភស្តុតាង" : "Proof")}
                              {ph.addedAt && (
                                <span className="block text-[9.5px] font-normal text-slate-400">
                                  {ph.addedAt}
                                </span>
                              )}
                            </div>
                            {isAdmin && (
                              <button
                                type="button"
                                onClick={() => handleDeleteAccountProofPhoto(ph)}
                                className="absolute top-1.5 right-1.5 p-1 rounded-full bg-slate-900/80 text-white hover:bg-rose-600 cursor-pointer"
                                title={isKm ? "លុបរូបភស្តុតាង" : "Delete proof photo"}
                              >
                                <FiTrash2 size={11} />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </form>
            )}

            {/* TAB 4: OFFICIAL DOCUMENTS & POLITE KHMER REMINDER */}
            {bookTab === "docs" && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <Button
                    variant="secondary"
                    onClick={() => openAgreementModal(activeAccount, "agreement")}
                  >
                    <FiFileText size={14} />{" "}
                    {isKm ? "១. លិខិតទទួលស្គាល់បំណុល (ដំបូង)" : "1. Initial Debt Agreement"}
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => openAgreementModal(activeAccount, "settlement")}
                  >
                    <FiCheckCircle size={14} />{" "}
                    {isKm
                      ? "២. លិខិតសងបំណុល / បិទបំណុល (ផ្តិតមេដៃ)"
                      : "2. Settlement / Payoff Doc (Thumbprint)"}
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => printDepotRunningCreditLedger(activeAccount, depotSettings)}
                  >
                    <FiPrinter size={14} />{" "}
                    {isKm ? "បោះពុម្ពតារាង ឥណពន្ធ-ឥណទាន A4" : "Print A4 Debit/Credit Ledger"}
                  </Button>
                  <Button
                    variant="secondary"
                    loading={sharingPngKey === activeAccount.accountKey}
                    loadingText={isKm ? "កំពុងបង្កើត..." : "Generating..."}
                    onClick={() => handleSharePng(activeAccount)}
                  >
                    <FiImage size={14} />{" "}
                    {isKm ? "ផ្ញើរូបតារាងបំណុល PNG + KHQR" : "Share Statement PNG + KHQR"}
                  </Button>
                  <Button
                    variant="secondary"
                    loading={sharingAgreementKey === activeAccount.accountKey}
                    loadingText={isKm ? "កំពុងបង្កើត..." : "Generating..."}
                    onClick={() => handleShareAgreementPng(activeAccount)}
                  >
                    <FiImage size={14} />{" "}
                    {isKm ? "ផ្ញើរូបលិខិតបំណុល PNG (ស្នាមមេដៃ)" : "Share Agreement PNG (Thumbprint)"}
                  </Button>
                  <Button
                    variant="secondary"
                    loading={sendingTgKey === activeAccount.accountKey}
                    loadingText={isKm ? "កំពុងផ្ញើ..." : "Sending..."}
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
        amountUsd={
          targetPayTotalUsd > 0 ? Math.min(combinedPayUsd, targetPayTotalUsd) : combinedPayUsd
        }
        billNumber={`CR-PAY-${activeAccount?.customerId || "DEBT"}`}
        customerName={activeAccount?.name || ""}
        depotSettings={depotSettings}
        onConfirmPaid={() => handleConfirmDualCurrencyPay("ABA / Bakong KHQR")}
        triggerToast={triggerToast}
      />

      {/* Edit Debtor Contact Info Modal */}
      <Modal
        open={Boolean(editingProfileAccount)}
        onClose={() => !savingProfile && setEditingProfileAccount(null)}
        size="md"
        title={isKm ? "កែសម្រួលព័ត៌មានអតិថិជនជំពាក់" : "Edit Debtor Contact Info"}
        subtitle={
          isKm
            ? "ធ្វើបច្ចុប្បន្នភាពឈ្មោះ លេខទូរស័ព្ទ និងភូមិ/ឃុំ/ស្រុក លើគ្រប់កំណត់ត្រារបស់អតិថិជននេះ"
            : "Update name, phone, and village/commune/district across this debtor's credit entries"
        }
      >
        <form onSubmit={handleSaveDebtorProfile} className="space-y-3 text-xs sm:text-sm">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {isKm ? "ឈ្មោះអតិថិជន / កូនបំណុល *" : "Debtor Name *"}
              </label>
              <input
                required
                type="text"
                value={profileForm.customerName}
                onChange={(e) => setProfileForm({ ...profileForm, customerName: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm font-bold"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {isKm ? "លេខទូរស័ព្ទ" : "Phone Number"}
              </label>
              <input
                type="text"
                value={profileForm.customerPhone}
                onChange={(e) => setProfileForm({ ...profileForm, customerPhone: e.target.value })}
                placeholder="012 / 096..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm"
              />
            </div>
          </div>

          <CambodiaLocationPicker
            value={profileForm.siteLocation}
            onChange={(val) => setProfileForm({ ...profileForm, siteLocation: val })}
            defaultProvinceId="prey_veng"
            label={isKm ? "ទីតាំងភូមិ / ឃុំ / ស្រុក" : "Village / Commune / District"}
          />

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              disabled={savingProfile}
              onClick={() => setEditingProfileAccount(null)}
            >
              {isKm ? "បោះបង់" : "Cancel"}
            </Button>
            <Button
              type="submit"
              loading={savingProfile}
              loadingText={isKm ? "កំពុងរក្សាទុក..." : "Saving..."}
              className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
            >
              <FiCheck size={14} /> {isKm ? "រក្សាទុក" : "Save Info"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Safe Delete / Payment Reverse Confirmation Modal */}
      <ConfirmModal
        open={Boolean(deleteConfirm)}
        onClose={() => !deleteBusy && setDeleteConfirm(null)}
        onConfirm={handleConfirmDelete}
        loading={deleteBusy}
        variant="danger"
        iconType="danger"
        title={deleteConfirm?.title || ""}
        message={deleteConfirm?.message || ""}
        confirmLabel={isKm ? "បញ្ជាក់ការលុប" : "Confirm Delete"}
        cancelLabel={isKm ? "បោះបង់" : "Cancel"}
      />

      {/* Instant Debt Installment Payment Receipt Modal (80mm / Bluetooth / A5 / PNG + KHQR) */}
      <Modal
        open={Boolean(paymentReceipt)}
        onClose={() => setPaymentReceipt(null)}
        size="sm"
        title={isKm ? "បង្កាន់ដៃទទួលប្រាក់សងបំណុល" : "Debt Payment Receipt"}
        subtitle={paymentReceipt?.receiptId ? `#${paymentReceipt.receiptId}` : ""}
      >
        {paymentReceipt && (
          <div className="space-y-4 text-center">
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2 tabular-nums">
              <FiCheckCircle size={30} className="mx-auto text-emerald-600" />
              <div className="text-xs font-bold text-slate-500">
                {paymentReceipt.customerName}
              </div>
              <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400">
                +{fmt(paymentReceipt.paidUsd)}
              </div>
              <div className="text-[11px] font-semibold text-slate-400">
                {fmtKHR(paymentReceipt.paidUsd, exchangeRate)}
              </div>

              <div className="pt-2.5 mt-2 border-t border-slate-200 dark:border-slate-800 space-y-1 text-xs">
                <div className="flex items-center justify-between text-slate-500">
                  <span>{isKm ? "ជំពាក់មុនបង់" : "Previous Balance"}</span>
                  <span className="font-bold">{fmt(paymentReceipt.previousBalanceUsd)}</span>
                </div>
                <div className="flex items-center justify-between text-emerald-600 dark:text-emerald-400">
                  <span>{isKm ? "បានបង់លើកនេះ" : "Paid Today"}</span>
                  <span className="font-bold">-{fmt(paymentReceipt.paidUsd)}</span>
                </div>
                {(Number(paymentReceipt.interestPaidUsd || 0) > 0.009 ||
                  Number(paymentReceipt.principalPaidUsd || 0) > 0.009) && (
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span>
                      {isKm ? "ការប្រាក់" : "Interest"}: {fmt(paymentReceipt.interestPaidUsd || 0)}
                    </span>
                    <span>
                      {isKm ? "ប្រាក់ដើម" : "Principal"}: {fmt(paymentReceipt.principalPaidUsd || 0)}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between pt-1 border-t border-dashed border-slate-300 dark:border-slate-700 font-black">
                  <span>{isKm ? "នៅជំពាក់ថ្មី" : "New Remaining"}</span>
                  <span
                    className={
                      paymentReceipt.remainingBalanceUsd <= 0.009
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-rose-600 dark:text-rose-400"
                    }
                  >
                    {paymentReceipt.remainingBalanceUsd <= 0.009
                      ? isKm
                        ? "សងដាច់ 100% ✓"
                        : "SETTLED 100% ✓"
                      : fmt(paymentReceipt.remainingBalanceUsd)}
                  </span>
                </div>
                {paymentReceipt.remainingBalanceUsd > 0.009 &&
                  paymentReceipt.remainingPrincipalUsd !== undefined && (
                    <div className="flex items-center justify-between text-[10.5px] text-slate-400">
                      <span>
                        {isKm ? "ដើមនៅសល់" : "Principal"}: {fmt(paymentReceipt.remainingPrincipalUsd)}
                      </span>
                      <span>
                        {isKm ? "ការប្រាក់នៅសល់" : "Interest"}: {fmt(paymentReceipt.remainingInterestUsd || 0)}
                      </span>
                    </div>
                  )}
              </div>
              {paymentReceipt.remainingBalanceUsd <= 0.009 && (
                <div className="mt-2 px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-500/15 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                  {isKm
                    ? "គណនីមិនត្រូវបានលុបទេ — ត្រូវបានផ្ទេរទៅផ្ទាំង «សងដាច់ហើយ» ដើម្បីរក្សាប្រវត្តិ!"
                    : "Account was NOT deleted — safely archived in the Settled tab!"}
                </div>
              )}
            </div>

            {btSupported && (
              <Button
                full
                variant="secondary"
                loading={receiptBtBusy}
                loadingText={isKm ? "កំពុងព្រីន Bluetooth..." : "Printing..."}
                onClick={() => handlePrintReceiptBluetooth(paymentReceipt)}
              >
                <FiBluetooth size={15} />{" "}
                {isKm ? "បោះពុម្ពតាម Bluetooth Thermal" : "Print via Bluetooth Thermal"}
              </Button>
            )}

            <div className="grid grid-cols-2 gap-2">
              <Button
                small
                variant="secondary"
                onClick={() =>
                  printDepotCreditPaymentReceipt(paymentReceipt, {
                    paper: "80mm",
                    depotSettings,
                  })
                }
              >
                <FiPrinter size={14} /> {isKm ? "បង្កាន់ដៃ 80mm" : "Thermal 80mm"}
              </Button>
              <Button
                small
                variant="secondary"
                onClick={() =>
                  printDepotCreditPaymentReceipt(paymentReceipt, {
                    paper: "A5",
                    depotSettings,
                  })
                }
              >
                <FiFileText size={14} /> {isKm ? "បង្កាន់ដៃ A5" : "Receipt A5"}
              </Button>
              <Button
                small
                variant="secondary"
                loading={receiptPngBusy}
                loadingText={isKm ? "កំពុងបង្កើត..." : "Generating..."}
                className="col-span-2"
                onClick={async () => {
                  setReceiptPngBusy(true);
                  try {
                    const res = await shareOrDownloadCreditPaymentReceiptImage(
                      paymentReceipt,
                      depotSettings,
                    );
                    if (res.shared || res.downloaded) {
                      triggerToast?.(
                        isKm
                          ? "បានបង្កើតរូបបង្កាន់ដៃសងបំណុល PNG!"
                          : "Payment receipt PNG ready!",
                        "success",
                      );
                    }
                  } finally {
                    setReceiptPngBusy(false);
                  }
                }}
              >
                <FiImage size={14} />{" "}
                {isKm
                  ? "ផ្ញើ / ទាញយករូបបង្កាន់ដៃ PNG (Messenger / Telegram)"
                  : "Share / Download Receipt PNG"}
              </Button>
            </div>

            {/* 1-Tap Official A4 Settlement / Payoff Thumbprint Document */}
            {(paymentReceipt.accountKey || paymentReceipt.accountSnapshot) && (
              <Button
                full
                variant="secondary"
                onClick={() => {
                  const targetAcc =
                    creditBook.accounts.find((a) => a.accountKey === paymentReceipt.accountKey) ||
                    paymentReceipt.accountSnapshot;
                  if (targetAcc) {
                    openAgreementModal(targetAcc, "settlement", {
                      thisPaymentUsd: paymentReceipt.paidUsd,
                      interestPaidUsd: paymentReceipt.interestPaidUsd || 0,
                      settlementDateIso: String(paymentReceipt.paidAt || "").slice(0, 10),
                      paymentAlreadyRecorded: true,
                    });
                  }
                  setPaymentReceipt(null);
                }}
              >
                <FiFileText size={14} />{" "}
                {paymentReceipt.remainingBalanceUsd <= 0.009
                  ? isKm
                    ? "បោះពុម្ពលិខិតបិទបំណុល ១០០% A4 (ផ្តិតមេដៃ)"
                    : "Print A4 Full Payoff Certificate (Thumbprint)"
                  : isKm
                    ? "បោះពុម្ពលិខិតសងប្រាក់ & នៅសល់ A4 (ផ្តិតមេដៃ)"
                    : "Print A4 Partial Settlement Doc (Thumbprint)"}
              </Button>
            )}

            {paymentReceipt.remainingBalanceUsd <= 0.009 && (
              <Button
                full
                variant="secondary"
                onClick={() => {
                  setStatusFilter("settled");
                  setAgingFilter("all");
                  setPaymentReceipt(null);
                  setActiveAccKey(null);
                }}
              >
                <FiCheckCircle size={14} />{" "}
                {isKm ? "មើលគណនីក្នុងផ្ទាំង «សងដាច់ហើយ»" : "View Account in Settled Tab"}
              </Button>
            )}

            <Button
              full
              onClick={() => setPaymentReceipt(null)}
              className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
            >
              {isKm ? "បិទ" : "Done"}
            </Button>
          </div>
        )}
      </Modal>

      {/* Editable 2-Document A4 Debt Agreement & Settlement Thumbprint Editor Modal */}
      <DepotDebtAgreementModal
        open={Boolean(resolvedAgreementAccount)}
        onClose={() => setAgreementModalState(null)}
        account={resolvedAgreementAccount}
        initialDocMode={agreementModalState?.docMode || "agreement"}
        initialSettlementContext={agreementModalState?.settlementContext || null}
        depotSettings={depotSettings}
        actorEmail={actorEmail}
        onSettingsUpdated={onSettingsUpdated}
        onPaymentRecorded={() => onReload?.(true)}
        triggerToast={triggerToast}
      />

      {/* Full-Screen Proof Photo Lightbox */}
      {lightboxPhoto && (
        <div
          onClick={() => setLightboxPhoto(null)}
          className="fixed inset-0 z-[9999] bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-3xl w-full bg-slate-900 rounded-2xl overflow-hidden border border-slate-700 shadow-2xl"
          >
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-800 text-white text-xs font-bold">
              <span>
                {lightboxPhoto.label || (isKm ? "រូបភាពភស្តុតាង" : "Proof Photo")}
                {lightboxPhoto.addedAt ? ` • ${lightboxPhoto.addedAt}` : ""}
              </span>
              <button
                type="button"
                onClick={() => setLightboxPhoto(null)}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white cursor-pointer"
              >
                <FiX size={16} />
              </button>
            </div>
            <div className="max-h-[78dvh] overflow-auto flex items-center justify-center bg-black p-2">
              <img
                src={normalizeImageUrl(lightboxPhoto.url)}
                alt={lightboxPhoto.label || "Proof"}
                className="max-w-full max-h-[74dvh] object-contain rounded-lg"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
