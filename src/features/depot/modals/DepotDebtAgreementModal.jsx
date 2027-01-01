import { useState, useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import {
  FiFileText,
  FiPrinter,
  FiImage,
  FiPlus,
  FiTrash2,
  FiChevronUp,
  FiChevronDown,
  FiRotateCcw,
  FiSave,
  FiCheckCircle,
  FiRefreshCw,
  FiEyeOff,
  FiDollarSign,
} from "react-icons/fi";
import Modal from "../../../shared/components/ui/Modal";
import Button from "../../../shared/components/ui/Button";
import DepotFontSizePicker from "../components/DepotFontSizePicker";
import {
  AGREEMENT_AMOUNT_DISPLAY_MODES,
  buildDefaultDebtAgreementRules,
  buildDefaultDebtSettlementRules,
  computeDebtSettlementSnapshot,
  KHMER_AGREEMENT_RULE_PRESETS,
  printDepotDebtAgreement,
  resolveAccountOriginalPurchaseDate,
  shareOrDownloadDebtAgreementImage,
  toKhmerNumber,
} from "../utils/printer/creditBook";
import { formatKhmerDateTime } from "../utils/printer/common";
import { depotApi } from "../services/depotApi";
import { round2 } from "../utils/depot";
import { clampPrintFontScale, normalizeDepotSettings } from "../utils/depotSettings";
import { fmt, fmtKHR } from "../../../shared/utils/currency";

const TITLE_AGREEMENT = "លិខិតទទួលស្គាល់បំណុល និងកិច្ចសន្យាសងប្រាក់";
const TITLE_SETTLEMENT_PARTIAL = "លិខិតទូទាត់សងបំណុល និងបញ្ជាក់សមតុល្យនៅសល់";
const TITLE_SETTLEMENT_FULL = "លិខិតបញ្ជាក់ការទូទាត់សងផ្តាច់បំណុល";

export default function DepotDebtAgreementModal({
  open = false,
  onClose,
  account = null,
  initialDocMode = "agreement", // "agreement" | "settlement"
  initialSettlementContext = null,
  depotSettings = null,
  actorEmail = "",
  onSettingsUpdated,
  onPaymentRecorded,
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");

  const [docMode, setDocMode] = useState("agreement");
  // Document 1 option: hide grand total & interest by default for initial thumbprint agreement
  const [amountDisplayMode, setAmountDisplayMode] = useState("no_total_no_interest");
  // Document 2 options (Partial Settlement / Full Payoff Certificate)
  const [settlementType, setSettlementType] = useState("partial"); // "partial" | "full"
  const [originalDateIso, setOriginalDateIso] = useState("");
  const [settlementDateIso, setSettlementDateIso] = useState("");
  const [accruedInterestInput, setAccruedInterestInput] = useState("0");
  const [interestWaiverInput, setInterestWaiverInput] = useState("0");
  const [thisPaymentInput, setThisPaymentInput] = useState("0");
  const [paymentAlreadyRecorded, setPaymentAlreadyRecorded] = useState(true);
  const [settlementAllocMode, setSettlementAllocMode] = useState("interest_first");
  const [settlementPayMethod, setSettlementPayMethod] = useState("cash");
  const [recordingPayment, setRecordingPayment] = useState(false);

  // Shared official legal fields
  const [docTitle, setDocTitle] = useState(TITLE_AGREEMENT);
  const [nationalId, setNationalId] = useState("");
  const [guarantorName, setGuarantorName] = useState("");
  const [guarantorPhone, setGuarantorPhone] = useState("");
  const [dueDateText, setDueDateText] = useState("");
  const [placeDateLine, setPlaceDateLine] = useState("");
  const [rules, setRules] = useState([]);
  const [rulesManuallyEdited, setRulesManuallyEdited] = useState(false);
  const [fontScale, setFontScale] = useState(() =>
    clampPrintFontScale(depotSettings?.print_font_scale, 1.0),
  );
  const [savingDefault, setSavingDefault] = useState(false);
  const [exportingPng, setExportingPng] = useState(false);

  const accountKey = account?.accountKey || "";

  useEffect(() => {
    if (!open || !account) return;
    const todayIso = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Phnom_Penh" });
    const settleIso =
      String(initialSettlementContext?.settlementDateIso || "").slice(0, 10) || todayIso;
    const origMeta = resolveAccountOriginalPurchaseDate(account, settleIso);
    const todayKh = formatKhmerDateTime(`${settleIso}T05:00:00Z`, false);
    const defaultDue = account.nextDueDate
      ? formatKhmerDateTime(`${account.nextDueDate}T05:00:00Z`, false)
      : "ថ្ងៃទី ........ ខែ ................ ឆ្នាំ ២០........";

    const nextMode = initialDocMode === "settlement" ? "settlement" : "agreement";
    const autoFull =
      Number(account.balanceDueUsd || 0) <= 0.009 &&
      Number(account.accruedInterestUsd || 0) <= 0.009;
    const nextSettleType = autoFull ? "full" : "partial";
    const defaultAccrued = String(Number(account.accruedInterestUsd || 0));
    const latestRecordedPay = Number(
      (account.accountPayments || [])
        .filter((p) => Number(p?.amount_usd || 0) > 0)
        .slice(-1)[0]?.amount_usd || 0,
    );
    const openedFromReceipt = Boolean(initialSettlementContext?.paymentAlreadyRecorded);
    const latestPay =
      initialSettlementContext?.thisPaymentUsd !== undefined
        ? Number(initialSettlementContext.thisPaymentUsd || 0)
        : latestRecordedPay;
    const initAmountMode = "no_total_no_interest";
    const initWitness = String(account.guarantorName || "").trim();

    setDocMode(nextMode);
    setAmountDisplayMode(initAmountMode);
    setSettlementType(nextSettleType);
    setOriginalDateIso(origMeta.isoDate);
    setSettlementDateIso(settleIso);
    setAccruedInterestInput(defaultAccrued);
    setInterestWaiverInput("0");
    setThisPaymentInput(latestPay > 0 ? String(latestPay) : "");
    setPaymentAlreadyRecorded(openedFromReceipt || latestRecordedPay > 0);
    setSettlementAllocMode(Number(account.accruedInterestUsd || 0) > 0.009 ? "interest_first" : "principal_first");
    setSettlementPayMethod("cash");
    setNationalId(String(account.nationalId || "").trim());
    setGuarantorName(initWitness);
    setGuarantorPhone(String(account.guarantorPhone || "").trim());
    setDueDateText(defaultDue);
    setPlaceDateLine(`ធ្វើនៅខេត្តព្រៃវែង ${todayKh}`);
    setFontScale(clampPrintFontScale(depotSettings?.print_font_scale, 1.0));
    setRulesManuallyEdited(false);

    if (nextMode === "settlement") {
      setDocTitle(autoFull ? TITLE_SETTLEMENT_FULL : TITLE_SETTLEMENT_PARTIAL);
      setRules(
        buildDefaultDebtSettlementRules(account, depotSettings, {
          settlementType: nextSettleType,
          originalDateIso: origMeta.isoDate,
          settlementDateIso: settleIso,
          accruedInterestUsd: Number(defaultAccrued || 0),
          interestWaiverUsd: 0,
          thisPaymentUsd: latestPay,
          paymentAlreadyRecorded: openedFromReceipt || latestRecordedPay > 0,
          allocationMode: Number(account.accruedInterestUsd || 0) > 0.009 ? "interest_first" : "principal_first",
          dueDateText: defaultDue,
          guarantorName: initWitness,
        }),
      );
    } else {
      setDocTitle(TITLE_AGREEMENT);
      setRules(
        buildDefaultDebtAgreementRules(account, depotSettings, {
          dueDateText: defaultDue,
          amountDisplayMode: initAmountMode,
          guarantorName: initWitness,
        }),
      );
    }
    // Re-initialize only when modal opens or switches to a different debtor/mode
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, accountKey, initialDocMode, initialSettlementContext]);

  const liveSettlementSnap = useMemo(() => {
    if (!account) return null;
    return computeDebtSettlementSnapshot(account, {
      settlementType,
      originalDateIso,
      settlementDateIso,
      accruedInterestUsd: Math.max(0, Number(accruedInterestInput || 0)),
      interestWaiverUsd: Math.max(0, Number(interestWaiverInput || 0)),
      thisPaymentUsd: Math.max(0, Number(thisPaymentInput || 0)),
      paymentAlreadyRecorded,
      allocationMode: settlementAllocMode,
    });
  }, [
    account,
    settlementType,
    originalDateIso,
    settlementDateIso,
    accruedInterestInput,
    interestWaiverInput,
    thisPaymentInput,
    paymentAlreadyRecorded,
    settlementAllocMode,
  ]);

  // Auto-keep Document 2 legal clauses synced in real time while user adjusts payment/interest/waiver
  useEffect(() => {
    if (!open || !account || docMode !== "settlement" || rulesManuallyEdited) return;
    setRules(
      buildDefaultDebtSettlementRules(account, depotSettings, {
        settlementType,
        originalDateIso,
        settlementDateIso,
        accruedInterestUsd: Math.max(0, Number(accruedInterestInput || 0)),
        interestWaiverUsd: Math.max(0, Number(interestWaiverInput || 0)),
        thisPaymentUsd: Math.max(0, Number(thisPaymentInput || 0)),
        paymentAlreadyRecorded,
        allocationMode: settlementAllocMode,
        dueDateText,
        guarantorName,
      }),
    );
  }, [
    open,
    account,
    depotSettings,
    docMode,
    rulesManuallyEdited,
    settlementType,
    originalDateIso,
    settlementDateIso,
    accruedInterestInput,
    interestWaiverInput,
    thisPaymentInput,
    paymentAlreadyRecorded,
    settlementAllocMode,
    dueDateText,
    guarantorName,
  ]);

  const regenerateRulesForMode = (
    nextMode,
    {
      nextAmountMode = amountDisplayMode,
      nextSettleType = settlementType,
      useSavedTemplate = true,
      nextThisPay = thisPaymentInput,
      nextRecorded = paymentAlreadyRecorded,
    } = {},
  ) => {
    if (!account) return;
    setRulesManuallyEdited(false);
    if (nextMode === "settlement") {
      setRules(
        buildDefaultDebtSettlementRules(account, depotSettings, {
          settlementType: nextSettleType,
          originalDateIso,
          settlementDateIso,
          accruedInterestUsd: Math.max(0, Number(accruedInterestInput || 0)),
          interestWaiverUsd: Math.max(0, Number(interestWaiverInput || 0)),
          thisPaymentUsd: Math.max(0, Number(nextThisPay || 0)),
          paymentAlreadyRecorded: nextRecorded,
          allocationMode: settlementAllocMode,
          dueDateText,
          guarantorName,
        }),
      );
    } else {
      setRules(
        buildDefaultDebtAgreementRules(account, depotSettings, {
          useSavedTemplate,
          dueDateText,
          amountDisplayMode: nextAmountMode,
          guarantorName,
        }),
      );
    }
  };

  const handleSwitchDocMode = (nextMode) => {
    if (nextMode === docMode) return;
    setDocMode(nextMode);
    if (nextMode === "settlement") {
      setDocTitle(
        settlementType === "full" ? TITLE_SETTLEMENT_FULL : TITLE_SETTLEMENT_PARTIAL,
      );
    } else {
      setDocTitle(TITLE_AGREEMENT);
    }
    regenerateRulesForMode(nextMode);
  };

  const handleSwitchAmountDisplayMode = (nextAmountMode) => {
    setAmountDisplayMode(nextAmountMode);
    regenerateRulesForMode("agreement", { nextAmountMode });
  };

  const handleSwitchSettlementType = (nextType) => {
    setSettlementType(nextType);
    setDocTitle(nextType === "full" ? TITLE_SETTLEMENT_FULL : TITLE_SETTLEMENT_PARTIAL);
    let nextPayStr = thisPaymentInput;
    let nextRec = paymentAlreadyRecorded;
    if (
      nextType === "full" &&
      account &&
      Number(account.totalPayableWithInterestUsd ?? account.balanceDueUsd ?? 0) > 0.009
    ) {
      const netInt = Math.max(
        0,
        round2(Number(accruedInterestInput || 0) - Number(interestWaiverInput || 0)),
      );
      const fullPay = round2(Number(account.balanceDueUsd || 0) + netInt);
      nextPayStr = String(fullPay);
      nextRec = false;
      setThisPaymentInput(nextPayStr);
      setPaymentAlreadyRecorded(false);
    }
    regenerateRulesForMode("settlement", {
      nextSettleType: nextType,
      nextThisPay: nextPayStr,
      nextRecorded: nextRec,
    });
  };

  // 1-Tap Save Draft Payment straight into Supabase Credit Book so DB & printed thumbprint paper match 100%
  const handleRecordDraftPaymentNow = async () => {
    if (!account || recordingPayment || !liveSettlementSnap?.isDraftUnrecordedPayment) return;
    const payAmt = round2(Number(thisPaymentInput || 0));
    if (payAmt <= 0.009) return;
    const waiverUsd = Math.max(0, round2(Number(interestWaiverInput || 0)));
    const netAgreedInt = Math.max(
      0,
      round2(Number(accruedInterestInput || 0) - waiverUsd),
    );
    const baseRef =
      settlementType === "full"
        ? "សងផ្តាច់បំណុល ១០០% (លិខិតផ្តិតមេដៃ)"
        : "បង់សងបំណុលដំណាក់កាល (លិខិតផ្តិតមេដៃ)";
    const refWithWaiver =
      waiverUsd > 0.009
        ? `${baseRef} [អនុគ្រោះការប្រាក់ -$${waiverUsd.toFixed(2)}]`
        : baseRef;
    setRecordingPayment(true);
    try {
      const res = await depotApi.recordCreditSettlementWithInterest({
        unpaidOrders: account.unpaidOrders || [],
        amountUsd: payAmt,
        agreedInterestUsd: netAgreedInt,
        allocationMode: settlementAllocMode,
        settlementDateKey: settlementDateIso,
        paymentMethod: settlementPayMethod,
        referenceNote: refWithWaiver,
        actorEmail,
      });
      if (res.error) {
        triggerToast?.(res.error.message || "Payment failed", "error");
        return;
      }
      setPaymentAlreadyRecorded(true);
      setAccruedInterestInput(String(Number(res.nextCarriedInterestUsd || 0)));
      setInterestWaiverInput("0");
      if (res.willFullySettle) {
        setSettlementType("full");
        setDocTitle(TITLE_SETTLEMENT_FULL);
      }
      setRulesManuallyEdited(false);
      triggerToast?.(
        res.willFullySettle
          ? isKm
            ? `បានកត់ត្រាសងផ្តាច់ ១០០% (${fmt(res.appliedUsd)}) ចូលប្រព័ន្ធរួចរាល់ — អាចបោះពុម្ពលិខិតបិទបំណុលបានភ្លាម!`
            : `Recorded 100% payoff (${fmt(res.appliedUsd)}) — ready to print clearance doc!`
          : isKm
            ? `បានកត់ត្រាសង ${fmt(res.appliedUsd)} (ការប្រាក់ ${fmt(res.interestPaidUsd)} + ដើម ${fmt(res.principalPaidUsd)}) → នៅជំពាក់ ${fmt(res.remainingTotalAfterUsd)}!`
            : `Recorded ${fmt(res.appliedUsd)} (Int ${fmt(res.interestPaidUsd)} + Prin ${fmt(res.principalPaidUsd)}) → Left ${fmt(res.remainingTotalAfterUsd)}!`,
        "success",
      );
      onPaymentRecorded?.();
    } finally {
      setRecordingPayment(false);
    }
  };

  const handleUpdateRule = (idx, field, val) => {
    setRulesManuallyEdited(true);
    setRules((prev) =>
      prev.map((r, i) => (i === idx ? { ...r, [field]: val } : r)),
    );
  };

  const handleAddBlankRule = () => {
    setRulesManuallyEdited(true);
    setRules((prev) => {
      const nextNum = prev.length + 1;
      return [
        ...prev,
        {
          id: `rule-${Date.now()}`,
          title: `ប្រការ ${toKhmerNumber(nextNum)} (លក្ខខណ្ឌបន្ថែម)`,
          body: "",
        },
      ];
    });
  };

  const handleAddPresetRule = (preset) => {
    setRulesManuallyEdited(true);
    setRules((prev) => {
      const nextNum = prev.length + 1;
      return [
        ...prev,
        {
          id: `rule-${Date.now()}-${preset.id}`,
          title: `ប្រការ ${toKhmerNumber(nextNum)} (${preset.title})`,
          body: preset.body,
        },
      ];
    });
  };

  const handleRemoveRule = (idx) => {
    setRulesManuallyEdited(true);
    setRules((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleMoveRule = (idx, dir) => {
    setRulesManuallyEdited(true);
    setRules((prev) => {
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.splice(target, 0, moved);
      return copy;
    });
  };

  const handleResetStandard = () => {
    if (!account) return;
    regenerateRulesForMode(docMode, { useSavedTemplate: false });
    triggerToast?.(
      isKm ? "បានបង្កើតប្រការស្តង់ដារតាមតួលេខបច្ចុប្បន្នឡើងវិញ!" : "Regenerated standard Cambodian clauses!",
      "info",
    );
  };

  const handleSaveAsDefaultTemplate = async () => {
    if (savingDefault) return;
    const cleanRules = rules
      .filter((r) => String(r.title || "").trim() || String(r.body || "").trim())
      .map((r, idx) => ({
        id: r.id || `rule-${idx + 1}`,
        title: String(r.title || "").trim(),
        body: String(r.body || "").trim(),
      }));
    setSavingDefault(true);
    try {
      const merged = normalizeDepotSettings({
        ...(depotSettings || {}),
        print_font_scale: fontScale,
        ...(docMode === "agreement" ? { debt_agreement_rules: cleanRules } : {}),
      });
      const res = await depotApi.saveDepotSettings(merged, actorEmail);
      onSettingsUpdated?.(res.settings);
      triggerToast?.(
        isKm
          ? `បានរក្សាទុកទំហំអក្សរ ${Math.round(fontScale * 100)}%${docMode === "agreement" ? ` និងប្រការទាំង ${cleanRules.length}` : ""} ជាគំរូដេប៉ូលំនាំដើម!`
          : `Saved ${Math.round(fontScale * 100)}% font scale${docMode === "agreement" ? ` & ${cleanRules.length} rule(s)` : ""} as Depot default!`,
        "success",
      );
    } finally {
      setSavingDefault(false);
    }
  };

  const buildCustomOptions = () => ({
    docMode,
    amountDisplayMode,
    settlementType,
    originalDateIso,
    settlementDateIso,
    accruedInterestUsd: Math.max(0, Number(accruedInterestInput || 0)),
    interestWaiverUsd: Math.max(0, Number(interestWaiverInput || 0)),
    thisPaymentUsd: Math.max(0, Number(thisPaymentInput || 0)),
    paymentAlreadyRecorded,
    allocationMode: settlementAllocMode,
    docTitle: docTitle.trim(),
    nationalId: nationalId.trim(),
    guarantorName: guarantorName.trim(),
    guarantorPhone: guarantorPhone.trim(),
    dueDateText: dueDateText.trim(),
    placeDateLine: placeDateLine.trim(),
    fontScale,
    rules: rules.filter((r) => String(r.title || "").trim() || String(r.body || "").trim()),
  });

  const handlePrintA4 = () => {
    if (!account) return;
    printDepotDebtAgreement(account, depotSettings, buildCustomOptions());
  };

  const handleExportPng = async () => {
    if (!account || exportingPng) return;
    setExportingPng(true);
    try {
      const res = await shareOrDownloadDebtAgreementImage(
        account,
        depotSettings,
        buildCustomOptions(),
      );
      if (res?.downloaded) {
        triggerToast?.(
          docMode === "settlement"
            ? isKm
              ? "បានរក្សាទុករូបភាពលិខិតសងបំណុល (PNG)!"
              : "Saved settlement document PNG!"
            : isKm
              ? "បានរក្សាទុករូបភាពលិខិតបំណុល (PNG)!"
              : "Saved debt agreement PNG!",
          "success",
        );
      }
    } finally {
      setExportingPng(false);
    }
  };

  if (!account) return null;

  const totalPayable = Number(
    account.totalPayableWithInterestUsd ?? account.balanceDueUsd ?? 0,
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={
        <span className="flex items-center gap-2">
          <FiFileText className="text-slate-700 dark:text-slate-300" />
          {isKm
            ? "លិខិតបំណុល & លិខិតសងប្រាក់ផ្តិតស្នាមមេដៃ (១ ទំព័រ A4)"
            : "Debt Agreement & Settlement Thumbprint Docs (1-Page A4)"}
        </span>
      }
      subtitle={`${account.name || ""} • ${fmt(totalPayable)} (${fmtKHR(totalPayable)})`}
    >
      <div className="space-y-4 text-xs sm:text-sm">
        {/* 2-Document Switcher: Doc 1 (Initial Agreement) vs Doc 2 (Partial/Full Settlement) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-1.5 rounded-2xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => handleSwitchDocMode("agreement")}
            className={`flex items-start gap-2.5 p-2.5 rounded-xl text-left transition cursor-pointer ${
              docMode === "agreement"
                ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-sm"
                : "text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-900/70"
            }`}
          >
            <FiFileText size={16} className="mt-0.5 shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-extrabold leading-snug">
                {isKm
                  ? "១. លិខិតទទួលស្គាល់បំណុល (ដំបូង)"
                  : "1. Initial Debt Acknowledgment"}
              </div>
              <div className="text-[10.5px] opacity-75 leading-tight mt-0.5">
                {isKm
                  ? "អាចលាក់តម្លៃសរុប និងការប្រាក់ សម្រាប់ផ្តិតស្នាមមេដៃដំបូង"
                  : "Option to hide total price & interest for initial thumbprint"}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => handleSwitchDocMode("settlement")}
            className={`flex items-start gap-2.5 p-2.5 rounded-xl text-left transition cursor-pointer ${
              docMode === "settlement"
                ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-sm"
                : "text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-900/70"
            }`}
          >
            <FiCheckCircle size={16} className="mt-0.5 shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-extrabold leading-snug">
                {isKm
                  ? "២. លិខិតសងបំណុល / បិទបំណុល (សងខ្លះ ឬ ផ្តាច់)"
                  : "2. Partial Settlement / Full Payoff"}
              </div>
              <div className="text-[10.5px] opacity-75 leading-tight mt-0.5">
                {isKm
                  ? "បង្ហាញថ្ងៃទិញដើម ប្រាក់ដើម ការប្រាក់ ប្រាក់បានសង និងនៅសល់"
                  : "Shows original purchase date, principal, interest, paid & remaining"}
              </div>
            </div>
          </button>
        </div>

        {/* DOC 1 PANEL: Amount & Interest Visibility Switch */}
        {docMode === "agreement" && (
          <div className="p-3 rounded-2xl bg-amber-50/70 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-amber-900 dark:text-amber-300">
              <FiEyeOff size={13} />
              {isKm
                ? "របៀបបង្ហាញតម្លៃ និងការប្រាក់លើលិខិតទទួលស្គាល់បំណុលដំបូង៖"
                : "Amount & Interest Visibility on Initial Agreement:"}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
              {AGREEMENT_AMOUNT_DISPLAY_MODES.map((m) => {
                const active = amountDisplayMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => handleSwitchAmountDisplayMode(m.id)}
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
                      {isKm ? m.hintKm : m.hintEn}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* DOC 2 PANEL: Partial Settlement vs Full Payoff Live Calculator + 1-Tap Record to Ledger */}
        {docMode === "settlement" && liveSettlementSnap && (
          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-slate-800 dark:text-slate-200">
                <FiDollarSign size={13} />
                {isKm ? "ប្រភេទលិខិតទូទាត់សងបំណុល" : "Settlement Certificate Type"}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleSwitchSettlementType("partial")}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                    settlementType === "partial"
                      ? "bg-amber-600 text-white border-amber-600"
                      : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                  }`}
                >
                  {isKm ? "សងប្រាក់ខ្លះ (នៅជំពាក់បន្ត)" : "Partial Pay (Remaining)"}
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchSettlementType("full")}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                    settlementType === "full"
                      ? "bg-emerald-600 text-white border-emerald-600"
                      : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                  }`}
                >
                  {isKm ? "សងផ្តាច់ ១០០% (បិទបំណុល)" : "Full Payoff (100% Cleared)"}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 min-w-0">
              <div className="min-w-0 overflow-hidden">
                <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
                  {isKm ? "ថ្ងៃទិញជំពាក់ដំបូង" : "Original Purchase Date"}
                </label>
                <input
                  type="date"
                  value={originalDateIso}
                  onChange={(e) => setOriginalDateIso(e.target.value)}
                  className="block w-full min-w-0 max-w-full appearance-none px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs font-bold"
                />
              </div>
              <div className="min-w-0 overflow-hidden">
                <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
                  {isKm ? "ថ្ងៃទូទាត់សងប្រាក់" : "Settlement Date"}
                </label>
                <input
                  type="date"
                  value={settlementDateIso}
                  onChange={(e) => {
                    const nextIso = e.target.value;
                    setSettlementDateIso(nextIso);
                    if (nextIso) {
                      setPlaceDateLine(
                        `ធ្វើនៅខេត្តព្រៃវែង ${formatKhmerDateTime(`${nextIso}T05:00:00Z`, false)}`,
                      );
                    }
                  }}
                  className="block w-full min-w-0 max-w-full appearance-none px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
                  {isKm ? "ការប្រាក់គិតត្រឹមថ្ងៃសង ($)" : "Accrued Interest ($)"}
                </label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={accruedInterestInput}
                  onChange={(e) => setAccruedInterestInput(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs font-extrabold tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[10.5px] font-bold text-emerald-700 dark:text-emerald-400 mb-1">
                  {isKm ? "អនុគ្រោះ/បញ្ចុះការប្រាក់ ($)" : "Interest Waiver ($)"}
                </label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={interestWaiverInput}
                  onChange={(e) => setInterestWaiverInput(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-xl border border-emerald-200 dark:border-emerald-500/40 bg-white dark:bg-slate-900 text-base sm:text-xs font-extrabold tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
                  {isKm ? "ប្រាក់បង់លើកនេះ ($)" : "Paid Today ($)"}
                </label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={thisPaymentInput}
                  onChange={(e) => {
                    setThisPaymentInput(e.target.value);
                    // When typing a new payment directly here, treat as live draft payment until recorded!
                    setPaymentAlreadyRecorded(false);
                  }}
                  placeholder="0"
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs font-extrabold tabular-nums"
                />
              </div>
            </div>

            {/* Live Transparent Settlement Preview (updates immediately when typing Paid Today!) */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 tabular-nums">
              <div>
                <div className="text-[10px] font-bold text-slate-400">
                  {isKm ? "ប្រាក់ដើមដំបូង" : "Original Principal"}
                </div>
                <div className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
                  {fmt(liveSettlementSnap.originalPrincipalUsd)}
                </div>
                {liveSettlementSnap.remainingPrincipalUsd !== liveSettlementSnap.originalPrincipalUsd && (
                  <div className="text-[9.5px] font-semibold text-slate-400">
                    {isKm ? "ដើមនៅសល់" : "Left"}: {fmt(liveSettlementSnap.remainingPrincipalUsd)}
                  </div>
                )}
              </div>
              <div>
                <div className="text-[10px] font-bold text-amber-600">
                  {isKm ? "ការប្រាក់ព្រមព្រៀង" : "Agreed Interest"}
                </div>
                <div className="text-xs sm:text-sm font-black text-amber-600">
                  +{fmt(liveSettlementSnap.totalInterestAgreedUsd)}
                </div>
                {liveSettlementSnap.unpaidInterestUsd > 0.009 &&
                  liveSettlementSnap.interestPaidUsd > 0.009 && (
                    <div className="text-[9.5px] font-semibold text-amber-600/80">
                      {isKm ? "នៅសល់" : "Left"}: {fmt(liveSettlementSnap.unpaidInterestUsd)}
                    </div>
                  )}
              </div>
              <div>
                <div className="text-[10px] font-bold text-emerald-600">
                  {isKm ? "បានសងសរុប" : "Total Paid"}
                </div>
                <div className="text-xs sm:text-sm font-black text-emerald-600">
                  -{fmt(liveSettlementSnap.totalPaidAllUsd)}
                </div>
                {liveSettlementSnap.isDraftUnrecordedPayment && (
                  <div className="text-[9.5px] font-bold text-amber-600">
                    {isKm ? "កំពុងគណនា (មិនទាន់កត់)" : "Draft (not saved yet)"}
                  </div>
                )}
              </div>
              <div>
                <div className="text-[10px] font-bold text-slate-400">
                  {liveSettlementSnap.isFullPayoff
                    ? isKm
                      ? "ស្ថានភាព"
                      : "Status"
                    : isKm
                      ? "នៅជំពាក់បន្ត"
                      : "Remaining"}
                </div>
                <div
                  className={`text-xs sm:text-sm font-black ${
                    liveSettlementSnap.isFullPayoff
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-rose-600 dark:text-rose-400"
                  }`}
                >
                  {liveSettlementSnap.isFullPayoff
                    ? isKm
                      ? "សងផ្តាច់ ១០០%"
                      : "100% PAID"
                    : fmt(liveSettlementSnap.remainingTotalDueUsd)}
                </div>
              </div>
            </div>

            {/* 1-Tap Save Draft Payment straight into Credit Book Ledger */}
            {liveSettlementSnap.isDraftUnrecordedPayment && (account.unpaidOrders || []).length > 0 && (
              <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 space-y-2">
                <div className="text-[11px] font-bold text-amber-900 dark:text-amber-300">
                  {isKm
                    ? `ប្រាក់បង់លើកនេះ ${fmt(liveSettlementSnap.draftAppliedUsd)} (ការប្រាក់ ${fmt(liveSettlementSnap.draftInterestAppliedUsd)} + ប្រាក់ដើម ${fmt(liveSettlementSnap.draftPrincipalAppliedUsd)}) មិនទាន់បានកត់ចូលប្រព័ន្ធទេ — ចុចប៊ូតុងខាងក្រោមដើម្បីកត់ត្រាចូលសៀវភៅភ្លាម!`
                    : `Draft payment ${fmt(liveSettlementSnap.draftAppliedUsd)} (Int ${fmt(liveSettlementSnap.draftInterestAppliedUsd)} + Prin ${fmt(liveSettlementSnap.draftPrincipalAppliedUsd)}) is previewed live — click below to save into your ledger!`}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <select
                      value={settlementAllocMode}
                      onChange={(e) => setSettlementAllocMode(e.target.value)}
                      className="px-2 py-1 rounded-lg border border-amber-300 dark:border-amber-500/40 bg-white dark:bg-slate-900 text-base sm:text-[11px] font-bold"
                    >
                      <option value="interest_first">
                        {isKm ? "កាត់ការប្រាក់មុន → ដើម" : "Interest First -> Principal"}
                      </option>
                      <option value="principal_first">
                        {isKm ? "កាត់ប្រាក់ដើមមុន" : "Principal First"}
                      </option>
                      <option value="interest_only">
                        {isKm ? "បង់តែការប្រាក់" : "Interest Only"}
                      </option>
                    </select>
                    <select
                      value={settlementPayMethod}
                      onChange={(e) => setSettlementPayMethod(e.target.value)}
                      className="px-2 py-1 rounded-lg border border-amber-300 dark:border-amber-500/40 bg-white dark:bg-slate-900 text-base sm:text-[11px] font-bold"
                    >
                      <option value="cash">{isKm ? "សាច់ប្រាក់" : "Cash"}</option>
                      <option value="bank">{isKm ? "ABA KHQR" : "ABA KHQR"}</option>
                    </select>
                  </div>
                  <Button
                    small
                    variant="success"
                    type="button"
                    loading={recordingPayment}
                    loadingText={isKm ? "កំពុងកត់ត្រា..." : "Saving..."}
                    onClick={handleRecordDraftPaymentNow}
                  >
                    <FiCheckCircle size={13} />{" "}
                    {isKm
                      ? `កត់ត្រាការបង់សង ${fmt(liveSettlementSnap.draftAppliedUsd)} ចូលប្រព័ន្ធភ្លាម`
                      : `Save ${fmt(liveSettlementSnap.draftAppliedUsd)} Payment Now`}
                  </Button>
                </div>
              </div>
            )}

            <div className="flex justify-end">
              <Button
                small
                variant="secondary"
                type="button"
                onClick={() => regenerateRulesForMode("settlement")}
              >
                <FiRefreshCw size={12} />{" "}
                {isKm ? "ធ្វើបច្ចុប្បន្នភាពប្រការតាមតួលេខខាងលើ" : "Sync Clauses with Updated Figures"}
              </Button>
            </div>
          </div>
        )}

        {/* Adjustable Print Font Size (Small / Standard / Large / Extra Large for elders) */}
        <DepotFontSizePicker
          value={fontScale}
          onChange={setFontScale}
          showHint
        />

        {/* Document Header & Witness Fields */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-bold text-slate-500 mb-1">
              {isKm ? "ចំណងជើងលិខិតផ្លូវការ" : "Official Document Title"}
            </label>
            <input
              type="text"
              value={docTitle}
              onChange={(e) => setDocTitle(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold text-base sm:text-sm outline-none focus:border-slate-900 dark:focus:border-slate-400"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1">
              {isKm ? "លេខអត្តសញ្ញាណប័ណ្ណកូនបំណុល" : "Debtor National ID"}
            </label>
            <input
              type="text"
              value={nationalId}
              onChange={(e) => setNationalId(e.target.value)}
              placeholder={isKm ? "ទុកទំនេរដើម្បីសរសេរដៃលើក្រដាស" : "Leave blank to handwrite"}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-base sm:text-sm outline-none focus:border-slate-900 dark:focus:border-slate-400"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1">
              {isKm ? "ឈ្មោះអ្នកធានា / សាក្សី (កន្លែងផ្តិតមេដៃ)" : "Guarantor / Witness Name"}
            </label>
            <input
              type="text"
              value={guarantorName}
              onChange={(e) => setGuarantorName(e.target.value)}
              placeholder={isKm ? "ទុកទំនេរដើម្បីសរសេរដៃលើក្រដាស" : "Leave blank to handwrite"}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-sm outline-none focus:border-slate-900 dark:focus:border-slate-400"
            />
          </div>
          {!(docMode === "settlement" && settlementType === "full") && (
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {isKm ? "កាលកំណត់ត្រូវសង" : "Repayment Due Date Text"}
              </label>
              <input
                type="text"
                value={dueDateText}
                onChange={(e) => setDueDateText(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-sm outline-none focus:border-slate-900 dark:focus:border-slate-400"
              />
            </div>
          )}
          <div className={docMode === "settlement" && settlementType === "full" ? "sm:col-span-2" : ""}>
            <label className="block text-[11px] font-bold text-slate-500 mb-1">
              {isKm ? "ទីកន្លែង និងកាលបរិច្ឆេទធ្វើលិខិត" : "Place & Date Line"}
            </label>
            <input
              type="text"
              value={placeDateLine}
              onChange={(e) => setPlaceDateLine(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-sm outline-none focus:border-slate-900 dark:focus:border-slate-400"
            />
          </div>
        </div>

        {/* Editable Rules / Articles Header */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-extrabold text-slate-900 dark:text-white">
              {isKm
                ? `ប្រការ និងលក្ខខណ្ឌកិច្ចសន្យា (${rules.length} ប្រការ)`
                : `Agreement Rules & Articles (${rules.length})`}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button small variant="secondary" type="button" onClick={handleResetStandard}>
                <FiRotateCcw size={12} /> {isKm ? "ប្រការដើម" : "Reset"}
              </Button>
              <Button
                small
                variant="secondary"
                type="button"
                loading={savingDefault}
                loadingText={isKm ? "កំពុងរក្សា..." : "Saving..."}
                onClick={handleSaveAsDefaultTemplate}
              >
                <FiSave size={12} /> {isKm ? "រក្សាជាគំរូដេប៉ូ" : "Save Default"}
              </Button>
              <Button small variant="primary" type="button" onClick={handleAddBlankRule}>
                <FiPlus size={12} /> {isKm ? "បន្ថែមប្រការថ្មី" : "Add Rule"}
              </Button>
            </div>
          </div>

          {/* 1-Tap Quick Cambodian Legal Clauses */}
          <div className="flex flex-wrap items-center gap-1.5">
            {KHMER_AGREEMENT_RULE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleAddPresetRule(preset)}
                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer transition"
              >
                {isKm ? preset.labelKm : preset.labelEn}
              </button>
            ))}
          </div>

          {/* Rules Editor List */}
          <div className="space-y-2.5 max-h-[34vh] overflow-y-auto pr-1 custom-scroll">
            {rules.map((rule, idx) => (
              <div
                key={rule.id || idx}
                className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2"
              >
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={rule.title}
                    onChange={(e) => handleUpdateRule(idx, "title", e.target.value)}
                    placeholder={`ប្រការ ${toKhmerNumber(idx + 1)}`}
                    className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-extrabold text-xs sm:text-sm outline-none focus:border-slate-900 dark:focus:border-slate-400"
                  />
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => handleMoveRule(idx, -1)}
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                      title={isKm ? "រំកិលឡើងលើ" : "Move Up"}
                    >
                      <FiChevronUp size={13} />
                    </button>
                    <button
                      type="button"
                      disabled={idx === rules.length - 1}
                      onClick={() => handleMoveRule(idx, 1)}
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                      title={isKm ? "រំកិលចុះក្រោម" : "Move Down"}
                    >
                      <FiChevronDown size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveRule(idx)}
                      className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400 hover:bg-rose-100 cursor-pointer"
                      title={isKm ? "លុបប្រការនេះ" : "Remove Rule"}
                    >
                      <FiTrash2 size={13} />
                    </button>
                  </div>
                </div>
                <textarea
                  rows={2}
                  value={rule.body}
                  onChange={(e) => handleUpdateRule(idx, "body", e.target.value)}
                  placeholder={isKm ? "សរសេរខ្លឹមសារលក្ខខណ្ឌប្រការនេះ..." : "Write rule clause text..."}
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm leading-relaxed outline-none focus:border-slate-900 dark:focus:border-slate-400 resize-y"
                />
              </div>
            ))}
          </div>
        </div>

        {/* Footer Print / PNG Actions */}
        <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
          <Button variant="secondary" type="button" onClick={onClose}>
            {isKm ? "បិទ" : "Close"}
          </Button>
          <Button
            variant="secondary"
            type="button"
            loading={exportingPng}
            loadingText={isKm ? "កំពុងបង្កើត..." : "Generating..."}
            onClick={handleExportPng}
          >
            <FiImage size={14} /> {isKm ? "រក្សាទុក / ផ្ញើរូប PNG" : "Save / Share PNG"}
          </Button>
          <Button
            type="button"
            onClick={handlePrintA4}
            className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
          >
            <FiPrinter size={14} />{" "}
            {docMode === "settlement"
              ? isKm
                ? "បោះពុម្ពលិខិតសងប្រាក់ A4 (១ ទំព័រ)"
                : "Print Settlement A4 (1 Page)"
              : isKm
                ? "បោះពុម្ពលិខិតបំណុល A4 (១ ទំព័រ)"
                : "Print Agreement A4 (1 Page)"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
