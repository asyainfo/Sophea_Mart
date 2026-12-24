import { useState, useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import {
  FiLayers,
  FiPlus,
  FiTrash2,
  FiCheck,
  FiAlertTriangle,
  FiPackage,
  FiRotateCcw,
  FiShoppingCart,
} from "react-icons/fi";
import Modal from "../../../shared/components/ui/Modal";
import Button from "../../../shared/components/ui/Button";
import { depotApi, loadLocalDepotBundles } from "../services/depotApi";
import {
  DEFAULT_DEPOT_BUNDLES,
  formatDepotDisplayName,
  getMaterialSaleOptions,
  resolveDepotBundleItems,
} from "../utils/depot";
import { fmt, fmtKHR } from "../../../shared/utils/currency";

export default function DepotBundlesModal({
  open = false,
  onClose,
  materials = [],
  priceTier = "retail",
  contractorId = null,
  contractorPriceMemory = null,
  isAdmin = false,
  actorEmail = "",
  onApplyLines,
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");

  const [bundles, setBundles] = useState(() => loadLocalDepotBundles());
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);

  // New bundle builder draft
  const [bundleName, setBundleName] = useState("");
  const [bundleDesc, setBundleDesc] = useState("");
  const [pickMatId, setPickMatId] = useState("");
  const [pickQty, setPickQty] = useState("1");
  const [draftItems, setDraftItems] = useState([]);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    depotApi.fetchDepotBundles().then((list) => {
      if (alive && Array.isArray(list)) setBundles(list);
    });
    return () => {
      alive = false;
    };
  }, [open]);

  const activeMaterials = useMemo(
    () => (materials || []).filter((m) => m && m.is_active !== false),
    [materials],
  );

  const resolvedList = useMemo(() => {
    return (bundles || []).map((b) => ({
      bundle: b,
      resolved: resolveDepotBundleItems({
        bundle: b,
        materials: activeMaterials,
        priceTier,
        contractorId,
        contractorPriceMemory,
      }),
    }));
  }, [bundles, activeMaterials, priceTier, contractorId, contractorPriceMemory]);

  const handleAddDraftItem = () => {
    const mat = activeMaterials.find((m) => String(m.id) === String(pickMatId));
    if (!mat) return;
    const qty = Math.max(0.01, Number(pickQty || 1));
    const opts = getMaterialSaleOptions(mat);
    const defaultSec = opts[0]?.id || "base";
    setDraftItems((prev) => [
      ...prev,
      {
        material_id: mat.id,
        sku: mat.sku || "",
        fallbackName: mat.name,
        sectionId: defaultSec,
        qty,
      },
    ]);
    setPickMatId("");
    setPickQty("1");
  };

  const handleSaveNewBundle = async () => {
    if (!bundleName.trim() || draftItems.length === 0 || saving) return;
    setSaving(true);
    try {
      const next = [
        {
          id: `kit-${Date.now().toString().slice(-6)}`,
          name: bundleName.trim(),
          description: bundleDesc.trim(),
          items: draftItems,
        },
        ...bundles,
      ];
      const res = await depotApi.saveDepotBundles(next, actorEmail);
      setBundles(res.bundles);
      setBundleName("");
      setBundleDesc("");
      setDraftItems([]);
      setCreating(false);
      triggerToast?.(
        isKm ? "បានរក្សាទុកឈុតសម្ភារៈសំណង់ថ្មី!" : "Saved new material kit bundle!",
        "success",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteBundle = async (bundleId) => {
    const next = bundles.filter((b) => b.id !== bundleId);
    const res = await depotApi.saveDepotBundles(next, actorEmail);
    setBundles(res.bundles);
    triggerToast?.(isKm ? "បានលុបឈុតសម្ភារៈ!" : "Deleted material kit", "info");
  };

  const handleResetDefaults = async () => {
    const res = await depotApi.saveDepotBundles(DEFAULT_DEPOT_BUNDLES, actorEmail);
    setBundles(res.bundles);
    triggerToast?.(
      isKm ? "បានស្ដារឈុតសម្ភារៈគំរូដើមឡើងវិញ!" : "Restored default Cambodian project kits!",
      "success",
    );
  };

  const handleApplyKit = (bundle, resolved) => {
    if (!resolved.resolvedLines.length) {
      triggerToast?.(
        isKm
          ? "មិនទាន់មានសម្ភារៈត្រូវគ្នាក្នុងដេប៉ូទេ — សូមបញ្ចូលពីកាតាឡុកសម្ភារៈ (84) ជាមុន!"
          : "No matching items in your yard yet — import from Starter Catalog first!",
        "error",
      );
      return;
    }
    onApplyLines?.(resolved.resolvedLines, bundle);
    triggerToast?.(
      isKm
        ? `បានបន្ថែមឈុត "${formatDepotDisplayName(bundle.name, isKm)}" (${resolved.resolvedLines.length} មុខ)!`
        : `Added kit "${formatDepotDisplayName(bundle.name, isKm)}" (${resolved.resolvedLines.length} items)!`,
      "success",
    );
    onClose?.();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        <span className="flex items-center gap-2">
          <FiLayers className="text-slate-700 dark:text-slate-300" />
          {isKm
            ? "ឈុតសម្ភារៈសំណង់រហ័ស (Project Kits & Bundles)"
            : "Construction Material Bundles & Project Kits"}
        </span>
      }
      maxWidth="max-w-3xl"
    >
      <div className="space-y-4">
        {/* Top Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <p className="text-slate-500 dark:text-slate-400">
            {onApplyLines
              ? isKm
                ? "ចុច ១ ដងដើម្បីដាក់សម្ភារៈទាំងឈុតចូលកន្ត្រក ឬវិក្កយបត្រ ដោយគណនាតម្លៃ និងស្តុកស្វ័យប្រវត្តិ។"
                : "1-tap to add an entire project kit to your cart or invoice with live prices & stock."
              : isKm
                ? "បង្កើតឈុតសម្ភារៈពេញនិយម (ដូចជា ឈុតដំបូល ឈុតទឹក ឈុតបូក ឈុតថ្នាំលាប) សម្រាប់លក់លឿននៅ POS និងវិក្កយបត្រ។"
                : "Save common project kits (Roofing, Plumbing, Masonry, Painting) for 1-tap POS & invoice entry."}
          </p>
          {isAdmin && (
            <div className="flex items-center gap-1.5">
              <Button small variant="secondary" onClick={handleResetDefaults}>
                <FiRotateCcw size={13} /> {isKm ? "ស្ដារឈុតគំរូ" : "Reset Kits"}
              </Button>
              <Button
                small
                onClick={() => setCreating((v) => !v)}
                className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:!text-slate-900"
              >
                <FiPlus size={13} />{" "}
                {creating
                  ? isKm
                    ? "បិទទម្រង់"
                    : "Cancel"
                  : isKm
                    ? "បង្កើតឈុតថ្មី"
                    : "New Kit"}
              </Button>
            </div>
          )}
        </div>

        {/* Custom Kit Builder Form */}
        {creating && isAdmin && (
          <div className="rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  {isKm ? "ឈ្មោះឈុតសម្ភារៈ *" : "Kit / Bundle Name *"}
                </label>
                <input
                  type="text"
                  value={bundleName}
                  onChange={(e) => setBundleName(e.target.value)}
                  placeholder={isKm ? "ឧ. ឈុតធ្វើបន្ទប់ទឹក ១ ឈុត..." : "e.g. Standard Roofing Kit"}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-base sm:text-xs font-bold text-slate-900 dark:text-white outline-none focus:border-slate-900"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  {isKm ? "ពិពណ៌នាខ្លី (ជម្រើស)" : "Short Description (optional)"}
                </label>
                <input
                  type="text"
                  value={bundleDesc}
                  onChange={(e) => setBundleDesc(e.target.value)}
                  placeholder={isKm ? "ឧ. ស័ង្កសី + វីស + ស៊ីលីកូន" : "e.g. Sheets + Screws + Silicone"}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-base sm:text-xs text-slate-900 dark:text-white outline-none focus:border-slate-900"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <select
                value={pickMatId}
                onChange={(e) => setPickMatId(e.target.value)}
                className="sm:col-span-7 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-base sm:text-xs font-semibold text-slate-900 dark:text-white outline-none"
              >
                <option value="">
                  {isKm ? "-- ជ្រើសសម្ភារៈដើម្បីដាក់ក្នុងឈុត --" : "-- Select material to add --"}
                </option>
                {activeMaterials.map((m) => (
                  <option key={m.id} value={m.id}>
                    {formatDepotDisplayName(m.name, isKm)} ({fmt(m.retail_price_usd)}/{m.base_unit})
                  </option>
                ))}
              </select>
              <input
                type="number"
                min="0.1"
                step="any"
                value={pickQty}
                onChange={(e) => setPickQty(e.target.value)}
                placeholder="Qty"
                className="sm:col-span-2 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-base sm:text-xs font-bold text-slate-900 dark:text-white outline-none"
              />
              <Button
                small
                variant="secondary"
                disabled={!pickMatId}
                onClick={handleAddDraftItem}
                className="sm:col-span-3"
              >
                <FiPlus size={13} /> {isKm ? "បន្ថែមមុខ" : "Add Item"}
              </Button>
            </div>

            {draftItems.length > 0 && (
              <div className="space-y-1.5">
                {draftItems.map((it, idx) => (
                  <div
                    key={`${it.material_id}-${idx}`}
                    className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs"
                  >
                    <span className="font-bold text-slate-800 dark:text-slate-100 truncate">
                      {it.qty} × {formatDepotDisplayName(it.fallbackName, isKm)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setDraftItems((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-slate-400 hover:text-rose-600 p-1 cursor-pointer"
                    >
                      <FiTrash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex justify-end">
              <Button
                small
                disabled={saving || !bundleName.trim() || draftItems.length === 0}
                onClick={handleSaveNewBundle}
                className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:!text-slate-900"
              >
                <FiCheck size={13} /> {isKm ? "រក្សាទុកឈុតនេះ" : "Save Kit Bundle"}
              </Button>
            </div>
          </div>
        )}

        {/* Saved & Starter Kits Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[55vh] overflow-y-auto pr-1 custom-scroll">
          {resolvedList.map(({ bundle, resolved }) => (
            <div
              key={bundle.id}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col justify-between gap-3"
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <FiPackage size={14} className="text-slate-500 shrink-0" />
                      <span className="truncate">{formatDepotDisplayName(bundle.name, isKm)}</span>
                    </div>
                    {bundle.description && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {bundle.description}
                      </div>
                    )}
                  </div>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => handleDeleteBundle(bundle.id)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/15 cursor-pointer shrink-0"
                      title={isKm ? "លុបឈុត" : "Delete kit"}
                    >
                      <FiTrash2 size={13} />
                    </button>
                  )}
                </div>

                {/* Matched Lines */}
                <div className="space-y-1 text-xs">
                  {resolved.resolvedLines.map((line, i) => (
                    <div
                      key={`${line.material_id}-${i}`}
                      className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-950"
                    >
                      <span className="truncate text-slate-700 dark:text-slate-200 font-semibold">
                        {line.qty_ordered} {line.sale_unit} •{" "}
                        {formatDepotDisplayName(line.name, isKm)}
                      </span>
                      <span className="font-bold text-slate-900 dark:text-white tabular-nums shrink-0">
                        {fmt(line.line_total_usd)}
                      </span>
                    </div>
                  ))}
                  {resolved.missingItems.length > 0 && (
                    <div className="px-2.5 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/25 text-[11px] text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                      <FiAlertTriangle size={12} className="shrink-0" />
                      <span>
                        {isKm
                          ? `មិនទាន់មានក្នុងស្តុក ${resolved.missingItems.length} មុខ (${resolved.missingItems.map((m) => m.label).join(", ")})`
                          : `${resolved.missingItems.length} item(s) not in yard yet (${resolved.missingItems.map((m) => m.label).join(", ")})`}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div>
                  <div className="text-[10.5px] font-bold text-slate-400">
                    {isKm ? "តម្លៃឈុតប៉ាន់ស្មាន" : "Estimated Kit Total"}
                  </div>
                  <div className="text-sm font-black text-slate-900 dark:text-white tabular-nums">
                    {fmt(resolved.estimatedTotalUsd)}{" "}
                    <span className="text-[11px] font-semibold text-slate-400">
                      ({fmtKHR(resolved.estimatedTotalUsd)})
                    </span>
                  </div>
                </div>
                {onApplyLines && (
                  <Button
                    small
                    disabled={resolved.resolvedLines.length === 0}
                    onClick={() => handleApplyKit(bundle, resolved)}
                    className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:!text-slate-900 shrink-0"
                  >
                    <FiShoppingCart size={13} />{" "}
                    {isKm ? "បន្ថែមឈុត" : "Add Kit"}
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </Modal>
  );
}
