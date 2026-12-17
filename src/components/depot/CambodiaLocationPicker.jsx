import { useState, useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { FiMapPin, FiSearch, FiX } from "react-icons/fi";

// In-memory lazy cache: 0 KB on initial app startup, 0 Supabase queries!
let provincesCache = null;
const provinceDetailsCache = new Map();

export async function loadCambodiaProvinces() {
  if (provincesCache) return provincesCache;
  const res = await fetch("/data/kh-geo/provinces.json");
  if (!res.ok) throw new Error("Failed to load provinces list");
  provincesCache = await res.json();
  return provincesCache;
}

export async function loadProvinceDistricts(provinceId = "prey_veng") {
  if (provinceDetailsCache.has(provinceId)) {
    return provinceDetailsCache.get(provinceId);
  }
  const res = await fetch(`/data/kh-geo/${encodeURIComponent(provinceId)}.json`);
  if (!res.ok) throw new Error(`Failed to load ${provinceId}`);
  const data = await res.json();
  provinceDetailsCache.set(provinceId, data);
  return data;
}

export function formatCambodiaAddress({
  province,
  district,
  commune,
  village,
  detailNote = "",
  lang = "km",
}) {
  const isKm = (lang || "km").toLowerCase().startsWith("km");
  const parts = [];
  if (detailNote && detailNote.trim()) parts.push(detailNote.trim());
  if (village) {
    parts.push(isKm ? `ភូមិ${village[0]}` : `${village[1]} Village`);
  }
  if (commune) {
    parts.push(
      isKm
        ? `${commune.t || "ឃុំ"}${commune.km}`
        : `${commune.en} Commune`,
    );
  }
  if (district) {
    parts.push(
      isKm
        ? `${district.t || "ស្រុក"}${district.km}`
        : `${district.en} District`,
    );
  }
  if (province) {
    parts.push(isKm ? province.km : province.en);
  }
  return parts.join(", ");
}

/**
 * Reusable Cambodia Administrative Location Selector (Province -> District -> Commune -> Village)
 * Defaults to Prey Veng Province (13 districts/krong, 116 communes, 1,149 villages),
 * with instant switch to all 25 provinces and fast village/commune search.
 */
export default function CambodiaLocationPicker({
  value = "",
  onChange,
  onSelectMeta,
  defaultProvinceId = "prey_veng",
  label,
  compact = false,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");

  const [provinces, setProvinces] = useState(() => provincesCache || []);
  const [provinceId, setProvinceId] = useState(defaultProvinceId);
  const [districts, setDistricts] = useState(
    () => provinceDetailsCache.get(defaultProvinceId) || [],
  );
  const [loadingGeo, setLoadingGeo] = useState(false);

  const [districtCode, setDistrictCode] = useState("");
  const [communeCode, setCommuneCode] = useState("");
  const [villageIdx, setVillageIdx] = useState("");
  const [detailNote, setDetailNote] = useState("");
  const [quickQuery, setQuickQuery] = useState("");
  const [pickerExpanded, setPickerExpanded] = useState(!compact);

  useEffect(() => {
    let active = true;
    loadCambodiaProvinces()
      .then((list) => {
        if (active) setProvinces(list || []);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!provinceId) return;
    let active = true;
    setLoadingGeo(!provinceDetailsCache.has(provinceId));
    loadProvinceDistricts(provinceId)
      .then((list) => {
        if (active) {
          setDistricts(list || []);
          setLoadingGeo(false);
        }
      })
      .catch(() => {
        if (active) setLoadingGeo(false);
      });
    return () => {
      active = false;
    };
  }, [provinceId]);

  const activeProvince = useMemo(
    () => provinces.find((p) => p.id === provinceId) || null,
    [provinces, provinceId],
  );
  const activeDistrict = useMemo(
    () => districts.find((d) => d.c === districtCode) || null,
    [districts, districtCode],
  );
  const communes = useMemo(() => activeDistrict?.m || [], [activeDistrict]);
  const activeCommune = useMemo(
    () => communes.find((cm) => cm.c === communeCode) || null,
    [communes, communeCode],
  );
  const villages = useMemo(() => activeCommune?.v || [], [activeCommune]);
  const activeVillage =
    villageIdx !== "" && villages[Number(villageIdx)]
      ? villages[Number(villageIdx)]
      : null;

  // Fast instant village/commune search across the active province (runs in <1ms)
  const searchResults = useMemo(() => {
    const q = quickQuery.trim().toLowerCase();
    if (q.length < 2 || !districts.length) return [];
    const matches = [];
    for (const d of districts) {
      for (const cm of d.m || []) {
        const cmMatch =
          cm.km.toLowerCase().includes(q) || cm.en.toLowerCase().includes(q);
        for (let vi = 0; vi < (cm.v || []).length; vi += 1) {
          const v = cm.v[vi];
          const vMatch =
            v[0].toLowerCase().includes(q) || v[1].toLowerCase().includes(q);
          if (vMatch || cmMatch) {
            matches.push({
              district: d,
              commune: cm,
              village: v,
              villageIdx: String(vi),
            });
            if (matches.length >= 12) return matches;
          }
        }
      }
    }
    return matches;
  }, [quickQuery, districts]);

  const emitFormatted = (next) => {
    const resolvedProvince = next.province ?? activeProvince;
    const resolvedDistrict = next.district !== undefined ? next.district : activeDistrict;
    const resolvedCommune = next.commune !== undefined ? next.commune : activeCommune;
    const resolvedVillage = next.village !== undefined ? next.village : activeVillage;
    const formatted = formatCambodiaAddress({
      province: resolvedProvince,
      district: resolvedDistrict,
      commune: resolvedCommune,
      village: resolvedVillage,
      detailNote: next.detailNote !== undefined ? next.detailNote : detailNote,
      lang: "km",
    });
    if (formatted) {
      onChange?.(formatted);
      onSelectMeta?.({
        province: resolvedProvince,
        district: resolvedDistrict,
        commune: resolvedCommune,
        village: resolvedVillage,
        formatted,
      });
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
          <FiMapPin size={12} className="text-amber-600 dark:text-amber-400" />
          {label || (isKm ? "ទីតាំង (ខេត្ត / ស្រុក / ឃុំ / ភូមិ)" : "Location (Province / District / Commune / Village)")}
        </label>
        {compact && (
          <button
            type="button"
            onClick={() => setPickerExpanded((v) => !v)}
            className="text-[11px] font-bold text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
          >
            {pickerExpanded
              ? isKm
                ? "បង្រួមបញ្ជីទីតាំង"
                : "Hide location picker"
              : isKm
                ? "ជ្រើសភូមិ / ឃុំ / ស្រុក"
                : "Select Village / Commune"}
          </button>
        )}
      </div>

      {/* Final editable address string (supports manual tweak + displays chosen official location) */}
      <div className="relative">
        <input
          type="text"
          value={value}
          onChange={(e) => {
            onChange?.(e.target.value);
            onSelectMeta?.({
              province: activeProvince,
              district: null,
              commune: null,
              village: null,
              formatted: e.target.value,
            });
          }}
          placeholder={
            isKm
              ? "ជ្រើសខាងក្រោម ឬវាយទីតាំងការដ្ឋាន (ឧ. ភូមិ..., ឃុំ..., ស្រុក..., ខេត្តព្រៃវែង)"
              : "Pick below or type address (Village, Commune, District, Prey Veng)"
          }
          className="w-full px-3 py-2 pr-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm font-semibold text-slate-900 dark:text-white outline-none focus:border-amber-500"
        />
        {value && (
          <button
            type="button"
            onClick={() => {
              onChange?.("");
              setDistrictCode("");
              setCommuneCode("");
              setVillageIdx("");
              setDetailNote("");
              onSelectMeta?.({
                province: null,
                district: null,
                commune: null,
                village: null,
                formatted: "",
              });
            }}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
            title={isKm ? "សម្អាតទីតាំង" : "Clear location"}
          >
            <FiX size={14} />
          </button>
        )}
      </div>

      {pickerExpanded && (
        <div className="p-3 rounded-xl bg-amber-50/50 dark:bg-slate-950 border border-amber-200/80 dark:border-slate-800 space-y-2.5">
          {/* Quick Village/Commune Search across active province */}
          <div className="relative">
            <FiSearch
              size={13}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="text"
              value={quickQuery}
              onChange={(e) => setQuickQuery(e.target.value)}
              placeholder={
                isKm
                  ? `ស្វែងរកឈ្មោះភូមិ ឬឃុំរហ័សក្នុង ${activeProvince?.km || "ខេត្តព្រៃវែង"}...`
                  : `Quick search village or commune in ${activeProvince?.en || "Prey Veng"}...`
              }
              className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs outline-none focus:border-amber-500"
            />
            {searchResults.length > 0 && (
              <div className="absolute z-30 left-0 right-0 mt-1 max-h-48 overflow-y-auto custom-scroll rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-lg divide-y divide-slate-100 dark:divide-slate-800">
                {searchResults.map((m, idx) => (
                  <button
                    key={`${m.commune.c}-${m.villageIdx}-${idx}`}
                    type="button"
                    onClick={() => {
                      setDistrictCode(m.district.c);
                      setCommuneCode(m.commune.c);
                      setVillageIdx(m.villageIdx);
                      setQuickQuery("");
                      emitFormatted({
                        district: m.district,
                        commune: m.commune,
                        village: m.village,
                      });
                    }}
                    className="w-full text-left px-3 py-2 hover:bg-amber-50 dark:hover:bg-amber-500/15 text-xs cursor-pointer"
                  >
                    <div className="font-bold text-slate-900 dark:text-white">
                      ភូមិ{m.village[0]}{" "}
                      <span className="font-normal text-slate-400">({m.village[1]})</span>
                    </div>
                    <div className="text-[10.5px] text-slate-500">
                      {m.commune.t}{m.commune.km} • {m.district.t}{m.district.km} • {activeProvince?.km}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* 4-Level Official Cascading Dropdowns */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            {/* 1. Province */}
            <div>
              <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                {isKm ? "ខេត្ត / រាជធានី" : "Province"}
              </label>
              <select
                value={provinceId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setProvinceId(nextId);
                  setDistrictCode("");
                  setCommuneCode("");
                  setVillageIdx("");
                  const nextProv = provinces.find((p) => p.id === nextId);
                  if (nextProv) {
                    emitFormatted({
                      province: nextProv,
                      district: null,
                      commune: null,
                      village: null,
                    });
                  }
                }}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold outline-none focus:border-amber-500"
              >
                {provinces.map((p) => (
                  <option key={p.id} value={p.id}>
                    {isKm ? p.km : `${p.en} (${p.km})`}
                  </option>
                ))}
              </select>
            </div>

            {/* 2. District */}
            <div>
              <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                {isKm
                  ? `ស្រុក / ក្រុង (${districts.length})`
                  : `District (${districts.length})`}
              </label>
              <select
                value={districtCode}
                disabled={loadingGeo}
                onChange={(e) => {
                  const code = e.target.value;
                  setDistrictCode(code);
                  setCommuneCode("");
                  setVillageIdx("");
                  const d = districts.find((x) => x.c === code) || null;
                  emitFormatted({ district: d, commune: null, village: null });
                }}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold outline-none focus:border-amber-500"
              >
                <option value="">
                  {loadingGeo
                    ? isKm
                      ? "កំពុងទាញ..."
                      : "Loading..."
                    : isKm
                      ? "-- ជ្រើសស្រុក/ក្រុង --"
                      : "-- Select District --"}
                </option>
                {districts.map((d) => (
                  <option key={d.c} value={d.c}>
                    {isKm ? `${d.t}${d.km}` : `${d.en} (${d.km})`}
                  </option>
                ))}
              </select>
            </div>

            {/* 3. Commune */}
            <div>
              <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                {isKm
                  ? `ឃុំ / សង្កាត់ (${communes.length})`
                  : `Commune (${communes.length})`}
              </label>
              <select
                value={communeCode}
                disabled={!activeDistrict}
                onChange={(e) => {
                  const code = e.target.value;
                  setCommuneCode(code);
                  setVillageIdx("");
                  const cm = communes.find((x) => x.c === code) || null;
                  emitFormatted({ commune: cm, village: null });
                }}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold outline-none disabled:opacity-50 focus:border-amber-500"
              >
                <option value="">
                  {isKm ? "-- ជ្រើសឃុំ/សង្កាត់ --" : "-- Select Commune --"}
                </option>
                {communes.map((cm) => (
                  <option key={cm.c} value={cm.c}>
                    {isKm ? `${cm.t}${cm.km}` : `${cm.en} (${cm.km})`}
                  </option>
                ))}
              </select>
            </div>

            {/* 4. Village */}
            <div>
              <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                {isKm ? `ភូមិ (${villages.length})` : `Village (${villages.length})`}
              </label>
              <select
                value={villageIdx}
                disabled={!activeCommune}
                onChange={(e) => {
                  const idx = e.target.value;
                  setVillageIdx(idx);
                  const v = idx !== "" ? villages[Number(idx)] : null;
                  emitFormatted({ village: v });
                }}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold outline-none disabled:opacity-50 focus:border-amber-500"
              >
                <option value="">{isKm ? "-- ជ្រើសភូមិ --" : "-- Select Village --"}</option>
                {villages.map((v, idx) => (
                  <option key={`${activeCommune?.c}-${idx}`} value={String(idx)}>
                    {isKm ? `ភូមិ${v[0]}` : `${v[1]} (${v[0]})`}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Optional House / Road / Landmark Detail */}
          <input
            type="text"
            value={detailNote}
            onChange={(e) => {
              const nextNote = e.target.value;
              setDetailNote(nextNote);
              if (activeProvince || activeDistrict || activeCommune || activeVillage) {
                emitFormatted({ detailNote: nextNote });
              }
            }}
            placeholder={
              isKm
                ? "ចំណាំបន្ថែម (ជម្រើស៖ ផ្ទះលេខ / ផ្លូវជាតិ / ជិតវត្ត / ជិតផ្សារ...)"
                : "Landmark / road note (optional: near market, road #...)"
            }
            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs outline-none focus:border-amber-500"
          />
        </div>
      )}
    </div>
  );
}
