import { useState, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { FiPlus, FiTrash2, FiRotateCcw, FiMapPin, FiChevronDown, FiChevronUp } from "react-icons/fi";
import Button from "../../../shared/components/ui/Button";
import { DEFAULT_PREY_VENG_ZONE_FEES, round2 } from "../utils/depot";
import { fmtKHR } from "../../../shared/utils/currency";
import { loadProvinceDistricts } from "./CambodiaLocationPicker";

/**
 * Reusable Customizable Delivery Fee Places Editor for Sokleang Depot.
 * Lets the owner:
 *  - Add ANY nearby commune, village, local market, or neighboring district with custom fee ($)
 *  - Pick nearby Prey Veng communes in 1 tap from the bundled geo dataset
 *  - Rename any place & edit any fee inline
 *  - Delete districts the depot doesn't deliver to
 *  - Restore / load Prey Veng 13 default districts anytime
 */
export default function DepotDeliveryZonesEditor({
  zones = {},
  onChange,
  compact = false,
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");

  const [newNameKm, setNewNameKm] = useState("");
  const [newNameEn, setNewNameEn] = useState("");
  const [newFeeUsd, setNewFeeUsd] = useState("3");

  // Optional 1-click Prey Veng Commune Picker (lazy-loads prey_veng.json only when opened!)
  const [geoOpen, setGeoOpen] = useState(false);
  const [geoDistricts, setGeoDistricts] = useState([]);
  const [geoLoading, setGeoLoading] = useState(false);
  const [selectedDistrictCode, setSelectedDistrictCode] = useState("");
  const [geoFeeUsd, setGeoFeeUsd] = useState("3");

  const toggleGeoPicker = async () => {
    const next = !geoOpen;
    setGeoOpen(next);
    if (next && geoDistricts.length === 0) {
      setGeoLoading(true);
      try {
        const data = await loadProvinceDistricts("prey_veng");
        const list = Array.isArray(data?.districts) ? data.districts : [];
        setGeoDistricts(list);
        if (list[0]) setSelectedDistrictCode(String(list[0].c));
      } catch {
        triggerToast?.(
          isKm ? "មិនអាចផ្ទុកបញ្ជីឃុំបានទេ" : "Failed to load communes list",
          "error",
        );
      } finally {
        setGeoLoading(false);
      }
    }
  };

  const activeDistrict = useMemo(
    () => geoDistricts.find((d) => String(d.c) === String(selectedDistrictCode)) || null,
    [geoDistricts, selectedDistrictCode],
  );

  // Order entries cleanly: Custom local places first, then 4-digit districts, then "other" last
  const orderedEntries = useMemo(() => {
    const list = Object.entries(zones || {}).filter(([, v]) => v && typeof v === "object");
    const customPlaces = list.filter(([k]) => k !== "other" && !/^\d{4}$/.test(k));
    const districtPlaces = list.filter(([k]) => /^\d{4}$/.test(k));
    const otherEntry = list.find(([k]) => k === "other") || [
      "other",
      DEFAULT_PREY_VENG_ZONE_FEES.other,
    ];
    return [...customPlaces, ...districtPlaces, otherEntry];
  }, [zones]);

  const handleAddCustomPlace = (e) => {
    e?.preventDefault?.();
    const cleanKm = newNameKm.trim();
    if (!cleanKm) {
      triggerToast?.(
        isKm ? "សូមវាយឈ្មោះទីតាំង (ឃុំ / ភូមិ / តំបន់)!" : "Enter a place name first!",
        "warning",
      );
      return;
    }
    const key = `loc-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const fee = Math.max(0, round2(Number(newFeeUsd || 0)));
    onChange?.({
      ...zones,
      [key]: {
        nameKm: cleanKm,
        nameEn: newNameEn.trim() || cleanKm,
        feeUsd: fee,
      },
    });
    setNewNameKm("");
    setNewNameEn("");
    triggerToast?.(
      isKm ? `បានបន្ថែម "${cleanKm}" ($${fee}) — សូមចុចរក្សាទុក!` : `Added "${cleanKm}" ($${fee}) — click Save!`,
      "info",
    );
  };

  const handleQuickAddCommune = (commune) => {
    if (!commune) return;
    const kmLabel = `${commune.t || "ឃុំ"}${commune.km}`;
    const enLabel = `${commune.en}${activeDistrict ? ` (${activeDistrict.en})` : ""}`;
    const key = `cm-${commune.c || Date.now()}`;
    const fee = Math.max(0, round2(Number(geoFeeUsd || 0)));
    onChange?.({
      ...zones,
      [key]: {
        nameKm: kmLabel,
        nameEn: enLabel,
        feeUsd: fee,
      },
    });
    triggerToast?.(
      isKm ? `បានបន្ថែម ${kmLabel} ($${fee})` : `Added ${kmLabel} ($${fee})`,
      "success",
    );
  };

  const handleFieldChange = (code, field, value) => {
    const existing = zones[code] || DEFAULT_PREY_VENG_ZONE_FEES[code] || {
      nameKm: "",
      nameEn: "",
      feeUsd: 0,
    };
    onChange?.({
      ...zones,
      [code]: {
        ...existing,
        [field]: value,
      },
    });
  };

  const handleDeletePlace = (code) => {
    if (code === "other") return;
    const next = { ...zones };
    delete next[code];
    onChange?.(next);
  };

  const handleLoadPreyVengDefaults = () => {
    onChange?.({
      ...DEFAULT_PREY_VENG_ZONE_FEES,
      ...zones,
    });
    triggerToast?.(
      isKm ? "បានទាញបញ្ចូលស្រុកទាំង ១៣ នៃខេត្តព្រៃវែង!" : "Loaded all 13 Prey Veng districts!",
      "info",
    );
  };

  const handleKeepCustomOnly = () => {
    const next = {
      other: zones.other || DEFAULT_PREY_VENG_ZONE_FEES.other,
    };
    for (const [k, v] of Object.entries(zones || {})) {
      if (k !== "other" && !/^\d{4}$/.test(k)) {
        next[k] = v;
      }
    }
    onChange?.(next);
    triggerToast?.(
      isKm ? "បានលុបស្រុកឆ្ងាយៗ — ទុកតែទីតាំងជិតផ្ទាល់ខ្លួន!" : "Cleared default districts — kept custom local places!",
      "info",
    );
  };

  return (
    <div className="space-y-3.5">
      {/* Add Custom Nearby Place Form */}
      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
            <FiPlus size={13} />
            {isKm
              ? "បន្ថែមទីតាំងដឹកជិតៗ (ឃុំ / ភូមិ / ផ្សារ / ស្រុកជិតខាង)"
              : "Add Custom Delivery Place (Commune / Village / Nearby Area)"}
          </span>
          <button
            type="button"
            onClick={toggleGeoPicker}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:border-slate-900 dark:hover:border-slate-400 cursor-pointer"
          >
            <FiMapPin size={11} />
            {isKm ? "ជ្រើសឃុំពីខេត្តព្រៃវែង" : "Pick Prey Veng Communes"}
            {geoOpen ? <FiChevronUp size={12} /> : <FiChevronDown size={12} />}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 text-xs">
          <input
            type="text"
            value={newNameKm}
            onChange={(e) => setNewNameKm(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleAddCustomPlace(e)}
            placeholder={
              isKm
                ? "ឈ្មោះទីតាំង (ឧ. ឃុំដូនកឹង, ភូមិស្វាយជ្រុំ, ជិតដេប៉ូ <3km)"
                : "Place name (e.g. Doun Koeng Commune, Nearby <3km)"
            }
            className="sm:col-span-6 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs font-semibold outline-none focus:border-slate-900 dark:focus:border-slate-400"
          />
          <input
            type="text"
            value={newNameEn}
            onChange={(e) => setNewNameEn(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleAddCustomPlace(e)}
            placeholder={isKm ? "ឈ្មោះអង់គ្លេស (ជម្រើស)" : "English / Keyword (opt)"}
            className="sm:col-span-3 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs outline-none focus:border-slate-900 dark:focus:border-slate-400"
          />
          <div className="sm:col-span-3 flex items-center gap-1.5">
            <div className="relative flex-1 min-w-0">
              <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 font-bold">
                $
              </span>
              <input
                type="number"
                step="0.5"
                min="0"
                value={newFeeUsd}
                onChange={(e) => setNewFeeUsd(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleAddCustomPlace(e)}
                className="w-full pl-6 pr-2 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs font-extrabold text-right outline-none focus:border-slate-900 dark:focus:border-slate-400"
              />
            </div>
            <Button
              type="button"
              small
              onClick={handleAddCustomPlace}
              className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900 shrink-0"
            >
              <FiPlus size={14} /> {isKm ? "បន្ថែម" : "Add"}
            </Button>
          </div>
        </div>

        {/* Optional 1-Tap Prey Veng Commune Picker */}
        {geoOpen && (
          <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 space-y-2">
            {geoLoading ? (
              <div className="text-[11px] text-slate-400 py-2">
                {isKm ? "កំពុងផ្ទុកបញ្ជីស្រុក និងឃុំខេត្តព្រៃវែង..." : "Loading Prey Veng communes..."}
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <select
                    value={selectedDistrictCode}
                    onChange={(e) => setSelectedDistrictCode(e.target.value)}
                    className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs font-bold outline-none"
                  >
                    {geoDistricts.map((d) => (
                      <option key={d.c} value={d.c}>
                        {d.t || "ស្រុក"}
                        {d.km} ({d.en})
                      </option>
                    ))}
                  </select>
                  <div className="flex items-center gap-1 text-[11px] font-bold text-slate-500">
                    <span>{isKm ? "ថ្លៃដឹកកំណត់ ($):" : "Default Fee ($):"}</span>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={geoFeeUsd}
                      onChange={(e) => setGeoFeeUsd(e.target.value)}
                      className="w-16 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-right font-extrabold"
                    />
                  </div>
                </div>
                {activeDistrict && (
                  <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto custom-scroll py-0.5">
                    {(activeDistrict.communes || []).map((cm) => {
                      const alreadyAdded = Boolean(zones[`cm-${cm.c}`]);
                      return (
                        <button
                          key={cm.c}
                          type="button"
                          onClick={() => handleQuickAddCommune(cm)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                            alreadyAdded
                              ? "bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-500/15 dark:border-emerald-500/30 dark:text-emerald-300"
                              : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-900 hover:text-white dark:hover:bg-white dark:hover:text-slate-900"
                          }`}
                        >
                          {alreadyAdded ? "✓ " : "+ "}
                          {cm.t || "ឃុំ"}
                          {cm.km}
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* Quick Preset Utilities */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="font-bold text-slate-500">
          {isKm
            ? `ទីតាំងសរុប ${orderedEntries.length} (ទីតាំងជិត/ឃុំ ត្រូវបានផ្គូផ្គងមុនស្រុកស្វ័យប្រវត្តិ)`
            : `${orderedEntries.length} places configured (specific local places match before broad districts)`}
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleLoadPreyVengDefaults}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold cursor-pointer"
          >
            <FiRotateCcw size={11} />
            {isKm ? "ទាញស្រុក ១៣ ព្រៃវែង" : "Load Prey Veng 13"}
          </button>
          <button
            type="button"
            onClick={handleKeepCustomOnly}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 font-bold cursor-pointer"
          >
            <FiTrash2 size={11} />
            {isKm ? "លុបស្រុកឆ្ងាយៗ" : "Clear Default Districts"}
          </button>
        </div>
      </div>

      {/* Editable Places Grid */}
      <div
        className={`grid grid-cols-1 ${
          compact ? "sm:grid-cols-2 max-h-[40vh] overflow-y-auto custom-scroll pr-1" : "sm:grid-cols-2 lg:grid-cols-3"
        } gap-2`}
      >
        {orderedEntries.map(([code, meta]) => {
          const isOther = code === "other";
          const isCustom = !isOther && !/^\d{4}$/.test(code);
          const feeVal = meta?.feeUsd ?? 0;
          const numVal = Math.max(0, Number(feeVal || 0));

          return (
            <div
              key={code}
              className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border ${
                isOther
                  ? "bg-slate-100/80 dark:bg-slate-950 border-slate-300 dark:border-slate-700"
                  : isCustom
                    ? "bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700"
                    : "bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800"
              }`}
            >
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex items-center gap-1.5">
                  {isCustom && (
                    <span className="px-1.5 py-0.5 rounded bg-slate-900 text-white dark:bg-white dark:text-slate-900 text-[9px] font-extrabold shrink-0">
                      {isKm ? "ជិត" : "LOCAL"}
                    </span>
                  )}
                  <input
                    type="text"
                    value={meta?.nameKm || ""}
                    onChange={(e) => handleFieldChange(code, "nameKm", e.target.value)}
                    aria-label="Place name"
                    className="w-full min-w-0 bg-transparent text-xs font-bold text-slate-900 dark:text-white outline-none border-b border-transparent focus:border-slate-400 truncate"
                  />
                </div>
                <div className="text-[10.5px] text-slate-400 truncate">
                  {meta?.nameEn && meta.nameEn !== meta.nameKm ? `${meta.nameEn} • ` : ""}
                  {fmtKHR(numVal)}
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <span className="text-xs font-bold text-slate-400">$</span>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={feeVal}
                  onChange={(e) => handleFieldChange(code, "feeUsd", e.target.value)}
                  className="w-16 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-right text-base sm:text-xs font-extrabold text-slate-900 dark:text-white outline-none focus:border-slate-900 dark:focus:border-slate-400"
                />
                {!isOther && (
                  <button
                    type="button"
                    onClick={() => handleDeletePlace(code)}
                    title={isKm ? "លុបទីតាំងនេះ" : "Remove place"}
                    className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/15 cursor-pointer"
                  >
                    <FiTrash2 size={13} />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
