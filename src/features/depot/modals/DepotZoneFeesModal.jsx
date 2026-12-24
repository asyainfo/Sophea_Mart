import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { FiCheck } from "react-icons/fi";
import Modal from "../../../shared/components/ui/Modal";
import Button from "../../../shared/components/ui/Button";
import DepotDeliveryZonesEditor from "../components/DepotDeliveryZonesEditor";
import { DEFAULT_PREY_VENG_ZONE_FEES, round2 } from "../utils/depot";
import { depotApi } from "../services/depotApi";

function initZonesDraft(deliveryZones) {
  if (deliveryZones && typeof deliveryZones === "object" && Object.keys(deliveryZones).length > 0) {
    return { ...deliveryZones };
  }
  return { ...DEFAULT_PREY_VENG_ZONE_FEES };
}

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

  const [draft, setDraft] = useState(() => initZonesDraft(deliveryZones));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setDraft(initZonesDraft(deliveryZones));
    }
  }, [open, deliveryZones]);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    const cleaned = {};
    for (const [code, cur] of Object.entries(draft || {})) {
      if (!cur || typeof cur !== "object") continue;
      const nameKm = String(cur.nameKm || "").trim();
      const nameEn = String(cur.nameEn || nameKm).trim();
      if (!nameKm && code !== "other") continue;
      cleaned[code] = {
        nameKm: nameKm || DEFAULT_PREY_VENG_ZONE_FEES.other.nameKm,
        nameEn: nameEn || DEFAULT_PREY_VENG_ZONE_FEES.other.nameEn,
        feeUsd: Math.max(0, round2(Number(cur.feeUsd || 0))),
      };
    }
    if (!cleaned.other) {
      cleaned.other = { ...DEFAULT_PREY_VENG_ZONE_FEES.other };
    }
    const res = await depotApi.saveDeliveryZones(cleaned, actorEmail);
    setSaving(false);
    onSaved?.(res.zones);
    triggerToast?.(
      res.synced
        ? isKm
          ? "បានរក្សាទុកតារាងថ្លៃដឹកតាមទីតាំងរួចរាល់"
          : "Saved custom delivery zone fees"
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
      size="xl"
      title={
        isKm
          ? "តារាងថ្លៃដឹកជញ្ជូនតាមទីតាំង — ដេប៉ូ សុខលាង"
          : "Delivery Fee Places — Sokleang Depot"
      }
      subtitle={
        isKm
          ? "បន្ថែមឃុំ ភូមិ ឬស្រុកជិតដេប៉ូ កែឈ្មោះ ឬលុបទីតាំងឆ្ងាយ — ប្រព័ន្ធគណនាថ្លៃដឹកស្វ័យប្រវត្តិលើវិក្កយបត្រ"
          : "Add nearby communes/villages, rename places, or delete unused districts — auto-fills fees on invoices"
      }
    >
      <form onSubmit={handleSave} className="space-y-4">
        <DepotDeliveryZonesEditor
          zones={draft}
          onChange={setDraft}
          compact
          triggerToast={triggerToast}
        />

        <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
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
                : "Save Delivery Places"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
