import { useState, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { FiAlertTriangle, FiCheck, FiPackage, FiSearch } from "react-icons/fi";
import Modal from "../../../shared/components/ui/Modal";
import Button from "../../../shared/components/ui/Button";
import { depotApi } from "../services/depotApi";
import {
  computeDepotWriteOffPlan,
  DEPOT_DAMAGE_REASONS,
  formatDepotDisplayName,
} from "../utils/depot";
import { fmt, fmtKHR } from "../../../shared/utils/currency";
import { toCambodiaDateKey } from "../../mart/utils/product";

export default function DepotDamageWriteOffModal({
  open = false,
  onClose,
  materials = [],
  actorEmail = "",
  onSuccess,
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");

  const [search, setSearch] = useState("");
  const [selectedMatId, setSelectedMatId] = useState("");
  const [qtyDamaged, setQtyDamaged] = useState("1");
  const [reason, setReason] = useState(DEPOT_DAMAGE_REASONS[0].km);
  const [notes, setNotes] = useState("");
  const [expenseDate, setExpenseDate] = useState(() => toCambodiaDateKey(new Date()));
  const [saving, setSaving] = useState(false);

  const inStockMaterials = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (materials || [])
      .filter((m) => m && m.is_active !== false && Number(m.stock_qty || 0) > 0)
      .filter((m) => {
        if (!q) return true;
        return `${m.name} ${m.sku || ""} ${m.spec || ""} ${m.category || ""}`
          .toLowerCase()
          .includes(q);
      });
  }, [materials, search]);

  const selectedMat = useMemo(
    () => (materials || []).find((m) => String(m.id) === String(selectedMatId)) || null,
    [materials, selectedMatId],
  );

  const plan = useMemo(
    () =>
      computeDepotWriteOffPlan({
        material: selectedMat,
        qtyDamaged: Number(qtyDamaged || 0),
        reason,
        notes,
        expenseDate,
      }),
    [selectedMat, qtyDamaged, reason, notes, expenseDate],
  );

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!plan.valid || saving) return;
    setSaving(true);
    try {
      const { error } = await depotApi.recordMaterialDamageWriteOff({
        material: selectedMat,
        qtyDamaged: Number(qtyDamaged || 0),
        reason,
        notes,
        expenseDate,
        actorEmail,
      });
      if (error) {
        triggerToast?.(error.message || "Failed to record write-off", "error");
        return;
      }
      triggerToast?.(
        isKm
          ? `បានកាត់ស្តុកទំនិញខូច -${plan.deductedBaseQty} ${selectedMat.base_unit} (ខាតថ្លៃដើម ${fmt(plan.costLossUsd)})!`
          : `Recorded write-off -${plan.deductedBaseQty} ${selectedMat.base_unit} (Cost loss ${fmt(plan.costLossUsd)})!`,
        "success",
      );
      setSelectedMatId("");
      setQtyDamaged("1");
      setNotes("");
      await onSuccess?.();
      onClose?.();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => !saving && onClose?.()}
      title={
        <span className="flex items-center gap-2">
          <FiAlertTriangle className="text-rose-600 dark:text-rose-400" />
          {isKm
            ? "កត់ត្រាទំនិញខូច / បែកបាក់ (Stock Write-Off)"
            : "Damaged / Broken Yard Stock Write-Off"}
        </span>
      }
      maxWidth="max-w-xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {isKm
            ? "កាត់បន្ថយស្តុកទំនិញដែលបែកបាក់ (ការ៉ូ ស៊ីម៉ង់ត៍រឹង ដែកច្រែះ...) និងកត់ត្រាការខាតថ្លៃដើមចូលក្នុងរបាយការណ៍ចំណេញ-ខាតដេប៉ូដោយមិនប៉ះពាល់ចំណូលលក់ទេ។"
            : "Deducts broken tiles, hardened cement, or rusted stock from the yard and logs the exact cost loss into Depot P&L expenses without distorting sales revenue."}
        </p>

        {/* Search + Material Picker */}
        <div className="space-y-2">
          <div className="relative">
            <FiSearch
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={isKm ? "ស្វែងរកសម្ភារៈក្នុងឃ្លាំង..." : "Search yard material..."}
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-base sm:text-xs text-slate-900 dark:text-white outline-none focus:border-slate-900"
            />
          </div>

          <select
            required
            value={selectedMatId}
            onChange={(e) => setSelectedMatId(e.target.value)}
            className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-base sm:text-xs font-bold text-slate-900 dark:text-white outline-none focus:border-slate-900"
          >
            <option value="">
              {isKm ? "-- ជ្រើសសម្ភារៈដែលខូច / បែកបាក់ --" : "-- Select damaged material --"}
            </option>
            {inStockMaterials.map((m) => (
              <option key={m.id} value={m.id}>
                {formatDepotDisplayName(m.name, isKm)} — {isKm ? "ស្តុក" : "Stock"}: {m.stock_qty}{" "}
                {m.base_unit} ({isKm ? "ដើម" : "Cost"} {fmt(m.cost_usd)})
              </option>
            ))}
          </select>
        </div>

        {/* Qty, Reason & Date */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
              {isKm
                ? `ចំនួនខូច (${selectedMat?.base_unit || "ឯកតា"}) *`
                : `Damaged Quantity (${selectedMat?.base_unit || "Base Unit"}) *`}
            </label>
            <input
              type="number"
              required
              min="0.01"
              max={selectedMat ? Number(selectedMat.stock_qty || 0) : undefined}
              step="any"
              value={qtyDamaged}
              onChange={(e) => setQtyDamaged(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-base sm:text-sm font-black text-slate-900 dark:text-white outline-none focus:border-slate-900"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
              {isKm ? "កាលបរិច្ឆេទ" : "Date"}
            </label>
            <input
              type="date"
              value={expenseDate}
              onChange={(e) => setExpenseDate(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-base sm:text-xs font-bold text-slate-900 dark:text-white outline-none focus:border-slate-900"
            />
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
            {isKm ? "មូលហេតុខូចខាត" : "Damage Reason"}
          </label>
          <select
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-base sm:text-xs font-semibold text-slate-900 dark:text-white outline-none"
          >
            {DEPOT_DAMAGE_REASONS.map((r) => (
              <option key={r.id} value={r.km}>
                {isKm ? r.km : r.en}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
            {isKm ? "កំណត់ចំណាំបន្ថែម (ជម្រើស)" : "Notes (optional)"}
          </label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={
              isKm
                ? "ឧ. ធ្លាក់បែកពេលលើកចេញពីឡាន..."
                : "e.g. Dropped while unloading truck..."
            }
            className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-base sm:text-xs text-slate-900 dark:text-white outline-none"
          />
        </div>

        {/* Live Stock & Cost Loss Impact Preview */}
        {selectedMat && (
          <div className="rounded-2xl bg-rose-50/70 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 p-3.5 grid grid-cols-2 gap-3 text-xs">
            <div>
              <div className="text-[10.5px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1">
                <FiPackage size={12} /> {isKm ? "ស្តុកក្នុងឃ្លាំង" : "Yard Stock"}
              </div>
              <div className="text-sm font-black text-slate-900 dark:text-white mt-0.5 tabular-nums">
                {plan.currentStock} →{" "}
                <span className="text-rose-600 dark:text-rose-400">{plan.nextStockQty}</span>{" "}
                {selectedMat.base_unit}
              </div>
            </div>
            <div className="text-right">
              <div className="text-[10.5px] font-bold text-rose-700 dark:text-rose-300">
                {isKm ? "ខាតថ្លៃដើម (ចូល P&L)" : "Cost Loss (Logged to P&L)"}
              </div>
              <div className="text-sm font-black text-rose-700 dark:text-rose-300 mt-0.5 tabular-nums">
                -{fmt(plan.costLossUsd)}{" "}
                <span className="text-[11px] font-semibold opacity-80">
                  ({fmtKHR(plan.costLossUsd)})
                </span>
              </div>
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
          <Button small type="button" variant="secondary" onClick={onClose} disabled={saving}>
            {isKm ? "បោះបង់" : "Cancel"}
          </Button>
          <Button
            small
            type="submit"
            variant="danger"
            disabled={!plan.valid}
            loading={saving}
            loadingText={isKm ? "កំពុងកត់ត្រា..." : "Recording..."}
          >
            <FiCheck size={14} />{" "}
            {isKm ? "បញ្ជាក់កាត់ស្តុកទំនិញខូច" : "Confirm Stock Write-Off"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
