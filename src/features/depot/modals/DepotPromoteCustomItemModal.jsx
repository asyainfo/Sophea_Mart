import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { FiPackage, FiCheckCircle } from "react-icons/fi";
import Modal from "../../../shared/components/ui/Modal";
import Button from "../../../shared/components/ui/Button";
import { DEPOT_CATEGORIES, DEPOT_BASE_UNITS } from "../data/depotCategories";
import { depotApi } from "../services/depotApi";
import { guessDepotCategoryFromName, parseDepotNumber, round2 } from "../utils/depot";

/**
 * 1-Tap "Save Custom Item to Depot Catalog" Modal.
 * Promotes a one-off custom item typed during a Phone Booking or Sales Invoice directly into
 * `depot_materials` (0 new SQL tables), then links the live draft line to the new material_id!
 */
export default function DepotPromoteCustomItemModal({
  open = false,
  onClose,
  customItem = null,
  actorEmail = "",
  onPromoted,
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");

  const [name, setName] = useState("");
  const [category, setCategory] = useState(DEPOT_CATEGORIES[0].dbValue);
  const [baseUnit, setBaseUnit] = useState("បាវ");
  const [spec, setSpec] = useState("");
  const [retailUsd, setRetailUsd] = useState("");
  const [contractorUsd, setContractorUsd] = useState("");
  const [costUsd, setCostUsd] = useState("");
  const [stockQty, setStockQty] = useState("20");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !customItem) return;
    const itemName = String(customItem.name || "").trim();
    const itemUnit = String(customItem.sale_unit || customItem.base_unit || "បាវ").trim() || "បាវ";
    const price = round2(Math.max(0, parseDepotNumber(customItem.unit_price_usd, 0)));
    setName(itemName);
    setCategory(guessDepotCategoryFromName(itemName));
    setBaseUnit(itemUnit);
    setSpec(String(customItem.spec || ""));
    setRetailUsd(price > 0 ? String(price) : "");
    setContractorUsd(price > 0 ? String(price) : "");
    setCostUsd("");
    setStockQty("20");
  }, [open, customItem]);

  const handleSave = async (e) => {
    e.preventDefault();
    if (saving) return;
    const cleanName = name.trim();
    if (!cleanName) {
      triggerToast?.(
        isKm ? "សូមបញ្ចូលឈ្មោះទំនិញជាមុនសិន!" : "Please enter item name!",
        "warning",
      );
      return;
    }
    const retailVal = Math.max(0, round2(parseDepotNumber(retailUsd, 0)));
    const contractorVal =
      contractorUsd !== ""
        ? Math.max(0, round2(parseDepotNumber(contractorUsd, retailVal)))
        : retailVal;
    const costVal = Math.max(0, round2(parseDepotNumber(costUsd, 0)));
    const initStock = Math.max(0, round2(parseDepotNumber(stockQty, 0)));

    setSaving(true);
    try {
      const payload = {
        name: cleanName,
        sku: null,
        category: category || DEPOT_CATEGORIES[0].dbValue,
        spec: spec.trim() || null,
        brand: null,
        supplier: null,
        image: null,
        base_unit: baseUnit.trim() || "បាវ",
        bulk_unit: null,
        units_per_bulk: 1,
        stock_qty: initStock,
        low_stock_threshold: 5,
        cost_usd: costVal,
        retail_price_usd: retailVal,
        contractor_price_usd: contractorVal,
        wholesale_price_usd: contractorVal,
        bulk_price_usd: null,
        price_sections: [],
        is_active: true,
        notes: null,
      };
      const { data, error } = await depotApi.addMaterial(payload, actorEmail);
      if (error || !data) {
        triggerToast?.(error?.message || "Failed to save to catalog", "error");
        return;
      }
      triggerToast?.(
        isKm
          ? `បានរក្សា «${data.name}» ចូលបញ្ជីស្តុកដេប៉ូរួចរាល់!`
          : `Saved "${data.name}" into Sokleang Depot catalog!`,
        "success",
      );
      onPromoted?.(data);
      onClose?.();
    } finally {
      setSaving(false);
    }
  };

  const hasPresetUnit = DEPOT_BASE_UNITS.some((u) => u.value === baseUnit);

  return (
    <Modal
      open={open}
      onClose={() => !saving && onClose?.()}
      size="md"
      title={
        <span className="flex items-center gap-2">
          <FiPackage size={17} className="text-amber-600 dark:text-amber-400" />
          {isKm
            ? "រក្សាទំនិញក្រៅបញ្ជីចូលស្តុកដេប៉ូ"
            : "Save Custom Item to Depot Catalog"}
        </span>
      }
      subtitle={
        isKm
          ? "រក្សាទំនិញនេះចូលបញ្ជីសម្ភារៈដេប៉ូ ដើម្បីងាយស្រួលជ្រើសលក់ កក់ទំនិញ និងតាមដានស្តុកលើកក្រោយ"
          : "Promote this one-off item into your permanent catalog so future POS, Bookings & stock track it automatically"
      }
      footer={
        <div className="flex items-center justify-end gap-2">
          <Button type="button" small variant="secondary" onClick={onClose} disabled={saving}>
            {isKm ? "បោះបង់" : "Cancel"}
          </Button>
          <Button
            type="submit"
            form="depot-promote-custom-form"
            small
            loading={saving}
            loadingText={isKm ? "កំពុងរក្សាទុក..." : "Saving..."}
            className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
          >
            <FiCheckCircle size={14} />{" "}
            {isKm ? "រក្សាចូលបញ្ជីស្តុកដេប៉ូ" : "Save to Catalog"}
          </Button>
        </div>
      }
    >
      <form
        id="depot-promote-custom-form"
        onSubmit={handleSave}
        className="space-y-3 text-xs sm:text-sm"
      >
        <div>
          <label className="block text-[11px] font-bold text-slate-500 mb-1">
            {isKm ? "ឈ្មោះទំនិញ *" : "Material / Product Name *"}
          </label>
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-sm font-bold outline-none focus:border-slate-900 dark:focus:border-slate-400"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1">
              {isKm ? "ប្រភេទទំនិញ (១៧ ប្រភេទ)" : "Category (17 Categories)"}
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-xs font-bold outline-none"
            >
              {DEPOT_CATEGORIES.map((c) => (
                <option key={c.dbValue} value={c.dbValue}>
                  {isKm ? c.km : c.en}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1">
              {isKm ? "ឯកតាគោល (Base Unit)" : "Base Unit"}
            </label>
            <select
              value={baseUnit}
              onChange={(e) => setBaseUnit(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-xs font-bold outline-none"
            >
              {!hasPresetUnit && baseUnit && <option value={baseUnit}>{baseUnit}</option>}
              {DEPOT_BASE_UNITS.map((u) => (
                <option key={u.value} value={u.value}>
                  {isKm ? u.km : u.en}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div>
            <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
              {isKm ? "តម្លៃលក់រាយ ($)" : "Retail ($)"}
            </label>
            <input
              type="number"
              step="any"
              min="0"
              value={retailUsd}
              onChange={(e) => setRetailUsd(e.target.value)}
              className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-xs font-extrabold outline-none"
            />
          </div>
          <div>
            <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
              {isKm ? "តម្លៃមេជាង ($)" : "Contractor ($)"}
            </label>
            <input
              type="number"
              step="any"
              min="0"
              value={contractorUsd}
              onChange={(e) => setContractorUsd(e.target.value)}
              placeholder={retailUsd || "0.00"}
              className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-xs font-bold outline-none"
            />
          </div>
          <div>
            <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
              {isKm ? "ថ្លៃដើម ($)" : "Cost ($)"}
            </label>
            <input
              type="number"
              step="any"
              min="0"
              value={costUsd}
              onChange={(e) => setCostUsd(e.target.value)}
              placeholder="0.00"
              className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-xs font-bold outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
              {isKm ? `ស្តុកដំបូង (${baseUnit})` : `Initial Stock (${baseUnit})`}
            </label>
            <input
              type="number"
              step="any"
              min="0"
              value={stockQty}
              onChange={(e) => setStockQty(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-xs font-extrabold text-emerald-700 dark:text-emerald-400 outline-none"
            />
          </div>
          <div>
            <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
              {isKm ? "ទំហំ / លក្ខណៈ (ស្រេចចិត្ត)" : "Spec / Size (Optional)"}
            </label>
            <input
              type="text"
              value={spec}
              onChange={(e) => setSpec(e.target.value)}
              placeholder={isKm ? "ឧ. 50kg / 1L..." : "e.g. 50kg / 1L..."}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-xs outline-none"
            />
          </div>
        </div>
      </form>
    </Modal>
  );
}
