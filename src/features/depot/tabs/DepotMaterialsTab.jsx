import { useState, useMemo, lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import {
  FiPlus,
  FiSearch,
  FiEdit2,
  FiTrash2,
  FiCopy,
  FiDownload,
  FiCheck,
  FiX,
  FiPackage,
  FiLayers,
  FiTruck,
  FiTag,
  FiList,
  FiClipboard,
  FiChevronDown,
  FiChevronUp,
  FiSliders,
  FiAlertTriangle,
  FiImage,
  FiCamera,
} from "react-icons/fi";
import Button from "../../../shared/components/ui/Button";
import ConfirmModal from "../../../shared/components/ui/ConfirmModal";
import DepotMaterialFormModal from "../modals/DepotMaterialFormModal";
import DepotStockInModal from "../modals/DepotStockInModal";
import {
  DEPOT_CATEGORIES,
  getDepotCategoryLabel,
  getDepotCategoryClasses,
  getDepotCategorySearchString,
} from "../data/depotCategories";
import { DEPOT_STARTER_CATALOG } from "../data/depotStarterCatalog";
import {
  computeReservedStockByMaterial,
  formatDepotDisplayName,
  formatDepotUnitLabel,
  getDepotStockHealth,
  getMaterialSaleOptions,
  round2,
} from "../utils/depot";
import { fmt, fmtKHR } from "../../../shared/utils/currency";
import { normalizeImageUrl } from "../../mart/utils/product";
import { downloadBlobFile, sanitizeCsvCell } from "../../../shared/utils/security";
import { depotApi } from "../services/depotApi";

const DepotStarterCatalogModal = lazy(() => import("../modals/DepotStarterCatalogModal"));
const DepotBarcodeLabelsModal = lazy(() => import("../modals/DepotBarcodeLabelsModal"));
const DepotPriceListModal = lazy(() => import("../modals/DepotPriceListModal"));
const DepotStocktakeModal = lazy(() => import("../modals/DepotStocktakeModal"));
const DepotBulkPriceModal = lazy(() => import("../modals/DepotBulkPriceModal"));
const DepotBundlesModal = lazy(() => import("../modals/DepotBundlesModal"));
const DepotDamageWriteOffModal = lazy(() => import("../modals/DepotDamageWriteOffModal"));
const DepotQuickPhotoModal = lazy(() => import("../modals/DepotQuickPhotoModal"));
const DepotMaterialInspectorModal = lazy(() => import("../modals/DepotMaterialInspectorModal"));

export default function DepotMaterialsTab({
  materials = [],
  orders = [],
  depotSettings = null,
  isAdmin = false,
  actorEmail = "",
  onReload,
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");

  const [search, setSearch] = useState("");
  const [catFilter, setCatFilter] = useState("all");
  const [stockFilter, setStockFilter] = useState("all");
  const [sortBy, setSortBy] = useState("default");
  const [priceView, setPriceView] = useState("retail"); // "retail" | "contractor"
  const [expandedSecId, setExpandedSecId] = useState(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editingMat, setEditingMat] = useState(null);
  const [stockInOpen, setStockInOpen] = useState(false);
  const [stockInMatId, setStockInMatId] = useState(null);
  const [deletingMat, setDeletingMat] = useState(null);
  const [deletingBusy, setDeletingBusy] = useState(false);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [labelsOpen, setLabelsOpen] = useState(false);
  const [labelsMatId, setLabelsMatId] = useState(null);
  const [priceListOpen, setPriceListOpen] = useState(false);
  const [stocktakeOpen, setStocktakeOpen] = useState(false);
  const [bulkPriceOpen, setBulkPriceOpen] = useState(false);
  const [bundlesOpen, setBundlesOpen] = useState(false);
  const [writeOffOpen, setWriteOffOpen] = useState(false);
  const [quickPhotoOpen, setQuickPhotoOpen] = useState(false);
  const [inspectingMatId, setInspectingMatId] = useState(null);

  const inspectingMat = useMemo(
    () => materials.find((m) => m.id === inspectingMatId) || null,
    [materials, inspectingMatId],
  );
  const reservedByMatId = useMemo(() => computeReservedStockByMaterial(orders), [orders]);

  // Fast Inline Price Editor (just like Sophea Mart!)
  const [priceEditId, setPriceEditId] = useState(null);
  const [priceDraft, setPriceDraft] = useState({
    retail: "",
    contractor: "",
    wholesale: "",
    cost: "",
  });
  const [savingRowId, setSavingRowId] = useState(null);

  const counts = useMemo(() => {
    let healthy = 0;
    let low = 0;
    let out = 0;
    let noPhoto = 0;
    for (const m of materials) {
      const h = getDepotStockHealth(m);
      if (h.status === "out") out += 1;
      else if (h.status === "low") low += 1;
      else if (h.status === "healthy") healthy += 1;
      if (!normalizeImageUrl(m)) noPhoto += 1;
    }
    return { all: materials.length, healthy, low, out, noPhoto };
  }, [materials]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = materials.filter((m) => {
      if (catFilter !== "all" && m.category !== catFilter) return false;
      const h = getDepotStockHealth(m);
      if (stockFilter === "low" && h.status !== "low") return false;
      if (stockFilter === "out" && h.status !== "out") return false;
      if (stockFilter === "healthy" && h.status !== "healthy") return false;
      if (stockFilter === "no_photo" && normalizeImageUrl(m)) return false;
      if (!q) return true;
      const haystack = [
        m.name,
        m.sku,
        m.brand,
        m.spec,
        m.supplier,
        m.base_unit,
        m.bulk_unit,
        getDepotCategorySearchString(m.category),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });

    if (sortBy === "name") {
      return [...list].sort((a, b) => String(a.name).localeCompare(String(b.name)));
    }
    if (sortBy === "price_asc") {
      return [...list].sort((a, b) => Number(a.retail_price_usd) - Number(b.retail_price_usd));
    }
    if (sortBy === "price_desc") {
      return [...list].sort((a, b) => Number(b.retail_price_usd) - Number(a.retail_price_usd));
    }
    if (sortBy === "stock_asc") {
      return [...list].sort((a, b) => Number(a.stock_qty) - Number(b.stock_qty));
    }
    return list;
  }, [materials, search, catFilter, stockFilter, sortBy]);

  const handleQuickStockDelta = async (mat, delta) => {
    if (savingRowId) return;
    const nextQty = Math.max(0, round2(Number(mat.stock_qty || 0) + delta));
    setSavingRowId(mat.id);
    const { error } = await depotApi.updateMaterial(
      mat.id,
      { stock_qty: nextQty },
      actorEmail,
    );
    setSavingRowId(null);
    if (error) {
      triggerToast?.(error.message || "Stock update failed", "error");
      return;
    }
    onReload?.(true);
  };

  const openInlinePriceEdit = (mat) => {
    setPriceEditId(mat.id);
    setPriceDraft({
      retail: String(mat.retail_price_usd ?? 0),
      contractor: String(mat.contractor_price_usd ?? mat.retail_price_usd ?? 0),
      wholesale: String(mat.wholesale_price_usd ?? mat.contractor_price_usd ?? 0),
      cost: String(mat.cost_usd ?? 0),
    });
  };

  const saveInlinePriceEdit = async (mat) => {
    if (savingRowId) return;
    const retail = Math.max(0, Number(priceDraft.retail || 0));
    const contractor = Math.max(0, Number(priceDraft.contractor || retail));
    const cost = Math.max(0, Number(priceDraft.cost || 0));
    setSavingRowId(mat.id);
    const { error } = await depotApi.updateMaterial(
      mat.id,
      {
        retail_price_usd: retail,
        contractor_price_usd: contractor,
        wholesale_price_usd: contractor,
        cost_usd: cost,
      },
      actorEmail,
    );
    setSavingRowId(null);
    if (error) {
      triggerToast?.(error.message || "Price update failed", "error");
      return;
    }
    setPriceEditId(null);
    triggerToast?.(
      isKm ? `បានកែតម្លៃ "${mat.name}" រួចរាល់!` : `Updated prices for "${mat.name}"`,
      "success",
    );
    onReload?.(true);
  };

  const handleExportCsv = () => {
    const header = [
      "ID",
      "SKU",
      "Name",
      "Category",
      "Spec",
      "Brand",
      "Base Unit",
      "Bulk Unit",
      "Units/Bulk",
      "Stock",
      "Cost USD",
      "Retail USD",
      "Contractor USD",
      "Wholesale USD",
      "Bulk Price USD",
    ];
    const rows = filtered.map((m) =>
      [
        m.id,
        m.sku || "",
        m.name,
        m.category,
        m.spec || "",
        m.brand || "",
        m.base_unit,
        m.bulk_unit || "",
        m.units_per_bulk || 1,
        m.stock_qty,
        m.cost_usd,
        m.retail_price_usd,
        m.contractor_price_usd,
        m.wholesale_price_usd,
        m.bulk_price_usd ?? "",
      ]
        .map(sanitizeCsvCell)
        .join(","),
    );
    const csv = "\uFEFF" + [header.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    downloadBlobFile(blob, `sokleang-depot-materials-${new Date().toISOString().slice(0, 10)}.csv`);
  };

  return (
    <div className="space-y-4">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
            <FiLayers className="text-slate-700 dark:text-slate-300" />
            {isKm
              ? "សម្ភារៈសំណង់ & តម្លៃ — ដេប៉ូ សុខលាង"
              : "Sokleang Depot — Materials & Pricing"}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            {isKm
              ? "គ្រប់គ្រងតម្លៃលក់រាយ មេជាង ខ្នាត/ផ្នែក និងស្តុកក្នុងដេប៉ូ • ចុចលើតម្លៃដើម្បីកែភ្លាមៗ"
              : "Manage Retail & Contractor pricing, custom measurement sections, and yard stock • Click prices to edit inline"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {materials.length > 0 && (
            <>
              <Button small variant="secondary" onClick={() => setPriceListOpen(true)}>
                <FiList size={14} /> {isKm ? "តារាងតម្លៃ A4/PNG" : "Price List"}
              </Button>
              <Button
                small
                variant="secondary"
                onClick={() => {
                  setLabelsMatId(null);
                  setLabelsOpen(true);
                }}
              >
                <FiTag size={14} /> {isKm ? "ស្លាកបាកូដ" : "Barcodes"}
              </Button>
              {isAdmin && (
                <>
                  <Button small variant="secondary" onClick={() => setBulkPriceOpen(true)}>
                    <FiSliders size={14} /> {isKm ? "កែតម្លៃតាមប្រភេទ" : "Bulk Price"}
                  </Button>
                  <Button small variant="secondary" onClick={() => setStocktakeOpen(true)}>
                    <FiClipboard size={14} /> {isKm ? "រាប់ស្តុកឃ្លាំង" : "Stocktake"}
                  </Button>
                  <Button small variant="secondary" onClick={() => setWriteOffOpen(true)}>
                    <FiAlertTriangle size={14} className="text-rose-500" />{" "}
                    {isKm ? "ទំនិញខូច" : "Write-Off"}
                  </Button>
                </>
              )}
            </>
          )}
          <Button small variant="secondary" onClick={() => setBundlesOpen(true)}>
            <FiLayers size={14} /> {isKm ? "ឈុតសម្ភារៈ" : "Kits"}
          </Button>
          <Button small variant="secondary" onClick={handleExportCsv} disabled={!filtered.length}>
            <FiDownload size={14} /> CSV
          </Button>
          {isAdmin && materials.length > 0 && (
            <Button
              small
              variant="secondary"
              onClick={() => setQuickPhotoOpen(true)}
              title={
                isKm
                  ? "ថត ឬជ្រើសរូបភាពម្តងមួយៗសម្រាប់សម្ភារៈដែលមិនទាន់មានរូប"
                  : "Batch capture or upload photos sequentially for items missing photos"
              }
            >
              <FiCamera size={14} />{" "}
              {isKm
                ? `ថតដាក់រូបរហ័ស${counts.noPhoto > 0 ? ` (${counts.noPhoto})` : ""}`
                : `Quick Photos${counts.noPhoto > 0 ? ` (${counts.noPhoto})` : ""}`}
            </Button>
          )}
          {isAdmin && (
            <Button small variant="secondary" onClick={() => setCatalogOpen(true)}>
              <FiPackage size={14} />{" "}
              {isKm
                ? `កាតាឡុកសម្ភារៈ (${DEPOT_STARTER_CATALOG.length})`
                : `Depot Catalog (${DEPOT_STARTER_CATALOG.length})`}
            </Button>
          )}
          {materials.length > 0 && (
            <Button
              small
              variant="secondary"
              onClick={() => {
                setStockInMatId(null);
                setStockInOpen(true);
              }}
            >
              <FiTruck size={14} /> {isKm ? "ទទួលស្តុកចូល" : "Stock In"}
            </Button>
          )}
          {isAdmin && (
            <Button
              small
              onClick={() => {
                setEditingMat(null);
                setFormOpen(true);
              }}
              className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
            >
              <FiPlus size={15} /> {isKm ? "បន្ថែមសម្ភារៈថ្មី" : "Add Material"}
            </Button>
          )}
        </div>
      </div>

      {/* Filter Chips & Search */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 sm:p-4 space-y-3 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: "all", label: isKm ? "ទាំងអស់" : "All", count: counts.all },
              { id: "healthy", label: isKm ? "មានស្តុក" : "In Stock", count: counts.healthy },
              { id: "low", label: isKm ? "ស្តុកទាប" : "Low Stock", count: counts.low },
              { id: "out", label: isKm ? "អស់ស្តុក" : "Out of Stock", count: counts.out },
              {
                id: "no_photo",
                label: isKm ? "គ្មានរូបភាព" : "No Photo",
                count: counts.noPhoto,
                icon: <FiImage size={12} />,
              },
            ].map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setStockFilter(chip.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                  stockFilter === chip.id
                    ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-sm"
                    : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                }`}
              >
                {chip.icon}
                <span>{chip.label}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10px] ${
                    stockFilter === chip.id
                      ? "bg-white/20 text-white dark:bg-slate-900/15 dark:text-slate-900"
                      : "bg-white dark:bg-slate-900 text-slate-500"
                  }`}
                >
                  {chip.count}
                </span>
              </button>
            ))}
          </div>

          {/* Clean Retail / Contractor Price View Toggle */}
          <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
            {[
              { id: "retail", km: "តម្លៃលក់រាយ", en: "Retail Prices" },
              { id: "contractor", km: "តម្លៃមេជាង", en: "Contractor Prices" },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setPriceView(t.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold transition cursor-pointer ${
                  priceView === t.id
                    ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-sm"
                    : "text-slate-600 dark:text-slate-300"
                }`}
              >
                {isKm ? t.km : t.en}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
          <div className="sm:col-span-6 relative">
            <FiSearch
              size={15}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                isKm
                  ? "ស្វែងរក ស៊ីម៉ង់ត៍ ដែក 12mm ខ្សាច់ SCG ឬកូដ SKU..."
                  : "Search cement, rebar 12mm, sand, brand, SKU..."
              }
              className="w-full min-w-0 pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-sm outline-none focus:border-slate-900 dark:focus:border-slate-400"
            />
          </div>

          <select
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value)}
            className="sm:col-span-3 w-full min-w-0 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-xs font-bold outline-none focus:border-slate-900 dark:focus:border-slate-400"
          >
            <option value="all">{isKm ? "ប្រភេទសម្ភារៈទាំងអស់" : "All Categories"}</option>
            {DEPOT_CATEGORIES.map((c) => (
              <option key={c.dbValue} value={c.dbValue}>
                {isKm ? c.km : c.en}
              </option>
            ))}
          </select>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className="sm:col-span-3 w-full min-w-0 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-xs font-bold outline-none focus:border-slate-900 dark:focus:border-slate-400"
          >
            <option value="default">{isKm ? "តម្រៀប៖ ថ្មីបំផុត" : "Sort: Newest"}</option>
            <option value="name">{isKm ? "ឈ្មោះ (A–Z)" : "Name (A–Z)"}</option>
            <option value="price_asc">{isKm ? "តម្លៃ៖ ទាប → ខ្ពស់" : "Price: Low → High"}</option>
            <option value="price_desc">{isKm ? "តម្លៃ៖ ខ្ពស់ → ទាប" : "Price: High → Low"}</option>
            <option value="stock_asc">{isKm ? "ស្តុក៖ តិច → ច្រើន" : "Stock: Low → High"}</option>
          </select>
        </div>
      </div>

      {/* Empty Starter State */}
      {materials.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-10 text-center space-y-4">
          <FiPackage size={38} className="mx-auto text-amber-500/70" />
          <div className="space-y-1">
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
              {isKm
                ? "មិនទាន់មានសម្ភារៈសំណង់ក្នុងដេប៉ូនៅឡើយទេ"
                : "Your Construction Depot catalog is empty"}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              {isKm
                ? "ចាប់ផ្តើមដោយបន្ថែមសម្ភារៈថ្មី ឬបញ្ចូលទំនិញគំរូ ៦ មុខ (ស៊ីម៉ង់ត៍ ដែក ខ្សាច់ ថ្ម ឥដ្ឋ ស័ង្កសី) ដើម្បីសាកល្បងលំហូរការងារ។"
                : "Add your first material or load 6 authentic Cambodian construction items (Cement, Rebar, Sand, Gravel, Bricks, Roofing) to test right away."}
            </p>
          </div>
          {isAdmin && (
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <Button
                onClick={() => {
                  setEditingMat(null);
                  setFormOpen(true);
                }}
              >
                <FiPlus size={15} /> {isKm ? "បន្ថែមសម្ភារៈដំបូង" : "Add First Material"}
              </Button>
              <Button
                variant="secondary"
                onClick={() => setCatalogOpen(true)}
              >
                <FiPackage size={15} />{" "}
                {isKm
                  ? `ជ្រើសទំនិញគំរូ (ទាំង ${DEPOT_CATEGORIES.length} ប្រភេទ)`
                  : `Browse ${DEPOT_CATEGORIES.length}-Category Starter Catalog`}
              </Button>
            </div>
          )}
        </div>
      ) : (
        /* Responsive Materials Layout: Zero-Overflow Cards on Phone & iPad (<xl), Compact Full-Width Table on Desktop (xl+) */
        <>
          {/* PHONE & IPAD CARD VIEW (< xl) — ZERO HORIZONTAL SCROLL */}
          <div className="xl:hidden grid grid-cols-1 md:grid-cols-2 gap-3">
            {filtered.map((mat) => {
              const health = getDepotStockHealth(mat);
              const imgUrl = normalizeImageUrl(mat.image || "");
              const isEditingPrice = priceEditId === mat.id;
              const displayName = formatDepotDisplayName(mat.name, isKm);
              const baseUnitLabel = formatDepotUnitLabel(mat.base_unit, isKm);
              const bulkUnitLabel = formatDepotUnitLabel(mat.bulk_unit, isKm);
              const activeBasePrice =
                priceView === "contractor"
                  ? Number(mat.contractor_price_usd ?? mat.retail_price_usd ?? 0)
                  : Number(mat.retail_price_usd ?? 0);
              const sections = Array.isArray(mat.price_sections) ? mat.price_sections : [];
              const isSecOpen = expandedSecId === mat.id;

              return (
                <div
                  key={mat.id}
                  className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 shadow-sm space-y-3"
                >
                  {/* Top Row: Clickable Photo + Name (Opens Full Material Inspector) + Active Price */}
                  <div className="flex items-start justify-between gap-2.5">
                    <button
                      type="button"
                      onClick={() => setInspectingMatId(mat.id)}
                      className="flex items-start gap-2.5 min-w-0 text-left group cursor-pointer"
                      title={isKm ? "ចុចមើលរូបភាព និងព័ត៌មានលម្អិត" : "Tap to inspect photo & details"}
                    >
                      <div className="w-12 h-12 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 group-hover:border-slate-400 dark:group-hover:border-slate-500 overflow-hidden flex items-center justify-center shrink-0 transition">
                        {imgUrl ? (
                          <img
                            src={imgUrl}
                            alt={displayName}
                            className="w-full h-full object-contain p-1 bg-white dark:bg-slate-900 group-hover:scale-105 transition-transform"
                          />
                        ) : (
                          <FiLayers className="text-slate-400" size={18} />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-extrabold text-slate-900 dark:text-white group-hover:text-slate-600 dark:group-hover:text-amber-400 leading-snug line-clamp-2 transition-colors">
                          {displayName}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-md text-[10px] font-bold ring-1 ${getDepotCategoryClasses(
                              mat.category,
                            )}`}
                          >
                            {getDepotCategoryLabel(mat.category, i18n.language)}
                          </span>
                          {mat.sku && (
                            <span className="font-mono text-[10px] text-slate-400">
                              #{mat.sku}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>

                    {/* Tap-to-Edit Active Tier Price */}
                    <button
                      type="button"
                      onClick={() => openInlinePriceEdit(mat)}
                      className="text-right shrink-0 rounded-xl px-2 py-1 -mr-1 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                      title={isKm ? "ចុចកែតម្លៃ" : "Tap to edit price"}
                    >
                      <div className="text-base font-black text-slate-900 dark:text-white tabular-nums">
                        {fmt(activeBasePrice)}
                      </div>
                      <div className="text-[10.5px] font-semibold text-slate-400">
                        /{baseUnitLabel} • {fmtKHR(activeBasePrice)}
                      </div>
                    </button>
                  </div>

                  {/* Inline Quick Price Editor on Card */}
                  {isEditingPrice && (
                    <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 space-y-2">
                      <div className="grid grid-cols-3 gap-2 text-[11px]">
                        <label className="space-y-0.5">
                          <span className="text-slate-500 font-bold">{isKm ? "លក់រាយ" : "Retail"}</span>
                          <input
                            type="number"
                            step="any"
                            value={priceDraft.retail}
                            onChange={(e) => setPriceDraft({ ...priceDraft, retail: e.target.value })}
                            className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs font-bold"
                          />
                        </label>
                        <label className="space-y-0.5">
                          <span className="text-slate-500 font-bold">{isKm ? "មេជាង" : "Contractor"}</span>
                          <input
                            type="number"
                            step="any"
                            value={priceDraft.contractor}
                            onChange={(e) => setPriceDraft({ ...priceDraft, contractor: e.target.value })}
                            className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs font-bold"
                          />
                        </label>
                        <label className="space-y-0.5">
                          <span className="text-slate-500 font-bold">{isKm ? "ថ្លៃដើម" : "Cost"}</span>
                          <input
                            type="number"
                            step="any"
                            value={priceDraft.cost}
                            onChange={(e) => setPriceDraft({ ...priceDraft, cost: e.target.value })}
                            className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs font-bold"
                          />
                        </label>
                      </div>
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPriceEditId(null)}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-bold cursor-pointer"
                        >
                          <FiX size={13} />
                        </button>
                        <button
                          type="button"
                          disabled={savingRowId === mat.id}
                          onClick={() => saveInlinePriceEdit(mat)}
                          className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <FiCheck size={13} /> {isKm ? "រក្សាទុក" : "Save"}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Clean Measurement Section Prices Grid (Collapsible if > 2) */}
                  {sections.length > 0 ? (
                    <div className="space-y-1.5">
                      <div className="grid grid-cols-2 gap-1.5">
                        {(isSecOpen ? sections : sections.slice(0, 2)).map((sec, sIdx) => {
                          const secPrice =
                            priceView === "contractor"
                              ? Number(sec.contractor_usd ?? sec.retail_usd ?? 0)
                              : Number(sec.retail_usd ?? 0);
                          return (
                            <div
                              key={sec.id || sIdx}
                              className="flex items-center justify-between gap-1 px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 text-[11px]"
                            >
                              <span className="font-semibold text-slate-600 dark:text-slate-300 truncate">
                                {formatDepotUnitLabel(sec.label, isKm)}
                              </span>
                              <span className="font-extrabold text-slate-900 dark:text-white tabular-nums shrink-0">
                                {fmt(secPrice)}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                      {sections.length > 2 && (
                        <button
                          type="button"
                          onClick={() => setExpandedSecId(isSecOpen ? null : mat.id)}
                          className="text-[11px] font-bold text-slate-500 hover:text-slate-900 dark:hover:text-white flex items-center gap-1 cursor-pointer"
                        >
                          {isSecOpen ? <FiChevronUp size={12} /> : <FiChevronDown size={12} />}
                          {isSecOpen
                            ? isKm
                              ? "បង្រួមខ្នាត"
                              : "Hide extra units"
                            : isKm
                              ? `មើលខ្នាតទាំងអស់ (+${sections.length - 2})`
                              : `Show all units (+${sections.length - 2})`}
                        </button>
                      )}
                    </div>
                  ) : (
                    mat.bulk_unit &&
                    Number(mat.units_per_bulk || 1) > 1 && (
                      <div className="text-[11px] font-semibold text-slate-500 flex items-center justify-between px-2.5 py-1 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                        <span>
                          1 {bulkUnitLabel} = {mat.units_per_bulk} {baseUnitLabel}
                        </span>
                        {Number(mat.bulk_price_usd || 0) > 0 && (
                          <span className="font-extrabold text-slate-900 dark:text-white">
                            {fmt(mat.bulk_price_usd)}
                          </span>
                        )}
                      </div>
                    )
                  )}

                  {/* Bottom Bar: Stock +/- + Clean Visible Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={savingRowId === mat.id}
                        onClick={() => handleQuickStockDelta(mat, -1)}
                        className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 font-extrabold text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        −
                      </button>
                      <span
                        className={`px-2.5 py-1 rounded-lg text-xs font-extrabold tabular-nums ${
                          health.status === "out"
                            ? "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
                            : health.status === "low"
                              ? "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                              : "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                        }`}
                      >
                        {mat.stock_qty} {baseUnitLabel}
                      </span>
                      <button
                        type="button"
                        disabled={savingRowId === mat.id}
                        onClick={() => handleQuickStockDelta(mat, 1)}
                        className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 font-extrabold text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        +
                      </button>
                      {(reservedByMatId.get(Number(mat.id)) || 0) > 0 && (
                        <span className="px-1.5 py-0.5 rounded-md bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 text-[10px] font-extrabold tabular-nums">
                          {isKm ? "កក់ទុក" : "Res"}: {reservedByMatId.get(Number(mat.id))}
                        </span>
                      )}
                    </div>

                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setLabelsMatId(mat.id);
                          setLabelsOpen(true);
                        }}
                        title={isKm ? "ស្លាកបាកូដ" : "Barcode"}
                        className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-300 cursor-pointer"
                      >
                        <FiTag size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setStockInMatId(mat.id);
                          setStockInOpen(true);
                        }}
                        title={isKm ? "ទទួលស្តុកចូល" : "Stock In"}
                        className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-300 cursor-pointer"
                      >
                        <FiTruck size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingMat(mat);
                          setFormOpen(true);
                        }}
                        title={isKm ? "កែប្រែ" : "Edit"}
                        className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-300 cursor-pointer"
                      >
                        <FiEdit2 size={14} />
                      </button>
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => setDeletingMat(mat)}
                          title={isKm ? "លុប" : "Delete"}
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
              <div className="md:col-span-2 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 py-10 text-center text-xs sm:text-sm text-slate-400">
                {isKm ? "រកមិនឃើញសម្ភារៈទេ។" : "No matching materials found."}
              </div>
            )}
          </div>

          {/* DESKTOP CLEAN TABLE (xl+ >= 1280px) — FITS 100% WIDTH WITH ZERO CLIPPED ACTIONS */}
          <div className="hidden xl:block rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">{isKm ? "សម្ភារៈ" : "Material"}</th>
                  <th className="py-3 px-3">{isKm ? "ប្រភេទ" : "Category"}</th>
                  <th className="py-3 px-3">{isKm ? "ឯកតា / ខ្នាតលក់" : "Unit & Sizes"}</th>
                  <th className="py-3 px-3">
                    {priceView === "contractor"
                      ? isKm
                        ? "តម្លៃមេជាង"
                        : "Contractor Price"
                      : isKm
                        ? "តម្លៃលក់រាយ"
                        : "Retail Price"}
                  </th>
                  <th className="py-3 px-3">{isKm ? "ស្តុក" : "Stock"}</th>
                  <th className="py-3 px-4 text-right">{isKm ? "សកម្មភាព" : "Actions"}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.map((mat) => {
                  const health = getDepotStockHealth(mat);
                  const imgUrl = normalizeImageUrl(mat.image || "");
                  const isEditingPrice = priceEditId === mat.id;
                  const displayName = formatDepotDisplayName(mat.name, isKm);
                  const baseUnitLabel = formatDepotUnitLabel(mat.base_unit, isKm);
                  const bulkUnitLabel = formatDepotUnitLabel(mat.bulk_unit, isKm);
                  const activeBasePrice =
                    priceView === "contractor"
                      ? Number(mat.contractor_price_usd ?? mat.retail_price_usd ?? 0)
                      : Number(mat.retail_price_usd ?? 0);
                  const sections = Array.isArray(mat.price_sections) ? mat.price_sections : [];
                  const isSecOpen = expandedSecId === mat.id;
                  const bulkEquiv =
                    mat.bulk_unit && Number(mat.units_per_bulk || 1) > 1
                      ? round2(Number(mat.stock_qty || 0) / Number(mat.units_per_bulk))
                      : null;

                  return (
                    <tr
                      key={mat.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition"
                    >
                      {/* Clickable Photo + Material Name (Opens Full Material Inspector) */}
                      <td className="py-3 px-4 max-w-xs">
                        <button
                          type="button"
                          onClick={() => setInspectingMatId(mat.id)}
                          className="flex items-center gap-3 w-full text-left group cursor-pointer"
                          title={isKm ? "ចុចមើលរូបភាព និងព័ត៌មានលម្អិត" : "Click to inspect photo & details"}
                        >
                          <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 group-hover:border-slate-400 dark:group-hover:border-slate-500 overflow-hidden flex items-center justify-center shrink-0 transition">
                            {imgUrl ? (
                              <img
                                src={imgUrl}
                                alt={displayName}
                                className="w-full h-full object-contain p-1 bg-white dark:bg-slate-900 group-hover:scale-105 transition-transform"
                              />
                            ) : (
                              <FiLayers className="text-slate-400" size={16} />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 dark:text-white group-hover:text-slate-600 dark:group-hover:text-amber-400 leading-snug truncate transition-colors">
                              {displayName}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap gap-x-2 mt-0.5 truncate">
                              {mat.spec && <span>{mat.spec}</span>}
                              {mat.brand && <span>• {mat.brand}</span>}
                              {mat.sku && <span className="font-mono">#{mat.sku}</span>}
                            </div>
                          </div>
                        </button>
                      </td>

                      {/* Category */}
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-lg text-[11px] font-bold ring-1 ${getDepotCategoryClasses(
                            mat.category,
                          )}`}
                        >
                          {getDepotCategoryLabel(mat.category, i18n.language)}
                        </span>
                      </td>

                      {/* Clean Unit & Compact Collapsible Section Prices */}
                      <td className="py-3 px-3">
                        {sections.length > 0 ? (
                          <div className="space-y-1">
                            <button
                              type="button"
                              onClick={() => setExpandedSecId(isSecOpen ? null : mat.id)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                            >
                              <span>
                                {baseUnitLabel} • {sections.length} {isKm ? "ខ្នាត" : "sizes"}
                              </span>
                              {isSecOpen ? <FiChevronUp size={12} /> : <FiChevronDown size={12} />}
                            </button>
                            {isSecOpen && (
                              <div className="grid grid-cols-2 gap-1 max-w-60 pt-0.5">
                                {sections.map((sec, sIdx) => {
                                  const sp =
                                    priceView === "contractor"
                                      ? Number(sec.contractor_usd ?? sec.retail_usd ?? 0)
                                      : Number(sec.retail_usd ?? 0);
                                  return (
                                    <span
                                      key={sec.id || sIdx}
                                      className="flex items-center justify-between gap-1 px-2 py-0.5 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[10.5px] font-bold"
                                    >
                                      <span className="text-slate-600 dark:text-slate-300 truncate">
                                        {formatDepotUnitLabel(sec.label, isKm)}
                                      </span>
                                      <span className="text-slate-900 dark:text-white tabular-nums">
                                        {fmt(sp)}
                                      </span>
                                    </span>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        ) : (
                          <div>
                            <div className="font-bold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                              {baseUnitLabel}
                            </div>
                            {mat.bulk_unit && Number(mat.units_per_bulk || 1) > 1 && (
                              <div className="text-[10.5px] text-slate-400 font-semibold whitespace-nowrap">
                                1 {bulkUnitLabel} = {mat.units_per_bulk} {baseUnitLabel}
                              </div>
                            )}
                          </div>
                        )}
                      </td>

                      {/* Clean Single Active-Tier Price + Inline Edit */}
                      <td className="py-3 px-3 whitespace-nowrap">
                        {isEditingPrice ? (
                          <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 space-y-1.5 min-w-52">
                            <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                              <label className="space-y-0.5">
                                <span className="text-slate-500">{isKm ? "លក់រាយ" : "Retail"}</span>
                                <input
                                  type="number"
                                  step="any"
                                  value={priceDraft.retail}
                                  onChange={(e) =>
                                    setPriceDraft({ ...priceDraft, retail: e.target.value })
                                  }
                                  className="w-full px-1.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold"
                                />
                              </label>
                              <label className="space-y-0.5">
                                <span className="text-slate-500">{isKm ? "មេជាង" : "Contr."}</span>
                                <input
                                  type="number"
                                  step="any"
                                  value={priceDraft.contractor}
                                  onChange={(e) =>
                                    setPriceDraft({ ...priceDraft, contractor: e.target.value })
                                  }
                                  className="w-full px-1.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold"
                                />
                              </label>
                              <label className="space-y-0.5">
                                <span className="text-slate-500">{isKm ? "ថ្លៃដើម" : "Cost"}</span>
                                <input
                                  type="number"
                                  step="any"
                                  value={priceDraft.cost}
                                  onChange={(e) =>
                                    setPriceDraft({ ...priceDraft, cost: e.target.value })
                                  }
                                  className="w-full px-1.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold"
                                />
                              </label>
                            </div>
                            <div className="flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => setPriceEditId(null)}
                                className="px-2 py-1 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[11px] font-bold cursor-pointer"
                              >
                                <FiX size={12} />
                              </button>
                              <button
                                type="button"
                                disabled={savingRowId === mat.id}
                                onClick={() => saveInlinePriceEdit(mat)}
                                className="px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                              >
                                <FiCheck size={12} /> {isKm ? "រក្សាទុក" : "Save"}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openInlinePriceEdit(mat)}
                            title={isKm ? "ចុចដើម្បីកែតម្លៃភ្លាមៗ" : "Click to edit prices inline"}
                            className="text-left group cursor-pointer rounded-xl p-1.5 -m-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                          >
                            <div className="font-extrabold text-slate-900 dark:text-white tabular-nums">
                              {fmt(activeBasePrice)}
                            </div>
                            <div className="text-[10.5px] font-semibold text-slate-400">
                              {fmtKHR(activeBasePrice)}
                            </div>
                          </button>
                        )}
                      </td>

                      {/* Live Stock + Quick +/- */}
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={savingRowId === mat.id}
                            onClick={() => handleQuickStockDelta(mat, -1)}
                            className="w-6 h-6 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 font-extrabold text-slate-700 dark:text-slate-200 cursor-pointer"
                          >
                            −
                          </button>
                          <span
                            className={`px-2 py-0.5 rounded-lg text-xs font-extrabold tabular-nums ${
                              health.status === "out"
                                ? "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
                                : health.status === "low"
                                  ? "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                                  : "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                            }`}
                          >
                            {mat.stock_qty} {baseUnitLabel}
                          </span>
                          <button
                            type="button"
                            disabled={savingRowId === mat.id}
                            onClick={() => handleQuickStockDelta(mat, 1)}
                            className="w-6 h-6 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 font-extrabold text-slate-700 dark:text-slate-200 cursor-pointer"
                          >
                            +
                          </button>
                        </div>
                        {bulkEquiv !== null && (
                          <div className="text-[10px] text-slate-400 mt-0.5">
                            ≈ {bulkEquiv} {bulkUnitLabel}
                          </div>
                        )}
                        {(reservedByMatId.get(Number(mat.id)) || 0) > 0 && (
                          <div className="text-[10px] font-extrabold text-amber-700 dark:text-amber-400 mt-0.5 tabular-nums">
                            {isKm ? "កក់ទុក" : "Reserved"}: {reservedByMatId.get(Number(mat.id))}{" "}
                            {baseUnitLabel}
                          </div>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setLabelsMatId(mat.id);
                              setLabelsOpen(true);
                            }}
                            title={isKm ? "បោះពុម្ពស្លាកបាកូដ" : "Print Barcode Label"}
                            className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300 cursor-pointer"
                          >
                            <FiTag size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setStockInMatId(mat.id);
                              setStockInOpen(true);
                            }}
                            title={isKm ? "ទទួលស្តុកចូល" : "Receive Stock"}
                            className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300 cursor-pointer"
                          >
                            <FiTruck size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingMat(mat);
                              setFormOpen(true);
                            }}
                            title={isKm ? "កែប្រែ" : "Edit"}
                            className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300 cursor-pointer"
                          >
                            <FiEdit2 size={14} />
                          </button>
                          {isAdmin && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  const { id: _id, created_at: _c, updated_at: _u, ...rest } = mat;
                                  setEditingMat({
                                    ...rest,
                                    name: `${mat.name} (Copy)`,
                                    sku: "",
                                  });
                                  setFormOpen(true);
                                }}
                                title={isKm ? "ចម្លងបន្ថែម" : "Duplicate"}
                                className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300 cursor-pointer"
                              >
                                <FiCopy size={14} />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingMat(mat)}
                                title={isKm ? "លុបចេញ" : "Delete"}
                                className="p-1.5 rounded-lg bg-slate-100 hover:bg-rose-100 text-slate-500 hover:text-rose-600 dark:bg-slate-800 dark:hover:bg-rose-500/20 dark:text-slate-400 dark:hover:text-rose-400 cursor-pointer"
                              >
                                <FiTrash2 size={14} />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-400">
                      {isKm ? "រកមិនឃើញសម្ភារៈទេ។" : "No matching materials found."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Material Add / Edit Modal */}
      <DepotMaterialFormModal
        open={formOpen}
        onClose={() => {
          setFormOpen(false);
          setEditingMat(null);
        }}
        material={editingMat}
        actorEmail={actorEmail}
        onSaved={() => onReload?.(true)}
        triggerToast={triggerToast}
      />

      {/* Wholesale Truckload Stock-In Modal */}
      <DepotStockInModal
        open={stockInOpen}
        onClose={() => {
          setStockInOpen(false);
          setStockInMatId(null);
        }}
        materials={materials}
        initialMaterialId={stockInMatId}
        actorEmail={actorEmail}
        onSuccess={() => onReload?.(true)}
        triggerToast={triggerToast}
      />

      {/* Lazy-Loaded 12-Category Starter Catalog Picker */}
      {catalogOpen && (
        <Suspense fallback={null}>
          <DepotStarterCatalogModal
            open={catalogOpen}
            onClose={() => setCatalogOpen(false)}
            existingMaterials={materials}
            actorEmail={actorEmail}
            onImported={() => onReload?.(true)}
            triggerToast={triggerToast}
          />
        </Suspense>
      )}

      {/* Lazy-Loaded Hardware Bin Barcode Price Stickers Printer */}
      {labelsOpen && (
        <Suspense fallback={null}>
          <DepotBarcodeLabelsModal
            open={labelsOpen}
            onClose={() => {
              setLabelsOpen(false);
              setLabelsMatId(null);
            }}
            materials={materials}
            initialMaterialId={labelsMatId}
            depotSettings={depotSettings}
            actorEmail={actorEmail}
            onSkusSaved={() => onReload?.(true)}
            triggerToast={triggerToast}
          />
        </Suspense>
      )}

      {/* Lazy-Loaded Daily Price List Sheet Exporter (A4 / PNG / Text) */}
      {priceListOpen && (
        <Suspense fallback={null}>
          <DepotPriceListModal
            open={priceListOpen}
            onClose={() => setPriceListOpen(false)}
            materials={materials}
            depotSettings={depotSettings}
            triggerToast={triggerToast}
          />
        </Suspense>
      )}

      {/* Lazy-Loaded Physical Yard Stocktake Modal */}
      {stocktakeOpen && isAdmin && (
        <Suspense fallback={null}>
          <DepotStocktakeModal
            open={stocktakeOpen}
            onClose={() => setStocktakeOpen(false)}
            materials={materials}
            actorEmail={actorEmail}
            onSuccess={() => onReload?.(true)}
            triggerToast={triggerToast}
          />
        </Suspense>
      )}

      {/* Lazy-Loaded Bulk Price Update by Category Modal */}
      {bulkPriceOpen && isAdmin && (
        <Suspense fallback={null}>
          <DepotBulkPriceModal
            open={bulkPriceOpen}
            onClose={() => setBulkPriceOpen(false)}
            materials={materials}
            actorEmail={actorEmail}
            onSuccess={() => onReload?.(true)}
            triggerToast={triggerToast}
          />
        </Suspense>
      )}

      {/* Lazy-Loaded Material Bundles / Project Kits Manager */}
      {bundlesOpen && (
        <Suspense fallback={null}>
          <DepotBundlesModal
            open={bundlesOpen}
            onClose={() => setBundlesOpen(false)}
            materials={materials}
            isAdmin={isAdmin}
            actorEmail={actorEmail}
            triggerToast={triggerToast}
          />
        </Suspense>
      )}

      {/* Lazy-Loaded Full Material Quick Inspector Modal (matches Sophea Mart Inspector) */}
      {inspectingMat && (
        <Suspense fallback={null}>
          <DepotMaterialInspectorModal
            open={Boolean(inspectingMat)}
            material={inspectingMat}
            onClose={() => setInspectingMatId(null)}
            isAdmin={isAdmin}
            actorEmail={actorEmail}
            onEdit={(m) => {
              setEditingMat(m);
              setFormOpen(true);
            }}
            onDuplicate={(m) => {
              const { id: _id, created_at: _c, updated_at: _u, ...rest } = m;
              setEditingMat({
                ...rest,
                name: `${m.name} (Copy)`,
                sku: "",
              });
              setFormOpen(true);
            }}
            onDelete={(m) => setDeletingMat(m)}
            onPrintLabel={(m) => {
              setLabelsMatId(m.id);
              setLabelsOpen(true);
            }}
            onStockIn={(m) => {
              setStockInMatId(m.id);
              setStockInOpen(true);
            }}
            onUpdated={() => onReload?.(true)}
            triggerToast={triggerToast}
          />
        </Suspense>
      )}

      {/* Lazy-Loaded Sequential Batch Photo Upload Assistant */}
      {quickPhotoOpen && isAdmin && (
        <Suspense fallback={null}>
          <DepotQuickPhotoModal
            open={quickPhotoOpen}
            onClose={() => setQuickPhotoOpen(false)}
            materials={materials}
            actorEmail={actorEmail}
            onUpdated={() => onReload?.(true)}
            triggerToast={triggerToast}
          />
        </Suspense>
      )}

      {/* Lazy-Loaded Damaged / Broken Stock Write-Off Modal */}
      {writeOffOpen && isAdmin && (
        <Suspense fallback={null}>
          <DepotDamageWriteOffModal
            open={writeOffOpen}
            onClose={() => setWriteOffOpen(false)}
            materials={materials}
            actorEmail={actorEmail}
            onSuccess={() => onReload?.(true)}
            triggerToast={triggerToast}
          />
        </Suspense>
      )}

      {/* Confirm Delete Material */}
      <ConfirmModal
        open={Boolean(deletingMat)}
        onClose={() => !deletingBusy && setDeletingMat(null)}
        title={isKm ? "បញ្ជាក់ការលុបសម្ភារៈ" : "Delete Material"}
        subtitle={deletingMat?.name || ""}
        message={
          isKm
            ? `តើអ្នកចង់លុប "${deletingMat?.name || ""}" ចេញពីដេប៉ូជារៀងរហូតមែនទេ?`
            : `Permanently delete "${deletingMat?.name || ""}" from the Depot catalog?`
        }
        confirmLabel={isKm ? "លុបចេញ" : "Delete"}
        cancelLabel={isKm ? "បោះបង់" : "Cancel"}
        loading={deletingBusy}
        onConfirm={async () => {
          if (!deletingMat) return;
          setDeletingBusy(true);
          const { error } = await depotApi.deleteMaterial(
            deletingMat.id,
            deletingMat.name,
            actorEmail,
          );
          setDeletingBusy(false);
          if (error) {
            triggerToast?.(error.message || "Delete failed", "error");
            return;
          }
          setDeletingMat(null);
          triggerToast?.(
            isKm ? "បានលុបសម្ភារៈរួចរាល់!" : "Material deleted!",
            "success",
          );
          onReload?.(true);
        }}
      />
    </div>
  );
}
