import { useState, useEffect, useRef, lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import {
  FiUploadCloud,
  FiAlertTriangle,
  FiPlus,
  FiTrash2,
  FiSliders,
  FiCamera,
  FiZap,
} from "react-icons/fi";
import Modal from "../../../shared/components/ui/Modal";
import Button from "../../../shared/components/ui/Button";
import {
  DEPOT_CATEGORIES,
  DEPOT_BASE_UNITS,
  DEPOT_BULK_UNITS,
  DEPOT_QUICK_SECTION_TEMPLATES,
  getDepotCategoryPreset,
} from "../data/depotCategories";

const BarcodeScanner = lazy(() => import("../../../shared/components/scanner/BarcodeScanner"));
import { depotApi } from "../services/depotApi";
import { round2 } from "../utils/depot";
import { validateImageFile } from "../../../shared/utils/security";
import { fmt, fmtKHR } from "../../../shared/utils/currency";
import { normalizeImageUrl } from "../../mart/utils/product";

const EMPTY_FORM = {
  name: "",
  sku: "",
  category: DEPOT_CATEGORIES[0].dbValue,
  spec: "",
  brand: "",
  supplier: "",
  image: "",
  base_unit: "បាវ",
  bulk_unit: "តោន",
  units_per_bulk: "20",
  stock_qty: "0",
  low_stock_threshold: "10",
  cost_usd: "",
  retail_price_usd: "",
  contractor_price_usd: "",
  wholesale_price_usd: "",
  bulk_price_usd: "",
  is_active: true,
  notes: "",
};

function buildSectionsFromPreset(categoryDb, basePrices = {}) {
  const preset = getDepotCategoryPreset(categoryDb);
  const rBase = Number(basePrices.retail || 0);
  const cBase = Number(basePrices.contractor || rBase);
  const wBase = Number(basePrices.wholesale || cBase);
  return (preset.sections || []).map((s, idx) => ({
    id: `sec-${Date.now()}-${idx}`,
    label: s.label,
    factor: String(s.factor),
    retail_usd: rBase > 0 ? String(round2(rBase * s.factor)) : "",
    contractor_usd: cBase > 0 ? String(round2(cBase * s.factor)) : "",
    wholesale_usd: wBase > 0 ? String(round2(wBase * s.factor)) : "",
  }));
}

export default function DepotMaterialFormModal({
  open,
  onClose,
  material = null,
  onSaved,
  actorEmail = "",
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");

  const [form, setForm] = useState(EMPTY_FORM);
  const [sections, setSections] = useState([]);
  const [imageFile, setImageFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const previewRef = useRef(null);
  const [saving, setSaving] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);

  const isEditing = Boolean(material?.id);

  useEffect(() => {
    if (!open) return;
    setImageFile(null);
    if (previewRef.current) {
      URL.revokeObjectURL(previewRef.current);
      previewRef.current = null;
    }
    if (material) {
      setForm({
        name: material.name || "",
        sku: material.sku || "",
        category: material.category || DEPOT_CATEGORIES[0].dbValue,
        spec: material.spec || "",
        brand: material.brand || "",
        supplier: material.supplier || "",
        image: material.image || "",
        base_unit: material.base_unit || "បាវ",
        bulk_unit: material.bulk_unit || "",
        units_per_bulk: String(material.units_per_bulk ?? 1),
        stock_qty: String(material.stock_qty ?? 0),
        low_stock_threshold: String(material.low_stock_threshold ?? 10),
        cost_usd: material.cost_usd != null ? String(material.cost_usd) : "",
        retail_price_usd:
          material.retail_price_usd != null ? String(material.retail_price_usd) : "",
        contractor_price_usd:
          material.contractor_price_usd != null ? String(material.contractor_price_usd) : "",
        wholesale_price_usd:
          material.wholesale_price_usd != null ? String(material.wholesale_price_usd) : "",
        bulk_price_usd:
          material.bulk_price_usd != null && material.bulk_price_usd !== ""
            ? String(material.bulk_price_usd)
            : "",
        is_active: material.is_active !== false,
        notes: material.notes || "",
      });
      setSections(
        Array.isArray(material.price_sections)
          ? material.price_sections.map((s, idx) => ({
              id: String(s.id || `sec-${idx}`),
              label: String(s.label || ""),
              factor: String(s.factor ?? 1),
              retail_usd: s.retail_usd != null ? String(s.retail_usd) : "",
              contractor_usd: s.contractor_usd != null ? String(s.contractor_usd) : "",
              wholesale_usd: s.wholesale_usd != null ? String(s.wholesale_usd) : "",
            }))
          : [],
      );
      setPreviewUrl(normalizeImageUrl(material.image || ""));
    } else {
      setForm(EMPTY_FORM);
      setSections([]);
      setPreviewUrl("");
    }
  }, [open, material]);

  useEffect(() => {
    return () => {
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    };
  }, []);

  const costNum = Number(form.cost_usd || 0);
  const retailNum = Number(form.retail_price_usd || 0);
  const contractorNum = Number(form.contractor_price_usd || 0);
  const wholesaleNum = Number(form.wholesale_price_usd || 0);
  const convNum = Math.max(0.01, Number(form.units_per_bulk || 1));

  const retailMarginPct =
    costNum > 0 && retailNum > 0
      ? Math.round(((retailNum - costNum) / retailNum) * 100)
      : null;
  const belowCostWarning =
    costNum > 0 &&
    ((retailNum > 0 && retailNum < costNum) ||
      (contractorNum > 0 && contractorNum < costNum) ||
      (wholesaleNum > 0 && wholesaleNum < costNum));

  const handleCategoryChange = (nextCategory) => {
    const preset = getDepotCategoryPreset(nextCategory);
    setForm((prev) => ({
      ...prev,
      category: nextCategory,
      // Auto-suggest units for new materials when switching category
      ...(!isEditing
        ? {
            base_unit: preset.base_unit,
            bulk_unit: preset.bulk_unit || "",
            units_per_bulk: String(preset.units_per_bulk || 1),
          }
        : {}),
    }));
  };

  const handleLoadCategoryPresetSections = () => {
    const preset = getDepotCategoryPreset(form.category);
    setForm((prev) => ({
      ...prev,
      base_unit: preset.base_unit,
      bulk_unit: preset.bulk_unit || prev.bulk_unit,
      units_per_bulk: String(preset.units_per_bulk || prev.units_per_bulk || 1),
    }));
    setSections(
      buildSectionsFromPreset(form.category, {
        retail: form.retail_price_usd,
        contractor: form.contractor_price_usd,
        wholesale: form.contractor_price_usd || form.retail_price_usd,
      }),
    );
  };

  // 1-Click Universal Measurement / Fraction Pricing Template (Weight, Length 0.5m–20m, Liquid, Volume, Pieces)
  const handleLoadQuickTemplate = (template) => {
    if (!template) return;
    const rBase = Number(form.retail_price_usd || 0);
    const cBase = Number(form.contractor_price_usd || rBase);
    const roundNice = (v) => (v > 0 ? Math.max(0.05, Math.ceil(v * 20) / 20) : 0);
    setForm((prev) => ({ ...prev, base_unit: template.base_unit || prev.base_unit }));
    setSections(
      (template.sections || []).map((t, idx) => {
        const mk = Number(t.markup ?? 1);
        const r = rBase > 0 ? roundNice(rBase * t.factor * mk) : "";
        const c =
          cBase > 0
            ? roundNice(cBase * t.factor * (t.factor < 1 ? Math.max(1, mk - 0.05) : mk))
            : "";
        return {
          id: `${template.id}-${Date.now()}-${idx}`,
          label: t.label,
          factor: String(t.factor),
          retail_usd: r !== "" ? String(round2(r)) : "",
          contractor_usd: c !== "" ? String(round2(c)) : "",
          wholesale_usd: c !== "" ? String(round2(c)) : "",
        };
      }),
    );
    triggerToast?.(
      isKm
        ? `បានបញ្ចូលគំរូ៖ ${template.km}`
        : `Applied template: ${template.en}`,
      "info",
    );
  };

  const handleAddCustomSection = () => {
    setSections((prev) => [
      ...prev,
      {
        id: `sec-${Date.now()}-${prev.length}`,
        label: "",
        factor: "1",
        retail_usd: form.retail_price_usd || "",
        contractor_usd: form.contractor_price_usd || form.retail_price_usd || "",
        wholesale_usd: form.wholesale_price_usd || form.contractor_price_usd || "",
      },
    ]);
  };

  const handleAutoCalcSectionsFromBase = () => {
    const r = Number(form.retail_price_usd || 0);
    const c = Number(form.contractor_price_usd || r);
    const w = Number(form.wholesale_price_usd || c);
    setSections((prev) =>
      prev.map((s) => {
        const f = Math.max(0.001, Number(s.factor || 1));
        return {
          ...s,
          retail_usd: r > 0 ? String(round2(r * f)) : s.retail_usd,
          contractor_usd: c > 0 ? String(round2(c * f)) : s.contractor_usd,
          wholesale_usd: w > 0 ? String(round2(w * f)) : s.wholesale_usd,
        };
      }),
    );
  };

  const handleImagePick = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const check = validateImageFile(file);
    if (!check.valid) {
      triggerToast?.(check.error, "error");
      return;
    }
    setImageFile(file);
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    const objUrl = URL.createObjectURL(file);
    previewRef.current = objUrl;
    setPreviewUrl(objUrl);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) {
      triggerToast?.(
        isKm ? "សូមបញ្ចូលឈ្មោះសម្ភារៈ!" : "Material name is required!",
        "error",
      );
      return;
    }
    setSaving(true);
    try {
      let imageUrl = form.image || "";
      if (imageFile) {
        const { url, error: upErr } = await depotApi.uploadMaterialImage(imageFile);
        if (upErr) {
          triggerToast?.(`Upload failed: ${upErr.message}`, "error");
          setSaving(false);
          return;
        }
        imageUrl = url;
      }

      const retailVal = Math.max(0, Number(form.retail_price_usd || 0));
      const contractorVal =
        form.contractor_price_usd !== ""
          ? Math.max(0, Number(form.contractor_price_usd))
          : retailVal;
      const wholesaleVal =
        form.wholesale_price_usd !== ""
          ? Math.max(0, Number(form.wholesale_price_usd))
          : contractorVal;

      const cleanSections = sections
        .filter((s) => String(s.label || "").trim() && Number(s.factor) > 0)
        .map((s, idx) => {
          const factor = Math.max(0.001, Number(s.factor || 1));
          const r =
            s.retail_usd !== "" ? Math.max(0, Number(s.retail_usd)) : round2(retailVal * factor);
          const c =
            s.contractor_usd !== "" ? Math.max(0, Number(s.contractor_usd)) : r;
          const w =
            s.wholesale_usd !== "" ? Math.max(0, Number(s.wholesale_usd)) : c;
          return {
            id: s.id || `sec-${idx}`,
            label: String(s.label).trim(),
            factor,
            retail_usd: r,
            contractor_usd: c,
            wholesale_usd: w,
          };
        });

      const payload = {
        name: form.name.trim(),
        sku: form.sku.trim() || null,
        category: form.category || DEPOT_CATEGORIES[0].dbValue,
        spec: form.spec.trim() || null,
        brand: form.brand.trim() || null,
        supplier: form.supplier.trim() || null,
        image: imageUrl || null,
        base_unit: form.base_unit.trim() || "បាវ",
        bulk_unit: form.bulk_unit.trim() || null,
        units_per_bulk: form.bulk_unit.trim()
          ? Math.max(0.01, Number(form.units_per_bulk || 1))
          : 1,
        stock_qty: Math.max(0, Number(form.stock_qty || 0)),
        low_stock_threshold: Math.max(0, Number(form.low_stock_threshold || 10)),
        cost_usd: Math.max(0, Number(form.cost_usd || 0)),
        retail_price_usd: retailVal,
        contractor_price_usd: contractorVal,
        wholesale_price_usd: wholesaleVal,
        bulk_price_usd:
          form.bulk_unit.trim() && form.bulk_price_usd !== ""
            ? Math.max(0, Number(form.bulk_price_usd))
            : null,
        price_sections: cleanSections,
        is_active: Boolean(form.is_active),
        notes: form.notes.trim() || null,
      };

      const { data, error } = isEditing
        ? await depotApi.updateMaterial(material.id, payload, actorEmail)
        : await depotApi.addMaterial(payload, actorEmail);

      if (error) {
        triggerToast?.(error.message || "Failed to save material", "error");
        return;
      }

      triggerToast?.(
        isEditing
          ? isKm
            ? "បានធ្វើបច្ចុប្បន្នភាពសម្ភារៈដោយជោគជ័យ!"
            : "Material updated!"
          : isKm
            ? "បានបន្ថែមសម្ភារៈថ្មីដោយជោគជ័យ!"
            : "Material added!",
        "success",
      );
      onSaved?.(data);
      onClose?.();
    } finally {
      setSaving(false);
    }
  };

  const activePreset = getDepotCategoryPreset(form.category);

  return (
    <>
    <Modal
      open={open}
      onClose={() => !saving && !scannerOpen && onClose?.()}
      title={
        isEditing
          ? isKm
            ? "កែប្រែសម្ភារៈសំណង់ — ដេប៉ូ សុខលាង"
            : "Edit Material — Sokleang Depot"
          : isKm
            ? "បន្ថែមសម្ភារៈសំណង់ថ្មី — ដេប៉ូ សុខលាង"
            : "Add Material — Sokleang Depot"
      }
      size="xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4 text-xs sm:text-sm">
        {/* Top Row: Optional WebP Photo + Core Info */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="relative h-36 rounded-2xl border-2 border-dashed border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center overflow-hidden cursor-pointer">
            <input
              type="file"
              accept="image/*"
              onChange={handleImagePick}
              className="absolute inset-0 opacity-0 cursor-pointer z-10"
            />
            {previewUrl ? (
              <img
                src={previewUrl}
                alt="Preview"
                className="w-full h-full object-contain p-2"
              />
            ) : (
              <div className="flex flex-col items-center gap-1.5 text-slate-400 text-center px-2">
                <FiUploadCloud size={26} />
                <span className="text-[11px] font-bold text-amber-600 dark:text-amber-400">
                  {isKm ? "រូបភាព (ជម្រើស)" : "Photo (Optional)"}
                </span>
              </div>
            )}
          </div>

          <div className="sm:col-span-2 space-y-3">
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                {isKm ? "ឈ្មោះសម្ភារៈ *" : "Material Name *"}
              </label>
              <input
                required
                type="text"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder={
                  isKm
                    ? "ឧ. ខ្សាច់ចាក់បេតុង / ថ្នាំលាប Jotun / ដែក SD390 12mm"
                    : "e.g. Coarse Sand / Jotun Paint / Rebar 12mm"
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-semibold outline-none focus:border-amber-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                  {isKm ? "ប្រភេទសម្ភារៈ" : "Category"}
                </label>
                <select
                  value={form.category}
                  onChange={(e) => handleCategoryChange(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-semibold outline-none focus:border-amber-500"
                >
                  {DEPOT_CATEGORIES.map((c) => (
                    <option key={c.dbValue} value={c.dbValue}>
                      {isKm ? c.km : `${c.en} (${c.km})`}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                  {isKm ? "ទំហំ / លក្ខណៈ (Spec)" : "Size / Spec"}
                </label>
                <input
                  type="text"
                  value={form.spec}
                  onChange={(e) => setForm({ ...form, spec: e.target.value })}
                  placeholder={activePreset.spec_hint || "50kg, 12mm, 1×2"}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white outline-none focus:border-amber-500"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Brand / SKU / Supplier */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div>
            <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
              {isKm ? "ម៉ាក / ក្រុមហ៊ុន (Brand)" : "Brand"}
            </label>
            <input
              type="text"
              value={form.brand}
              onChange={(e) => setForm({ ...form, brand: e.target.value })}
              placeholder="SCG, Camel, Chip Mong, V-Steel, Jotun"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 outline-none focus:border-amber-500"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
              {isKm ? "កូដទំនិញ / បាកូដ (SKU)" : "Item Code / Barcode"}
            </label>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={form.sku}
                onChange={(e) => setForm({ ...form, sku: e.target.value })}
                placeholder="CM-50, 8850123..."
                className="w-full min-w-0 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono outline-none focus:border-amber-500"
              />
              <button
                type="button"
                onClick={() => setScannerOpen(true)}
                title={isKm ? "ស្កេនបាកូដដោយកាមេរ៉ា" : "Scan Barcode with Camera"}
                className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-900 flex items-center justify-center shrink-0 transition cursor-pointer"
              >
                <FiCamera size={16} />
              </button>
            </div>
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
              {isKm ? "រោងចក្រ / អ្នកផ្គត់ផ្គង់" : "Supplier"}
            </label>
            <input
              type="text"
              value={form.supplier}
              onChange={(e) => setForm({ ...form, supplier: e.target.value })}
              placeholder={isKm ? "ឈ្មោះអ្នកផ្គត់ផ្គង់..." : "Supplier name..."}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 outline-none focus:border-amber-500"
            />
          </div>
        </div>

        {/* Base Unit & Stock (Spacious 2-row grid so Khmer labels never truncate!) */}
        <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-slate-800 dark:text-slate-100">
              {isKm
                ? "ឯកតាស្តុកគោល & ចំនួនស្តុកក្នុងដេប៉ូ"
                : "Base Inventory Unit & Yard Stock"}
            </span>
            {form.bulk_unit && (
              <span className="px-2 py-0.5 rounded-full bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-extrabold">
                1 {form.bulk_unit} = {convNum} {form.base_unit}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                {isKm ? "ឯកតាគោល (Base Unit)" : "Base Unit"}
              </label>
              <select
                value={form.base_unit}
                onChange={(e) => setForm({ ...form, base_unit: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-bold outline-none focus:border-amber-500"
              >
                {DEPOT_BASE_UNITS.map((u) => (
                  <option key={u.value} value={u.value}>
                    {isKm ? u.km : u.en}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                {isKm ? `ស្តុកបច្ចុប្បន្ន (${form.base_unit})` : `Current Stock (${form.base_unit})`}
              </label>
              <input
                type="number"
                step="any"
                min="0"
                value={form.stock_qty}
                onChange={(e) => setForm({ ...form, stock_qty: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-extrabold text-emerald-700 dark:text-emerald-400 outline-none focus:border-amber-500"
              />
            </div>
            <div>
              <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                {isKm ? "ព្រមានពេលស្តុកទាប ≤" : "Low Stock Alert ≤"}
              </label>
              <input
                type="number"
                step="any"
                min="0"
                value={form.low_stock_threshold}
                onChange={(e) =>
                  setForm({ ...form, low_stock_threshold: e.target.value })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-semibold outline-none focus:border-amber-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                {isKm ? "ឯកតាដុំគោល (Bulk — ជម្រើស)" : "Primary Bulk Unit (Optional)"}
              </label>
              <select
                value={form.bulk_unit}
                onChange={(e) => setForm({ ...form, bulk_unit: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-semibold outline-none focus:border-amber-500"
              >
                {DEPOT_BULK_UNITS.map((u) => (
                  <option key={u.value} value={u.value}>
                    {isKm ? u.km : u.en}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                {isKm ? `ចំនួន ${form.base_unit} ក្នុង ១ ឯកតាដុំ` : `${form.base_unit} per 1 Bulk`}
              </label>
              <input
                type="number"
                step="any"
                min="0.01"
                disabled={!form.bulk_unit}
                value={form.units_per_bulk}
                onChange={(e) => setForm({ ...form, units_per_bulk: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-bold outline-none disabled:opacity-40 focus:border-amber-500"
              />
            </div>
            <div>
              <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                {isKm
                  ? `តម្លៃពិសេស ១ ${form.bulk_unit || "ដុំ"} ($)`
                  : `Bulk Price / 1 ${form.bulk_unit || "Bulk"} ($)`}
              </label>
              <input
                type="number"
                step="any"
                min="0"
                disabled={!form.bulk_unit}
                value={form.bulk_price_usd}
                onChange={(e) => setForm({ ...form, bulk_price_usd: e.target.value })}
                placeholder={
                  retailNum > 0 && form.bulk_unit
                    ? `${(retailNum * convNum).toFixed(2)}`
                    : "Auto"
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-bold outline-none disabled:opacity-40 focus:border-amber-500"
              />
            </div>
          </div>
        </div>

        {/* Base Unit 3-Tier Pricing */}
        <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-slate-800 dark:text-slate-100">
              {isKm
                ? `តម្លៃគោល ($ USD ក្នុង ១ ${form.base_unit})`
                : `Base Pricing ($ USD per 1 ${form.base_unit})`}
            </span>
            {retailNum > 0 && (
              <span className="text-[11px] font-bold text-slate-500">
                {fmt(retailNum)} ≈ {fmtKHR(retailNum)}
                {retailMarginPct != null && (
                  <span
                    className={`ml-2 px-1.5 py-0.5 rounded ${
                      retailMarginPct < 0
                        ? "bg-rose-100 text-rose-700"
                        : "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                    }`}
                  >
                    {retailMarginPct}%
                  </span>
                )}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
                {isKm ? "ថ្លៃដើម ($)" : "Cost ($)"}
              </label>
              <input
                type="number"
                step="any"
                min="0"
                value={form.cost_usd}
                onChange={(e) => setForm({ ...form, cost_usd: e.target.value })}
                placeholder="0.00"
                className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold outline-none focus:border-slate-900 dark:focus:border-slate-400"
              />
            </div>
            <div>
              <label className="block text-[10.5px] font-bold text-slate-800 dark:text-slate-100 mb-1">
                {isKm ? "តម្លៃលក់រាយ ($) *" : "Retail Price ($) *"}
              </label>
              <input
                required
                type="number"
                step="any"
                min="0"
                value={form.retail_price_usd}
                onChange={(e) => setForm({ ...form, retail_price_usd: e.target.value })}
                placeholder="0.00"
                className="w-full px-2.5 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 font-extrabold text-slate-900 dark:text-white outline-none focus:border-slate-900 dark:focus:border-slate-300"
              />
            </div>
            <div>
              <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                {isKm ? "តម្លៃមេជាង ($)" : "Contractor Price ($)"}
              </label>
              <input
                type="number"
                step="any"
                min="0"
                value={form.contractor_price_usd}
                onChange={(e) =>
                  setForm({
                    ...form,
                    contractor_price_usd: e.target.value,
                    wholesale_price_usd: e.target.value,
                  })
                }
                placeholder={form.retail_price_usd || "0.00"}
                className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold outline-none focus:border-slate-900 dark:focus:border-slate-400"
              />
            </div>
          </div>

          {belowCostWarning && (
            <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs font-bold flex items-center gap-2">
              <FiAlertTriangle size={15} className="shrink-0" />
              {isKm
                ? "ព្រមាន៖ តម្លៃលក់ខ្លះទាបជាងថ្លៃដើម (ខាត)!"
                : "Warning: One or more selling tiers are below cost price!"}
            </div>
          )}
        </div>

        {/* MULTI-SECTION CUSTOM MEASUREMENT PRICING (1 m³, Truck, 1L/5L/18L Paint Bucket, 1 Ton, Roofing 3m/4m/6m, Tile Box!) */}
        <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                <FiSliders size={13} />
                {isKm
                  ? "កំណត់តម្លៃតាមផ្នែក / ប្រវែង / ទម្ងន់ (ឧ. 0.5m–20m, 0.5kg/1kg, ធុង 18L, 1m³)"
                  : "Custom Section / Measurement Pricing (e.g. 0.5m–20m, 0.5kg/1kg, 18L, 1m³)"}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {isKm
                  ? "ជ្រើសគំរូខ្នាតខាងក្រោម ឬបន្ថែមផ្នែកផ្ទាល់ខ្លួន — ពេលលក់ប្រព័ន្ធគណនា និងកាត់ស្តុកស្វ័យប្រវត្តិ។"
                  : "Pick any measurement preset below or add custom rows; sales auto-convert & deduct base stock."}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                small
                variant="secondary"
                onClick={handleLoadCategoryPresetSections}
              >
                <FiZap size={12} /> {isKm ? "គំរូតាមប្រភេទ" : "Category Preset"}
              </Button>
              {sections.length > 0 && retailNum > 0 && (
                <Button
                  type="button"
                  small
                  variant="secondary"
                  onClick={handleAutoCalcSectionsFromBase}
                >
                  {isKm ? "គណនាពីតម្លៃគោល" : "Auto-Fill $"}
                </Button>
              )}
              <Button type="button" small variant="secondary" onClick={handleAddCustomSection}>
                <FiPlus size={13} /> {isKm ? "បន្ថែមផ្នែក" : "Add Section"}
              </Button>
            </div>
          </div>

          {/* 1-Tap Quick Measurement Presets (Weight, Length 0.5m–20m, Paint/Liquid, Volume m³, Pieces) */}
          <div className="flex flex-wrap items-center gap-1.5">
            {Object.values(DEPOT_QUICK_SECTION_TEMPLATES).map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => handleLoadQuickTemplate(tpl)}
                className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-900 hover:text-white dark:hover:bg-white dark:hover:text-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 transition cursor-pointer"
              >
                {isKm ? tpl.km : tpl.en}
              </button>
            ))}
          </div>

          {sections.length > 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-x-auto bg-white dark:bg-slate-900">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[10.5px] font-bold text-slate-500">
                    <th className="p-2">{isKm ? "ឈ្មោះផ្នែក / ខ្នាត" : "Section / Unit Label"}</th>
                    <th className="p-2 w-24">
                      {isKm ? `គុណ (${form.base_unit})` : `× ${form.base_unit}`}
                    </th>
                    <th className="p-2 w-24">{isKm ? "រាយ ($)" : "Retail ($)"}</th>
                    <th className="p-2 w-24">{isKm ? "មេជាង ($)" : "Contr. ($)"}</th>
                    <th className="p-2 w-8"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {sections.map((sec, idx) => (
                    <tr key={sec.id}>
                      <td className="p-1.5">
                        <input
                          type="text"
                          value={sec.label}
                          onChange={(e) =>
                            setSections((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, label: e.target.value } : row,
                              ),
                            )
                          }
                          placeholder={isKm ? "ឧ. ១ ឡានតូច (2.5m³)" : "e.g. Small Truck 2.5m³"}
                          className="w-full px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-semibold"
                        />
                      </td>
                      <td className="p-1.5">
                        <input
                          type="number"
                          step="any"
                          min="0.001"
                          value={sec.factor}
                          onChange={(e) =>
                            setSections((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, factor: e.target.value } : row,
                              ),
                            )
                          }
                          className="w-full px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-bold text-center"
                        />
                      </td>
                      <td className="p-1.5">
                        <input
                          type="number"
                          step="any"
                          min="0"
                          value={sec.retail_usd}
                          onChange={(e) =>
                            setSections((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, retail_usd: e.target.value } : row,
                              ),
                            )
                          }
                          placeholder="0.00"
                          className="w-full px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-bold"
                        />
                      </td>
                      <td className="p-1.5">
                        <input
                          type="number"
                          step="any"
                          min="0"
                          value={sec.contractor_usd}
                          onChange={(e) =>
                            setSections((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? {
                                      ...row,
                                      contractor_usd: e.target.value,
                                      wholesale_usd: e.target.value,
                                    }
                                  : row,
                              ),
                            )
                          }
                          placeholder={sec.retail_usd || "0.00"}
                          className="w-full px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-bold"
                        />
                      </td>
                      <td className="p-1.5 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            setSections((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="text-rose-500 hover:text-rose-700 cursor-pointer p-1"
                        >
                          <FiTrash2 size={13} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Notes & Actions */}
        <div>
          <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
            {isKm ? "កំណត់ចំណាំ / ទីតាំងឃ្លាំង" : "Notes / Yard Location"}
          </label>
          <input
            type="text"
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
            placeholder={
              isKm
                ? "ឧ. ឃ្លាំងខាងក្រោយ ជួរទី ២..."
                : "e.g. Back yard bay 2..."
            }
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 outline-none focus:border-amber-500"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" type="button" onClick={onClose} disabled={saving}>
            {isKm ? "បោះបង់" : "Cancel"}
          </Button>
          <Button
            type="submit"
            disabled={saving}
            className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
          >
            {isEditing
              ? isKm
                ? "រក្សាទុកការកែប្រែ"
                : "Update Material"
              : isKm
                ? "បន្ថែមសម្ភារៈ"
                : "Save Material"}
          </Button>
        </div>
      </form>
    </Modal>

    <Suspense fallback={null}>
      {scannerOpen && (
        <BarcodeScanner
          brandTitle="SOKLEANG"
          brandAccent="DEPOT"
          brandAccentColor="#f59e0b"
          onScanSuccess={(code) => {
            const clean = String(code || "").trim();
            setForm((prev) => ({ ...prev, sku: clean }));
            setScannerOpen(false);
            triggerToast?.(
              isKm ? `បានស្កេនកូដ៖ ${clean}` : `Scanned SKU: ${clean}`,
              "success",
            );
          }}
          onClose={() => setScannerOpen(false)}
        />
      )}
    </Suspense>
    </>
  );
}
