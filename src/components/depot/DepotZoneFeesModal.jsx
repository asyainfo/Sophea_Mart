import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { FiTruck, FiRotateCcw, FiCheck } from "react-icons/fi";
import Modal from "../ui/Modal";
import Button from "../ui/Button";
import { DEFAULT_PREY_VENG_ZONE_FEES, round2 } from "../../utils/depot";
import { fmtKHR } from "../../utils/currency";
import { depotApi } from "../../services/depotApi";

const ORDERED_ZONE_CODES = [
  "1410",
  "1413",
  "1411",
  "1401",
  "1408",
  "1407",
  "1405",
  "1404",
  "1412",
  "1403",
  "1402",
  "1409",
  "1406",
  "other",
];

export default function DepotZoneFeesModal({
  open,
  onClose,
  deliveryZones,
  actorEmail = "",
  onSaved,
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");

  const [draft, setDraft] = useState(() => ({
    ...DEFAULT_PREY_VENG_ZONE_FEES,
    ...(deliveryZones || {}),
  }));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setDraft({
        ...DEFAULT_PREY_VENG_ZONE_FEES,
        ...(deliveryZones || {}),
      });
    }
  }, [open, deliveryZones]);

  const handleFeeChange = (code, val) => {
    setDraft((prev) => ({
      ...prev,
      [code]: {
        ...(DEFAULT_PREY_VENG_ZONE_FEES[code] || {}),
        ...(prev[code] || {}),
        feeUsd: val,
      },
    }));
  };

  const handleReset = () => {
    setDraft({ ...DEFAULT_PREY_VENG_ZONE_FEES });
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    const cleaned = {};
    for (const code of ORDERED_ZONE_CODES) {
      const base = DEFAULT_PREY_VENG_ZONE_FEES[code];
      const cur = draft[code] || base;
      cleaned[code] = {
        nameKm: base.nameKm,
        nameEn: base.nameEn,
        feeUsd: Math.max(0, round2(Number(cur.feeUsd || 0))),
      };
    }
    const res = await depotApi.saveDeliveryZones(cleaned, actorEmail);
    setSaving(false);
    onSaved?.(res.zones);
    triggerToast?.(
      res.synced
        ? isKm
          ? "បានរក្សាទុកតារាងថ្លៃដឹកតាមស្រុកខេត្តព្រៃវែងរួចរាល់"
          : "Saved Prey Veng delivery zone fees"
        : isKm
          ? "បានរក្សាទុកលើឧបករណ៍នេះរួចរាល់"
          : "Saved delivery zone fees locally",
      "success",
    );
    onClose?.();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={
        isKm
          ? "តារាងថ្លៃដឹកជញ្ជូនតាមស្រុក — ខេត្តព្រៃវែង"
          : "Prey Veng District Delivery Fee Rates"
      }
      subtitle={
        isKm
          ? "ពេលជ្រើសស្រុក/ភូមិលើវិក្កយបត្រ ប្រព័ន្ធនឹងគណនាថ្លៃដឹកជញ្ជូនដោយស្វ័យប្រវត្តិ (អាចកែប្រែបានគ្រប់ពេល)"
          : "Auto-fills truck delivery fee on quotations & invoices when selecting a Prey Veng district"
      }
    >
      <form onSubmit={handleSave} className="space-y-4">
        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300">
          <FiTruck size={16} className="shrink-0 text-slate-500" />
          <span>
            {isKm
              ? "ដេប៉ូលក់គ្រឿងសំណង់ សុខលាង — កំណត់ថ្លៃជើងឡានសម្រាប់ស្រុក/ក្រុងទាំង ១៣ នៃខេត្តព្រៃវែង និងខេត្តផ្សេងៗ។"
              : "Sokleang Depot — Configure standard truck delivery rates for all 13 Prey Veng districts & other provinces."}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[52vh] overflow-y-auto custom-scroll pr-1">
          {ORDERED_ZONE_CODES.map((code) => {
            const meta = DEFAULT_PREY_VENG_ZONE_FEES[code];
            const val = draft[code]?.feeUsd ?? meta.feeUsd;
            const numVal = Math.max(0, Number(val || 0));
            return (
              <div
                key={code}
                className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border ${
                  code === "other"
                    ? "bg-slate-50 dark:bg-slate-950 border-slate-300 dark:border-slate-700 sm:col-span-2"
                    : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800"
                }`}
              >
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                    {isKm ? meta.nameKm : meta.nameEn}
                  </div>
                  <div className="text-[11px] text-slate-400 truncate">
                    {isKm ? meta.nameEn : meta.nameKm} • {fmtKHR(numVal)}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <span className="text-xs font-extrabold text-slate-400">$</span>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={val}
                    onChange={(e) => handleFeeChange(code, e.target.value)}
                    className="w-20 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-right font-extrabold text-slate-900 dark:text-white outline-none focus:border-slate-900 dark:focus:border-slate-400"
                  />
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
          <Button type="button" variant="secondary" small onClick={handleReset}>
            <FiRotateCcw size={14} />{" "}
            {isKm ? "កំណត់លំនាំដើមវិញ" : "Reset Defaults"}
          </Button>
          <div className="flex items-center gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              {isKm ? "បោះបង់" : "Cancel"}
            </Button>
            <Button
              type="submit"
              disabled={saving}
              className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
            >
              <FiCheck size={15} />{" "}
              {saving
                ? isKm
                  ? "កំពុងរក្សាទុក..."
                  : "Saving..."
                : isKm
                  ? "រក្សាទុកតារាងថ្លៃដឹក"
                  : "Save Zone Fees"}
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
