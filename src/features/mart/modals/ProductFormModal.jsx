import { useState, useEffect, useRef, useMemo, lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import {
  FiUploadCloud,
  FiMaximize,
  FiAlertTriangle,
  FiX,
  FiImage,
  FiInfo,
} from "react-icons/fi";
import { adminApi } from "../services/adminApi";
import Modal from "../../../shared/components/ui/Modal";
import Button from "../../../shared/components/ui/Button";
import { PRODUCT_CATEGORIES } from "../data/categories";
import {
  normalizeImageUrl,
  normalizeTagText,
  getProfitMetrics,
  extractClearanceDiscount,
  stripClearanceMeta,
  reconcileClearanceDescription,
} from "../utils/product";
import { fmt, fmtKHR } from "../../../shared/utils/currency";
import { validateImageFile } from "../../../shared/utils/security";

const BarcodeScanner = lazy(() => import("../../../shared/components/scanner/BarcodeScanner"));

const QUICK_SIZES = ["250ml", "330ml", "500ml", "1L", "1.5L", "250g", "500g", "1kg", "5kg", "Pack"];

const notifyUser = (message, type = "error") => {
  window.dispatchEvent(
    new CustomEvent("global-toast", { detail: { message, type } }),
  );
};

export default function ProductFormModal({
  open,
  onClose,
  product,
  existingProducts = [],
  onSave,
  isSaving = false,
}) {
  const { t, i18n } = useTranslation();
  const isEditMode = Boolean(product?.id);

  const [name, setName] = useState("");
  const [category, setCategory] = useState(PRODUCT_CATEGORIES[0].dbValue);
  const [price, setPrice] = useState("");
  const [costPrice, setCostPrice] = useState("");
  const [stock, setStock] = useState("");
  const [inStockVisible, setInStockVisible] = useState(true);
  const [barcode, setBarcode] = useState("");
  const [sizes, setSizes] = useState("");
  const [variants, setVariants] = useState("");
  const [expiryDate, setExpiryDate] = useState("");
  const [supplierName, setSupplierName] = useState("");
  const [caseBarcode, setCaseBarcode] = useState("");
  const [casePackQty, setCasePackQty] = useState("");
  const [casePrice, setCasePrice] = useState("");
  const [description, setDescription] = useState("");
  const [imageFile, setImageFile] = useState(null);
  const [imageUrlInput, setImageUrlInput] = useState("");
  const [previewUrl, setPreviewUrl] = useState("");
  const [isUploading, setIsUploading] = useState(false);
  const [scanTarget, setScanTarget] = useState(null);
  const [dragActive, setDragActive] = useState(false);
  const [schemaCaps, setSchemaCaps] = useState({
    cost_price: true,
    expiry_date: true,
    supplier_name: true,
    case_barcode: true,
  });

  const objectUrlRef = useRef(null);
  const submittingRef = useRef(false);
  const isBusy = isUploading || isSaving;

  useEffect(() => {
    return () => {
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    };
  }, []);

  useEffect(() => {
    if (!open) return;

    adminApi.getSchemaCapabilities().then((caps) => {
      if (caps) setSchemaCaps(caps);
    });

    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }

    if (product && Object.keys(product).length > 0) {
      setName(product.name || "");
      setCategory(product.category || PRODUCT_CATEGORIES[0].dbValue);
      setPrice(product.price !== undefined && product.price !== null ? String(product.price) : "");
      setCostPrice(
        product.cost_price !== undefined && product.cost_price !== null
          ? String(product.cost_price)
          : "",
      );
      setStock(product.stock !== undefined && product.stock !== null ? String(product.stock) : "");
      setInStockVisible(product.in_stock !== false);
      setBarcode(product.barcode || "");
      setSizes(normalizeTagText(product.sizes));
      setVariants(normalizeTagText(product.variants));
      setExpiryDate(product.expiry_date ? String(product.expiry_date).slice(0, 10) : "");
      setSupplierName(product.supplier_name || "");
      setCaseBarcode(product.case_barcode || "");
      setCasePackQty(
        product.case_pack_qty && Number(product.case_pack_qty) > 1
          ? String(product.case_pack_qty)
          : "",
      );
      setCasePrice(
        product.case_price !== undefined && product.case_price !== null
          ? String(product.case_price)
          : "",
      );
      setDescription(stripClearanceMeta(product.description || ""));
      const normImg = normalizeImageUrl(product);
      setPreviewUrl(normImg);
      setImageUrlInput(product.image || "");
      setImageFile(null);
    } else {
      setName("");
      setCategory(PRODUCT_CATEGORIES[0].dbValue);
      setPrice("");
      setCostPrice("");
      setStock("10");
      setInStockVisible(true);
      setBarcode("");
      setSizes("");
      setVariants("");
      setExpiryDate("");
      setSupplierName("");
      setCaseBarcode("");
      setCasePackQty("");
      setCasePrice("");
      setDescription("");
      setPreviewUrl("");
      setImageUrlInput("");
      setImageFile(null);
    }
  }, [product, open]);

  const categoryOptions = useMemo(() => {
    const known = new Set(PRODUCT_CATEGORIES.map((c) => c.dbValue));
    if (category && !known.has(category)) {
      return [
        { dbValue: category, en: `${category} (Current)`, km: category },
        ...PRODUCT_CATEGORIES,
      ];
    }
    return PRODUCT_CATEGORIES;
  }, [category]);

  const duplicateBarcodeProduct = useMemo(() => {
    const clean = barcode.trim().toLowerCase();
    if (!clean) return null;
    return existingProducts.find(
      (p) =>
        p.id !== product?.id &&
        String(p.barcode || "").trim().toLowerCase() === clean,
    );
  }, [barcode, existingProducts, product?.id]);

  const applySelectedFile = (file) => {
    if (!file) return;
    const check = validateImageFile(file);
    if (!check.valid) {
      notifyUser(check.error, "error");
      return;
    }
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    const newPreview = URL.createObjectURL(file);
    objectUrlRef.current = newPreview;
    setImageFile(file);
    setPreviewUrl(newPreview);
  };

  const handleFileChange = (e) => {
    applySelectedFile(e.target.files?.[0]);
    e.target.value = "";
  };

  const handleAppendSize = (tag) => {
    const current = sizes
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (current.includes(tag)) {
      setSizes(current.filter((s) => s !== tag).join(", "));
    } else {
      setSizes([...current, tag].join(", "));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submittingRef.current || isBusy) return;

    const trimmedName = name.trim();
    if (!trimmedName) {
      notifyUser("Product name is required.", "error");
      return;
    }

    const oldImageUrl = product?.image || "";
    const hasManualUrl = imageUrlInput.trim().length > 0;
    if (!isEditMode && !imageFile && !hasManualUrl) {
      notifyUser(
        t(
          "product_form.alert_image_required",
          "Please choose a product image or provide an image URL!",
        ),
        "error",
      );
      return;
    }

    submittingRef.current = true;
    setIsUploading(true);

    try {
      let finalImageUrl = hasManualUrl ? imageUrlInput.trim() : oldImageUrl;

      if (imageFile) {
        const { url, error } = await adminApi.uploadProductImage(imageFile);
        if (error) throw error;
        finalImageUrl = url;
      }

      const parsedPrice = Math.max(
        0,
        Math.round((parseFloat(price) || 0) * 100) / 100,
      );
      const parsedCost =
        costPrice.trim() !== ""
          ? Math.max(0, Math.round((parseFloat(costPrice) || 0) * 100) / 100)
          : null;
      const parsedStock = Math.max(0, parseInt(stock, 10) || 0);
      const computedInStock =
        parsedStock === 0 ? false : Boolean(inStockVisible);

      const parsedPackQty = Math.max(1, parseInt(casePackQty, 10) || 1);
      const parsedCasePrice =
        casePrice.trim() !== ""
          ? Math.max(0, Math.round((parseFloat(casePrice) || 0) * 100) / 100)
          : null;

      const payload = {
        name: trimmedName,
        category,
        price: parsedPrice,
        stock: parsedStock,
        in_stock: computedInStock,
        barcode: barcode.trim(),
        sizes: normalizeTagText(sizes),
        variants: normalizeTagText(variants),
        description: reconcileClearanceDescription(
          description,
          isEditMode ? product : null,
          parsedPrice,
        ),
        image: finalImageUrl,
        cost_price: parsedCost,
        expiry_date: expiryDate || null,
        supplier_name: supplierName.trim() || null,
        case_barcode: caseBarcode.trim() || null,
        case_pack_qty: parsedPackQty,
        case_price: parsedCasePrice,
      };

      await onSave(
        payload,
        isEditMode && oldImageUrl && finalImageUrl !== oldImageUrl
          ? oldImageUrl
          : "",
      );
    } catch (error) {
      console.error("Save Error:", error.message);
      notifyUser(
        `${t("product_form.alert_save_failed", "Failed to save product: ")} ${error.message}`,
        "error",
      );
    } finally {
      submittingRef.current = false;
      setIsUploading(false);
    }
  };

  const parsedPricePreview = Math.max(0, parseFloat(price) || 0);
  const profitPreview = getProfitMetrics(parsedPricePreview, costPrice);
  const activeClearance = useMemo(
    () => (isEditMode ? extractClearanceDiscount(product) : { isDiscounted: false }),
    [isEditMode, product],
  );
  const hasExtendedColumns =
    schemaCaps.cost_price || schemaCaps.expiry_date || schemaCaps.supplier_name;

  return (
    <>
      <Modal
        open={open}
        onClose={() => {
          if (!isBusy) onClose();
        }}
        title={
          isEditMode
            ? t("product_form.title_edit", "Edit Product")
            : product?.name
              ? t("product_form.title_duplicate", "Duplicate Product")
              : t("product_form.title_add", "Add New Product")
        }
        size="lg"
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button variant="secondary" onClick={onClose} disabled={isBusy}>
              {t("product_form.btn_cancel", "Cancel")}
            </Button>
            <Button type="submit" form="mart-product-form" loading={isBusy}>
              {isBusy
                ? t("product_form.btn_saving", "Saving...")
                : isEditMode
                  ? t("product_form.btn_update", "Update Product")
                  : t("product_form.btn_save", "Save Product")}
            </Button>
          </div>
        }
      >
        <form id="mart-product-form" onSubmit={handleSubmit} className="space-y-4">
          {/* Image Drag & Drop + Preview */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
              {t("product_form.lbl_product_image", "Product Photo")}
            </label>
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                applySelectedFile(e.dataTransfer?.files?.[0]);
              }}
              className={`rounded-2xl border-2 border-dashed p-4 flex flex-col sm:flex-row items-center gap-4 transition ${
                dragActive
                  ? "border-blue-500 bg-blue-50/70 dark:bg-blue-500/10"
                  : "border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60"
              }`}
            >
              <div className="w-24 h-24 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center overflow-hidden shrink-0 relative">
                {previewUrl ? (
                  <>
                    <img
                      src={previewUrl}
                      alt="Preview"
                      className="w-full h-full object-contain p-1"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setImageFile(null);
                        setPreviewUrl("");
                        setImageUrlInput("");
                      }}
                      title="Remove photo"
                      className="absolute top-1 right-1 w-5 h-5 rounded-full bg-slate-900/75 text-white flex items-center justify-center cursor-pointer"
                    >
                      <FiX size={11} />
                    </button>
                  </>
                ) : (
                  <FiImage size={28} className="text-slate-300 dark:text-slate-700" />
                )}
              </div>

              <div className="flex-1 w-full space-y-2 text-center sm:text-left">
                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                  <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer transition">
                    <FiUploadCloud size={15} />
                    {previewUrl
                      ? t("product_form.btn_change_photo", "Change Photo")
                      : t("product_form.btn_choose_photo", "Upload Photo")}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif"
                      disabled={isBusy}
                      onChange={handleFileChange}
                      className="hidden"
                    />
                  </label>
                  <span className="text-[11px] text-slate-400">
                    Auto-compressed to WebP • Drag & drop supported
                  </span>
                </div>
                <input
                  type="text"
                  value={imageUrlInput}
                  onChange={(e) => {
                    setImageUrlInput(e.target.value);
                    if (!imageFile) setPreviewUrl(normalizeImageUrl(e.target.value));
                  }}
                  placeholder="Or paste image path/URL (e.g. /drinks/D001.webp)"
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-200 outline-none focus:border-blue-500"
                />
              </div>
            </div>
          </div>

          {/* Product Name */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
              {t("product_form.lbl_product_name", "Product Name")} *
            </label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Angkor Beer 330ml"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10"
            />
          </div>

          {/* Category + Selling Price + Cost Price */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                {t("product_form.lbl_category", "Category")}
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white outline-none focus:border-blue-500"
              >
                {categoryOptions.map((cat) => (
                  <option key={cat.dbValue} value={cat.dbValue}>
                    {i18n.language?.startsWith("km")
                      ? `${cat.km} (${cat.en})`
                      : `${cat.en} — ${cat.km}`}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {t("product_form.lbl_price", "Sell Price ($)")} *
                </label>
                <span className="text-[11px] font-bold text-blue-600 dark:text-blue-400">
                  {fmtKHR(parsedPricePreview)}
                </span>
              </div>
              <input
                required
                type="number"
                step="0.01"
                min="0"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="0.00"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-semibold text-slate-900 dark:text-white outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {t("product_form.lbl_cost_price", "Cost Price ($)")}
                </label>
                {profitPreview.hasCost && (
                  <span
                    className={`text-[11px] font-bold ${
                      profitPreview.isLoss
                        ? "text-rose-600 dark:text-rose-400"
                        : "text-emerald-600 dark:text-emerald-400"
                    }`}
                  >
                    {profitPreview.isLoss ? "" : "+"}
                    {fmt(profitPreview.profit)} ({profitPreview.marginPct}%)
                  </span>
                )}
              </div>
              <input
                type="number"
                step="0.01"
                min="0"
                value={costPrice}
                onChange={(e) => setCostPrice(e.target.value)}
                placeholder={t("product_form.optional", "Optional")}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white outline-none focus:border-blue-500"
              />
            </div>
          </div>

          {activeClearance.isDiscounted && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 text-xs">
              <span className="font-semibold text-amber-800 dark:text-amber-300">
                {i18n.language?.startsWith("km")
                  ? `កំពុងបញ្ចុះតម្លៃ -${activeClearance.discountPct}% (តម្លៃដើម ${fmt(activeClearance.originalPrice)} → ${fmt(parsedPricePreview)})`
                  : `Clearance Active -${activeClearance.discountPct}% (Original ${fmt(activeClearance.originalPrice)} → ${fmt(parsedPricePreview)})`}
              </span>
              {parsedPricePreview < activeClearance.originalPrice - 0.005 && (
                <button
                  type="button"
                  onClick={() => setPrice(String(activeClearance.originalPrice))}
                  className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-500/40 text-amber-800 dark:text-amber-300 font-bold hover:bg-amber-100 dark:hover:bg-amber-500/20 cursor-pointer"
                >
                  {i18n.language?.startsWith("km")
                    ? `ស្តារតម្លៃដើម (${fmt(activeClearance.originalPrice)})`
                    : `Restore ${fmt(activeClearance.originalPrice)}`}
                </button>
              )}
            </div>
          )}

          {profitPreview.hasCost && profitPreview.isLoss && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 text-xs font-semibold text-rose-700 dark:text-rose-300">
              <FiAlertTriangle size={14} />
              Selling price ({fmt(parsedPricePreview)}) is lower than cost price ({fmt(profitPreview.cost)})!
            </div>
          )}

          {/* Stock + Barcode + Expiry + Supplier */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {t("product_form.lbl_stock", "Stock Quantity")} *
                </label>
                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={inStockVisible}
                    onChange={(e) => setInStockVisible(e.target.checked)}
                    className="rounded accent-blue-600"
                  />
                  {t("product_form.lbl_visible", "Visible")}
                </label>
              </div>
              <input
                required
                type="number"
                min="0"
                value={stock}
                onChange={(e) => setStock(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-semibold text-slate-900 dark:text-white outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                {t("product_form.lbl_barcode", "Barcode (Optional)")}
              </label>
              <div className="flex gap-2">
                <input
                  value={barcode}
                  onChange={(e) => setBarcode(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.preventDefault();
                  }}
                  placeholder={t("product_form.placeholder_barcode", "Scan or type...")}
                  className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono text-slate-900 dark:text-white outline-none focus:border-blue-500"
                />
                <button
                  type="button"
                  onClick={() => setScanTarget("unit")}
                  title="Scan barcode with camera"
                  className="px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center cursor-pointer"
                >
                  <FiMaximize size={16} />
                </button>
              </div>
              {duplicateBarcodeProduct && (
                <p className="mt-1 text-[11px] font-medium text-amber-600 dark:text-amber-400 flex items-center gap-1">
                  <FiAlertTriangle size={12} />
                  Already used by "{duplicateBarcodeProduct.name}"
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="min-w-0 overflow-hidden">
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                {t("product_form.lbl_expiry", "Expiry Date (Optional)")}
              </label>
              <input
                type="date"
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
                className="w-full max-w-full min-w-0 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                {t("product_form.lbl_supplier", "Supplier / Vendor (Optional)")}
              </label>
              <input
                value={supplierName}
                onChange={(e) => setSupplierName(e.target.value)}
                placeholder={t("product_form.placeholder_supplier", "e.g. Phnom Penh Distributor")}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white outline-none focus:border-blue-500"
              />
            </div>
          </div>

          {/* Wholesale / Case Barcode Pricing */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-xs font-bold text-slate-700 dark:text-slate-200">
              <span>{t("product_form.case_section", "Wholesale / Case Carton (Optional)")}</span>
              {Number(casePackQty) > 1 && Number(casePrice) > 0 && (
                <span className="text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                  {fmt(Number(casePrice) / Number(casePackQty))} / pc
                </span>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="flex gap-1.5">
                <input
                  value={caseBarcode}
                  onChange={(e) => setCaseBarcode(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.preventDefault();
                  }}
                  placeholder={t("product_form.case_barcode_ph", "Carton barcode...")}
                  className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono text-slate-900 dark:text-white outline-none focus:border-blue-500"
                />
                <button
                  type="button"
                  onClick={() => setScanTarget("case")}
                  title="Scan carton barcode"
                  className="px-2.5 rounded-xl bg-slate-200/80 hover:bg-slate-300/70 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center cursor-pointer"
                >
                  <FiMaximize size={14} />
                </button>
              </div>
              <input
                type="number"
                min="1"
                value={casePackQty}
                onChange={(e) => setCasePackQty(e.target.value)}
                placeholder={t("product_form.case_pack_ph", "Units/Case (e.g. 24)")}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-white outline-none focus:border-blue-500"
              />
              <input
                type="number"
                step="0.01"
                min="0"
                value={casePrice}
                onChange={(e) => setCasePrice(e.target.value)}
                placeholder={t("product_form.case_price_ph", "Case Price ($)")}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-white outline-none focus:border-blue-500"
              />
            </div>
          </div>

          {!hasExtendedColumns && (
            <div className="flex items-start gap-2 px-3 py-2 rounded-xl bg-blue-50/70 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-500/20 text-[11px] text-blue-700 dark:text-blue-300">
              <FiInfo size={14} className="shrink-0 mt-0.5" />
              <span>
                Run <code>supabase/security_v2.sql</code> in Supabase SQL Editor to persist Cost Price, Expiry Date, and Supplier Name columns. Core fields save normally right now.
              </span>
            </div>
          )}

          {/* Sizes + Variants */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                {t("product_form.lbl_size", "Size / Volume")}
              </label>
              <input
                value={sizes}
                onChange={(e) => setSizes(e.target.value)}
                placeholder="e.g. 330ml, 500ml"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white outline-none focus:border-blue-500"
              />
              <div className="flex flex-wrap gap-1 mt-2">
                {QUICK_SIZES.map((sz) => {
                  const active = sizes
                    .split(",")
                    .map((s) => s.trim())
                    .includes(sz);
                  return (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => handleAppendSize(sz)}
                      className={`px-2 py-0.5 rounded-md text-[11px] font-semibold transition cursor-pointer ${
                        active
                          ? "bg-blue-600 text-white"
                          : "bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300"
                      }`}
                    >
                      {sz}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                {t("product_form.lbl_variants", "Variants / Flavors (Optional)")}
              </label>
              <input
                value={variants}
                onChange={(e) => setVariants(e.target.value)}
                placeholder={t("product_form.placeholder_variants", "e.g. Original, Sugar-Free, Gold")}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
              {t("product_form.lbl_description", "Description / Notes (Optional)")}
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t("product_form.placeholder_description", "Shelf location, wholesale notes, or details...")}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white outline-none focus:border-blue-500 resize-y"
            />
          </div>

        </form>
      </Modal>

      {scanTarget && (
        <Suspense fallback={null}>
          <BarcodeScanner
            onClose={() => setScanTarget(null)}
            onScanSuccess={(code) => {
              if (scanTarget === "case") setCaseBarcode(code);
              else setBarcode(code);
              setScanTarget(null);
            }}
          />
        </Suspense>
      )}
    </>
  );
}
