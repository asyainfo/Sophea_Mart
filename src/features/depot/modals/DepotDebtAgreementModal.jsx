import { useState, useEffect } from "react";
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
} from "react-icons/fi";
import Modal from "../../../shared/components/ui/Modal";
import Button from "../../../shared/components/ui/Button";
import DepotFontSizePicker from "../components/DepotFontSizePicker";
import {
  buildDefaultDebtAgreementRules,
  KHMER_AGREEMENT_RULE_PRESETS,
  printDepotDebtAgreement,
  shareOrDownloadDebtAgreementImage,
  toKhmerNumber,
} from "../utils/printer/creditBook";
import { formatKhmerDateTime } from "../utils/printer/common";
import { depotApi } from "../services/depotApi";
import { clampPrintFontScale, normalizeDepotSettings } from "../utils/depotSettings";
import { fmt, fmtKHR } from "../../../shared/utils/currency";

export default function DepotDebtAgreementModal({
  open = false,
  onClose,
  account = null,
  depotSettings = null,
  actorEmail = "",
  onSettingsUpdated,
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");

  const [docTitle, setDocTitle] = useState("លិខិតទទួលស្គាល់បំណុល និងកិច្ចសន្យាសងប្រាក់");
  const [nationalId, setNationalId] = useState("");
  const [dueDateText, setDueDateText] = useState("");
  const [placeDateLine, setPlaceDateLine] = useState("");
  const [rules, setRules] = useState([]);
  const [fontScale, setFontScale] = useState(() =>
    clampPrintFontScale(depotSettings?.print_font_scale, 1.0),
  );
  const [savingDefault, setSavingDefault] = useState(false);
  const [exportingPng, setExportingPng] = useState(false);

  useEffect(() => {
    if (!open || !account) return;
    const todayKh = formatKhmerDateTime(new Date().toISOString(), false);
    const defaultDue = account.nextDueDate
      ? formatKhmerDateTime(`${account.nextDueDate}T05:00:00Z`, false)
      : "ថ្ងៃទី ........ ខែ ................ ឆ្នាំ ២០........";
    setDocTitle("លិខិតទទួលស្គាល់បំណុល និងកិច្ចសន្យាសងប្រាក់");
    setNationalId(String(account.nationalId || "").trim());
    setDueDateText(defaultDue);
    setPlaceDateLine(`ធ្វើនៅខេត្តព្រៃវែង ${todayKh}`);
    setFontScale(clampPrintFontScale(depotSettings?.print_font_scale, 1.0));
    setRules(buildDefaultDebtAgreementRules(account, depotSettings, { dueDateText: defaultDue }));
  }, [open, account, depotSettings]);

  const handleUpdateRule = (idx, field, val) => {
    setRules((prev) =>
      prev.map((r, i) => (i === idx ? { ...r, [field]: val } : r)),
    );
  };

  const handleAddBlankRule = () => {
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
    setRules((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleMoveRule = (idx, dir) => {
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
    setRules(
      buildDefaultDebtAgreementRules(account, depotSettings, {
        useSavedTemplate: false,
        dueDateText,
      }),
    );
    triggerToast?.(
      isKm ? "បានកំណត់ប្រការលំនាំដើមស្តង់ដារឡើងវិញ!" : "Reset to standard Cambodian rules!",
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
        debt_agreement_rules: cleanRules,
      });
      const res = await depotApi.saveDepotSettings(merged, actorEmail);
      onSettingsUpdated?.(res.settings);
      triggerToast?.(
        isKm
          ? `បានរក្សាទុកប្រការទាំង ${cleanRules.length} និងទំហំអក្សរ ${Math.round(fontScale * 100)}% ជាគំរូដេប៉ូលំនាំដើម!`
          : `Saved ${cleanRules.length} rule(s) & ${Math.round(fontScale * 100)}% print font size as Depot default!`,
        "success",
      );
    } finally {
      setSavingDefault(false);
    }
  };

  const buildCustomOptions = () => ({
    docTitle: docTitle.trim(),
    nationalId: nationalId.trim(),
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
          isKm ? "បានរក្សាទុករូបភាពលិខិតបំណុល (PNG)!" : "Saved debt agreement PNG!",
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
            ? "កែសម្រួលប្រការ & បោះពុម្ពលិខិតបំណុល (១ ទំព័រ A4)"
            : "Edit Rules & Print Debt Agreement (1-Page A4)"}
        </span>
      }
      subtitle={`${account.name || ""} • ${fmt(totalPayable)} (${fmtKHR(totalPayable)})`}
    >
      <div className="space-y-4 text-xs sm:text-sm">
        {/* Adjustable Print Font Size (Small / Standard / Large / Extra Large for elders) */}
        <DepotFontSizePicker
          value={fontScale}
          onChange={setFontScale}
          showHint
        />

        {/* Document Header Fields */}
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
              {isKm ? "កាលកំណត់ត្រូវសង" : "Repayment Due Date Text"}
            </label>
            <input
              type="text"
              value={dueDateText}
              onChange={(e) => setDueDateText(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-sm outline-none focus:border-slate-900 dark:focus:border-slate-400"
            />
          </div>
          <div className="sm:col-span-2">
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
          <div className="space-y-2.5 max-h-[38vh] overflow-y-auto pr-1 custom-scroll">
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
            <FiPrinter size={14} /> {isKm ? "បោះពុម្ព A4 (១ ទំព័រ)" : "Print A4 (1 Page)"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
