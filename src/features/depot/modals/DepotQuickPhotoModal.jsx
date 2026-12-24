import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  FiCamera,
  FiCheck,
  FiCheckCircle,
  FiChevronLeft,
  FiChevronRight,
  FiImage,
  FiLoader,
  FiSkipForward,
  FiUpload,
} from "react-icons/fi";
import Modal from "../../../shared/components/ui/Modal";
import Button from "../../../shared/components/ui/Button";
import { DEPOT_CATEGORIES, getDepotCategoryLabel } from "../data/depotCategories";
import { depotApi } from "../services/depotApi";
import { formatDepotDisplayName, formatDepotUnitLabel } from "../utils/depot";
import { fmt } from "../../../shared/utils/currency";
import { normalizeImageUrl } from "../../mart/utils/product";
import { validateImageFile } from "../../../shared/utils/security";

/**
 * Lazy-loaded Sequential Batch Photo Upload Assistant for Sokleang Depot.
 * Lets the owner walk aisle-by-aisle snapping/uploading WebP-compressed photos
 * for newly imported materials back-to-back without reopening edit modals.
 */
export default function DepotQuickPhotoModal({
  open,
  onClose,
  materials = [],
  actorEmail = "",
  onUpdated,
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");

  const [catFilter, setCatFilter] = useState("all");
  const [onlyMissing, setOnlyMissing] = useState(true);
  const [cursor, setCursor] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [uploadedMap, setUploadedMap] = useState({});

  const cameraInputRef = useRef(null);
  const galleryInputRef = useRef(null);

  useEffect(() => {
    if (open) {
      setCursor(0);
      setUploadedMap({});
    }
  }, [open]);

  const queue = useMemo(() => {
    return (materials || []).filter((m) => {
      if (catFilter !== "all" && m.category !== catFilter) return false;
      if (onlyMissing) {
        const hasInitial = Boolean(normalizeImageUrl(m));
        const wasUploadedThisSession = Boolean(uploadedMap[m.id]);
        if (hasInitial && !wasUploadedThisSession) return false;
      }
      return true;
    });
  }, [materials, catFilter, onlyMissing, uploadedMap]);

  const safeIdx = queue.length > 0 ? Math.min(cursor, queue.length - 1) : 0;
  const current = queue[safeIdx] || null;
  const uploadedCount = Object.keys(uploadedMap).length;

  useEffect(() => {
    setCursor(0);
  }, [catFilter, onlyMissing]);

  const goNext = () => {
    if (queue.length <= 1) return;
    setCursor((prev) => (prev + 1) % queue.length);
  };

  const goPrev = () => {
    if (queue.length <= 1) return;
    setCursor((prev) => (prev - 1 + queue.length) % queue.length);
  };

  const handleFileChosen = async (e) => {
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
      const { url, error: uploadErr } = await depotApi.uploadMaterialImage(file);
      if (uploadErr || !url) {
        triggerToast?.(
          uploadErr?.message || (isKm ? "មិនអាចបង្ហោះរូបភាពបានទេ" : "Image upload failed"),
          "error",
        );
        return;
      }

      const { error: saveErr } = await depotApi.updateMaterial(
        current.id,
        { image: url },
        actorEmail,
      );
      if (saveErr) {
        triggerToast?.(saveErr.message || "Failed to save photo", "error");
        return;
      }

      setUploadedMap((prev) => ({ ...prev, [current.id]: url }));
      triggerToast?.(
        isKm
          ? `បានបញ្ចូលរូបភាពសម្រាប់ "${formatDepotDisplayName(current.name, true)}"!`
          : `Saved photo for "${formatDepotDisplayName(current.name, false)}"!`,
        "success",
      );

      // Smoothly advance to the next item that still needs a photo
      if (safeIdx + 1 < queue.length) {
        setTimeout(() => {
          setCursor((prev) => Math.min(prev + 1, queue.length - 1));
        }, 550);
      }
    } finally {
      setUploading(false);
    }
  };

  const handleDone = () => {
    if (uploading) return;
    if (uploadedCount > 0) {
      onUpdated?.();
    }
    onClose?.();
  };

  const currentImg = current
    ? uploadedMap[current.id] || normalizeImageUrl(current) || ""
    : "";
  const isCurrentUploaded = Boolean(current && uploadedMap[current.id]);
  const progressPct =
    queue.length > 0 ? Math.min(100, Math.round(((safeIdx + 1) / queue.length) * 100)) : 100;

  const footer = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-1.5">
        <Button
          small
          variant="secondary"
          disabled={uploading || queue.length <= 1}
          onClick={goPrev}
        >
          <FiChevronLeft size={14} /> {isKm ? "មុន" : "Prev"}
        </Button>
        <Button
          small
          variant="secondary"
          disabled={uploading || queue.length <= 1}
          onClick={goNext}
        >
          <FiSkipForward size={13} /> {isKm ? "រំលង" : "Skip"}
        </Button>
      </div>

      <div className="flex items-center gap-2">
        {uploadedCount > 0 && (
          <span className="text-[11px] font-extrabold text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1">
            <FiCheckCircle size={13} />{" "}
            {isKm ? `ដាក់បាន ${uploadedCount} រូប` : `${uploadedCount} saved`}
          </span>
        )}
        <Button
          small
          disabled={uploading}
          onClick={handleDone}
          className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
        >
          <FiCheck size={14} /> {isKm ? "រួចរាល់" : "Done"}
        </Button>
      </div>
    </div>
  );

  return (
    <Modal
      open={open}
      onClose={handleDone}
      size="md"
      title={isKm ? "ជំនួយការថតដាក់រូបសម្ភារៈរហ័ស" : "Quick Batch Photo Assistant"}
      subtitle={
        isKm
          ? "ថត ឬជ្រើសរូបភាពម្តងមួយៗដោយស្វ័យប្រវត្តិ (បង្រួម WebP ស្វ័យប្រវត្តិ សន្សំទំហំ Supabase Free)"
          : "Snap or pick product photos back-to-back (auto WebP compression for Supabase Free Tier)"
      }
      footer={footer}
    >
      <div className="space-y-3.5 text-xs sm:text-sm">
        {/* Category & Missing Filter Bar */}
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value)}
            disabled={uploading}
            className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-bold outline-none"
          >
            <option value="all">{isKm ? "ប្រភេទសម្ភារៈទាំងអស់" : "All Categories"}</option>
            {DEPOT_CATEGORIES.map((c) => (
              <option key={c.dbValue} value={c.dbValue}>
                {isKm ? c.km : c.en}
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={uploading}
            onClick={() => setOnlyMissing((v) => !v)}
            className={`px-3 py-2 rounded-xl text-xs font-bold border transition cursor-pointer shrink-0 ${
              onlyMissing
                ? "bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white"
                : "bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
            }`}
          >
            {onlyMissing
              ? isKm
                ? "តែទំនិញគ្មានរូប"
                : "Missing Only"
              : isKm
                ? "ទំនិញទាំងអស់"
                : "All Items"}
          </button>
        </div>

        {/* Hidden File Inputs */}
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleFileChosen}
          className="hidden"
        />
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*"
          onChange={handleFileChosen}
          className="hidden"
        />

        {!current ? (
          <div className="py-10 px-4 text-center rounded-2xl bg-emerald-50/70 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 space-y-2">
            <FiCheckCircle size={34} className="mx-auto text-emerald-600 dark:text-emerald-400" />
            <div className="font-extrabold text-emerald-900 dark:text-emerald-200">
              {isKm
                ? "សម្ភារៈទាំងអស់មានរូបភាពគ្រប់គ្រាន់ហើយ!"
                : "All materials in this filter already have photos!"}
            </div>
            <p className="text-xs text-emerald-700 dark:text-emerald-300">
              {isKm
                ? "អាចចុច «តែទំនិញគ្មានរូប» ដើម្បីប្តូរទៅ «ទំនិញទាំងអស់» បើចង់ដូររូបភាពចាស់។"
                : "Toggle off Missing Only if you want to replace existing product photos."}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {/* Step Counter & Progress Bar */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-extrabold text-slate-500">
                <span>
                  {isKm ? `មុខទំនិញទី ${safeIdx + 1} / ${queue.length}` : `Item ${safeIdx + 1} of ${queue.length}`}
                </span>
                <span>{getDepotCategoryLabel(current.category, i18n.language)}</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full rounded-full bg-slate-900 dark:bg-white transition-all duration-300"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>

            {/* Active Material Card */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-base font-extrabold text-slate-900 dark:text-white leading-snug">
                    {formatDepotDisplayName(current.name, isKm)}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-2">
                    {current.sku && <span className="font-mono font-bold">#{current.sku}</span>}
                    {current.spec && <span>• {current.spec}</span>}
                  </div>
                </div>
                <div className="text-right shrink-0 tabular-nums">
                  <div className="text-sm font-black text-slate-900 dark:text-white">
                    {fmt(current.retail_price_usd)}
                  </div>
                  <div className="text-[10.5px] font-semibold text-slate-400">
                    /{formatDepotUnitLabel(current.base_unit, isKm)}
                  </div>
                </div>
              </div>

              {/* Photo Stage */}
              <div className="relative h-52 rounded-2xl bg-white dark:bg-slate-900 border-2 border-dashed border-slate-200 dark:border-slate-700 overflow-hidden flex items-center justify-center">
                {uploading ? (
                  <div className="flex flex-col items-center gap-2 text-slate-600 dark:text-slate-300">
                    <FiLoader size={28} className="animate-spin" />
                    <span className="text-xs font-bold">
                      {isKm ? "កំពុងបង្រួម WebP និងរក្សាទុក..." : "Compressing WebP & saving..."}
                    </span>
                  </div>
                ) : currentImg ? (
                  <>
                    <img
                      src={currentImg}
                      alt={formatDepotDisplayName(current.name, isKm)}
                      className="w-full h-full object-contain p-2"
                    />
                    {isCurrentUploaded && (
                      <span className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-600 text-white text-[11px] font-extrabold shadow-sm">
                        <FiCheck size={12} /> {isKm ? "បានរក្សាទុក" : "Saved"}
                      </span>
                    )}
                  </>
                ) : (
                  <div className="flex flex-col items-center gap-1.5 text-slate-400 px-4 text-center">
                    <FiImage size={34} className="opacity-60" />
                    <span className="text-xs font-bold">
                      {isKm ? "មិនទាន់មានរូបភាពនៅឡើយទេ" : "No photo yet"}
                    </span>
                    <span className="text-[11px]">
                      {isKm
                        ? "ចុចប៊ូតុងខាងក្រោមដើម្បីថតរូបផ្ទាល់ ឬជ្រើសពីទូរស័ព្ទ"
                        : "Tap below to snap with camera or pick from gallery"}
                    </span>
                  </div>
                )}
              </div>

              {/* Dual Action Buttons (Direct Camera + Gallery) */}
              <div className="grid grid-cols-2 gap-2">
                <Button
                  loading={uploading}
                  loadingText={isKm ? "កំពុងបង្ហោះ..." : "Uploading..."}
                  onClick={() => cameraInputRef.current?.click()}
                  className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
                >
                  <FiCamera size={15} /> {isKm ? "ថតរូបផ្ទាល់" : "Take Photo"}
                </Button>
                <Button
                  variant="secondary"
                  loading={uploading}
                  loadingText={isKm ? "កំពុងបង្ហោះ..." : "Uploading..."}
                  onClick={() => galleryInputRef.current?.click()}
                >
                  <FiUpload size={15} /> {isKm ? "ជ្រើសពីរូបភាព" : "Choose Photo"}
                </Button>
              </div>
            </div>

            {/* Quick Next Button for fast stepping */}
            {queue.length > 1 && (
              <div className="flex items-center justify-center">
                <button
                  type="button"
                  disabled={uploading}
                  onClick={goNext}
                  className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  {isKm ? "ទៅមុខទំនិញបន្ទាប់" : "Next material"} <FiChevronRight size={14} />
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
