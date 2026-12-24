import { useState, useMemo, useRef, useEffect } from "react";
import { useTranslation } from "react-i18next";
import {
  FiCamera,
  FiUploadCloud,
  FiCheckCircle,
  FiChevronLeft,
  FiChevronRight,
  FiImage,
  FiSearch,
  FiSkipForward,
  FiLoader,
  FiX,
} from "react-icons/fi";
import Modal from "../../../shared/components/ui/Modal";
import Button from "../../../shared/components/ui/Button";
import { adminApi } from "../services/adminApi";
import { normalizeImageUrl } from "../utils/product";
import { getCategoryLabel } from "../data/categories";
import { fmt, fmtKHR } from "../../../shared/utils/currency";
import { validateImageFile } from "../../../shared/utils/security";

/**
 * Sequential Batch Photo Upload Assistant for Sophea Mart Products.
 * Lets staff snap photos one-by-one from an iPhone/Android camera or gallery,
 * auto-compressing to WebP and advancing automatically to the next product missing a photo.
 */
export default function MartQuickPhotoModal({
  open,
  onClose,
  products = [],
  actorEmail = "",
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const lang = i18n.language || "en";
  const isKm = lang.toLowerCase().startsWith("km");

  const [onlyMissing, setOnlyMissing] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [search, setSearch] = useState("");
  const [cursorIdx, setCursorIdx] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [sessionUploadedCount, setSessionUploadedCount] = useState(0);
  const [uploadedIds, setUploadedIds] = useState(() => new Set());
  const [localPreviews, setLocalPreviews] = useState(() => new Map());

  const cameraInputRef = useRef(null);
  const galleryInputRef = useRef(null);

  useEffect(() => {
    if (open) {
      setCursorIdx(0);
      setSessionUploadedCount(0);
      setUploadedIds(new Set());
      setLocalPreviews(new Map());
    }
  }, [open]);

  const missingTotal = useMemo(
    () => products.filter((p) => !normalizeImageUrl(p) && !uploadedIds.has(p.id)).length,
    [products, uploadedIds],
  );

  const categories = useMemo(() => {
    const counts = new Map();
    for (const p of products) {
      if (onlyMissing && (normalizeImageUrl(p) || uploadedIds.has(p.id))) continue;
      const cat = String(p.category || "").trim() || "__uncategorized__";
      counts.set(cat, (counts.get(cat) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([value, count]) => ({ value, count }))
      .sort((a, b) => b.count - a.count);
  }, [products, onlyMissing, uploadedIds]);

  const queue = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (onlyMissing && (normalizeImageUrl(p) || uploadedIds.has(p.id))) return false;
      if (selectedCategory !== "All") {
        const cat = String(p.category || "").trim() || "__uncategorized__";
        if (cat !== selectedCategory) return false;
      }
      if (!q) return true;
      return (
        String(p.name || "").toLowerCase().includes(q) ||
        String(p.barcode || "").toLowerCase().includes(q)
      );
    });
  }, [products, onlyMissing, selectedCategory, search, uploadedIds]);

  const safeIdx = queue.length > 0 ? Math.min(cursorIdx, queue.length - 1) : 0;
  const current = queue[safeIdx] || null;
  const currentImg = current
    ? localPreviews.get(current.id) || normalizeImageUrl(current)
    : "";

  const handleFileSelected = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !current || uploading) return;

    const check = validateImageFile(file);
    if (!check.valid) {
      triggerToast?.(check.error, "error");
      return;
    }

    setUploading(true);
    try {
      const { url, error: uploadErr } = await adminApi.uploadProductImage(file);
      if (uploadErr || !url) throw uploadErr || new Error("Upload failed");

      const { error: updErr } = await adminApi.updateProduct(
        current.id,
        { image: url },
        actorEmail,
      );
      if (updErr) throw updErr;

      setLocalPreviews((prev) => {
        const next = new Map(prev);
        next.set(current.id, url);
        return next;
      });
      setUploadedIds((prev) => {
        const next = new Set(prev);
        next.add(current.id);
        return next;
      });
      setSessionUploadedCount((c) => c + 1);

      if (!onlyMissing && safeIdx + 1 < queue.length) {
        setCursorIdx(safeIdx + 1);
      }

      triggerToast?.(
        isKm
          ? `បានរក្សាទុករូបភាពសម្រាប់ "${current.name}"!`
          : `Saved photo for "${current.name}"!`,
        "success",
      );
    } catch (err) {
      triggerToast?.(
        isKm ? `បរាជ័យក្នុងការផ្ទុករូបភាព៖ ${err.message}` : `Upload failed: ${err.message}`,
        "error",
      );
    } finally {
      setUploading(false);
    }
  };

  const footer = (
    <div className="flex items-center justify-between gap-2">
      <div className="flex items-center gap-1.5">
        <Button
          small
          variant="secondary"
          disabled={uploading || queue.length <= 1 || safeIdx <= 0}
          onClick={() => setCursorIdx((i) => Math.max(0, i - 1))}
        >
          <FiChevronLeft size={14} /> {isKm ? "មុន" : "Prev"}
        </Button>
        <Button
          small
          variant="secondary"
          disabled={uploading || queue.length <= 1 || safeIdx >= queue.length - 1}
          onClick={() => setCursorIdx((i) => Math.min(queue.length - 1, i + 1))}
        >
          <FiSkipForward size={13} /> {isKm ? "រំលង" : "Skip"} <FiChevronRight size={14} />
        </Button>
      </div>
      <Button small onClick={onClose} disabled={uploading}>
        {isKm ? "រួចរាល់" : "Done"}
        {sessionUploadedCount > 0 ? ` (${sessionUploadedCount})` : ""}
      </Button>
    </div>
  );

  return (
    <Modal
      open={open}
      onClose={() => !uploading && onClose()}
      title={isKm ? "ជំនួយការថតរូបផលិតផលរហ័ស" : "Quick Product Photo Assistant"}
      subtitle={
        isKm
          ? `នៅខ្វះរូបភាព ${missingTotal} មុខ • បានថតក្នុងវគ្គនេះ ${sessionUploadedCount} មុខ`
          : `${missingTotal} missing photos • ${sessionUploadedCount} uploaded this session`
      }
      size="md"
      footer={footer}
    >
      <div className="space-y-4">
        {/* Mode + Category + Search */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
              <button
                type="button"
                onClick={() => {
                  setOnlyMissing(true);
                  setCursorIdx(0);
                }}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                  onlyMissing
                    ? "bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs"
                    : "text-slate-600 dark:text-slate-300"
                }`}
              >
                {isKm ? `ខ្វះរូប (${missingTotal})` : `Missing (${missingTotal})`}
              </button>
              <button
                type="button"
                onClick={() => {
                  setOnlyMissing(false);
                  setCursorIdx(0);
                }}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                  !onlyMissing
                    ? "bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs"
                    : "text-slate-600 dark:text-slate-300"
                }`}
              >
                {isKm ? `ទាំងអស់ (${products.length})` : `All (${products.length})`}
              </button>
            </div>

            <select
              value={selectedCategory}
              onChange={(e) => {
                setSelectedCategory(e.target.value);
                setCursorIdx(0);
              }}
              className="flex-1 min-w-[140px] h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold text-slate-700 dark:text-slate-200 outline-none"
            >
              <option value="All">
                {isKm ? "ប្រភេទទាំងអស់" : "All Categories"}
              </option>
              {categories.map((c) => (
                <option key={c.value} value={c.value}>
                  {getCategoryLabel(c.value, lang)} ({c.count})
                </option>
              ))}
            </select>
          </div>

          <div className="relative">
            <FiSearch
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setCursorIdx(0);
              }}
              placeholder={isKm ? "ស្វែងរកឈ្មោះ ឬបាកូដ..." : "Filter by name or barcode..."}
              className="w-full pl-9 pr-8 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white outline-none focus:border-blue-500"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 cursor-pointer"
              >
                <FiX size={14} />
              </button>
            )}
          </div>
        </div>

        {/* Hidden file inputs */}
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleFileSelected}
          className="hidden"
        />
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          onChange={handleFileSelected}
          className="hidden"
        />

        {!current ? (
          <div className="rounded-2xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 p-8 text-center space-y-2">
            <FiCheckCircle size={36} className="mx-auto text-emerald-600 dark:text-emerald-400" />
            <div className="text-base font-extrabold text-emerald-900 dark:text-emerald-200">
              {isKm ? "ផលិតផលទាំងអស់មានរូបភាពរួចរាល់!" : "All matching products have photos!"}
            </div>
            <p className="text-xs text-emerald-700 dark:text-emerald-300">
              {isKm
                ? `បានផ្ទុករូបភាពថ្មី ${sessionUploadedCount} មុខក្នុងវគ្គនេះ`
                : `${sessionUploadedCount} photo(s) uploaded this session`}
            </p>
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-4">
            {/* Progress */}
            <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400">
              <span>
                {isKm ? "ទំនិញទី" : "Item"} {safeIdx + 1} / {queue.length}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300">
                {getCategoryLabel(current.category, lang)}
              </span>
            </div>

            {/* Product Card */}
            <div className="flex flex-col items-center text-center gap-3">
              <div className="w-40 h-40 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center overflow-hidden relative">
                {uploading ? (
                  <div className="flex flex-col items-center gap-2 text-blue-600 dark:text-blue-400">
                    <FiLoader className="animate-spin" size={28} />
                    <span className="text-xs font-bold">
                      {isKm ? "កំពុងបង្រួម WebP..." : "Uploading WebP..."}
                    </span>
                  </div>
                ) : currentImg ? (
                  <img
                    src={currentImg}
                    alt={current.name}
                    className="w-full h-full object-contain p-2"
                  />
                ) : (
                  <FiImage size={42} className="text-slate-300 dark:text-slate-700" />
                )}
              </div>

              <div>
                <h3 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                  {current.name}
                </h3>
                <div className="flex flex-wrap items-center justify-center gap-2 mt-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  <span className="text-blue-600 dark:text-blue-400 font-extrabold">
                    {fmt(current.price)} ({fmtKHR(current.price)})
                  </span>
                  {current.barcode && (
                    <span className="font-mono px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800">
                      #{current.barcode}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Big Touch-Friendly Capture Buttons */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
              <Button
                full
                loading={uploading}
                onClick={() => cameraInputRef.current?.click()}
              >
                <FiCamera size={16} />{" "}
                {isKm ? "ថតរូបដោយកាមេរ៉ា" : "Snap with Camera"}
              </Button>
              <Button
                full
                variant="secondary"
                disabled={uploading}
                onClick={() => galleryInputRef.current?.click()}
              >
                <FiUploadCloud size={16} />{" "}
                {isKm ? "ជ្រើសពីរូបភាព" : "Choose from Gallery"}
              </Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
