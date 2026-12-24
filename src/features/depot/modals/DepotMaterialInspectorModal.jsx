import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  FiCamera,
  FiCheck,
  FiCopy,
  FiEdit2,
  FiEye,
  FiEyeOff,
  FiImage,
  FiLoader,
  FiMaximize2,
  FiMinus,
  FiPlus,
  FiPrinter,
  FiTag,
  FiTrash2,
  FiTruck,
  FiX,
} from "react-icons/fi";
import Modal from "../../../shared/components/ui/Modal";
import Button from "../../../shared/components/ui/Button";
import {
  getDepotCategoryClasses,
  getDepotCategoryLabel,
} from "../data/depotCategories";
import {
  formatDepotDisplayName,
  formatDepotUnitLabel,
  getDepotStockHealth,
  round2,
} from "../utils/depot";
import { fmt, fmtKHR } from "../../../shared/utils/currency";
import { getProfitMetrics, normalizeImageUrl } from "../../mart/utils/product";
import { validateImageFile } from "../../../shared/utils/security";
import { depotApi } from "../services/depotApi";

/**
 * Full-Featured Sokleang Depot Material Quick Inspector Modal (matches Sophea Mart's Product Inspector).
 * Lets admins & staff tap any material photo/name to zoom photo, snap/replace photo, copy SKU,
 * print barcode label, quick-edit retail/contractor/cost prices, inspect all measurement sections,
 * adjust stock (+5/+10/+50), toggle visibility, duplicate, or edit/delete.
 */
