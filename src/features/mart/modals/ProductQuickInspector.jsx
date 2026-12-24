import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import {
  FiImage,
  FiEdit2,
  FiTrash2,
  FiCopy,
  FiPlus,
  FiMinus,
  FiCheck,
  FiEye,
  FiEyeOff,
  FiTag,
  FiMaximize2,
  FiX,
  FiPrinter,
  FiCalendar,
} from "react-icons/fi";
import Modal from "../../../shared/components/ui/Modal";
import Button from "../../../shared/components/ui/Button";
import { fmt, fmtKHR } from "../../../shared/utils/currency";
import {
  normalizeImageUrl,
  normalizeTagList,
  getStockHealth,
  getProfitMetrics,
  getExpiryHealth,
  extractClearanceDiscount,
  stripClearanceMeta,
} from "../utils/product";
import { getCategoryMeta, getCategoryBadgeClass } from "../data/categories";

export default function ProductQuickInspector({
  product,
  open,
  onClose,
  isAdmin = false,
  onEdit,
  onDuplicate,
  onDelete,
  onPrintLabel,
  onToggleStock,
  onQuickStockChange,
  onQuickPriceChange,
  processingId,
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language || "en";

  const [imgBroken, setImgBroken] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const [copiedBarcode, setCopiedBarcode] = useState(false);
  const [editingPrice, setEditingPrice] = useState(false);
  const [priceDraft, setPriceDraft] = useState("");
  const [stockDraft, setStockDraft] = useState("");

  useEffect(() => {
    if (product) {
      setImgBroken(false);
      setZoomed(false);
      setCopiedBarcode(false);
      setEditingPrice(false);
      setPriceDraft(String(product.price ?? 0));
      setStockDraft(String(product.stock ?? 0));
    }
  }, [product]);

  if (!product) return null;

  const imgUrl = !imgBroken ? normalizeImageUrl(product) : "";
  const sizes = normalizeTagList(product.sizes);
  const variants = normalizeTagList(product.variants);
  const catMeta = getCategoryMeta(product.category);
  const health = getStockHealth(product);
  const profitInfo = getProfitMetrics(product.price, product.cost_price);
  const expiryInfo = getExpiryHealth(product.expiry_date);
  const clearance = extractClearanceDiscount(product);
  const cleanDescription = stripClearanceMeta(product.description || "");
  const isBusy = processingId === product.id;

  const handleCopyBarcode = async () => {
    if (!product.barcode) return;
    try {
      await navigator.clipboard.writeText(String(product.barcode));
      setCopiedBarcode(true);
      setTimeout(() => setCopiedBarcode(false), 1500);
    } catch {
      // Clipboard blocked
    }
  };

  const commitPrice = async () => {
    setEditingPrice(false);
    const parsed = Math.max(0, Math.round((parseFloat(priceDraft) || 0) * 100) / 100);
    if (parsed !== Number(product.price || 0)) {
      await onQuickPriceChange?.(product.id, parsed, product.name);
    }
  };

  const commitStock = async (nextVal) => {
    const safe = Math.max(0, parseInt(nextVal, 10) || 0);
    setStockDraft(String(safe));
    if (safe !== Number(product.stock || 0)) {
      await onQuickStockChange?.(product.id, safe, product.name);
    }
  };

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title={product.name || "Product Inspector"}
        subtitle={`ID #${product.id}${product.barcode ? ` • Barcode: ${product.barcode}` : ""}`}
        size="lg"
      >
        <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
          {/* Left: Product Photo Card */}
          <div className="md:col-span-5 flex flex-col gap-3">
            <div className="relative aspect-square rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-center p-4 overflow-hidden group">
              {imgUrl ? (
                <>
                  <img
                    src={imgUrl}
                    alt={product.name}
                    onError={() => setImgBroken(true)}
                    onClick={() => setZoomed(true)}
                    className="w-full h-full object-contain rounded-xl cursor-zoom-in transition-transform duration-200 group-hover:scale-[1.03]"
                  />
                  <button
                    type="button"
                    onClick={() => setZoomed(true)}
                    title="Zoom photo"
                    className="absolute bottom-3 right-3 w-8 h-8 rounded-lg bg-slate-900/75 text-white flex items-center justify-center opacity-80 hover:opacity-100 cursor-pointer"
                  >
                    <FiMaximize2 size={14} />
                  </button>
                </>
              ) : (
                <div className="flex flex-col items-center text-slate-400 dark:text-slate-600 gap-2">
                  <FiImage size={42} />
                  <span className="text-xs font-medium">
                    {t("product_inspector.no_photo", "No photo available")}
                  </span>
                </div>
              )}

              <span
                className={`absolute top-3 left-3 px-2.5 py-1 rounded-full text-[11px] font-bold ${
                  health.status === "hidden"
                    ? "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    : health.status === "out"
                      ? "bg-rose-600 text-white"
                      : health.status === "low"
                        ? "bg-amber-500 text-white"
                        : "bg-emerald-600 text-white"
                }`}
              >
                {health.status === "hidden"
                  ? t("products_table.hidden", "Hidden")
                  : health.status === "out"
                    ? t("products_table.out_of_stock", "Out of Stock")
                    : health.status === "low"
                      ? `${t("products_table.low_stock", "Low Stock")} (${health.qty})`
                      : `${health.qty} ${t("products_table.in_stock", "In Stock")}`}
              </span>
            </div>

            <div className="flex gap-2">
              {product.barcode && (
                <button
                  type="button"
                  onClick={handleCopyBarcode}
                  className="flex-1 flex items-center justify-between px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs font-mono hover:border-blue-400 transition cursor-pointer"
                >
                  <span className="flex items-center gap-1.5 text-slate-700 dark:text-slate-200 font-semibold truncate">
                    <FiTag size={12} className="text-blue-500 shrink-0" />
                    {product.barcode}
                  </span>
                  <span className="flex items-center gap-1 text-blue-600 dark:text-blue-400 font-sans font-semibold shrink-0 ml-1">
                    {copiedBarcode ? <FiCheck size={12} /> : <FiCopy size={12} />}
                    {copiedBarcode
                      ? t("product_inspector.copied", "Copied")
                      : t("product_inspector.copy", "Copy")}
                  </span>
                </button>
              )}

              <Button
                small
                variant="secondary"
                onClick={() => {
                  onClose();
                  onPrintLabel?.(product);
                }}
              >
                <FiPrinter size={13} />{" "}
                {t("product_inspector.print_label", "Print Label")}
              </Button>
            </div>
          </div>

          {/* Right: Price, Margin, Category, Size, Expiry, Stock */}
          <div className="md:col-span-7 flex flex-col justify-between gap-4">
            <div className="space-y-3.5">
              {/* Price & Margin Card */}
              <div className="p-4 rounded-2xl bg-blue-50/70 dark:bg-blue-500/10 border border-blue-200/80 dark:border-blue-500/20">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-blue-700 dark:text-blue-300">
                    {t("product_inspector.price_header", "Price (USD / KHR)")}
                  </span>
                  {isAdmin && !editingPrice && (
                    <button
                      type="button"
                      onClick={() => {
                        setPriceDraft(String(product.price ?? 0));
                        setEditingPrice(true);
                      }}
                      className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <FiEdit2 size={12} />{" "}
                      {t("product_inspector.quick_edit_price", "Quick Edit Price")}
                    </button>
                  )}
                </div>

                {editingPrice ? (
                  <div className="flex items-center gap-2 mt-2">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      autoFocus
                      value={priceDraft}
                      onChange={(e) => setPriceDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") commitPrice();
                        if (e.key === "Escape") setEditingPrice(false);
                      }}
                      className="w-32 px-3 py-1.5 rounded-lg border border-blue-400 bg-white dark:bg-slate-900 text-lg font-extrabold text-slate-900 dark:text-white outline-none"
                    />
                    <Button small onClick={commitPrice} disabled={isBusy}>
                      {t("product_inspector.save", "Save")}
                    </Button>
                    <Button small variant="ghost" onClick={() => setEditingPrice(false)}>
                      {t("product_inspector.cancel", "Cancel")}
                    </Button>
                  </div>
                ) : (
                  <div className="mt-1 space-y-1">
                    {clearance.isDiscounted && (
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded-md bg-rose-600 text-white text-[11px] font-extrabold">
                            -{clearance.discountPct}%
                          </span>
                          <span className="text-sm font-bold text-slate-400 line-through tabular-nums">
                            {fmt(clearance.originalPrice)}
                          </span>
                          <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                            {lang.startsWith("km")
                              ? `ចំណេញ ${fmt(clearance.savedUsd)}`
                              : `Save ${fmt(clearance.savedUsd)}`}
                          </span>
                        </div>
                        {isAdmin && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              onQuickPriceChange?.(
                                product.id,
                                clearance.originalPrice,
                                product.name,
                              )
                            }
                            className="text-[11px] font-bold text-amber-700 dark:text-amber-300 hover:underline cursor-pointer"
                          >
                            {lang.startsWith("km")
                              ? `ស្តារតម្លៃដើម (${fmt(clearance.originalPrice)})`
                              : `Restore ${fmt(clearance.originalPrice)}`}
                          </button>
                        )}
                      </div>
                    )}
                    <div className="flex items-baseline gap-3 flex-wrap">
                      <span
                        className={`text-3xl font-extrabold tabular-nums ${
                          clearance.isDiscounted
                            ? "text-rose-600 dark:text-rose-400"
                            : "text-blue-600 dark:text-blue-400"
                        }`}
                      >
                        {fmt(product.price)}
                      </span>
                      <span className="text-base font-bold text-slate-600 dark:text-slate-300 tabular-nums">
                        {fmtKHR(product.price)}
                      </span>
                    </div>
                  </div>
                )}

                {isAdmin && profitInfo.hasCost && (
                  <div className="mt-2 pt-2 border-t border-blue-200/70 dark:border-blue-500/20 flex flex-wrap items-center gap-3 text-xs">
                    <span className="text-slate-600 dark:text-slate-300">
                      {t("product_inspector.cost", "Cost")}:{" "}
                      <strong>{fmt(profitInfo.cost)}</strong>
                    </span>
                    <span
                      className={`font-bold ${
                        profitInfo.isLoss
                          ? "text-rose-600 dark:text-rose-400"
                          : "text-emerald-600 dark:text-emerald-400"
                      }`}
                    >
                      {t("product_inspector.net_profit", "Net Profit")}:{" "}
                      {profitInfo.isLoss ? "" : "+"}
                      {fmt(profitInfo.profit)} ({profitInfo.marginPct}%)
                    </span>
                  </div>
                )}
              </div>

              {/* Category, Size & Expiry */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                    {t("product_inspector.category", "Category")}
                  </div>
                  <span
                    className={`inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-semibold ring-1 ring-inset ${getCategoryBadgeClass(product.category)}`}
                  >
                    {lang.startsWith("km")
                      ? catMeta.km
                      : `${catMeta.en}${catMeta.km !== catMeta.en ? ` • ${catMeta.km}` : ""}`}
                  </span>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                    {t("product_inspector.size_weight", "Size / Weight")}
                  </div>
                  {sizes.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {sizes.map((s) => (
                        <span
                          key={s}
                          className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
                        >
                          {s}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <span className="text-xs text-slate-400">
                      {t("product_inspector.not_specified", "Not specified")}
                    </span>
                  )}
                </div>
              </div>

              {(expiryInfo.hasExpiry || product.supplier_name || variants.length > 0) && (
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-3 text-xs">
                  {expiryInfo.hasExpiry && (
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-bold ${
                        expiryInfo.status === "expired"
                          ? "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
                          : expiryInfo.status === "soon"
                            ? "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                            : "bg-slate-200/70 text-slate-700 dark:bg-slate-700 dark:text-slate-200"
                      }`}
                    >
                      <FiCalendar size={12} />
                      {expiryInfo.status === "expired"
                        ? `Expired (${expiryInfo.formatted})`
                        : expiryInfo.status === "soon"
                          ? `Expires in ${expiryInfo.daysLeft}d (${expiryInfo.formatted})`
                          : `Exp: ${expiryInfo.formatted}`}
                    </span>
                  )}
                  {product.supplier_name && (
                    <span className="text-slate-600 dark:text-slate-300 font-medium">
                      {t("product_inspector.supplier", "Supplier")}:{" "}
                      <strong>{product.supplier_name}</strong>
                    </span>
                  )}
                  {variants.length > 0 && (
                    <span className="text-indigo-600 dark:text-indigo-300 font-semibold">
                      {t("product_inspector.variants", "Variants")}:{" "}
                      {variants.join(", ")}
                    </span>
                  )}
                </div>
              )}

              {/* Quick Stock Adjust */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    {t(
                      "product_inspector.stock_visibility",
                      "Inventory Stock & Visibility",
                    )}
                  </span>
                  <button
                    type="button"
                    disabled={!isAdmin || isBusy}
                    onClick={() =>
                      onToggleStock?.(product.id, product.in_stock, product.name)
                    }
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition ${
                      !isAdmin ? "opacity-70 cursor-not-allowed" : "cursor-pointer"
                    } ${
                      product.in_stock
                        ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                        : "bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300"
                    }`}
                  >
                    {product.in_stock ? <FiEye size={12} /> : <FiEyeOff size={12} />}
                    {product.in_stock
                      ? t("products_table.visible", "Visible")
                      : t("products_table.hidden", "Hidden")}
                  </button>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    disabled={!isAdmin || isBusy || Number(product.stock || 0) <= 0}
                    onClick={() => commitStock(Math.max(0, Number(product.stock || 0) - 1))}
                    className="w-9 h-9 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                  >
                    <FiMinus size={14} />
                  </button>

                  <input
                    type="number"
                    min="0"
                    disabled={!isAdmin || isBusy}
                    value={stockDraft}
                    onChange={(e) => setStockDraft(e.target.value)}
                    onBlur={() => commitStock(stockDraft)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") commitStock(stockDraft);
                    }}
                    className="w-20 h-9 text-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-extrabold text-slate-900 dark:text-white outline-none focus:border-blue-500"
                  />

                  <button
                    type="button"
                    disabled={!isAdmin || isBusy}
                    onClick={() => commitStock(Number(product.stock || 0) + 1)}
                    className="w-9 h-9 rounded-lg bg-blue-600 hover:bg-blue-700 text-white flex items-center justify-center disabled:opacity-40 cursor-pointer"
                  >
                    <FiPlus size={14} />
                  </button>

                  {isAdmin && (
                    <div className="flex items-center gap-1 ml-auto">
                      {[5, 10, 24].map((inc) => (
                        <button
                          key={inc}
                          type="button"
                          disabled={isBusy}
                          onClick={() => commitStock(Number(product.stock || 0) + inc)}
                          className="px-2.5 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 dark:bg-blue-500/15 dark:hover:bg-blue-500/25 text-blue-700 dark:text-blue-300 text-xs font-bold cursor-pointer"
                        >
                          +{inc}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {cleanDescription && (
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed bg-slate-50 dark:bg-slate-800/30 p-3 rounded-xl border border-slate-100 dark:border-slate-800">
                  {cleanDescription}
                </p>
              )}
            </div>

            {isAdmin && (
              <div className="flex items-center gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <Button
                  className="flex-1"
                  onClick={() => {
                    onClose();
                    onEdit?.(product);
                  }}
                >
                  <FiEdit2 size={15} />{" "}
                  {t("product_inspector.edit_product", "Edit Product")}
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    onClose();
                    onDuplicate?.(product);
                  }}
                  title="Duplicate as new product"
                >
                  <FiCopy size={15} />{" "}
                  {t("product_inspector.duplicate", "Duplicate")}
                </Button>
                <Button
                  variant="danger"
                  disabled={isBusy}
                  onClick={() => {
                    onClose();
                    onDelete?.(product.id, product.name, product.image);
                  }}
                >
                  <FiTrash2 size={15} />
                </Button>
              </div>
            )}
          </div>
        </div>
      </Modal>

      {zoomed && imgUrl && (
        <div
          onClick={() => setZoomed(false)}
          className="fixed inset-0 z-[10050] bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setZoomed(false)}
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
          >
            <FiX size={20} />
          </button>
          <img
            src={imgUrl}
            alt={product.name}
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[85vh] object-contain rounded-2xl bg-white p-2 shadow-2xl"
          />
        </div>
      )}
    </>
  );
}
