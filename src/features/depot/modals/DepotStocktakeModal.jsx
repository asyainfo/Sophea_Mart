import { useState, useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { FiClipboard, FiSearch, FiCheck, FiAlertTriangle } from "react-icons/fi";
import Modal from "../../../shared/components/ui/Modal";
import Button from "../../../shared/components/ui/Button";
import { DEPOT_CATEGORIES } from "../data/depotCategories";
import { depotApi } from "../services/depotApi";
import { round2 } from "../utils/depot";
import { fmt } from "../../../shared/utils/currency";

/**
 * Mobile-Friendly Physical Yard Stocktake Modal for Sokleang Depot.
 * Walk around the yard with a phone, enter actual counted bags/bars/m³, see exact
 * shortage/surplus variance & dollar value impact, and sync adjustments in 1 tap.
 */
export default function DepotStocktakeModal({
  open,
  onClose,
  materials = [],
  actorEmail = "",
  onSuccess,
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");

  const [search, setSearch] = useState("");
  const [catFilter, setCatFilter] = useState("all");
  const [countsMap, setCountsMap] = useState({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSearch("");
    setCatFilter("all");
    setCountsMap({});
  }, [open]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return materials.filter((m) => {
      if (catFilter !== "all" && m.category !== catFilter) return false;
      if (!q) return true;
      return `${m.name || ""} ${m.sku || ""} ${m.spec || ""} ${m.category || ""}`
        .toLowerCase()
        .includes(q);
    });
  }, [materials, search, catFilter]);

  const changes = useMemo(() => {
    const list = [];
    let netValueDiff = 0;
    for (const m of materials) {
      const raw = countsMap[m.id];
      if (raw === undefined || raw === "") continue;
      const actual = round2(Math.max(0, Number(raw)));
      const system = round2(Number(m.stock_qty || 0));
      const diff = round2(actual - system);
      if (Math.abs(diff) > 0.001) {
        const valDiff = round2(diff * Number(m.cost_usd || 0));
        netValueDiff = round2(netValueDiff + valDiff);
        list.push({
          materialId: m.id,
          name: m.name,
          unit: m.base_unit,
          systemQty: system,
          nextQty: actual,
          diff,
          valDiff,
        });
      }
    }
    return { list, netValueDiff };
  }, [materials, countsMap]);

  const handleApply = async () => {
    if (!changes.list.length || saving) return;
    setSaving(true);
    try {
      const { updatedCount, error } = await depotApi.applyYardStocktake(
        changes.list,
        actorEmail,
      );
      if (error) {
        triggerToast?.(error.message || "Stocktake failed", "error");
        return;
      }
      triggerToast?.(
        isKm
          ? `បានកែតម្រូវស្តុកឃ្លាំងជាក់ស្តែង ${updatedCount} មុខរួចរាល់!`
          : `Applied physical yard count for ${updatedCount} material(s)!`,
        "success",
      );
      onSuccess?.();
      onClose?.();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => !saving && onClose?.()}
      size="xl"
      title={isKm ? "រាប់ស្តុកឃ្លាំងដេប៉ូជាក់ស្តែង (Yard Stocktake)" : "Depot Physical Yard Stocktake"}
      subtitle={
        isKm
          ? "បញ្ចូលចំនួនស្តុករាប់ជាក់ស្តែងក្នុងឃ្លាំង — ប្រព័ន្ធគណនាភាពខុសគ្នា (លើស/បាត់) និងតម្លៃដោយស្វ័យប្រវត្តិ"
          : "Enter actual physical counts in the yard — system computes shortage/surplus variance & adjusts in 1 tap"
      }
    >
      <div className="space-y-3.5 text-xs sm:text-sm">
        {/* Filter Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
          <div className="sm:col-span-7 relative">
            <FiSearch size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={isKm ? "ស្វែងរក ស៊ីម៉ង់ត៍ ដែក ខ្សាច់ ទុយោ..." : "Filter material..."}
              className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-xs outline-none"
            />
          </div>
          <select
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value)}
            className="sm:col-span-5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-xs font-bold outline-none"
          >
            <option value="all">{isKm ? "ប្រភេទទាំងអស់" : "All Categories"}</option>
            {DEPOT_CATEGORIES.map((c) => (
              <option key={c.dbValue} value={c.dbValue}>
                {isKm ? c.km : c.en}
              </option>
            ))}
          </select>
        </div>

        {/* Variance Banner */}
        {changes.list.length > 0 && (
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <FiAlertTriangle className="text-amber-500" size={14} />
              {isKm
                ? `មានការកែតម្រូវ ${changes.list.length} មុខ`
                : `${changes.list.length} item(s) have variance`}
            </span>
            <span
              className={`font-black tabular-nums ${
                changes.netValueDiff < 0
                  ? "text-rose-600 dark:text-rose-400"
                  : "text-emerald-600 dark:text-emerald-400"
              }`}
            >
              {isKm ? "គម្លាតតម្លៃស្តុក" : "Value Variance"}:{" "}
              {changes.netValueDiff < 0
                ? `-${fmt(Math.abs(changes.netValueDiff))}`
                : `+${fmt(changes.netValueDiff)}`}
            </span>
          </div>
        )}

        {/* Checklist Table */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto max-h-[50vh] custom-scroll">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[10.5px] font-bold text-slate-500 sticky top-0">
                <th className="p-2.5">{isKm ? "សម្ភារៈ" : "Material"}</th>
                <th className="p-2.5 text-right">{isKm ? "ស្តុកប្រព័ន្ធ" : "System"}</th>
                <th className="p-2.5 w-32 text-right">{isKm ? "រាប់ជាក់ស្តែង" : "Actual Count"}</th>
                <th className="p-2.5 text-right">{isKm ? "គម្លាត" : "Diff"}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
              {filtered.map((m) => {
                const raw = countsMap[m.id] ?? "";
                const sys = round2(Number(m.stock_qty || 0));
                const diff = raw !== "" ? round2(Number(raw) - sys) : 0;
                return (
                  <tr key={m.id}>
                    <td className="p-2.5">
                      <div className="font-bold text-slate-900 dark:text-white">{m.name}</div>
                      {m.spec && <div className="text-[10.5px] text-slate-400">{m.spec}</div>}
                    </td>
                    <td className="p-2.5 text-right whitespace-nowrap font-bold text-slate-500">
                      {sys} {m.base_unit}
                    </td>
                    <td className="p-2.5 text-right">
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={raw}
                        placeholder={String(sys)}
                        onChange={(e) =>
                          setCountsMap((prev) => ({ ...prev, [m.id]: e.target.value }))
                        }
                        className="w-24 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-right text-base sm:text-xs font-extrabold outline-none focus:border-slate-900 dark:focus:border-slate-400"
                      />
                    </td>
                    <td className="p-2.5 text-right whitespace-nowrap font-black">
                      {raw === "" || Math.abs(diff) < 0.001 ? (
                        <span className="text-slate-300">—</span>
                      ) : (
                        <span className={diff < 0 ? "text-rose-600" : "text-emerald-600"}>
                          {diff > 0 ? `+${diff}` : diff}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            {isKm ? "បោះបង់" : "Cancel"}
          </Button>
          <Button
            disabled={!changes.list.length || saving}
            onClick={handleApply}
            className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
          >
            <FiCheck size={14} />{" "}
            {saving
              ? "..."
              : isKm
                ? `រក្សាទុកការរាប់ស្តុក (${changes.list.length})`
                : `Apply Adjustments (${changes.list.length})`}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