export default function DepotMaterialInspectorModal({
  material,
  open,
  onClose,
  isAdmin = false,
  actorEmail = "",
  onEdit,
  onDuplicate,
  onDelete,
  onPrintLabel,
  onStockIn,
  onUpdated,
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");

  const [imgBroken, setImgBroken] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const [copiedSku, setCopiedSku] = useState(false);
  const [editingPrice, setEditingPrice] = useState(false);
  const [retailDraft, setRetailDraft] = useState("");
  const [contractorDraft, setContractorDraft] = useState("");
  const [costDraft, setCostDraft] = useState("");
  const [stockDraft, setStockDraft] = useState("");
  const [busyAction, setBusyAction] = useState("");
  const [localPatch, setLocalPatch] = useState(null);

  const photoInputRef = useRef(null);

  useEffect(() => {
    if (material) {
      setImgBroken(false);
      setZoomed(false);
      setCopiedSku(false);
      setEditingPrice(false);
      setLocalPatch(null);
      setRetailDraft(String(material.retail_price_usd ?? 0));
      setContractorDraft(String(material.contractor_price_usd ?? material.retail_price_usd ?? 0));
      setCostDraft(String(material.cost_usd ?? 0));
      setStockDraft(String(material.stock_qty ?? 0));
    }
  }, [material]);

  if (!material) return null;

  const liveMat = localPatch ? { ...material, ...localPatch } : material;
  const imgUrl = !imgBroken ? normalizeImageUrl(liveMat) : "";
  const displayName = formatDepotDisplayName(liveMat.name, isKm);
  const baseUnitLabel = formatDepotUnitLabel(liveMat.base_unit, isKm);
  const bulkUnitLabel = formatDepotUnitLabel(liveMat.bulk_unit, isKm);
  const health = getDepotStockHealth(liveMat);
  const profitInfo = getProfitMetrics(liveMat.retail_price_usd, liveMat.cost_usd);
  const sections = Array.isArray(liveMat.price_sections) ? liveMat.price_sections : [];
  const isActive = liveMat.is_active !== false;
  const isBusy = Boolean(busyAction);

  const handleCopySku = async () => {
    if (!liveMat.sku) return;
    try {
      await navigator.clipboard.writeText(String(liveMat.sku));
      setCopiedSku(true);
      setTimeout(() => setCopiedSku(false), 1500);
    } catch {
      // Clipboard blocked
    }
  };

  const applyUpdate = async (updates, actionKey, successMsgKm, successMsgEn) => {
    setBusyAction(actionKey);
    try {
      const { data, error } = await depotApi.updateMaterial(liveMat.id, updates, actorEmail);
      if (error) {
        triggerToast?.(error.message || "Update failed", "error");
        return false;
      }
      setLocalPatch((prev) => ({ ...(prev || {}), ...(data || updates) }));
      triggerToast?.(isKm ? successMsgKm : successMsgEn, "success");
      onUpdated?.();
      return true;
    } finally {
      setBusyAction("");
    }
  };

  const commitPrice = async () => {
    const nextRetail = Math.max(0, round2(parseFloat(retailDraft) || 0));
    const nextContractor = Math.max(0, round2(parseFloat(contractorDraft) || nextRetail));
    const nextCost = Math.max(0, round2(parseFloat(costDraft) || 0));
    const ok = await applyUpdate(
      {
        retail_price_usd: nextRetail,
        contractor_price_usd: nextContractor,
        wholesale_price_usd: nextContractor,
        cost_usd: nextCost,
      },
      "price",
      "បានកែតម្លៃសម្ភារៈរួចរាល់!",
      "Material prices updated!",
    );
    if (ok) setEditingPrice(false);
  };

  const commitStock = async (nextVal) => {
    const safe = Math.max(0, round2(parseFloat(nextVal) || 0));
    setStockDraft(String(safe));
    if (safe === Number(liveMat.stock_qty || 0)) return;
    await applyUpdate(
      { stock_qty: safe },
      "stock",
      `បានកែស្តុកទៅ ${safe} ${baseUnitLabel}!`,
      `Stock updated to ${safe} ${baseUnitLabel}!`,
    );
  };

  const handleToggleActive = async () => {
    const nextActive = !isActive;
    await applyUpdate(
      { is_active: nextActive },
      "visibility",
      nextActive ? "បានបង្ហាញសម្ភារៈក្នុង POS!" : "បានលាក់សម្ភារៈពី POS!",
      nextActive ? "Material visible in POS!" : "Material hidden from POS!",
    );
  };

  const handleQuickPhotoUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || isBusy) return;
    const check = validateImageFile(file);
    if (!check.valid) {
      triggerToast?.(check.error, "error");
      return;
    }
    setBusyAction("photo");
    try {
      const { url, error: uploadErr } = await depotApi.uploadMaterialImage(file);
      if (uploadErr || !url) {
        triggerToast?.(uploadErr?.message || "Image upload failed", "error");
        return;
      }
      const { error: saveErr } = await depotApi.updateMaterial(
        liveMat.id,
        { image: url },
        actorEmail,
      );
      if (saveErr) {
        triggerToast?.(saveErr.message || "Could not save photo", "error");
        return;
      }
      setImgBroken(false);
      setLocalPatch((prev) => ({ ...(prev || {}), image: url }));
      triggerToast?.(
        isKm ? "បានបង្ហោះរូបភាពសម្ភារៈរួចរាល់!" : "Material photo updated!",
        "success",
      );
      onUpdated?.();
    } finally {
      setBusyAction("");
    }
  };

  const pinnedFooter = (
    <div className="flex items-center gap-2">
      {isAdmin && onEdit && (
        <Button
          full
          onClick={() => {
            onClose?.();
            onEdit(liveMat);
          }}
          className="!bg-slate-900 hover:!bg-slate-800 !text-white dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
        >
          <FiEdit2 size={14} /> {isKm ? "កែប្រែសម្ភារៈ" : "Edit Material"}
        </Button>
      )}
      {isAdmin && onDuplicate && (
        <Button
          variant="secondary"
          onClick={() => {
            onClose?.();
            onDuplicate(liveMat);
          }}
          className="shrink-0"
        >
          <FiCopy size={14} /> {isKm ? "ចម្លងបន្ថែម" : "Duplicate"}
        </Button>
      )}
      {isAdmin && onDelete && (
        <Button
          variant="danger"
          onClick={() => {
            onClose?.();
            onDelete(liveMat);
          }}
          aria-label={isKm ? "លុបសម្ភារៈ" : "Delete material"}
          className="shrink-0 !px-3.5"
        >
          <FiTrash2 size={15} />
        </Button>
      )}
      {!isAdmin && (
        <Button full variant="secondary" onClick={onClose}>
          {isKm ? "បិទ" : "Close"}
        </Button>
      )}
    </div>
  );

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title={displayName}
        subtitle={`ID #${liveMat.id}${liveMat.sku ? ` • SKU: ${liveMat.sku}` : ""}`}
        size="lg"
        footer={pinnedFooter}
      >
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 sm:gap-5">
          {/* Left Column: Product Photo + Zoom + Quick Snap + SKU / Print Label */}
          <div className="md:col-span-5 flex flex-col gap-3">
            <div className="relative aspect-square rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-center p-4 overflow-hidden group">
              {busyAction === "photo" ? (
                <div className="flex flex-col items-center gap-2 text-slate-500">
                  <FiLoader size={28} className="animate-spin" />
                  <span className="text-xs font-bold">
                    {isKm ? "កំពុងបង្ហោះរូបភាព..." : "Uploading photo..."}
                  </span>
                </div>
              ) : imgUrl ? (
                <>
                  <img
                    src={imgUrl}
                    alt={displayName}
                    onError={() => setImgBroken(true)}
                    onClick={() => setZoomed(true)}
                    className="w-full h-full object-contain rounded-xl cursor-zoom-in transition-transform duration-200 group-hover:scale-[1.03]"
                  />
                  <button
                    type="button"
                    onClick={() => setZoomed(true)}
                    title={isKm ? "ពង្រីករូបភាព" : "Zoom photo"}
                    className="absolute bottom-3 right-3 w-9 h-9 rounded-xl bg-slate-900/80 text-white flex items-center justify-center hover:bg-slate-900 cursor-pointer transition"
                  >
                    <FiMaximize2 size={15} />
                  </button>
                </>
              ) : (
                <div className="flex flex-col items-center text-slate-400 dark:text-slate-600 gap-2 text-center px-3">
                  <FiImage size={42} />
                  <span className="text-xs font-semibold">
                    {isKm ? "មិនទាន់មានរូបភាពទេ" : "No photo available"}
                  </span>
                </div>
              )}

              {/* Stock Status Badge (Top-Left, matches Mart Inspector) */}
              <span
                className={`absolute top-3 left-3 px-2.5 py-1 rounded-full text-[11px] font-extrabold shadow-sm ${
                  !isActive
                    ? "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    : health.status === "out"
                      ? "bg-rose-600 text-white"
                      : health.status === "low"
                        ? "bg-amber-500 text-white"
                        : "bg-emerald-600 text-white"
                }`}
              >
                {!isActive
                  ? isKm
                    ? "បានលាក់"
                    : "Hidden"
                  : health.status === "out"
                    ? isKm
                      ? "អស់ស្តុក"
                      : "Out of Stock"
                    : health.status === "low"
                      ? isKm
                        ? `ស្តុកទាប (${liveMat.stock_qty} ${baseUnitLabel})`
                        : `Low (${liveMat.stock_qty} ${baseUnitLabel})`
                      : `${liveMat.stock_qty} ${baseUnitLabel}`}
              </span>
            </div>

            {/* Quick Snap / Change Photo + Copy SKU + Print Label */}
            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              onChange={handleQuickPhotoUpload}
              className="hidden"
            />
            {isAdmin && (
              <Button
                small
                variant="secondary"
                loading={busyAction === "photo"}
                loadingText={isKm ? "កំពុងបង្ហោះ..." : "Uploading..."}
                onClick={() => photoInputRef.current?.click()}
              >
                <FiCamera size={14} />{" "}
                {imgUrl
                  ? isKm
                    ? "ថត / ប្តូររូបភាពថ្មី"
                    : "Change / Snap Photo"
                  : isKm
                    ? "ថត / បង្ហោះរូបភាព"
                    : "Add / Snap Photo"}
              </Button>
            )}

            <div className="flex gap-2">
              {liveMat.sku && (
                <button
                  type="button"
                  onClick={handleCopySku}
                  className="flex-1 min-w-0 flex items-center justify-between px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-mono hover:border-slate-400 dark:hover:border-slate-600 transition cursor-pointer"
                >
                  <span className="flex items-center gap-1.5 text-slate-700 dark:text-slate-200 font-semibold truncate">
                    <FiTag size={12} className="text-slate-500 dark:text-slate-400 shrink-0" />
                    {liveMat.sku}
                  </span>
                  <span className="flex items-center gap-1 text-slate-700 dark:text-slate-200 font-sans font-bold shrink-0 ml-1">
                    {copiedSku ? <FiCheck size={12} className="text-emerald-500" /> : <FiCopy size={12} />}
                    {copiedSku ? (isKm ? "បានចម្លង" : "Copied") : isKm ? "ចម្លង" : "Copy"}
                  </span>
                </button>
              )}

              {onPrintLabel && (
                <Button
                  small
                  variant="secondary"
                  onClick={() => {
                    onClose?.();
                    onPrintLabel(liveMat);
                  }}
                >
                  <FiPrinter size={13} /> {isKm ? "បោះពុម្ពស្លាក" : "Print Label"}
                </Button>
              )}
            </div>
          </div>

          {/* Right Column: Price + Measurement Sections + Category + Spec + Stock Controls */}
          <div className="md:col-span-7 space-y-3">
            {/* Price & Margin Card (Matches Sokleang Depot Executive Slate + Amber Theme) */}
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-slate-500 dark:text-slate-400">
                  {isKm
                    ? `តម្លៃលក់ (USD / រៀល • /${baseUnitLabel})`
                    : `Price (USD / KHR • /${baseUnitLabel})`}
                </span>
                {isAdmin && !editingPrice && (
                  <button
                    type="button"
                    onClick={() => {
                      setRetailDraft(String(liveMat.retail_price_usd ?? 0));
                      setContractorDraft(
                        String(liveMat.contractor_price_usd ?? liveMat.retail_price_usd ?? 0),
                      );
                      setCostDraft(String(liveMat.cost_usd ?? 0));
                      setEditingPrice(true);
                    }}
                    className="text-xs font-bold text-slate-700 dark:text-slate-200 hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <FiEdit2 size={12} /> {isKm ? "កែតម្លៃរហ័ស" : "Quick Edit Price"}
                  </button>
                )}
              </div>

              {editingPrice ? (
                <div className="mt-2.5 space-y-2.5">
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <label className="space-y-1">
                      <span className="font-bold text-slate-600 dark:text-slate-300">
                        {isKm ? "លក់រាយ ($)" : "Retail ($)"}
                      </span>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        autoFocus
                        value={retailDraft}
                        onChange={(e) => setRetailDraft(e.target.value)}
                        className="w-full px-2.5 py-2 rounded-xl border border-slate-400 dark:border-slate-600 bg-white dark:bg-slate-900 font-extrabold text-slate-900 dark:text-white outline-none focus:border-slate-900 dark:focus:border-white"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="font-bold text-slate-600 dark:text-slate-300">
                        {isKm ? "តម្លៃមេជាង ($)" : "Contractor ($)"}
                      </span>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={contractorDraft}
                        onChange={(e) => setContractorDraft(e.target.value)}
                        className="w-full px-2.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-extrabold text-slate-900 dark:text-white outline-none focus:border-slate-900 dark:focus:border-white"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="font-bold text-slate-600 dark:text-slate-300">
                        {isKm ? "ថ្លៃដើម ($)" : "Cost ($)"}
                      </span>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={costDraft}
                        onChange={(e) => setCostDraft(e.target.value)}
                        className="w-full px-2.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-extrabold text-slate-900 dark:text-white outline-none focus:border-slate-900 dark:focus:border-white"
                      />
                    </label>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      small
                      loading={busyAction === "price"}
                      loadingText={isKm ? "កំពុងរក្សាទុក..." : "Saving..."}
                      onClick={commitPrice}
                      className="!bg-slate-900 hover:!bg-slate-800 !text-white dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
                    >
                      <FiCheck size={13} /> {isKm ? "រក្សាទុក" : "Save"}
                    </Button>
                    <Button small variant="ghost" onClick={() => setEditingPrice(false)}>
                      {isKm ? "បោះបង់" : "Cancel"}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex items-baseline justify-between gap-3 mt-1.5 flex-wrap">
                  <div className="flex items-baseline gap-2.5 flex-wrap">
                    <span className="text-3xl font-black text-slate-900 dark:text-amber-400 tabular-nums">
                      {fmt(liveMat.retail_price_usd)}
                    </span>
                    <span className="text-sm font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                      {fmtKHR(liveMat.retail_price_usd)}
                    </span>
                  </div>
                  {Number(liveMat.contractor_price_usd || 0) > 0 &&
                    Number(liveMat.contractor_price_usd) !== Number(liveMat.retail_price_usd) && (
                      <span className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-extrabold text-slate-700 dark:text-slate-200 tabular-nums">
                        {isKm ? "តម្លៃមេជាង" : "Contractor"}: {fmt(liveMat.contractor_price_usd)}
                      </span>
                    )}
                </div>
              )}

              {isAdmin && profitInfo.hasCost && (
                <div className="mt-2.5 pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-3 text-xs">
                  <span className="text-slate-500 dark:text-slate-400">
                    {isKm ? "ថ្លៃដើម" : "Cost"}:{" "}
                    <strong className="text-slate-800 dark:text-slate-200">{fmt(profitInfo.cost)}</strong>
                  </span>
                  <span
                    className={`font-extrabold ${
                      profitInfo.isLoss
                        ? "text-rose-600 dark:text-rose-400"
                        : "text-emerald-600 dark:text-emerald-400"
                    }`}
                  >
                    {isKm ? "ចំណេញសុទ្ធ" : "Net Profit"}: {profitInfo.isLoss ? "" : "+"}
                    {fmt(profitInfo.profit)} ({profitInfo.marginPct}%)
                  </span>
                </div>
              )}
            </div>

            {/* Multi-Section Pricing Grid (1 Kham / 0.5kg / 1kg / 4m / 6m / 1m³...) */}
            {sections.length > 0 && (
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 space-y-2">
                <div className="text-[11px] font-bold text-slate-400">
                  {isKm
                    ? `តម្លៃតាមខ្នាតលក់ (${sections.length} ខ្នាត)`
                    : `Unit / Size Price Sections (${sections.length})`}
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {sections.map((sec, idx) => (
                    <div
                      key={sec.id || idx}
                      className="px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 text-xs"
                    >
                      <div className="font-bold text-slate-700 dark:text-slate-200 truncate">
                        {formatDepotUnitLabel(sec.label, isKm)}
                      </div>
                      <div className="flex items-baseline justify-between gap-1 mt-0.5 tabular-nums">
                        <span className="font-black text-slate-900 dark:text-white">
                          {fmt(sec.retail_usd)}
                        </span>
                        <span className="text-[10.5px] font-semibold text-slate-400">
                          {fmtKHR(sec.retail_usd)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Category & Size / Spec Info */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800">
                <div className="text-[11px] font-bold text-slate-400 mb-1.5">
                  {isKm ? "ប្រភេទសម្ភារៈ" : "Category"}
                </div>
                <span
                  className={`inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-bold ring-1 ring-inset ${getDepotCategoryClasses(
                    liveMat.category,
                  )}`}
                >
                  {getDepotCategoryLabel(liveMat.category, i18n.language)}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800">
                <div className="text-[11px] font-bold text-slate-400 mb-1.5">
                  {isKm ? "ទំហំ / លក្ខណៈ / ខ្នាតដុំ" : "Size / Spec / Bulk"}
                </div>
                <div className="flex flex-wrap gap-1.5 text-xs">
                  {liveMat.spec && (
                    <span className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-semibold text-slate-700 dark:text-slate-200">
                      {liveMat.spec}
                    </span>
                  )}
                  {liveMat.bulk_unit && Number(liveMat.units_per_bulk || 1) > 1 && (
                    <span className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-semibold text-slate-600 dark:text-slate-300">
                      1 {bulkUnitLabel} = {liveMat.units_per_bulk} {baseUnitLabel}
                    </span>
                  )}
                  {liveMat.brand && (
                    <span className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-semibold text-slate-600 dark:text-slate-300">
                      {liveMat.brand}
                    </span>
                  )}
                  {!liveMat.spec && !liveMat.brand && !(liveMat.bulk_unit && Number(liveMat.units_per_bulk || 1) > 1) && (
                    <span className="text-slate-400">{baseUnitLabel}</span>
                  )}
                </div>
              </div>
            </div>

            {liveMat.supplier && (
              <div className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300">
                {isKm ? "អ្នកផ្គត់ផ្គង់ / រោងចក្រ" : "Supplier"}:{" "}
                <strong className="text-slate-900 dark:text-white">{liveMat.supplier}</strong>
              </div>
            )}

            {/* Quick Stock & Visibility Controls (Matches Mart Inspector's Signature Block) */}
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-slate-400">
                  {isKm ? "ស្តុកទំនិញ និងការបង្ហាញ" : "Inventory Stock & Visibility"}
                </span>
                <button
                  type="button"
                  disabled={!isAdmin || isBusy}
                  onClick={handleToggleActive}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold transition ${
                    !isAdmin ? "opacity-70 cursor-not-allowed" : "cursor-pointer"
                  } ${
                    isActive
                      ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                      : "bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300"
                  }`}
                >
                  {isActive ? <FiEye size={12} /> : <FiEyeOff size={12} />}
                  {isActive ? (isKm ? "បង្ហាញ" : "Visible") : isKm ? "បានលាក់" : "Hidden"}
                </button>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  disabled={!isAdmin || isBusy || Number(liveMat.stock_qty || 0) <= 0}
                  onClick={() => commitStock(Math.max(0, Number(liveMat.stock_qty || 0) - 1))}
                  className="w-9 h-9 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                >
                  <FiMinus size={14} />
                </button>

                <input
                  type="number"
                  step="any"
                  min="0"
                  disabled={!isAdmin || isBusy}
                  value={stockDraft}
                  onChange={(e) => setStockDraft(e.target.value)}
                  onBlur={() => commitStock(stockDraft)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") commitStock(stockDraft);
                  }}
                  className="w-22 h-9 text-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-extrabold text-slate-900 dark:text-white outline-none focus:border-slate-900 dark:focus:border-white"
                />

                <button
                  type="button"
                  disabled={!isAdmin || isBusy}
                  onClick={() => commitStock(Number(liveMat.stock_qty || 0) + 1)}
                  className="w-9 h-9 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-900 flex items-center justify-center disabled:opacity-40 cursor-pointer"
                >
                  <FiPlus size={14} />
                </button>

                {isAdmin && (
                  <div className="flex items-center gap-1 ml-auto">
                    {[5, 10, 50].map((inc) => (
                      <button
                        key={inc}
                        type="button"
                        disabled={isBusy}
                        onClick={() => commitStock(Number(liveMat.stock_qty || 0) + inc)}
                        className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 dark:bg-slate-900 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
                      >
                        +{inc}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {onStockIn && (
                <button
                  type="button"
                  onClick={() => {
                    onClose?.();
                    onStockIn(liveMat);
                  }}
                  className="w-full py-2 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-slate-400 text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1.5 cursor-pointer transition"
                >
                  <FiTruck size={13} />{" "}
                  {isKm ? "ទទួលស្តុកចូលពីរោងចក្រ / អ្នកផ្គត់ផ្គង់ (Stock In)" : "Receive Truckload Stock-In"}
                </button>
              )}
            </div>
          </div>
        </div>
      </Modal>

      {/* Fullscreen Photo Zoom Lightbox */}
      {zoomed && imgUrl && (
        <div
          onClick={() => setZoomed(false)}
          className="fixed inset-0 z-[10050] bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setZoomed(false)}
            aria-label="Close zoom"
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
          >
            <FiX size={20} />
          </button>
          <img
            src={imgUrl}
            alt={displayName}
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[85dvh] object-contain rounded-2xl shadow-2xl bg-white p-2"
          />
        </div>
      )}
    </>
  );
}
