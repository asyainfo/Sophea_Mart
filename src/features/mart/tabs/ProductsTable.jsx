import { useState, useMemo, useEffect, lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import {
  FiSearch,
  FiEdit2,
  FiTrash2,
  FiChevronLeft,
  FiChevronRight,
  FiImage,
  FiAlertTriangle,
  FiX,
  FiPlus,
  FiMinus,
  FiGrid,
  FiList,
  FiDownload,
  FiMaximize,
  FiEye,
  FiCopy,
  FiCheckSquare,
  FiSquare,
  FiPrinter,
  FiCalendar,
  FiPackage,
  FiClipboard,
  FiPercent,
  FiCamera,
  FiDollarSign,
} from "react-icons/fi";
import { fmt, fmtKHR, getRuntimeExchangeRate } from "../../../shared/utils/currency";
import {
  normalizeImageUrl,
  normalizeTagList,
  getStockHealth,
  getProfitMetrics,
  getExpiryHealth,
  extractClearanceDiscount,
} from "../utils/product";
import {
  getCategoryLabel,
  getCategorySearchString,
  getCategoryBadgeClass,
  PRODUCT_CATEGORIES,
} from "../data/categories";
import { sanitizeCsvCell } from "../../../shared/utils/security";
import Button from "../../../shared/components/ui/Button";

const BarcodeScanner = lazy(() => import("../../../shared/components/scanner/BarcodeScanner"));

export default function ProductsTable({
  products = [],
  isAdmin = false,
  syncMode = "idle",
  onAddNew,
  onEdit,
  onDuplicate,
  onDelete,
  onInspect,
  onPrintLabels,
  onOpenRestockList,
  onOpenReceiveStock,
  onOpenStocktake,
  onOpenExpiryAssistant,
  onOpenQuickPhotos,
  onOpenBulkPrices,
  onToggleStock,
  onQuickStockChange,
  onQuickPriceChange,
  onBulkUpdate,
  processingId,
  modalOpen = false,
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language || "en";

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [selectedSize, setSelectedSize] = useState("All");
  const [stockFilter, setStockFilter] = useState("all");
  const [sortBy, setSortBy] = useState("id_asc");
  const [viewMode, setViewMode] = useState("table");
  const [itemsPerPage, setItemsPerPage] = useState(25);
  const [currentPage, setCurrentPage] = useState(1);

  const [brokenImages, setBrokenImages] = useState({});
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [inlinePriceId, setInlinePriceId] = useState(null);
  const [inlinePriceVal, setInlinePriceVal] = useState("");
  const [showCameraScanner, setShowCameraScanner] = useState(false);
  const [bulkCategory, setBulkCategory] = useState(PRODUCT_CATEGORIES[0].dbValue);

  useEffect(() => {
    if (modalOpen || showCameraScanner) return;
    let barcodeBuffer = "";
    let lastKeyTime = Date.now();

    const handleKeyDown = (e) => {
      const tag = e.target?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        e.target?.isContentEditable
      ) {
        return;
      }

      const currentTime = Date.now();
      if (currentTime - lastKeyTime > 65) {
        barcodeBuffer = "";
      }

      if (e.key === "Enter" && barcodeBuffer.length >= 4) {
        e.preventDefault();
        const code = barcodeBuffer.trim();
        barcodeBuffer = "";
        setSearchQuery(code);
        setCurrentPage(1);
        const exact = products.find(
          (p) =>
            String(p.barcode || "").trim().toLowerCase() === code.toLowerCase() ||
            String(p.case_barcode || "").trim().toLowerCase() === code.toLowerCase(),
        );
        if (exact) onInspect?.(exact);
      } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        barcodeBuffer = (barcodeBuffer + e.key).slice(0, 64);
      }

      lastKeyTime = currentTime;
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [modalOpen, showCameraScanner, products, onInspect]);

  const healthCounts = useMemo(() => {
    let inStock = 0;
    let low = 0;
    let out = 0;
    let hidden = 0;
    let expiring = 0;
    let noPhoto = 0;
    let zeroPrice = 0;

    for (const p of products) {
      const h = getStockHealth(p);
      if (h.status === "hidden") hidden += 1;
      else if (h.status === "out") out += 1;
      else if (h.status === "low") {
        low += 1;
        inStock += 1;
      } else {
        inStock += 1;
      }
      const exp = getExpiryHealth(p.expiry_date);
      if (exp.status === "expired" || exp.status === "soon") expiring += 1;
      if (!normalizeImageUrl(p) || brokenImages[p.id]) noPhoto += 1;
      if (Number(p.price || 0) <= 0) zeroPrice += 1;
    }

    return {
      all: products.length,
      in: inStock,
      low,
      out,
      hidden,
      expiring,
      no_photo: noPhoto,
      zero_price: zeroPrice,
    };
  }, [products, brokenImages]);

  const categoryList = useMemo(() => {
    const counts = new Map();
    for (const p of products) {
      const cat = String(p.category || "").trim() || "__uncategorized__";
      counts.set(cat, (counts.get(cat) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([value, count]) => ({ value, count }))
      .sort((a, b) => b.count - a.count);
  }, [products]);

  const sizeList = useMemo(() => {
    const set = new Set();
    for (const p of products) {
      normalizeTagList(p.sizes).forEach((s) => set.add(s));
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = products.filter((p) => {
      if (selectedCategory !== "All") {
        const cat = String(p.category || "").trim() || "__uncategorized__";
        if (cat !== selectedCategory) return false;
      }

      if (selectedSize !== "All") {
        const tags = normalizeTagList(p.sizes);
        if (!tags.includes(selectedSize)) return false;
      }

      const h = getStockHealth(p);
      const exp = getExpiryHealth(p.expiry_date);
      if (stockFilter === "in" && (h.status === "hidden" || h.status === "out")) return false;
      if (stockFilter === "low" && h.status !== "low") return false;
      if (stockFilter === "out" && h.status !== "out") return false;
      if (stockFilter === "hidden" && h.status !== "hidden") return false;
      if (stockFilter === "expiring" && exp.status !== "expired" && exp.status !== "soon") return false;
      if (stockFilter === "no_photo" && normalizeImageUrl(p) && !brokenImages[p.id]) return false;
      if (stockFilter === "zero_price" && Number(p.price || 0) > 0) return false;

      if (!q) return true;

      const sizeStr = normalizeTagList(p.sizes).join(" ").toLowerCase();
      const varStr = normalizeTagList(p.variants).join(" ").toLowerCase();
      const catSearch = getCategorySearchString(p.category);

      return (
        String(p.name || "").toLowerCase().includes(q) ||
        String(p.barcode || "").toLowerCase().includes(q) ||
        String(p.case_barcode || "").toLowerCase().includes(q) ||
        String(p.id || "").toLowerCase().includes(q) ||
        String(p.supplier_name || "").toLowerCase().includes(q) ||
        String(p.description || "").toLowerCase().includes(q) ||
        catSearch.includes(q) ||
        sizeStr.includes(q) ||
        varStr.includes(q)
      );
    });

    const sorted = [...list];
    switch (sortBy) {
      case "name_asc":
        sorted.sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
        break;
      case "price_asc":
        sorted.sort((a, b) => Number(a.price || 0) - Number(b.price || 0));
        break;
      case "price_desc":
        sorted.sort((a, b) => Number(b.price || 0) - Number(a.price || 0));
        break;
      case "stock_asc":
        sorted.sort((a, b) => Number(a.stock || 0) - Number(b.stock || 0));
        break;
      case "stock_desc":
        sorted.sort((a, b) => Number(b.stock || 0) - Number(a.stock || 0));
        break;
      case "id_desc":
        sorted.sort((a, b) => Number(b.id || 0) - Number(a.id || 0));
        break;
      default:
        sorted.sort((a, b) => Number(a.id || 0) - Number(b.id || 0));
    }
    return sorted;
  }, [
    products,
    searchQuery,
    selectedCategory,
    selectedSize,
    stockFilter,
    sortBy,
    brokenImages,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / itemsPerPage));
  const safeCurrentPage = Math.min(currentPage, totalPages);

  const paginatedProducts = useMemo(() => {
    const start = (safeCurrentPage - 1) * itemsPerPage;
    return filteredProducts.slice(start, start + itemsPerPage);
  }, [filteredProducts, safeCurrentPage, itemsPerPage]);

  const allPageSelected =
    paginatedProducts.length > 0 &&
    paginatedProducts.every((p) => selectedIds.has(p.id));

  const toggleSelectAllPage = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allPageSelected) {
        paginatedProducts.forEach((p) => next.delete(p.id));
      } else {
        paginatedProducts.forEach((p) => next.add(p.id));
      }
      return next;
    });
  };

  const toggleSelectRow = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleExportCsv = (onlySelected = false) => {
    const source = onlySelected
      ? filteredProducts.filter((p) => selectedIds.has(p.id))
      : filteredProducts;
    if (!source.length) return;

    const headers = [
      "ID",
      "Barcode",
      "Name",
      "Category",
      "Sizes",
      "Variants",
      "Price USD",
      "Cost USD",
      "Price KHR",
      "Stock",
      "Expiry Date",
      "Supplier",
      "Visible",
      "Photo URL",
    ];
    const rows = source.map((p) => [
      p.id,
      p.barcode || "",
      p.name || "",
      getCategoryLabel(p.category, "en"),
      normalizeTagList(p.sizes).join(" | "),
      normalizeTagList(p.variants).join(" | "),
      Number(p.price || 0).toFixed(2),
      p.cost_price !== null && p.cost_price !== undefined ? Number(p.cost_price).toFixed(2) : "",
      Math.round((Number(p.price || 0) * getRuntimeExchangeRate()) / 100) * 100,
      Number(p.stock || 0),
      p.expiry_date || "",
      p.supplier_name || "",
      p.in_stock !== false ? "Yes" : "No",
      normalizeImageUrl(p),
    ]);

    const csvContent =
      "\uFEFF" +
      [headers, ...rows]
        .map((row) => row.map((cell) => sanitizeCsvCell(cell)).join(","))
        .join("\n");

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `sophea_products_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const startInlinePrice = (p) => {
    if (!isAdmin) return;
    setInlinePriceId(p.id);
    setInlinePriceVal(String(p.price ?? 0));
  };

  const commitInlinePrice = async (p) => {
    setInlinePriceId(null);
    const parsed = Math.max(0, Math.round((parseFloat(inlinePriceVal) || 0) * 100) / 100);
    if (parsed !== Number(p.price || 0)) {
      await onQuickPriceChange?.(p.id, parsed, p.name);
    }
  };

  const filterChips = [
    { id: "all", label: t("products_table.chip_all", "All"), count: healthCounts.all },
    { id: "in", label: t("products_table.chip_in", "In Stock"), count: healthCounts.in },
    { id: "low", label: t("products_table.chip_low", "Low Stock (<5)"), count: healthCounts.low },
    { id: "out", label: t("products_table.chip_out", "Out of Stock"), count: healthCounts.out },
    { id: "expiring", label: t("products_table.chip_expiring", "Expiring ≤30d"), count: healthCounts.expiring },
    { id: "hidden", label: t("products_table.chip_hidden", "Hidden"), count: healthCounts.hidden },
    { id: "no_photo", label: t("products_table.chip_no_photo", "No Photo"), count: healthCounts.no_photo },
    { id: "zero_price", label: t("products_table.chip_zero_price", "$0 Price"), count: healthCounts.zero_price },
  ];

  const selectedProductObjects = useMemo(
    () => products.filter((p) => selectedIds.has(p.id)),
    [products, selectedIds],
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              {t("admin.products_tab.title", "Products & Inventory")}
              <span className="ml-2 text-sm font-semibold text-slate-400 dark:text-slate-500">
                ({filteredProducts.length} / {products.length})
              </span>
            </h1>
            <span className="px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold uppercase tracking-wider">
              IndexedDB •{" "}
              {syncMode === "delta"
                ? t("products_table.sync_delta", "Delta Sync")
                : syncMode === "cache"
                  ? t("products_table.sync_cache", "Instant Cache")
                  : t("products_table.sync_synced", "Synced")}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            {t(
              "products_table.subtitle",
              "Fast lookup by name, barcode, category, size, stock, expiry & photo • Click any row to inspect",
            )}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {isAdmin && onOpenReceiveStock && (
            <Button
              small
              variant="secondary"
              onClick={onOpenReceiveStock}
              title={t("products_table.receive_stock", "Receive Stock")}
            >
              <FiPackage size={14} className="text-emerald-600 dark:text-emerald-400" />
              {t("products_table.receive_stock", "Receive Stock")}
            </Button>
          )}
          {isAdmin && onOpenStocktake && (
            <Button
              small
              variant="secondary"
              onClick={onOpenStocktake}
              title={t("products_table.stocktake", "Stocktake")}
            >
              <FiClipboard size={14} className="text-indigo-600 dark:text-indigo-400" />
              {t("products_table.stocktake", "Stocktake")}
            </Button>
          )}
          {isAdmin && onOpenExpiryAssistant && (
            <Button
              small
              variant="secondary"
              onClick={onOpenExpiryAssistant}
              title={
                lang.startsWith("km")
                  ? "បញ្ចុះតម្លៃទំនិញជិតផុតកំណត់ & លក់យឺត"
                  : "Expiry & Slow-Mover Clearance"
              }
            >
              <FiPercent size={14} className="text-amber-600 dark:text-amber-400" />
              {lang.startsWith("km") ? "ជិតផុតកំណត់" : "Clearance"}
              {healthCounts.expiring > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 text-[10px] font-bold">
                  {healthCounts.expiring}
                </span>
              )}
            </Button>
          )}
          {isAdmin && onOpenBulkPrices && (
            <Button
              small
              variant="secondary"
              onClick={onOpenBulkPrices}
              title={
                lang.startsWith("km")
                  ? "កែតម្លៃតាមប្រភេទទំនិញរហ័ស"
                  : "Bulk Category Price Update"
              }
            >
              <FiDollarSign size={14} className="text-blue-600 dark:text-blue-400" />
              {lang.startsWith("km") ? "កែតម្លៃប្រភេទ" : "Bulk Prices"}
            </Button>
          )}
          {isAdmin && onOpenQuickPhotos && (
            <Button
              small
              variant="secondary"
              onClick={onOpenQuickPhotos}
              title={
                lang.startsWith("km")
                  ? "ថតរូបផលិតផលរហ័សជាបន្តបន្ទាប់"
                  : "Quick Product Photo Assistant"
              }
            >
              <FiCamera size={14} className="text-blue-600 dark:text-blue-400" />
              {lang.startsWith("km") ? "ថតរូបរហ័ស" : "Quick Photos"}
              {healthCounts.no_photo > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-blue-100 dark:bg-blue-500/20 text-blue-700 dark:text-blue-300 text-[10px] font-bold">
                  {healthCounts.no_photo}
                </span>
              )}
            </Button>
          )}
          {onOpenRestockList && healthCounts.low + healthCounts.out > 0 && (
            <Button
              small
              variant="secondary"
              onClick={onOpenRestockList}
              title={t("products_table.restock_list", "Restock List")}
            >
              <FiAlertTriangle size={14} className="text-amber-500" />
              {t("products_table.restock_list", "Restock List")}
              <span className="px-1.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300 text-[10px] font-bold">
                {healthCounts.low + healthCounts.out}
              </span>
            </Button>
          )}
          <Button
            small
            variant="secondary"
            onClick={() =>
              onPrintLabels?.(
                selectedProductObjects.length > 0
                  ? selectedProductObjects
                  : paginatedProducts.slice(0, 12),
              )
            }
            title={t("products_table.print_labels", "Print Labels")}
          >
            <FiPrinter size={14} />
            {selectedProductObjects.length > 0
              ? `${t("products_table.print_labels", "Print Labels")} (${selectedProductObjects.length})`
              : t("products_table.print_labels", "Print Labels")}
          </Button>
          <Button
            small
            variant="secondary"
            onClick={() => handleExportCsv(false)}
            title={t("products_table.export_csv", "CSV")}
          >
            <FiDownload size={14} /> {t("products_table.export_csv", "CSV")}
          </Button>
          {isAdmin && (
            <Button onClick={onAddNew}>
              <FiPlus size={16} />
              {t("admin.products_tab.add_product", "Add Product")}
            </Button>
          )}
        </div>
      </div>

      {/* Quick Health Filter Chips */}
      <div className="flex items-center gap-2 overflow-x-auto hide-scrollbar pb-1">
        {filterChips.map((chip) => {
          const active = stockFilter === chip.id;
          return (
            <button
              key={chip.id}
              type="button"
              onClick={() => {
                setStockFilter(chip.id);
                setCurrentPage(1);
              }}
              className={`shrink-0 inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                active
                  ? "bg-blue-600 text-white border-blue-600 shadow-sm"
                  : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-blue-400"
              }`}
            >
              <span>{chip.label}</span>
              <span
                className={`px-1.5 py-0.5 rounded-md text-[11px] font-bold ${
                  active
                    ? "bg-white/20 text-white"
                    : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400"
                }`}
              >
                {chip.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Main Card */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 space-y-3">
          <div className="flex flex-col lg:flex-row gap-2.5">
            <div className="flex-1 flex items-center gap-2 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500/15">
              <FiSearch size={17} className="text-slate-400 shrink-0" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder={t(
                  "products_table.search_placeholder",
                  "Search name, barcode, category, size (e.g. 330ml)...",
                )}
                className="flex-1 bg-transparent text-sm text-slate-900 dark:text-white outline-none placeholder:text-slate-400 min-w-0"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setCurrentPage(1);
                  }}
                  className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                >
                  <FiX size={15} />
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowCameraScanner(true)}
                title="Scan barcode with camera"
                className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 dark:bg-blue-500/15 dark:hover:bg-blue-500/25 text-blue-600 dark:text-blue-400 text-xs font-bold flex items-center gap-1 cursor-pointer shrink-0"
              >
                <FiMaximize size={13} />
                <span className="hidden sm:inline">
                  {t("products_table.scan", "Scan")}
                </span>
              </button>
            </div>

            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
              <select
                value={selectedCategory}
                onChange={(e) => {
                  setSelectedCategory(e.target.value);
                  setCurrentPage(1);
                }}
                className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 outline-none focus:border-blue-500 w-full sm:w-auto sm:max-w-[200px] min-w-0 col-span-2 sm:col-span-1"
              >
                <option value="All">
                  {t("products_table.all_categories", "All Categories")} ({products.length})
                </option>
                {categoryList.map(({ value, count }) => (
                  <option key={value} value={value}>
                    {value === "__uncategorized__"
                      ? t("products_table.uncategorized", "Uncategorized")
                      : getCategoryLabel(value, lang)}{" "}
                    ({count})
                  </option>
                ))}
              </select>

              {sizeList.length > 0 && (
                <select
                  value={selectedSize}
                  onChange={(e) => {
                    setSelectedSize(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 outline-none focus:border-blue-500 w-full sm:w-auto min-w-0"
                >
                  <option value="All">
                    {t("products_table.all_sizes", "All Sizes")}
                  </option>
                  {sizeList.map((sz) => (
                    <option key={sz} value={sz}>
                      {t("products_table.size_prefix", "Size")}: {sz}
                    </option>
                  ))}
                </select>
              )}

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                className={`h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 outline-none focus:border-blue-500 w-full sm:w-auto min-w-0 ${
                  sizeList.length === 0 ? "col-span-1" : ""
                }`}
              >
                <option value="id_asc">{t("products_table.sort_default", "Sort: Default (#)")}</option>
                <option value="id_desc">{t("products_table.sort_newest", "Sort: Newest First")}</option>
                <option value="name_asc">{t("products_table.sort_name", "Sort: Name (A–Z)")}</option>
                <option value="price_asc">{t("products_table.sort_price_asc", "Price: Low → High")}</option>
                <option value="price_desc">{t("products_table.sort_price_desc", "Price: High → Low")}</option>
                <option value="stock_asc">{t("products_table.sort_stock_asc", "Stock: Low → High")}</option>
                <option value="stock_desc">{t("products_table.sort_stock_desc", "Stock: High → Low")}</option>
              </select>

              <div className="flex items-center justify-center p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 justify-self-end sm:justify-self-auto">
                <button
                  type="button"
                  onClick={() => setViewMode("table")}
                  title="Table View"
                  className={`p-1.5 rounded-lg cursor-pointer transition ${
                    viewMode === "table"
                      ? "bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm"
                      : "text-slate-500 dark:text-slate-400"
                  }`}
                >
                  <FiList size={16} />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("grid")}
                  title="Visual Photo Grid View"
                  className={`p-1.5 rounded-lg cursor-pointer transition ${
                    viewMode === "grid"
                      ? "bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm"
                      : "text-slate-500 dark:text-slate-400"
                  }`}
                >
                  <FiGrid size={16} />
                </button>
              </div>
            </div>
          </div>

          {selectedIds.size > 0 && isAdmin && (
            <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-blue-50 dark:bg-blue-500/15 border border-blue-200 dark:border-blue-500/30">
              <div className="flex items-center gap-2 text-xs font-bold text-blue-700 dark:text-blue-300">
                <span>
                  {selectedIds.size} {t("products_table.selected_count", "selected")}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set())}
                  className="underline font-semibold cursor-pointer"
                >
                  {t("products_table.clear_selection", "Clear")}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  small
                  variant="secondary"
                  onClick={() => {
                    onBulkUpdate?.(Array.from(selectedIds), { in_stock: true });
                    setSelectedIds(new Set());
                  }}
                >
                  {t("products_table.bulk_show", "Show")}
                </Button>
                <Button
                  small
                  variant="secondary"
                  onClick={() => {
                    onBulkUpdate?.(Array.from(selectedIds), { in_stock: false });
                    setSelectedIds(new Set());
                  }}
                >
                  {t("products_table.bulk_hide", "Hide")}
                </Button>
                <div className="flex items-center gap-1">
                  <select
                    value={bulkCategory}
                    onChange={(e) => setBulkCategory(e.target.value)}
                    className="h-7 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                  >
                    {PRODUCT_CATEGORIES.map((c) => (
                      <option key={c.dbValue} value={c.dbValue}>
                        {lang.startsWith("km") ? c.km : c.en}
                      </option>
                    ))}
                  </select>
                  <Button
                    small
                    onClick={() => {
                      onBulkUpdate?.(Array.from(selectedIds), { category: bulkCategory });
                      setSelectedIds(new Set());
                    }}
                  >
                    {t("products_table.set_category", "Set Category")}
                  </Button>
                </div>
                <Button
                  small
                  variant="secondary"
                  onClick={() => onPrintLabels?.(selectedProductObjects)}
                >
                  <FiPrinter size={12} />{" "}
                  {t("products_table.print_labels", "Print Labels")}
                </Button>
                <Button small variant="ghost" onClick={() => handleExportCsv(true)}>
                  <FiDownload size={12} />{" "}
                  {t("products_table.export_csv", "CSV")}
                </Button>
              </div>
            </div>
          )}
        </div>

        {paginatedProducts.length === 0 ? (
          <div className="py-16 px-4 text-center text-slate-400 dark:text-slate-500">
            <FiSearch size={36} className="mx-auto mb-3 opacity-40" />
            <p className="font-semibold text-sm text-slate-600 dark:text-slate-300">
              {t("products_table.no_products", "No products match your filters.")}
            </p>
            {(searchQuery || selectedCategory !== "All" || selectedSize !== "All" || stockFilter !== "all") && (
              <Button
                small
                variant="secondary"
                className="mt-3"
                onClick={() => {
                  setSearchQuery("");
                  setSelectedCategory("All");
                  setSelectedSize("All");
                  setStockFilter("all");
                }}
              >
                {t("products_table.reset_filters", "Reset All Filters")}
              </Button>
            )}
          </div>
        ) : viewMode === "grid" ? (
          <div className="p-4 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-3.5">
            {paginatedProducts.map((p) => {
              const imgUrl = !brokenImages[p.id] ? normalizeImageUrl(p) : "";
              const sizes = normalizeTagList(p.sizes);
              const health = getStockHealth(p);
              const exp = getExpiryHealth(p.expiry_date);
              const clearance = extractClearanceDiscount(p);

              return (
                <div
                  key={p.id}
                  onClick={() => onInspect?.(p)}
                  className={`group rounded-2xl border p-3 flex flex-col gap-2.5 cursor-pointer transition-all hover:shadow-md ${
                    health.status === "low"
                      ? "bg-amber-50/40 dark:bg-amber-500/5 border-amber-200 dark:border-amber-500/30"
                      : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-blue-400"
                  }`}
                >
                  <div className="relative aspect-square rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800 flex items-center justify-center overflow-hidden p-2">
                    {imgUrl ? (
                      <img
                        src={imgUrl}
                        alt={p.name}
                        loading="lazy"
                        decoding="async"
                        onError={() =>
                          setBrokenImages((prev) => ({ ...prev, [p.id]: true }))
                        }
                        className="w-full h-full object-contain group-hover:scale-105 transition-transform"
                      />
                    ) : (
                      <FiImage size={28} className="text-slate-300 dark:text-slate-700" />
                    )}
                    <span
                      className={`absolute top-2 right-2 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        health.status === "hidden"
                          ? "bg-slate-700 text-white"
                          : health.status === "out"
                            ? "bg-rose-600 text-white"
                            : health.status === "low"
                              ? "bg-amber-500 text-white"
                              : "bg-emerald-600 text-white"
                      }`}
                    >
                      {health.status === "hidden" ? "Hidden" : `Qty: ${health.qty}`}
                    </span>
                    {clearance.isDiscounted && (
                      <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-extrabold shadow-xs">
                        -{clearance.discountPct}%
                      </span>
                    )}
                    {(exp.status === "expired" || exp.status === "soon") && (
                      <span
                        className={`absolute bottom-2 left-2 px-2 py-0.5 rounded-full text-[9px] font-bold ${
                          exp.status === "expired"
                            ? "bg-rose-600 text-white"
                            : "bg-amber-500 text-white"
                        }`}
                      >
                        {exp.status === "expired" ? "Expired" : `${exp.daysLeft}d exp`}
                      </span>
                    )}
                  </div>

                  <div className="min-w-0 flex-1 flex flex-col justify-between gap-1.5">
                    <div>
                      <div className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white line-clamp-2 leading-snug">
                        {p.name}
                      </div>
                      {p.barcode && (
                        <div className="text-[11px] font-mono text-slate-400 mt-0.5 truncate">
                          #{p.barcode}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-1">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ring-1 ring-inset ${getCategoryBadgeClass(p.category)}`}
                      >
                        {getCategoryLabel(p.category, lang)}
                      </span>
                      {sizes.slice(0, 2).map((sz) => (
                        <span
                          key={sz}
                          className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold text-slate-600 dark:text-slate-300"
                        >
                          {sz}
                        </span>
                      ))}
                    </div>

                    <div className="flex items-center justify-between pt-1 border-t border-slate-100 dark:border-slate-800">
                      <div>
                        <div className="flex items-baseline gap-1.5 flex-wrap">
                          <span
                            className={`text-sm font-extrabold tabular-nums ${
                              clearance.isDiscounted
                                ? "text-rose-600 dark:text-rose-400"
                                : "text-blue-600 dark:text-blue-400"
                            }`}
                          >
                            {fmt(p.price)}
                          </span>
                          {clearance.isDiscounted && (
                            <span className="text-[11px] font-semibold text-slate-400 line-through tabular-nums">
                              {fmt(clearance.originalPrice)}
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-400">{fmtKHR(p.price)}</div>
                      </div>
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onEdit?.(p);
                          }}
                          className="p-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400 cursor-pointer"
                        >
                          <FiEdit2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto custom-scroll">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50/90 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {isAdmin && (
                      <th className="py-3 pl-4 pr-2 w-10">
                        <button
                          type="button"
                          onClick={toggleSelectAllPage}
                          className="text-slate-400 hover:text-blue-600 cursor-pointer"
                          aria-label="Select all on page"
                        >
                          {allPageSelected ? (
                            <FiCheckSquare size={16} className="text-blue-600" />
                          ) : (
                            <FiSquare size={16} />
                          )}
                        </button>
                      </th>
                    )}
                    <th className="py-3 px-3">
                      {t("products_table.th_photo_product", "Photo & Product")}
                    </th>
                    <th className="py-3 px-3">
                      {t("products_table.th_category", "Category")}
                    </th>
                    <th className="py-3 px-3">
                      {t("products_table.th_size", "Size")}
                    </th>
                    <th className="py-3 px-3">
                      {t("products_table.th_price_margin", "Price & Margin")}
                    </th>
                    <th className="py-3 px-3">
                      {t("products_table.th_stock_visibility", "Stock & Visibility")}
                    </th>
                    <th className="py-3 px-4 text-right">
                      {t("products_table.header_actions", "Actions")}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
                  {paginatedProducts.map((p) => {
                    const isProcessing = processingId === p.id;
                    const imgUrl = !brokenImages[p.id] ? normalizeImageUrl(p) : "";
                    const sizes = normalizeTagList(p.sizes);
                    const variants = normalizeTagList(p.variants);
                    const health = getStockHealth(p);
                    const profitInfo = getProfitMetrics(p.price, p.cost_price);
                    const exp = getExpiryHealth(p.expiry_date);
                    const clearance = extractClearanceDiscount(p);
                    const isChecked = selectedIds.has(p.id);

                    return (
                      <tr
                        key={p.id}
                        className={`transition-colors ${
                          isChecked
                            ? "bg-blue-50/60 dark:bg-blue-500/10"
                            : health.status === "low"
                              ? "bg-amber-50/50 dark:bg-amber-500/5 hover:bg-amber-50 dark:hover:bg-amber-500/10"
                              : "hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                        } ${isProcessing ? "opacity-60" : ""}`}
                      >
                        {isAdmin && (
                          <td className="py-3 pl-4 pr-2">
                            <button
                              type="button"
                              onClick={() => toggleSelectRow(p.id)}
                              className="text-slate-400 hover:text-blue-600 cursor-pointer"
                            >
                              {isChecked ? (
                                <FiCheckSquare size={16} className="text-blue-600" />
                              ) : (
                                <FiSquare size={16} />
                              )}
                            </button>
                          </td>
                        )}

                        <td className="py-3 px-3">
                          <div className="flex items-center gap-3 min-w-[230px]">
                            <button
                              type="button"
                              onClick={() => onInspect?.(p)}
                              title="Inspect photo & details"
                              className="w-12 h-12 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center overflow-hidden shrink-0 cursor-pointer hover:ring-2 hover:ring-blue-500 transition"
                            >
                              {imgUrl ? (
                                <img
                                  src={imgUrl}
                                  alt={p.name}
                                  loading="lazy"
                                  decoding="async"
                                  onError={() =>
                                    setBrokenImages((prev) => ({ ...prev, [p.id]: true }))
                                  }
                                  className="w-full h-full object-contain p-1 bg-white dark:bg-slate-900"
                                />
                              ) : (
                                <FiImage size={18} className="text-slate-400" />
                              )}
                            </button>

                            <div className="min-w-0">
                              <button
                                type="button"
                                onClick={() => onInspect?.(p)}
                                className="font-bold text-slate-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400 text-left line-clamp-1 cursor-pointer"
                              >
                                {p.name}
                              </button>
                              <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                                {p.barcode && (
                                  <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                    {p.barcode}
                                  </span>
                                )}
                                {variants.length > 0 && (
                                  <span className="text-[11px] text-indigo-600 dark:text-indigo-400 font-medium">
                                    • {variants.join(", ")}
                                  </span>
                                )}
                                {health.status === "low" && (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 text-[10px] font-bold">
                                    <FiAlertTriangle size={10} /> Low
                                  </span>
                                )}
                                {(exp.status === "expired" || exp.status === "soon") && (
                                  <span
                                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                                      exp.status === "expired"
                                        ? "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
                                        : "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                                    }`}
                                  >
                                    <FiCalendar size={10} />
                                    {exp.status === "expired" ? "Expired" : `${exp.daysLeft}d`}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="py-3 px-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-semibold ring-1 ring-inset ${getCategoryBadgeClass(p.category)}`}
                          >
                            {getCategoryLabel(p.category, lang)}
                          </span>
                        </td>

                        <td className="py-3 px-3">
                          {sizes.length > 0 ? (
                            <div className="flex flex-wrap gap-1 max-w-[160px]">
                              {sizes.map((sz) => (
                                <span
                                  key={sz}
                                  className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold"
                                >
                                  {sz}
                                </span>
                              ))}
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>

                        <td className="py-3 px-3 whitespace-nowrap">
                          {inlinePriceId === p.id ? (
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              autoFocus
                              value={inlinePriceVal}
                              onChange={(e) => setInlinePriceVal(e.target.value)}
                              onBlur={() => commitInlinePrice(p)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") commitInlinePrice(p);
                                if (e.key === "Escape") setInlinePriceId(null);
                              }}
                              className="w-24 px-2 py-1 rounded-lg border-2 border-blue-500 bg-white dark:bg-slate-950 text-sm font-extrabold text-slate-900 dark:text-white outline-none"
                            />
                          ) : (
                            <div
                              onClick={() => startInlinePrice(p)}
                              title={isAdmin ? "Click to edit price quickly" : undefined}
                              className={isAdmin ? "cursor-pointer group" : ""}
                            >
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span
                                  className={`font-extrabold group-hover:underline tabular-nums ${
                                    clearance.isDiscounted
                                      ? "text-rose-600 dark:text-rose-400"
                                      : "text-blue-600 dark:text-blue-400"
                                  }`}
                                >
                                  {fmt(p.price)}
                                </span>
                                {clearance.isDiscounted && (
                                  <>
                                    <span className="text-[11px] font-semibold text-slate-400 line-through tabular-nums">
                                      {fmt(clearance.originalPrice)}
                                    </span>
                                    <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300">
                                      -{clearance.discountPct}%
                                    </span>
                                  </>
                                )}
                                {isAdmin && profitInfo.hasCost && (
                                  <span
                                    className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                                      profitInfo.isLoss
                                        ? "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
                                        : "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                                    }`}
                                  >
                                    {profitInfo.marginPct}%
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                {fmtKHR(p.price)}
                              </div>
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="flex items-center gap-2.5">
                            {isAdmin ? (
                              <button
                                type="button"
                                disabled={isProcessing}
                                onClick={() => onToggleStock?.(p.id, p.in_stock, p.name)}
                                title={p.in_stock ? "Hide product" : "Show product"}
                                className={`w-10 h-5 rounded-full p-0.5 transition-colors cursor-pointer ${
                                  p.in_stock
                                    ? "bg-blue-600"
                                    : "bg-slate-300 dark:bg-slate-700"
                                }`}
                              >
                                <div
                                  className={`w-4 h-4 rounded-full bg-white shadow transition-transform ${
                                    p.in_stock ? "translate-x-5" : "translate-x-0"
                                  }`}
                                />
                              </button>
                            ) : (
                              <span
                                className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold ${
                                  p.in_stock
                                    ? "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300"
                                    : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                                }`}
                              >
                                {p.in_stock
                                  ? t("products_table.visible", "Visible")
                                  : t("products_table.hidden", "Hidden")}
                              </span>
                            )}

                            <div className="flex items-center gap-1">
                              {isAdmin && (
                                <button
                                  type="button"
                                  disabled={isProcessing || health.qty <= 0}
                                  onClick={() =>
                                    onQuickStockChange?.(p.id, Math.max(0, health.qty - 1), p.name)
                                  }
                                  className="w-6 h-6 rounded-md bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 disabled:opacity-30 cursor-pointer"
                                >
                                  <FiMinus size={11} />
                                </button>
                              )}

                              <span
                                className={`min-w-[46px] text-center px-2 py-0.5 rounded-md text-xs font-bold ${
                                  health.status === "hidden"
                                    ? "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                                    : health.status === "out"
                                      ? "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
                                      : health.status === "low"
                                        ? "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                                        : "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                                }`}
                              >
                                {health.qty}
                              </span>

                              {isAdmin && (
                                <button
                                  type="button"
                                  disabled={isProcessing}
                                  onClick={() =>
                                    onQuickStockChange?.(p.id, health.qty + 1, p.name)
                                  }
                                  className="w-6 h-6 rounded-md bg-blue-50 hover:bg-blue-100 dark:bg-blue-500/15 dark:hover:bg-blue-500/25 flex items-center justify-center text-blue-600 dark:text-blue-400 cursor-pointer"
                                >
                                  <FiPlus size={11} />
                                </button>
                              )}
                            </div>
                          </div>
                        </td>

                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onInspect?.(p)}
                              title="Quick view"
                              className="p-2 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
                            >
                              <FiEye size={14} />
                            </button>
                            {isAdmin && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => onEdit?.(p)}
                                  disabled={isProcessing}
                                  title="Edit product"
                                  className="p-2 rounded-lg bg-blue-50 hover:bg-blue-100 dark:bg-blue-500/15 dark:hover:bg-blue-500/25 text-blue-600 dark:text-blue-400 cursor-pointer"
                                >
                                  <FiEdit2 size={14} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDuplicate?.(p)}
                                  disabled={isProcessing}
                                  title="Duplicate product"
                                  className="p-2 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
                                >
                                  <FiCopy size={14} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDelete?.(p.id, p.name, p.image)}
                                  disabled={isProcessing}
                                  title="Delete product"
                                  className="p-2 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-500/15 dark:hover:bg-rose-500/25 text-rose-600 dark:text-rose-400 cursor-pointer"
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
                </tbody>
              </table>
            </div>

            <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {paginatedProducts.map((p) => {
                const isProcessing = processingId === p.id;
                const imgUrl = !brokenImages[p.id] ? normalizeImageUrl(p) : "";
                const sizes = normalizeTagList(p.sizes);
                const health = getStockHealth(p);
                const clearance = extractClearanceDiscount(p);

                return (
                  <div
                    key={p.id}
                    className={`p-3.5 flex gap-3 ${
                      health.status === "low" ? "bg-amber-50/40 dark:bg-amber-500/5" : ""
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onInspect?.(p)}
                      className="w-16 h-16 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center overflow-hidden shrink-0 cursor-pointer"
                    >
                      {imgUrl ? (
                        <img
                          src={imgUrl}
                          alt={p.name}
                          loading="lazy"
                          onError={() =>
                            setBrokenImages((prev) => ({ ...prev, [p.id]: true }))
                          }
                          className="w-full h-full object-contain p-1 bg-white dark:bg-slate-900"
                        />
                      ) : (
                        <FiImage size={20} className="text-slate-400" />
                      )}
                    </button>

                    <div className="flex-1 min-w-0 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onInspect?.(p)}
                          className="font-bold text-sm text-slate-900 dark:text-white text-left line-clamp-2 cursor-pointer"
                        >
                          {p.name}
                        </button>
                        <div className="text-right shrink-0">
                          <div className="flex items-baseline justify-end gap-1.5">
                            {clearance.isDiscounted && (
                              <span className="text-[11px] font-semibold text-slate-400 line-through tabular-nums">
                                {fmt(clearance.originalPrice)}
                              </span>
                            )}
                            <span
                              className={`text-sm font-extrabold tabular-nums ${
                                clearance.isDiscounted
                                  ? "text-rose-600 dark:text-rose-400"
                                  : "text-blue-600 dark:text-blue-400"
                              }`}
                            >
                              {fmt(p.price)}
                            </span>
                          </div>
                          <div className="flex items-center justify-end gap-1">
                            {clearance.isDiscounted && (
                              <span className="px-1 py-0.2 rounded bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 text-[9.5px] font-extrabold">
                                -{clearance.discountPct}%
                              </span>
                            )}
                            <span className="text-[10px] text-slate-400">{fmtKHR(p.price)}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ring-1 ring-inset ${getCategoryBadgeClass(p.category)}`}
                        >
                          {getCategoryLabel(p.category, lang)}
                        </span>
                        {sizes.map((sz) => (
                          <span
                            key={sz}
                            className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold text-slate-600 dark:text-slate-300"
                          >
                            {sz}
                          </span>
                        ))}
                        {p.barcode && (
                          <span className="text-[11px] font-mono text-slate-400">
                            #{p.barcode}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center justify-between pt-1">
                        <div className="flex items-center gap-2">
                          {isAdmin ? (
                            <button
                              type="button"
                              disabled={isProcessing}
                              onClick={() => onToggleStock?.(p.id, p.in_stock, p.name)}
                              className={`w-9 h-5 rounded-full p-0.5 transition-colors cursor-pointer ${
                                p.in_stock ? "bg-emerald-500" : "bg-slate-300 dark:bg-slate-700"
                              }`}
                            >
                              <div
                                className={`w-4 h-4 rounded-full bg-white shadow transition-transform ${
                                  p.in_stock ? "translate-x-4" : "translate-x-0"
                                }`}
                              />
                            </button>
                          ) : (
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                                p.in_stock
                                  ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                                  : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                              }`}
                            >
                              {p.in_stock
                                ? t("products_table.visible", "Visible")
                                : t("products_table.hidden", "Hidden")}
                            </span>
                          )}
                          <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                            {health.qty} {t("products_table.pcs", "pcs")}
                          </span>
                        </div>

                        {isAdmin && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onEdit?.(p)}
                              className="p-2 rounded-lg bg-blue-50 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400 cursor-pointer"
                            >
                              <FiEdit2 size={14} />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDelete?.(p.id, p.name, p.image)}
                              className="p-2 rounded-lg bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400 cursor-pointer"
                            >
                              <FiTrash2 size={14} />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

        <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-2">
            <span>{t("products_table.rows_label", "Rows:")}</span>
            <select
              value={itemsPerPage}
              onChange={(e) => {
                setItemsPerPage(Number(e.target.value));
                setCurrentPage(1);
              }}
              className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 font-semibold"
            >
              {[15, 25, 50, 100].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            <span>
              {t("products_table.page_label", "Page")}{" "}
              <strong className="text-slate-800 dark:text-slate-200">{safeCurrentPage}</strong>{" "}
              {t("products_table.of", "of")}{" "}
              <strong className="text-slate-800 dark:text-slate-200">{totalPages}</strong>
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safeCurrentPage <= 1}
              onClick={() => setCurrentPage(Math.max(1, safeCurrentPage - 1))}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 disabled:opacity-40 cursor-pointer"
            >
              <FiChevronLeft size={15} />
            </button>
            <button
              type="button"
              disabled={safeCurrentPage >= totalPages}
              onClick={() => setCurrentPage(Math.min(totalPages, safeCurrentPage + 1))}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 disabled:opacity-40 cursor-pointer"
            >
              <FiChevronRight size={15} />
            </button>
          </div>
        </div>
      </div>

      {showCameraScanner && (
        <Suspense fallback={null}>
          <BarcodeScanner
            onClose={() => setShowCameraScanner(false)}
            onScanSuccess={(code) => {
              setShowCameraScanner(false);
              setSearchQuery(code);
              setCurrentPage(1);
              const exact = products.find(
                (p) =>
                  String(p.barcode || "").trim().toLowerCase() === code.toLowerCase() ||
                  String(p.case_barcode || "").trim().toLowerCase() === code.toLowerCase(),
              );
              if (exact) onInspect?.(exact);
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
