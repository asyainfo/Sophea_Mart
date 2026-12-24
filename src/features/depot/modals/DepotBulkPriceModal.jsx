import { useState, useMemo } from "react";
import { useTranslation } from "react-i18next";
import {
  FiSliders,
  FiAlertTriangle,
  FiCheck,
  FiSearch,
} from "react-icons/fi";
import Modal from "../../../shared/components/ui/Modal";
import Button from "../../../shared/components/ui/Button";
import { DEPOT_CATEGORIES } from "../data/depotCategories";
import {
  computeBulkMaterialPriceUpdates,
  formatDepotDisplayName,
  formatDepotUnitLabel,
} from "../utils/depot";
import { depotApi } from "../services/depotApi";
import { fmt } from "../../../shared/utils/currency";

const PERCENT_PRESETS = [-5, -3, 2, 3, 5, 10];
const USD_PRESETS = [-0.5, -0.25, 0.1, 0.25, 0.5, 1];

/**
 * Bulk Price Update by Category Modal (កែតម្លៃតាមប្រភេទម្តងទាំងអស់)
 * Adjusts Retail, Contractor, Bulk Pack & Measurement Sections in 1 click with live preview.
 */
export default function DepotBulkPriceModal({
  open,
  onClose,
  materials = [],
  actorEmail = "",
  onSuccess,
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");

  const [category, setCategory] = useState("all");
  const [search, setSearch] = useState("");
  const [mode, setMode] = useState("amount_usd"); // "amount_usd" | "percent"
  const [valueInput, setValueInput] = useState("0.25");
  const [roundingStep, setRoundingStep] = useState("0.05");
  const [updateRetail, setUpdateRetail] = useState(true);
  const [updateContractor, setUpdateContractor] = useState(true);
  const [updateBulk, setUpdateBulk] = useState(true);
  const [updateSections, setUpdateSections] = useState(true);
  const [updateCost, setUpdateCost] = useState(false);
  const [saving, setSaving] = useState(false);

  const preview = useMemo(
    () =>
      computeBulkMaterialPriceUpdates(materials, {
        category,
        search,
        mode,
        value: Number(valueInput || 0),
        updateRetail,
        updateContractor,
        updateBulk,
        updateSections,
        updateCost,
        roundingStep: Number(roundingStep || 0.01),
      }),
    [
      materials,
      category,
      search,
      mode,
      valueInput,
      updateRetail,
      updateContractor,
      updateBulk,
      updateSections,
      updateCost,
      roundingStep,
    ],
  );

  const handleApply = async () => {
    if (saving || preview.affectedCount === 0) return;
    if (!updateRetail && !updateContractor && !updateBulk && !updateSections && !updateCost) {
      triggerToast?.(
        isKm ? "សូមធីកជ្រើសប្រភេទតម្លៃយ៉ាងតិច ១!" : "Select at least one price tier to update!",
        "warning",
      );
      return;
    }
    setSaving(true);
    try {
      const { updatedCount, error } = await depotApi.bulkUpdateMaterialPrices(
        preview.updates,
        actorEmail,
      );
      if (error) {
        triggerToast?.(error.message || "Bulk update failed", "error");
        return;
      }
      triggerToast?.(
        isKm
          ? `បានកែតម្លៃសម្ភារៈ ${updatedCount} មុខរួចរាល់!`
          : `Updated prices on ${updatedCount} material(s)!`,
        "success",
      );
      onSuccess?.();
      onClose?.();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => !saving && onClose?.()}
      size="xl"
      title={
        isKm
          ? "កែតម្លៃតាមប្រភេទម្តងទាំងអស់ — ដេប៉ូ សុខលាង"
          : "Bulk Price Update by Category"
      }
      subtitle={
        isKm
          ? "ដំឡើង ឬបញ្ចុះតម្លៃស៊ីម៉ង់ត៍ ដែក ខ្សាច់ ឬប្រភេទណាមួយក្នុង ១ ចុច — ពិនិត្យតម្លៃចាស់ → ថ្មីមុនពេលរក្សាទុក"
          : "Adjust an entire category's Retail, Contractor, Bulk & section prices in 1 click with live preview"
      }
    >
      <div className="space-y-4 text-xs sm:text-sm">
        {/* Controls Card */}
        <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            <div className="sm:col-span-5">
              <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
                {isKm ? "ជ្រើសប្រភេទសម្ភារៈ" : "Target Category"}
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs font-bold outline-none"
              >
                <option value="all">
                  {isKm ? `គ្រប់ប្រភេទទាំងអស់ (${materials.length})` : `All Categories (${materials.length})`}
                </option>
                {DEPOT_CATEGORIES.map((c) => {
                  const cnt = materials.filter((m) => m.category === c.dbValue).length;
                  return (
                    <option key={c.dbValue} value={c.dbValue}>
                      {isKm ? c.km : c.en} ({cnt})
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="sm:col-span-4">
              <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
                {isKm ? "ចម្រោះឈ្មោះ / ម៉ាក (ជម្រើស)" : "Filter Brand / Name (Opt)"}
              </label>
              <div className="relative">
                <FiSearch
                  size={13}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={isKm ? "ឧ. SCG, Chip Mong, 12mm..." : "e.g. SCG, 12mm..."}
                  className="w-full pl-8 pr-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs outline-none"
                />
              </div>
            </div>

            <div className="sm:col-span-3">
              <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
                {isKm ? "បង្គត់តម្លៃថ្មី" : "Round New Price"}
              </label>
              <select
                value={roundingStep}
                onChange={(e) => setRoundingStep(e.target.value)}
                className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs font-bold outline-none"
              >
                <option value="0.01">{isKm ? "ពិតប្រាកដ ($0.01)" : "Exact ($0.01)"}</option>
                <option value="0.05">{isKm ? "ជិត $0.05" : "Nearest $0.05"}</option>
                <option value="0.10">{isKm ? "ជិត $0.10" : "Nearest $0.10"}</option>
                <option value="0.25">{isKm ? "ជិត $0.25" : "Nearest $0.25"}</option>
              </select>
            </div>
          </div>

          {/* Adjustment Mode + Value + Quick Presets */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
            <div className="sm:col-span-5">
              <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
                {isKm ? "របៀបកែតម្លៃ" : "Adjustment Mode"}
              </label>
              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => {
                    setMode("amount_usd");
                    setValueInput("0.25");
                  }}
                  className={`py-1.5 rounded-lg text-xs font-extrabold cursor-pointer transition ${
                    mode === "amount_usd"
                      ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                      : "text-slate-600 dark:text-slate-300"
                  }`}
                >
                  {isKm ? "+$ / -$ (ដុល្លារ)" : "+$ / -$ USD"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode("percent");
                    setValueInput("3");
                  }}
                  className={`py-1.5 rounded-lg text-xs font-extrabold cursor-pointer transition ${
                    mode === "percent"
                      ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                      : "text-slate-600 dark:text-slate-300"
                  }`}
                >
                  {isKm ? "+% / -% (ភាគរយ)" : "+% / -% Percent"}
                </button>
              </div>
            </div>

            <div className="sm:col-span-3">
              <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
                {mode === "amount_usd"
                  ? isKm
                    ? "បូក ឬ ដក ($ / ឯកតាគោល)"
                    : "Delta ($ / Base Unit)"
                  : isKm
                    ? "បូក ឬ ដក (%)"
                    : "Change (%)"}
              </label>
              <input
                type="number"
                step="any"
                value={valueInput}
                onChange={(e) => setValueInput(e.target.value)}
                placeholder={mode === "amount_usd" ? "0.25" : "3"}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-sm font-black tabular-nums outline-none"
              />
            </div>

            <div className="sm:col-span-4 flex flex-wrap items-center gap-1">
              {(mode === "percent" ? PERCENT_PRESETS : USD_PRESETS).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setValueInput(String(p))}
                  className={`px-2 py-1.5 rounded-lg text-[11px] font-extrabold cursor-pointer transition ${
                    Number(valueInput) === p
                      ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                      : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                  }`}
                >
                  {p > 0 ? `+${p}` : p}
                  {mode === "percent" ? "%" : "$"}
                </button>
              ))}
            </div>
          </div>

          {/* Target Tiers Checkboxes */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-2 border-t border-slate-200/80 dark:border-slate-800 text-xs font-bold text-slate-700 dark:text-slate-300">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={updateRetail}
                onChange={(e) => setUpdateRetail(e.target.checked)}
                className="accent-slate-900 dark:accent-white"
              />
              {isKm ? "តម្លៃលក់រាយ" : "Retail Price"}
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={updateContractor}
                onChange={(e) => setUpdateContractor(e.target.checked)}
                className="accent-slate-900 dark:accent-white"
              />
              {isKm ? "តម្លៃមេជាង" : "Contractor Price"}
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={updateBulk}
                onChange={(e) => setUpdateBulk(e.target.checked)}
                className="accent-slate-900 dark:accent-white"
              />
              {isKm ? "តម្លៃឯកតាដុំ / កេស" : "Bulk Pack"}
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={updateSections}
                onChange={(e) => setUpdateSections(e.target.checked)}
                className="accent-slate-900 dark:accent-white"
              />
              {isKm ? "តម្លៃតាមខ្នាត/ផ្នែក (១ខាំ/កន្លះគីឡូ)" : "Measurement Sections"}
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer text-amber-700 dark:text-amber-400">
              <input
                type="checkbox"
                checked={updateCost}
                onChange={(e) => setUpdateCost(e.target.checked)}
                className="accent-amber-600"
              />
              {isKm ? "ថ្លៃដើមរោងចក្រ (Cost)" : "Factory Cost"}
            </label>
          </div>
        </div>

        {/* Below-Cost Warning Banner */}
        {preview.belowCostCount > 0 && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs font-bold flex items-center gap-2">
            <FiAlertTriangle size={15} className="shrink-0" />
            <span>
              {isKm
                ? `ប្រុងប្រយ័ត្ន៖ មានសម្ភារៈ ${preview.belowCostCount} មុខដែលតម្លៃថ្មីទាបជាងថ្លៃដើម! សូមពិនិត្យតារាងខាងក្រោម។`
                : `Warning: ${preview.belowCostCount} material(s) would drop below cost price! Review below before saving.`}
            </span>
          </div>
        )}

        {/* Live Before -> After Preview Table */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs font-extrabold">
            <span className="text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <FiSliders size={13} />
              {isKm
                ? `ពិនិត្យតម្លៃមុនរក្សាទុក (${preview.affectedCount} មុខ)`
                : `Live Price Preview (${preview.affectedCount} materials)`}
            </span>
            <span className="text-[11px] font-semibold text-slate-400">
              {isKm ? "តម្លៃចាស់ → តម្លៃថ្មី" : "Old → New"}
            </span>
          </div>

          {preview.affectedCount === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">
              {isKm
                ? "សូមបញ្ចូលចំនួនកែប្រែខុសពី ០ ឬជ្រើសប្រភេទដែលមានសម្ភារៈ។"
                : "Enter a non-zero adjustment or select a category with materials."}
            </div>
          ) : (
            <div className="max-h-72 overflow-y-auto custom-scroll overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-[10.5px] font-bold text-slate-500 sticky top-0">
                    <th className="p-2.5">{isKm ? "សម្ភារៈ" : "Material"}</th>
                    <th className="p-2.5 text-right">{isKm ? "លក់រាយ" : "Retail"}</th>
                    <th className="p-2.5 text-right">{isKm ? "មេជាង" : "Contractor"}</th>
                    <th className="p-2.5 text-right">{isKm ? "ខ្នាត / ថ្លៃដើម" : "Sections / Cost"}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                  {preview.updates.map((u) => (
                    <tr
                      key={u.id}
                      className={
                        u.isBelowCost ? "bg-rose-50/50 dark:bg-rose-500/5" : ""
                      }
                    >
                      <td className="p-2.5">
                        <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                          <span>{formatDepotDisplayName(u.material.name, isKm)}</span>
                          {u.isBelowCost && (
                            <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300 text-[9.5px] font-extrabold">
                              {isKm ? "ទាបជាងដើម" : "< Cost"}
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {formatDepotUnitLabel(u.material.base_unit, isKm)}
                          {u.material.brand ? ` • ${u.material.brand}` : ""}
                        </div>
                      </td>
                      <td className="p-2.5 text-right whitespace-nowrap">
                        <span className="text-slate-400 line-through mr-1.5">
                          {fmt(u.oldRetailUsd)}
                        </span>
                        <span className="font-black text-slate-900 dark:text-white">
                          {fmt(u.nextRetailUsd)}
                        </span>
                        {u.retailDeltaUsd !== 0 && (
                          <span
                            className={`ml-1 text-[10px] font-bold ${
                              u.retailDeltaUsd > 0 ? "text-emerald-600" : "text-rose-600"
                            }`}
                          >
                            ({u.retailDeltaUsd > 0 ? "+" : ""}
                            {u.retailDeltaUsd.toFixed(2)})
                          </span>
                        )}
                      </td>
                      <td className="p-2.5 text-right whitespace-nowrap">
                        <span className="text-slate-400 line-through mr-1.5">
                          {fmt(u.oldContractorUsd)}
                        </span>
                        <span className="font-extrabold text-slate-800 dark:text-slate-200">
                          {fmt(u.nextContractorUsd)}
                        </span>
                      </td>
                      <td className="p-2.5 text-right whitespace-nowrap text-[10.5px] text-slate-500">
                        <div>
                          {isKm ? "ដើម" : "Cost"}: {fmt(u.nextCostUsd)}
                        </div>
                        {u.sectionsCount > 0 && (
                          <div className="text-amber-600 dark:text-amber-400 font-bold">
                            {u.sectionsCount} {isKm ? "ខ្នាត" : "sections"}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="secondary" disabled={saving} onClick={onClose}>
            {isKm ? "បោះបង់" : "Cancel"}
          </Button>
          <Button
            loading={saving}
            disabled={preview.affectedCount === 0}
            onClick={handleApply}
            className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
          >
            <FiCheck size={14} />{" "}
            {isKm
              ? `រក្សាទុកតម្លៃថ្មី (${preview.affectedCount} មុខ)`
              : `Apply to ${preview.affectedCount} Material(s)`}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
