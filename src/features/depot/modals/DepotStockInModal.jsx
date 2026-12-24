import { useState, useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { FiTruck, FiPackage, FiSearch, FiCheck } from "react-icons/fi";
import Modal from "../../../shared/components/ui/Modal";
import Button from "../../../shared/components/ui/Button";
import {
  computeWeightedAverageCost,
  getMaterialSaleOptions,
  round2,
  round4,
} from "../utils/depot";
import { fmtKHR } from "../../../shared/utils/currency";
import { depotApi } from "../services/depotApi";

export default function DepotStockInModal({
  open,
  onClose,
  materials = [],
  initialMaterialId = null,
  actorEmail = "",
  onSuccess,
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");

  const [search, setSearch] = useState("");
  const [materialId, setMaterialId] = useState("");
  const [selectedOptionId, setSelectedOptionId] = useState("");
  const [qtyReceived, setQtyReceived] = useState("1");
  const [unitCostUsd, setUnitCostUsd] = useState("0");
  const [supplierName, setSupplierName] = useState("");
  const [paidUsd, setPaidUsd] = useState("0");
  const [dueDate, setDueDate] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  const filteredMaterials = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return materials;
    return materials.filter((m) =>
      `${m.name || ""} ${m.spec || ""} ${m.brand || ""} ${m.sku || ""} ${m.supplier || ""}`
        .toLowerCase()
        .includes(q),
    );
  }, [materials, search]);

  const selectedMaterial = useMemo(
    () => materials.find((m) => String(m.id) === String(materialId)) || null,
    [materials, materialId],
  );

  const unitOptions = useMemo(() => {
    if (!selectedMaterial) return [];
    const opts = getMaterialSaleOptions(selectedMaterial);
    // Ensure base unit is always available for stock-in even if custom sections skip factor=1
    const hasBase = opts.some((o) => Number(o.factor) === 1);
    if (!hasBase) {
      return [
        {
          id: "__base__",
          label: selectedMaterial.base_unit || "ឯកតា",
          factor: 1,
        },
        ...opts,
      ];
    }
    return opts;
  }, [selectedMaterial]);

  const activeOption = useMemo(
    () =>
      unitOptions.find((o) => String(o.id) === String(selectedOptionId)) ||
      unitOptions[0] ||
      null,
    [unitOptions, selectedOptionId],
  );

  // Initialize when modal opens
  useEffect(() => {
    if (!open) return;
    setSearch("");
    const target =
      materials.find((m) => String(m.id) === String(initialMaterialId)) ||
      materials[0] ||
      null;
    if (target) {
      setMaterialId(String(target.id));
      setSupplierName(target.supplier || "");
      const opts = getMaterialSaleOptions(target);
      // Prefer bulk/truckload option if available, otherwise first option
      const bulkOpt = opts.find((o) => Number(o.factor) > 1) || opts[0];
      setSelectedOptionId(bulkOpt ? String(bulkOpt.id) : "__base__");
      const factor = Number(bulkOpt?.factor || 1);
      setUnitCostUsd(String(round2(Number(target.cost_usd || 0) * factor)));
    } else {
      setMaterialId("");
      setSelectedOptionId("");
      setSupplierName("");
      setUnitCostUsd("0");
    }
    setQtyReceived("1");
    setPaidUsd("0");
    setDueDate("");
    setNotes("");
  }, [open, initialMaterialId, materials]);

  const handleMaterialChange = (nextId) => {
    setMaterialId(nextId);
    const mat = materials.find((m) => String(m.id) === String(nextId));
    if (!mat) return;
    setSupplierName(mat.supplier || "");
    const opts = getMaterialSaleOptions(mat);
    const bulkOpt = opts.find((o) => Number(o.factor) > 1) || opts[0];
    setSelectedOptionId(bulkOpt ? String(bulkOpt.id) : "__base__");
    const factor = Number(bulkOpt?.factor || 1);
    setUnitCostUsd(String(round2(Number(mat.cost_usd || 0) * factor)));
    setPaidUsd("0");
  };

  const handleOptionChange = (optId) => {
    setSelectedOptionId(optId);
    const opt = unitOptions.find((o) => String(o.id) === String(optId));
    if (selectedMaterial && opt) {
      const estCost = round2(Number(selectedMaterial.cost_usd || 0) * Number(opt.factor || 1));
      setUnitCostUsd(String(estCost));
    }
  };

  const calc = useMemo(() => {
    const qty = Math.max(0, round2(Number(qtyReceived || 0)));
    const factor = Math.max(0.001, Number(activeOption?.factor || 1));
    const unitCost = Math.max(0, Number(unitCostUsd || 0));
    const baseQtyAdded = round2(qty * factor);
    const totalCostUsd = round2(qty * unitCost);
    const newBaseUnitCost = round4(unitCost / factor);
    const oldStock = Math.max(0, round2(Number(selectedMaterial?.stock_qty || 0)));
    const oldCost = Math.max(0, round4(Number(selectedMaterial?.cost_usd || 0)));
    const nextStock = round2(oldStock + baseQtyAdded);
    const nextAvgCost = computeWeightedAverageCost({
      currentStock: oldStock,
      currentCostUsd: oldCost,
      addedBaseQty: baseQtyAdded,
      newBaseUnitCostUsd: newBaseUnitCost,
    });
    const safePaid = Math.min(totalCostUsd, Math.max(0, round2(Number(paidUsd || 0))));
    const unpaidSupplierUsd = round2(Math.max(0, totalCostUsd - safePaid));
    return {
      qty,
      factor,
      unitCost,
      baseQtyAdded,
      totalCostUsd,
      newBaseUnitCost,
      oldStock,
      oldCost,
      nextStock,
      nextAvgCost,
      safePaid,
      unpaidSupplierUsd,
    };
  }, [qtyReceived, activeOption, unitCostUsd, selectedMaterial, paidUsd]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!selectedMaterial) {
      triggerToast?.(
        isKm ? "សូមជ្រើសរើសសម្ភារៈសំណង់ជាមុនសិន" : "Please select a material",
        "warning",
      );
      return;
    }
    if (calc.baseQtyAdded <= 0) {
      triggerToast?.(
        isKm ? "សូមបញ្ចូលចំនួនទទួលចូលលើសពី ០" : "Receive quantity must be > 0",
        "warning",
      );
      return;
    }

    setSaving(true);
    const { data, error } = await depotApi.receiveWholesaleStock({
      material: selectedMaterial,
      unitLabel: activeOption?.label || selectedMaterial.base_unit,
      conversion: calc.factor,
      qtyReceived: calc.qty,
      unitCostUsd: calc.unitCost,
      supplierName,
      paidUsd: calc.safePaid,
      dueDate: calc.unpaidSupplierUsd > 0 && dueDate ? dueDate : null,
      notes,
      actorEmail,
    });
    setSaving(false);

    if (error) {
      triggerToast?.(error.message || "Failed to receive stock", "error");
      return;
    }

    triggerToast?.(
      isKm
        ? `បានទទួលចូល +${calc.baseQtyAdded} ${selectedMaterial.base_unit} "${selectedMaterial.name}" (ថ្លៃដើមថ្មី $${data.nextAvgCost.toFixed(2)})`
        : `Received +${calc.baseQtyAdded} ${selectedMaterial.base_unit} "${selectedMaterial.name}" (New Avg Cost $${data.nextAvgCost.toFixed(2)})`,
      "success",
    );
    await onSuccess?.();
    onClose?.();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={
        isKm
          ? "ទទួលស្តុកចូលដេប៉ូ & បំណុលអ្នកផ្គត់ផ្គង់"
          : "Receive Depot Stock-In & Supplier Payable"
      }
      subtitle={
        isKm
          ? "បូកស្តុកស្វ័យប្រវត្តិតាមឯកតាធំ + គណនាថ្លៃដើមមធ្យមភាគ (Weighted Average Cost) និងតាមដានប្រាក់ជំពាក់អ្នកផ្គត់ផ្គង់"
          : "Receive bulk truckloads with automatic base-unit conversion, moving weighted average cost & supplier payables"
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Material Picker */}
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
              placeholder={
                isKm
                  ? "ស្វែងរកសម្ភារៈក្នុងដេប៉ូ (ស៊ីម៉ង់ត៍, ដែក, ខ្សាច់, ឥដ្ឋ...)"
                  : "Filter materials (cement, rebar, sand, bricks...)"
              }
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs sm:text-sm outline-none focus:border-amber-500"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
              {isKm ? "ជ្រើសសម្ភារៈដែលទទួលចូល *" : "Select Material *"}
            </label>
            <select
              value={materialId}
              onChange={(e) => handleMaterialChange(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-bold text-slate-900 dark:text-white outline-none focus:border-amber-500"
            >
              {filteredMaterials.length === 0 && (
                <option value="">
                  {isKm ? "-- មិនមានសម្ភារៈទេ --" : "-- No materials --"}
                </option>
              )}
              {filteredMaterials.map((m) => (
                <option key={m.id} value={String(m.id)}>
                  {m.name} {m.spec ? `(${m.spec})` : ""} — {isKm ? "ស្តុកបច្ចុប្បន្ន" : "Stock"}:{" "}
                  {Number(m.stock_qty || 0)} {m.base_unit}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Unit / Qty / Cost Row */}
        {selectedMaterial && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  {isKm ? "ឯកតាទិញចូល (តោន / ឡាន / បាវ)" : "Receive Unit"}
                </label>
                <select
                  value={selectedOptionId}
                  onChange={(e) => handleOptionChange(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-bold outline-none focus:border-amber-500"
                >
                  {unitOptions.map((o) => (
                    <option key={o.id} value={String(o.id)}>
                      {o.label} ({o.factor} {selectedMaterial.base_unit})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  {isKm
                    ? `ចំនួនទទួល (${activeOption?.label || ""}) *`
                    : `Qty Received (${activeOption?.label || ""}) *`}
                </label>
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  required
                  value={qtyReceived}
                  onChange={(e) => setQtyReceived(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-extrabold text-slate-900 dark:text-white outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  {isKm
                    ? `ថ្លៃទិញចូល ($ / ${activeOption?.label || ""})`
                    : `Purchase Cost ($ / ${activeOption?.label || ""})`}
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={unitCostUsd}
                  onChange={(e) => setUnitCostUsd(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-extrabold text-amber-700 dark:text-amber-400 outline-none focus:border-amber-500"
                />
              </div>
            </div>

            {/* Live Moving Average Cost & Stock Preview */}
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <div className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
                  <FiPackage size={12} /> {isKm ? "ស្តុកបូកបន្ថែម" : "Stock Added"}
                </div>
                <div className="text-base font-extrabold text-emerald-700 dark:text-emerald-400 mt-0.5">
                  +{calc.baseQtyAdded} {selectedMaterial.base_unit}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {calc.oldStock} → <strong>{calc.nextStock}</strong> {selectedMaterial.base_unit}
                </div>
              </div>

              <div>
                <div className="text-[11px] font-semibold text-slate-500">
                  {isKm ? "ថ្លៃដើមមធ្យមថ្មី (Weighted Avg)" : "New Weighted Avg Cost"}
                </div>
                <div className="text-base font-extrabold text-slate-900 dark:text-white mt-0.5">
                  ${calc.nextAvgCost.toFixed(2)} / {selectedMaterial.base_unit}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {isKm ? "ចាស់" : "Old"}: ${calc.oldCost.toFixed(2)} •{" "}
                  {isKm ? "ជើងនេះ" : "This lot"}: ${calc.newBaseUnitCost.toFixed(2)}
                </div>
              </div>

              <div>
                <div className="text-[11px] font-semibold text-slate-500">
                  {isKm ? "តម្លៃទិញចូលសរុប" : "Total Purchase Cost"}
                </div>
                <div className="text-base font-extrabold text-slate-900 dark:text-white mt-0.5">
                  ${calc.totalCostUsd.toFixed(2)}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {fmtKHR(calc.totalCostUsd)}
                </div>
              </div>
            </div>

            {/* Supplier & Payment Section */}
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                    {isKm ? "ឈ្មោះរោងចក្រ / អ្នកផ្គត់ផ្គង់ (Supplier)" : "Supplier / Factory Name"}
                  </label>
                  <input
                    type="text"
                    value={supplierName}
                    onChange={(e) => setSupplierName(e.target.value)}
                    placeholder={isKm ? "ឧ. រោងចក្រ SCG / ដេប៉ូធំភ្នំពេញ..." : "e.g. SCG Factory / Wholesale Depot"}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm outline-none focus:border-amber-500"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                      {isKm ? "ប្រាក់បានសងរោងចក្រ ($)" : "Paid to Supplier ($)"}
                    </label>
                    <div className="flex gap-1">
                      {[
                        { label: isKm ? "ជំពាក់ 0%" : "0%", pct: 0 },
                        { label: "50%", pct: 0.5 },
                        { label: isKm ? "សងពេញ" : "100%", pct: 1 },
                      ].map((b) => (
                        <button
                          key={b.label}
                          type="button"
                          onClick={() => setPaidUsd(String(round2(calc.totalCostUsd * b.pct)))}
                          className="px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-800 hover:bg-amber-100 dark:hover:bg-amber-500/20 text-[10px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                        >
                          {b.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={paidUsd}
                    onChange={(e) => setPaidUsd(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-extrabold text-emerald-700 dark:text-emerald-400 outline-none focus:border-amber-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                {calc.unpaidSupplierUsd > 0 ? (
                  <div>
                    <label className="block text-[11px] font-bold text-rose-600 dark:text-rose-400 mb-1">
                      {isKm
                        ? `នៅជំពាក់អ្នកផ្គត់ផ្គង់ $${calc.unpaidSupplierUsd.toFixed(2)} — ថ្ងៃកំណត់សង`
                        : `Supplier Balance $${calc.unpaidSupplierUsd.toFixed(2)} — Due Date`}
                    </label>
                    <input
                      type="date"
                      value={dueDate}
                      onChange={(e) => setDueDate(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-rose-200 dark:border-rose-500/30 bg-white dark:bg-slate-900 text-xs sm:text-sm outline-none focus:border-rose-500"
                    />
                  </div>
                ) : (
                  <div className="text-xs font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                    <FiCheck size={14} />{" "}
                    {isKm ? "បានទូទាត់ថ្លៃទិញចូលពេញ ១០០%" : "Fully paid to supplier"}
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                    {isKm ? "ចំណាំ (ផ្លាកលេខឡាន / លេខប័ណ្ណរោងចក្រ)" : "Notes (Truck plate / Receipt #)"}
                  </label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder={isKm ? "ឧ. ឡាន 3E-9988 • វិក្កយបត្ររោងចក្រ #104..." : "Optional truck or supplier invoice #"}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm outline-none focus:border-amber-500"
                  />
                </div>
              </div>
            </div>
          </>
        )}

        <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
          <Button type="button" variant="secondary" onClick={onClose}>
            {isKm ? "បោះបង់" : "Cancel"}
          </Button>
          <Button
            type="submit"
            disabled={saving || !selectedMaterial}
            className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
          >
            <FiTruck size={15} />{" "}
            {saving
              ? isKm
                ? "កំពុងបញ្ចូលស្តុក..."
                : "Receiving..."
              : isKm
                ? "បញ្ជាក់ទទួលស្តុកចូល"
                : "Confirm Stock-In"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
