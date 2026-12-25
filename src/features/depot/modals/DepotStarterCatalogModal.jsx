import { useState, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { FiCheck, FiPackage, FiSearch, FiPlus } from "react-icons/fi";
import Modal from "../../../shared/components/ui/Modal";
import Button from "../../../shared/components/ui/Button";
import { DEPOT_CATEGORIES, getDepotCategoryLabel } from "../data/depotCategories";
import { DEPOT_STARTER_CATALOG } from "../data/depotStarterCatalog";
import { depotApi } from "../services/depotApi";
import { formatDepotDisplayName, formatDepotUnitLabel } from "../utils/depot";
import { fmt } from "../../../shared/utils/currency";

/**
 * Lazy-loaded Multi-Category Cambodian Construction, Hardware & Agricultural Starter Catalog Picker.
 * Uses a pinned sticky Modal footer so Confirm/Import stays visible on every iPhone/Android screen,
 * inserts using the real `image` column (never `image_url`), and reports real progress & any error.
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
  const [importProgress, setImportProgress] = useState({ done: 0, total: 0 });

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
    if (isAlreadyAdded(item) || importing) return;
    setSelectedSkus((prev) => {
      const next = new Set(prev);
      if (next.has(item.sku)) next.delete(item.sku);
      else next.add(item.sku);
      return next;
    });
  };

  const handleSelectAllVisible = () => {
    if (importing) return;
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
    setImportProgress({ done: 0, total: chosen.length });
    let addedCount = 0;
    let firstErrorMsg = "";
    try {
      for (let i = 0; i < chosen.length; i += 1) {
        const item = chosen[i];
        const payload = {
          ...item,
          stock_qty: startWithZeroStock ? 0 : Number(item.stock_qty || 0),
          image: "",
          is_active: true,
        };
        const { error } = await depotApi.addMaterial(payload, actorEmail);
        if (error) {
          if (!firstErrorMsg) firstErrorMsg = error.message || String(error);
        } else {
          addedCount += 1;
        }
        setImportProgress({ done: i + 1, total: chosen.length });
      }

      if (addedCount > 0) {
        depotApi.clearCache();
        setSelectedSkus(new Set());
        await onImported?.();
        triggerToast?.(
          isKm
            ? `បានបញ្ចូលសម្ភារៈសំណង់ចំនួន ${addedCount} មុខរួចរាល់! អាចបន្ថែមរូបភាពតាមក្រោយបានគ្រប់ពេល`
            : `Imported ${addedCount} depot material(s)! You can upload photos anytime.`,
          "success",
        );
        if (!firstErrorMsg) {
          onClose?.();
        }
      } else {
        triggerToast?.(
          isKm
            ? `មិនអាចបញ្ចូលសម្ភារៈបានទេ៖ ${firstErrorMsg || "សូមពិនិត្យសិទ្ធិ Admin ឬអ៊ីនធឺណិត"}`
            : `Failed to import items: ${firstErrorMsg || "Please check Admin permissions or connection"}`,
          "error",
        );
      }
    } finally {
      setImporting(false);
      setImportProgress({ done: 0, total: 0 });
    }
  };

  const pinnedFooter = (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
      <div className="text-xs font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
        <FiPackage size={14} className="shrink-0" />
        <span>
          {importing
            ? isKm
              ? `កំពុងបញ្ចូល ${importProgress.done} / ${importProgress.total} មុខ...`
              : `Importing ${importProgress.done} / ${importProgress.total} items...`
            : isKm
              ? `បានជ្រើសរើស ${selectedSkus.size} មុខ (កែតម្លៃ និងរូបភាពបានគ្រប់ពេល)`
              : `${selectedSkus.size} item(s) selected (edit prices & photos anytime)`}
        </span>
      </div>

      <div className="flex items-center gap-2">
        <Button variant="secondary" small onClick={onClose} disabled={importing}>
          {isKm ? "បិទ" : "Close"}
        </Button>
        <Button
          small
          full={false}
          loading={importing}
          loadingText={
            isKm
              ? `កំពុងបញ្ចូល (${importProgress.done}/${importProgress.total})...`
              : `Importing (${importProgress.done}/${importProgress.total})...`
          }
          disabled={selectedSkus.size === 0}
          onClick={handleImportSelected}
          className="flex-1 sm:flex-initial !bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
        >
          <FiPlus size={14} />{" "}
          {isKm ? `បញ្ចូល ${selectedSkus.size} មុខចូលដេប៉ូ` : `Import ${selectedSkus.size} Items`}
        </Button>
      </div>
    </div>
  );

  return (
    <Modal
      open={open}
      onClose={() => !importing && onClose?.()}
      size="xl"
      title={
        isKm
          ? `កាតាឡុកទំនិញដេប៉ូ (${DEPOT_STARTER_CATALOG.length} មុខ — ${DEPOT_CATEGORIES.length} ប្រភេទ)`
          : `Cambodian Depot & Agri Starter Catalog (${DEPOT_STARTER_CATALOG.length} items)`
      }
      subtitle={
        isKm
          ? "ជ្រើសមុខទំនិញដែលដេប៉ូលក់ រួចចុច «បញ្ចូលចូលដេប៉ូ» ខាងក្រោម (អាចថតដាក់រូបតាមក្រោយ)"
          : "Select items your depot carries, then tap Import below (photos can be uploaded anytime)"
      }
      footer={pinnedFooter}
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
                isKm
                  ? "ស្វែងរក ស៊ីម៉ង់ត៍, ដែក, ពូជស្រូវ, ជី, ថ្នាំស្មៅ, ចំណីមាន់..."
                  : "Search cement, rebar, rice seeds, fertilizer, chicken feed..."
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
                ? `ប្រភេទទាំងអស់ (${DEPOT_CATEGORIES.length} ប្រភេទ • ${DEPOT_STARTER_CATALOG.length} មុខ)`
                : `All ${DEPOT_CATEGORIES.length} Categories (${DEPOT_STARTER_CATALOG.length})`}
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
            disabled={importing}
            className="sm:col-span-3"
          >
            <FiCheck size={14} />{" "}
            {isKm ? "ជ្រើសទាំងអស់ក្នុងបញ្ជី" : "Toggle All Visible"}
          </Button>
        </div>

        {/* Initial Stock Preference */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs">
          <label className="inline-flex items-center gap-2 font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={startWithZeroStock}
              onChange={(e) => setStartWithZeroStock(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-slate-900 shrink-0"
            />
            <span>
              {isKm
                ? "ដាក់ស្តុកដំបូង = 0 (ដើម្បីបញ្ចូលស្តុកជាក់ស្តែងពេលក្រោយ)"
                : "Import with Stock = 0 (enter real yard stock later)"}
            </span>
          </label>
          <span className="text-[11px] font-semibold text-slate-500">
            {isKm ? "មិនចាំបាច់មានរូបភាពមុនទេ" : "No photos required upfront"}
          </span>
        </div>

        {/* Selectable Catalog Grid (scrolls cleanly inside Modal body while footer stays pinned!) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {visibleItems.map((item) => {
            const exists = isAlreadyAdded(item);
            const checked = selectedSkus.has(item.sku);
            const cleanName = formatDepotDisplayName(item.name, isKm);
            const cleanUnit = formatDepotUnitLabel(item.base_unit, isKm);
            return (
              <button
                key={item.sku}
                type="button"
                disabled={exists || importing}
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
                    <span className="font-bold truncate">{cleanName}</span>
                    {exists ? (
                      <span className="text-[10px] font-bold text-emerald-600 shrink-0">
                        {isKm ? "មានរួច" : "Added"}
                      </span>
                    ) : (
                      <span className="font-extrabold shrink-0 tabular-nums">
                        {fmt(item.retail_price_usd)}/{cleanUnit}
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
                          {formatDepotUnitLabel(sec.label, isKm)}: {fmt(sec.retail_usd)}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </Modal>
  );
}
