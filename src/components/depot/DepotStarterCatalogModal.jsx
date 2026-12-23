import { useState, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { FiCheck, FiPackage, FiSearch, FiPlus } from "react-icons/fi";
import Modal from "../ui/Modal";
import Button from "../ui/Button";
import { DEPOT_CATEGORIES, getDepotCategoryLabel } from "../../data/depotCategories";
import { DEPOT_STARTER_CATALOG } from "../../data/depotStarterCatalog";
import { depotApi } from "../../services/depotApi";
import { fmt } from "../../utils/currency";

/**
 * Lazy-loaded 12-Category Cambodian Construction & Hardware Starter Catalog Picker.
 * Lets the owner browse and selectively import ready-made items (nails, locks, wire,
 * cement, rebar, sand, bricks, roofing, PVC, electrical, paint, tiles, plywood, tools)
 * with pre-configured fractional weights (1 kham / 0.5kg / 1kg) and zero duplicates!
 */
export default function DepotStarterCatalogModal({
  open,
  onClose,
  existingMaterials = [],
  actorEmail = "",
  onImported,
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");

  const [catFilter, setCatFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [selectedSkus, setSelectedSkus] = useState(() => new Set());
  const [startWithZeroStock, setStartWithZeroStock] = useState(true);
  const [importing, setImporting] = useState(false);

  const existingKeys = useMemo(() => {
    const skus = new Set();
    const names = new Set();
    for (const m of existingMaterials || []) {
      if (m.sku) skus.add(String(m.sku).trim().toLowerCase());
      if (m.name) names.add(String(m.name).trim().toLowerCase());
    }
    return { skus, names };
  }, [existingMaterials]);

  const isAlreadyAdded = (item) =>
    (item.sku && existingKeys.skus.has(String(item.sku).toLowerCase())) ||
    existingKeys.names.has(String(item.name).toLowerCase());

  const visibleItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return DEPOT_STARTER_CATALOG.filter((it) => {
      if (catFilter !== "all" && it.category !== catFilter) return false;
      if (!q) return true;
      return `${it.name} ${it.sku || ""} ${it.spec || ""} ${it.category}`
        .toLowerCase()
        .includes(q);
    });
  }, [catFilter, search]);

  const toggleItem = (item) => {
    if (isAlreadyAdded(item)) return;
    setSelectedSkus((prev) => {
      const next = new Set(prev);
      if (next.has(item.sku)) next.delete(item.sku);
      else next.add(item.sku);
      return next;
    });
  };

  const handleSelectAllVisible = () => {
    const available = visibleItems.filter((it) => !isAlreadyAdded(it));
    const allSelected = available.length > 0 && available.every((it) => selectedSkus.has(it.sku));
    setSelectedSkus((prev) => {
      const next = new Set(prev);
      available.forEach((it) => {
        if (allSelected) next.delete(it.sku);
        else next.add(it.sku);
      });
      return next;
    });
  };

  const handleImportSelected = async () => {
    const chosen = DEPOT_STARTER_CATALOG.filter(
      (it) => selectedSkus.has(it.sku) && !isAlreadyAdded(it),
    );
    if (!chosen.length || importing) return;

    setImporting(true);
    let addedCount = 0;
    try {
      for (const item of chosen) {
        const payload = startWithZeroStock
          ? { ...item, stock_qty: 0, image_url: "" }
          : { ...item, image_url: "" };
        const { error } = await depotApi.addMaterial(payload, actorEmail);
        if (!error) addedCount += 1;
      }
      setSelectedSkus(new Set());
      triggerToast?.(
        isKm
          ? `បានបញ្ចូលសម្ភារៈសំណង់ចំនួន ${addedCount} មុខរួចរាល់! អាចបន្ថែមរូបភាពតាមក្រោយបានគ្រប់ពេល`
          : `Imported ${addedCount} depot material(s)! You can upload photos anytime.`,
        "success",
      );
      await onImported?.();
      onClose?.();
    } finally {
      setImporting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => !importing && onClose?.()}
      size="xl"
      title={
        isKm
          ? `កាតាឡុកសម្ភារៈសំណង់គំរូ (${DEPOT_STARTER_CATALOG.length} មុខ — ទាំង ១២ ប្រភេទ)`
          : `Cambodian Hardware & Depot Starter Catalog (${DEPOT_STARTER_CATALOG.length} items)`
      }
      subtitle={
        isKm
          ? "ជ្រើសរើសមុខទំនិញដែលដេប៉ូអ្នកលក់ (រួមមាន ដែកគោល ១ខាំ/កន្លះគីឡូ/១គីឡូ សោ លួស ស៊ីម៉ង់ត៍ ដែក ខ្សាច់ ទុយោ ភ្លើង ថ្នាំលាប...)"
          : "Pick items your depot carries — pre-configured with 1 kham / 0.5kg / 1kg fractions, rolls, buckets & truckloads"
      }
    >
      <div className="space-y-3 text-xs sm:text-sm">
        {/* Filter Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
          <div className="sm:col-span-5 relative">
            <FiSearch
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                isKm ? "ស្វែងរក ដែកគោល, សោ, លួស, ខ្សែភ្លើង, ទុយោ..." : "Search nails, locks, wire, PVC..."
              }
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 outline-none"
            />
          </div>

          <select
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value)}
            className="sm:col-span-4 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-bold outline-none"
          >
            <option value="all">
              {isKm
                ? `ប្រភេទទាំងអស់ (${DEPOT_STARTER_CATALOG.length})`
                : `All 12 Categories (${DEPOT_STARTER_CATALOG.length})`}
            </option>
            {DEPOT_CATEGORIES.map((c) => {
              const cnt = DEPOT_STARTER_CATALOG.filter((i) => i.category === c.dbValue).length;
              return (
                <option key={c.dbValue} value={c.dbValue}>
                  {isKm ? c.km : c.en} ({cnt})
                </option>
              );
            })}
          </select>

          <Button
            small
            variant="secondary"
            onClick={handleSelectAllVisible}
            className="sm:col-span-3"
          >
            <FiCheck size={14} />{" "}
            {isKm ? "ជ្រើសទាំងអស់ក្នុងបញ្ជី" : "Toggle All Visible"}
          </Button>
        </div>

        {/* Initial Stock Preference + Photo Note */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs">
          <label className="inline-flex items-center gap-2 font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={startWithZeroStock}
              onChange={(e) => setStartWithZeroStock(e.target.checked)}
              className="rounded border-slate-300 text-slate-900"
            />
            {isKm
              ? "ដាក់ស្តុកដំបូង = 0 (ដើម្បីបញ្ចូលស្តុកជាក់ស្តែងក្នុងឃ្លាំងពេលក្រោយ)"
              : "Import with Stock = 0 (enter your real yard stock later)"}
          </label>
          <span className="text-[11px] font-semibold text-slate-500">
            {isKm
              ? "មិនចាំបាច់មានរូបភាពមុនទេ — អាចថត/បង្ហោះរូបតាមក្រោយបាន"
              : "No photos needed now — upload pictures anytime"}
          </span>
        </div>

        {/* Selectable Catalog Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[50vh] overflow-y-auto custom-scroll pr-1">
          {visibleItems.map((item) => {
            const exists = isAlreadyAdded(item);
            const checked = selectedSkus.has(item.sku);
            return (
              <button
                key={item.sku}
                type="button"
                disabled={exists}
                onClick={() => toggleItem(item)}
                className={`text-left p-3 rounded-xl border transition flex items-start gap-3 ${
                  exists
                    ? "bg-slate-50 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800 opacity-55 cursor-not-allowed"
                    : checked
                      ? "bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white cursor-pointer"
                      : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-400 cursor-pointer"
                }`}
              >
                <div
                  className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 mt-0.5 ${
                    exists
                      ? "border-emerald-400 bg-emerald-100 text-emerald-700"
                      : checked
                        ? "border-amber-400 bg-amber-500 text-white"
                        : "border-slate-300 dark:border-slate-600"
                  }`}
                >
                  {(checked || exists) && <FiCheck size={12} />}
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold truncate">{item.name}</span>
                    {exists ? (
                      <span className="text-[10px] font-bold text-emerald-600 shrink-0">
                        {isKm ? "មានរួច" : "Added"}
                      </span>
                    ) : (
                      <span className="font-extrabold shrink-0">
                        {fmt(item.retail_price_usd)}/{item.base_unit}
                      </span>
                    )}
                  </div>
                  <div
                    className={`text-[10.5px] ${
                      checked ? "text-slate-300 dark:text-slate-600" : "text-slate-500"
                    }`}
                  >
                    {getDepotCategoryLabel(item.category, i18n.language)}
                    {item.spec ? ` • ${item.spec}` : ""}
                  </div>
                  {Array.isArray(item.price_sections) && item.price_sections.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {item.price_sections.map((sec) => (
                        <span
                          key={sec.id}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                            checked
                              ? "bg-white/15 text-white dark:bg-slate-200 dark:text-slate-900"
                              : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                          }`}
                        >
                          {sec.label}: {fmt(sec.retail_usd)}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
          <div className="text-xs font-bold text-slate-500 flex items-center gap-1.5">
            <FiPackage size={14} />
            {isKm
              ? `បានជ្រើសរើស ${selectedSkus.size} មុខ (អាចកែតម្លៃ និងស្តុកតាមក្រោយបានគ្រប់ពេល)`
              : `${selectedSkus.size} item(s) selected (you can edit all prices & stock anytime)`}
          </div>

          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={onClose} disabled={importing}>
              {isKm ? "បិទ" : "Close"}
            </Button>
            <Button
              disabled={selectedSkus.size === 0 || importing}
              onClick={handleImportSelected}
              className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
            >
              <FiPlus size={14} />{" "}
              {importing
                ? isKm
                  ? "កំពុងបញ្ចូល..."
                  : "Importing..."
                : isKm
                  ? `បញ្ចូល ${selectedSkus.size} មុខចូលដេប៉ូ`
                  : `Import ${selectedSkus.size} Items`}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
