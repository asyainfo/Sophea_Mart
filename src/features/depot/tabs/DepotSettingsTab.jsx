import { useState, useEffect, useRef, lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import { QRCodeSVG } from "qrcode.react";
import {
  FiSettings,
  FiSave,
  FiUpload,
  FiTrash2,
  FiPlus,
  FiTruck,
  FiMapPin,
  FiDownload,
  FiSend,
  FiSmartphone,
  FiRotateCcw,
  FiCheck,
  FiImage,
  FiPhone,
  FiAlertTriangle,
  FiCheckCircle,
  FiHardDrive,
} from "react-icons/fi";
import Button from "../../../shared/components/ui/Button";
import DepotDeliveryZonesEditor from "../components/DepotDeliveryZonesEditor";
import DepotFontSizePicker from "../components/DepotFontSizePicker";

const SystemMaintenanceModal = lazy(() => import("../../../shared/components/system/SystemMaintenanceModal"));
import {
  DEFAULT_DEPOT_SETTINGS,
  normalizeDepotSettings,
} from "../utils/depotSettings";
import { DEFAULT_PREY_VENG_ZONE_FEES, round2 } from "../utils/depot";
import {
  buildDynamicKhqr,
  getCustomerKhqrPresentation,
  parseKhqrString,
} from "../../../shared/utils/khqr";
import { getRuntimeExchangeRate } from "../../../shared/utils/currency";
import { downloadBlobFile, validateImageFile } from "../../../shared/utils/security";
import { getBackupReminderStatus, markBackupCompleted } from "../../../shared/utils/backupPrefs";
import { normalizeImageUrl } from "../../mart/utils/product";
import { depotApi } from "../services/depotApi";
import {
  formatDepotTelegramTestMessage,
} from "../utils/printer/reportsAndCatalog";
import { sendTelegramDetailed } from "../../../shared/services/telegram";
import { DEPOT_VEHICLES } from "../data/depotCategories";

function initZonesDraft(deliveryZones) {
  if (deliveryZones && typeof deliveryZones === "object" && Object.keys(deliveryZones).length > 0) {
    return { ...deliveryZones };
  }
  return { ...DEFAULT_PREY_VENG_ZONE_FEES };
}

export default function DepotSettingsTab({
  depotSettings,
  deliveryZones,
  materials = [],
  customers = [],
  orders = [],
  payments = [],
  stockReceipts = [],
  expenses = [],
  actorEmail = "",
  onReload,
  onSettingsUpdated,
  onZonesUpdated,
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");

  const [draft, setDraft] = useState(() => normalizeDepotSettings(depotSettings));
  const [zonesDraft, setZonesDraft] = useState(() => initZonesDraft(deliveryZones));
  const [savingSettings, setSavingSettings] = useState(false);
  const [savingZones, setSavingZones] = useState(false);
  const [importingQr, setImportingQr] = useState(false);
  const [uploadingStaticQr, setUploadingStaticQr] = useState(false);
  const [testingTg, setTestingTg] = useState(false);
  const [maintenanceOpen, setMaintenanceOpen] = useState(false);
  const [khqrPreviewCurrency, setKhqrPreviewCurrency] = useState("USD");
  const [backupStatus, setBackupStatus] = useState(() => getBackupReminderStatus());

  useEffect(() => {
    const syncBackup = () => setBackupStatus(getBackupReminderStatus());
    window.addEventListener("sophea-backup-updated", syncBackup);
    return () => window.removeEventListener("sophea-backup-updated", syncBackup);
  }, []);

  // New driver quick form
  const [newDriver, setNewDriver] = useState({
    name: "",
    phone: "",
    vehicle: DEPOT_VEHICLES[2].value,
    telegram: "",
  });

  const qrDecodeInputRef = useRef(null);
  const staticQrInputRef = useRef(null);

  useEffect(() => {
    setDraft(normalizeDepotSettings(depotSettings));
  }, [depotSettings]);

  useEffect(() => {
    setZonesDraft(initZonesDraft(deliveryZones));
  }, [deliveryZones]);

  const previewKhrAmt = Math.round(getRuntimeExchangeRate() / 100) * 100;
  const khqrPreviewPresentation = getCustomerKhqrPresentation(
    draft.khqr,
    "ASYA KRI",
    khqrPreviewCurrency,
  );
  const khqrPreview = buildDynamicKhqr({
    bakongAccountID: draft.khqr.bakong_account_id,
    accountType: draft.khqr.account_type,
    merchantName: draft.khqr.merchant_name || "ASYA KRI",
    merchantCity: draft.khqr.merchant_city || "Phnom Penh",
    merchantID: draft.khqr.merchant_id,
    accountInformation: draft.khqr.account_information,
    usdAccountInformation: draft.khqr.usd_account_information,
    khrAccountInformation: draft.khqr.khr_account_information,
    acquiringBank: draft.khqr.acquiring_bank,
    rawKhqrString: draft.khqr.raw_khqr_string,
    qrMode: draft.khqr.qr_mode,
    amount: khqrPreviewCurrency === "KHR" ? previewKhrAmt : 1,
    currency: khqrPreviewCurrency,
    billNumber: "DP-TEST",
    storeLabel: draft.khqr.store_label || "Sokleang Depot",
  });

  const handleSaveSettings = async (e) => {
    e?.preventDefault?.();
    if (savingSettings) return;
    // Never drop a pending driver typed into the Add Driver row if the admin clicks Save directly
    let payloadToSave = draft;
    if (newDriver.name.trim()) {
      const pendingDrv = {
        id: `drv-${Date.now()}`,
        name: newDriver.name.trim(),
        phone: newDriver.phone.trim(),
        vehicle: newDriver.vehicle.trim(),
        telegram: newDriver.telegram.trim().replace(/^@/, ""),
      };
      payloadToSave = { ...draft, drivers: [...draft.drivers, pendingDrv] };
      setDraft(payloadToSave);
      setNewDriver({
        name: "",
        phone: "",
        vehicle: DEPOT_VEHICLES[2].value,
        telegram: "",
      });
    }
    setSavingSettings(true);
    try {
      const res = await depotApi.saveDepotSettings(payloadToSave, actorEmail);
      onSettingsUpdated?.(res.settings);
      triggerToast?.(
        res.synced
          ? isKm
            ? "បានរក្សាទុកការកំណត់ដេប៉ូទៅ Supabase រួចរាល់!"
            : "Saved Sokleang Depot settings to cloud!"
          : isKm
            ? "បានរក្សាទុកការកំណត់លើឧបករណ៍នេះរួចរាល់"
            : "Saved Depot settings locally",
        "success",
      );
    } finally {
      setSavingSettings(false);
    }
  };

  const handleImportKhqrPhoto = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || importingQr) return;
    setImportingQr(true);
    try {
      let decodedText = "";
      if (typeof window !== "undefined" && "BarcodeDetector" in window) {
        try {
          const bitmap = await createImageBitmap(file);
          const detector = new window.BarcodeDetector({ formats: ["qr_code"] });
          const results = await detector.detect(bitmap);
          bitmap.close?.();
          decodedText = results?.[0]?.rawValue || "";
        } catch {
          // Fall back to html5-qrcode
        }
      }
      if (!decodedText) {
        const { Html5Qrcode } = await import("html5-qrcode");
        const scanner = new Html5Qrcode("depot-khqr-scanner-tmp");
        try {
          decodedText = await scanner.scanFile(file, false);
        } finally {
          try {
            scanner.clear();
          } catch {
            // Ignore cleanup
          }
        }
      }
      const { data: parsed, error } = parseKhqrString(decodedText);
      if (error || !parsed) {
        throw new Error(error || "Could not decode EMVCo KHQR");
      }
      setDraft((prev) => ({
        ...prev,
        khqr: {
          ...prev.khqr,
          ...parsed,
        },
      }));
      triggerToast?.(
        isKm
          ? `ទាញបាន Bakong ID: ${parsed.bakong_account_id} — សូមចុច «រក្សាទុកការកំណត់»`
          : `Decoded Bakong ID: ${parsed.bakong_account_id} — click Save Settings`,
        "success",
      );
    } catch (err) {
      triggerToast?.(
        isKm
          ? `មិនអាចអានកូដ KHQR ពីរូបនេះបានទេ (${err?.message || "សូមប្រើរូប QR ច្បាស់"})`
          : `Could not read KHQR from photo: ${err?.message || "Try a clearer screenshot"}`,
        "error",
      );
    } finally {
      setImportingQr(false);
    }
  };

  const handleUploadStaticQrImage = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || uploadingStaticQr) return;
    const check = validateImageFile(file);
    if (!check.valid) {
      triggerToast?.(check.error, "error");
      return;
    }
    setUploadingStaticQr(true);
    try {
      const prevQrUrl = draft.khqr?.static_qr_image || "";
      const { url, error } = await depotApi.uploadMaterialImage(file, { preset: "qr" });
      if (error || !url) {
        triggerToast?.(error?.message || "Upload failed", "error");
        return;
      }
      const next = {
        ...draft,
        khqr: { ...draft.khqr, static_qr_image: url },
      };
      setDraft(next);
      const res = await depotApi.saveDepotSettings(next, actorEmail);
      onSettingsUpdated?.(res.settings);
      if (prevQrUrl && prevQrUrl !== url) {
        depotApi.deleteCreditProofPhotoFromStorage(prevQrUrl).catch(() => {});
      }
      triggerToast?.(
        isKm ? "បានបង្ហោះរូបភាព QR របស់ដេប៉ូរួចរាល់!" : "Uploaded Depot QR photo!",
        "success",
      );
    } finally {
      setUploadingStaticQr(false);
    }
  };

  const handleAddDriver = () => {
    if (!newDriver.name.trim()) {
      triggerToast?.(
        isKm ? "សូមបញ្ចូលឈ្មោះអ្នកបើកបរជាមុនសិន" : "Enter driver name first",
        "warning",
      );
      return;
    }
    const item = {
      id: `drv-${Date.now()}`,
      name: newDriver.name.trim(),
      phone: newDriver.phone.trim(),
      vehicle: newDriver.vehicle.trim(),
      telegram: newDriver.telegram.trim().replace(/^@/, ""),
    };
    setDraft((prev) => ({ ...prev, drivers: [...prev.drivers, item] }));
    setNewDriver({
      name: "",
      phone: "",
      vehicle: DEPOT_VEHICLES[2].value,
      telegram: "",
    });
    triggerToast?.(
      isKm
        ? `បានបន្ថែមអ្នកដឹក «${item.name}» — សូមចុច «រក្សាទុកការកំណត់ទាំងអស់»`
        : `Added driver "${item.name}" — click Save All Settings to sync`,
      "success",
    );
  };

  const handleDriverKeyDown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      handleAddDriver();
    }
  };

  const handleRemoveDriver = (id) => {
    setDraft((prev) => ({
      ...prev,
      drivers: prev.drivers.filter((d) => d.id !== id),
    }));
  };

  const handleSaveZones = async () => {
    if (savingZones) return;
    setSavingZones(true);
    try {
      const cleaned = {};
      for (const [code, cur] of Object.entries(zonesDraft || {})) {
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
      onZonesUpdated?.(res.zones);
      triggerToast?.(
        isKm
          ? "បានរក្សាទុកតារាងថ្លៃដឹកតាមទីតាំងរួចរាល់!"
          : "Saved custom delivery fee places!",
        "success",
      );
    } finally {
      setSavingZones(false);
    }
  };

  const handleExportBackup = () => {
    const payload = {
      exported_at: new Date().toISOString(),
      depot: draft.depot_name_en,
      depot_settings: draft,
      delivery_zones: zonesDraft,
      counts: {
        materials: materials.length,
        customers: customers.length,
        orders: orders.length,
        payments: payments.length,
        stock_receipts: stockReceipts.length,
        expenses: expenses.length,
      },
      materials,
      customers,
      orders,
      payments,
      stock_receipts: stockReceipts,
      expenses,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json;charset=utf-8;",
    });
    downloadBlobFile(blob, `sokleang-depot-backup-${new Date().toISOString().slice(0, 10)}.json`);
    markBackupCompleted(payload.exported_at);
    setBackupStatus(getBackupReminderStatus());
    triggerToast?.(
      isKm ? "បានទាញយកឯកសារបម្រុងទុកដេប៉ូ (JSON) រួចរាល់!" : "Exported Depot JSON backup!",
      "success",
    );
  };

  const handleTestTelegram = async () => {
    if (testingTg) return;
    setTestingTg(true);
    try {
      const res = await sendTelegramDetailed(
        formatDepotTelegramTestMessage(draft),
        "HTML",
      );
      triggerToast?.(
        res.ok
          ? isKm
            ? "បានផ្ញើសារសាកល្បងទៅ Telegram ជោគជ័យ!"
            : "Depot Telegram test delivered!"
          : `Telegram: ${res.error || "Requires live Vercel deployment"}`,
        res.ok ? "success" : "error",
      );
    } finally {
      setTestingTg(false);
    }
  };

  return (
    <div className="space-y-5 max-w-5xl">
      {/* Hidden DOM node for html5-qrcode image decoding */}
      <div id="depot-khqr-scanner-tmp" className="hidden" />

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
            <FiSettings className="text-slate-700 dark:text-slate-300" />
            {isKm ? "ការកំណត់ដេប៉ូ សុខលាង" : "Sokleang Depot Settings"}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            {isKm
              ? "គ្រប់គ្រងព័ត៌មានដេប៉ូ គណនី QR បង់ប្រាក់ បញ្ជីអ្នកដឹកជញ្ជូន តារាងថ្លៃដឹក និងទិន្នន័យបម្រុងទុកទាំងអស់នៅកន្លែងតែមួយ"
              : "Manage Depot profile, dedicated KHQR payment code, saved drivers, Prey Veng delivery rates, and backups"}
          </p>
        </div>

        <Button
          onClick={handleSaveSettings}
          loading={savingSettings}
          loadingText={isKm ? "កំពុងរក្សាទុក..." : "Saving..."}
          className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
        >
          <FiSave size={15} />{" "}
          {isKm ? "រក្សាទុកការកំណត់ទាំងអស់" : "Save All Settings"}
        </Button>
      </div>

      {/* 1. Depot Profile & Receipt Info */}
      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4 shadow-sm">
        <div>
          <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
            {isKm ? "១. ព័ត៌មានដេប៉ូ & ក្បាលវិក្កយបត្រ" : "1. Depot Identity & Receipt Header"}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {isKm
              ? "បង្ហាញលើវិក្កយបត្រ A4/A5 ប័ណ្ណផ្ញើអ្នកដឹក តារាងបំណុល និងសារ Telegram ដោយស្វ័យប្រវត្តិ"
              : "Displayed automatically on A4/A5 invoices, driver pick-lists, statements, and Telegram reports"}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs sm:text-sm">
          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1">
              {isKm ? "ឈ្មោះដេប៉ូ (ភាសាខ្មែរ)" : "Depot Name (Khmer)"}
            </label>
            <input
              type="text"
              value={draft.depot_name_km}
              onChange={(e) => setDraft({ ...draft, depot_name_km: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-semibold outline-none focus:border-slate-900 dark:focus:border-slate-400"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1">
              {isKm ? "ឈ្មោះដេប៉ូ (អង់គ្លេស)" : "Depot Name (English)"}
            </label>
            <input
              type="text"
              value={draft.depot_name_en}
              onChange={(e) => setDraft({ ...draft, depot_name_en: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-semibold outline-none focus:border-slate-900 dark:focus:border-slate-400"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1">
              {isKm ? "លេខទូរស័ព្ទដេប៉ូ" : "Depot Phone"}
            </label>
            <input
              type="text"
              value={draft.phone}
              onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
              placeholder="012 239 140"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-bold outline-none focus:border-slate-900 dark:focus:border-slate-400"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1">
              {isKm ? "អាសយដ្ឋានដេប៉ូ" : "Depot Address"}
            </label>
            <input
              type="text"
              value={draft.address}
              onChange={(e) => setDraft({ ...draft, address: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 outline-none focus:border-slate-900 dark:focus:border-slate-400"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1">
              {isKm ? "បុព្វបទលេខវិក្កយបត្រ (ឧ. DP, SL, SKL)" : "Invoice Number Prefix (e.g. DP, SL, SKL)"}
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                maxLength={6}
                value={draft.invoice_prefix || "DP"}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    invoice_prefix: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6),
                  })
                }
                placeholder="DP"
                className="w-28 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono font-extrabold uppercase outline-none focus:border-slate-900 dark:focus:border-slate-400"
              />
              <span className="text-[11px] font-mono font-bold text-slate-400 truncate">
                {`${(draft.invoice_prefix || "DP").length >= 2 ? draft.invoice_prefix : "DP"}-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-12345`}
              </span>
            </div>
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-bold text-slate-500 mb-1">
              {isKm ? "ពាក្យសម្គាល់ខាងក្រោមវិក្កយបត្រ" : "Receipt Footer Note"}
            </label>
            <input
              type="text"
              value={draft.receipt_footer}
              onChange={(e) => setDraft({ ...draft, receipt_footer: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 outline-none focus:border-slate-900 dark:focus:border-slate-400"
            />
          </div>
          <div className="sm:col-span-2">
            <DepotFontSizePicker
              value={draft.print_font_scale}
              onChange={(next) => setDraft({ ...draft, print_font_scale: next })}
              showHint
            />
          </div>
        </div>
      </section>

      {/* 2. Sokleang Depot Dedicated KHQR / Bank QR */}
      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <FiSmartphone size={15} />
              {isKm
                ? "២. គណនី QR បង់ប្រាក់ដេប៉ូ (ABA / Bakong KHQR)"
                : "2. Depot Payment QR (ABA / Bakong KHQR)"}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {isKm
                ? "អាចប្តូរគណនី KHQR ដាច់ដោយឡែកសម្រាប់ដេប៉ូ សុខលាង (បង្ហោះរូប QR ដើម្បីទាញកូដស្វ័យប្រវត្តិ ឬបង្ហោះរូប QR ធនាគារផ្ទាល់)"
                : "Configure a dedicated KHQR or static bank QR image for Sokleang Depot (falls back to Mart KHQR if left empty)"}
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <input
              ref={qrDecodeInputRef}
              type="file"
              accept="image/*"
              onChange={handleImportKhqrPhoto}
              className="hidden"
            />
            <Button
              small
              variant="secondary"
              loading={importingQr}
              loadingText={isKm ? "កំពុងអាន QR..." : "Reading..."}
              onClick={() => qrDecodeInputRef.current?.click()}
            >
              <FiUpload size={13} />{" "}
              {isKm ? "បង្ហោះរូប KHQR (ទាញកូដ)" : "Import KHQR Photo"}
            </Button>

            <input
              ref={staticQrInputRef}
              type="file"
              accept="image/*"
              onChange={handleUploadStaticQrImage}
              className="hidden"
            />
            <Button
              small
              variant="secondary"
              loading={uploadingStaticQr}
              loadingText={isKm ? "កំពុងបង្ហោះ..." : "Uploading..."}
              onClick={() => staticQrInputRef.current?.click()}
            >
              <FiImage size={13} />{" "}
              {isKm ? "បង្ហោះរូប QR ផ្ទាល់" : "Upload QR Image"}
            </Button>

            <Button
              small
              variant="secondary"
              onClick={() =>
                setDraft((prev) => ({
                  ...prev,
                  bank_account_text: DEFAULT_DEPOT_SETTINGS.bank_account_text,
                  khqr: { ...DEFAULT_DEPOT_SETTINGS.khqr },
                }))
              }
            >
              <FiRotateCcw size={13} />{" "}
              {isKm ? "ប្រើ ABA ដើម (ASYA KRI)" : "Reset Default ABA"}
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
          <div className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs sm:text-sm">
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {isKm ? "Bakong Account ID (ឧ. name@aba)" : "Bakong Account ID"}
              </label>
              <input
                type="text"
                value={draft.khqr.bakong_account_id}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    khqr: { ...draft.khqr, bakong_account_id: e.target.value },
                  })
                }
                placeholder="sokleang@aba"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono font-bold outline-none focus:border-slate-900 dark:focus:border-slate-400"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {isKm ? "ឈ្មោះម្ចាស់គណនីលើ QR" : "Merchant Name"}
              </label>
              <input
                type="text"
                value={draft.khqr.merchant_name}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    khqr: { ...draft.khqr, merchant_name: e.target.value },
                  })
                }
                placeholder="SOKLEANG DEPOT"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-semibold outline-none focus:border-slate-900 dark:focus:border-slate-400"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {isKm ? "លេខគណនី USD (សម្រាប់ស្កេន $)" : "USD Account No."}
              </label>
              <input
                type="text"
                value={draft.khqr.usd_account_information || draft.khqr.account_information || ""}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    khqr: {
                      ...draft.khqr,
                      account_information: e.target.value,
                      usd_account_information: e.target.value,
                    },
                  })
                }
                placeholder="500602067"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono font-bold outline-none focus:border-slate-900 dark:focus:border-slate-400"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {isKm ? "លេខគណនី KHR (សម្រាប់ស្កេន ៛)" : "KHR Account No."}
              </label>
              <input
                type="text"
                value={draft.khqr.khr_account_information || ""}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    khqr: { ...draft.khqr, khr_account_information: e.target.value },
                  })
                }
                placeholder="010837563"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono font-bold outline-none focus:border-slate-900 dark:focus:border-slate-400"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {isKm ? "ឈ្មោះធនាគារ (Acquiring Bank)" : "Acquiring Bank"}
              </label>
              <input
                type="text"
                value={draft.khqr.acquiring_bank || ""}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    khqr: { ...draft.khqr, acquiring_bank: e.target.value },
                  })
                }
                placeholder="ABA Bank"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-semibold outline-none focus:border-slate-900 dark:focus:border-slate-400"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {isKm ? "ទីក្រុង / ខេត្ត" : "City / Province"}
              </label>
              <input
                type="text"
                value={draft.khqr.merchant_city}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    khqr: { ...draft.khqr, merchant_city: e.target.value },
                  })
                }
                placeholder="Prey Veng"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 outline-none focus:border-slate-900 dark:focus:border-slate-400"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {isKm ? "ប្រភេទគណនី" : "Account Type"}
              </label>
              <select
                value={draft.khqr.account_type}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    khqr: { ...draft.khqr, account_type: e.target.value },
                  })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-semibold outline-none"
              >
                <option value="individual">{isKm ? "គណនីផ្ទាល់ខ្លួន (Individual)" : "Individual"}</option>
                <option value="merchant">{isKm ? "គណនីអាជីវកម្ម (Merchant)" : "Merchant"}</option>
              </select>
            </div>

            <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px]">
              <span className="font-bold text-slate-600 dark:text-slate-300">
                {isKm ? "របៀបបង្ហាញ QR៖" : "QR Mode:"}
              </span>
              <div className="inline-flex rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-0.5 font-extrabold">
                {[
                  {
                    id: "verified_bank_qr",
                    label: isKm ? "QR ធនាគារពិត (ស្កេនបាន 100%)" : "Exact Bank QR (100% Scan)",
                  },
                  {
                    id: "dynamic_amount",
                    label: isKm ? "KHQR តម្លៃស្វ័យប្រវត្តិ" : "Auto-Amount Dynamic",
                  },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    disabled={m.id === "verified_bank_qr" && !draft.khqr.raw_khqr_string}
                    onClick={() =>
                      setDraft({
                        ...draft,
                        khqr: { ...draft.khqr, qr_mode: m.id },
                      })
                    }
                    className={`px-2.5 py-1 rounded-md cursor-pointer transition disabled:opacity-40 ${
                      (draft.khqr.qr_mode || "verified_bank_qr") === m.id
                        ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                        : "text-slate-600 dark:text-slate-300"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {isKm
                  ? "លេខគណនីធនាគារបង្ហាញលើវិក្កយបត្រ (ជម្រើស — ឧ. ABA: 000 123 456 SOK LEANG)"
                  : "Printed Bank Account Line (Optional — printed below KHQR on Invoices & Statements)"}
              </label>
              <input
                type="text"
                maxLength={120}
                value={draft.bank_account_text || ""}
                onChange={(e) => setDraft({ ...draft, bank_account_text: e.target.value })}
                placeholder={isKm ? "ឧ. ABA: 000 123 456 (SOK LEANG) / ACLEDA: 012 239 140" : "e.g. ABA: 000 123 456 (SOK LEANG)"}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-semibold outline-none focus:border-slate-900 dark:focus:border-slate-400"
              />
            </div>

            {draft.khqr.static_qr_image && (
              <div className="sm:col-span-2 flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs">
                <span className="font-semibold text-slate-700 dark:text-slate-300 truncate">
                  {isKm ? "កំពុងប្រើរូបភាព QR ដែលបានបង្ហោះផ្ទាល់" : "Custom uploaded QR image active"}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const prevQrUrl = draft.khqr?.static_qr_image || "";
                    const next = {
                      ...draft,
                      khqr: { ...draft.khqr, static_qr_image: "" },
                    };
                    setDraft(next);
                    depotApi.saveDepotSettings(next, actorEmail).then((res) => {
                      onSettingsUpdated?.(res.settings);
                      if (prevQrUrl) {
                        depotApi.deleteCreditProofPhotoFromStorage(prevQrUrl).catch(() => {});
                      }
                    });
                  }}
                  className="text-rose-600 font-bold hover:underline cursor-pointer shrink-0"
                >
                  {isKm ? "លុបរូប QR" : "Remove Image"}
                </button>
              </div>
            )}
          </div>

          {/* Live Preview with 1-Tap USD ($1) / KHR (4,000៛) Scan-Test Toggle */}
          <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-col items-center justify-center text-center gap-2">
            {!draft.khqr.static_qr_image && khqrPreview.qr && (
              <div className="inline-flex rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-0.5 text-[11px] font-extrabold">
                {[
                  { id: "USD", label: "$1 USD" },
                  { id: "KHR", label: `${previewKhrAmt.toLocaleString()}៛ KHR` },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setKhqrPreviewCurrency(opt.id)}
                    className={`px-2.5 py-1 rounded-lg cursor-pointer transition ${
                      khqrPreviewCurrency === opt.id
                        ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                        : "text-slate-600 dark:text-slate-300"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
            {draft.khqr.static_qr_image ? (
              <img
                src={normalizeImageUrl(draft.khqr.static_qr_image)}
                alt="Depot QR"
                className="w-40 h-40 object-contain rounded-xl bg-white p-1 border border-slate-200"
              />
            ) : khqrPreview.qr ? (
              <div className="p-2.5 rounded-xl bg-white border border-slate-200">
                <QRCodeSVG value={khqrPreview.qr} size={140} level="M" />
              </div>
            ) : (
              <div className="py-8 px-3 text-xs text-slate-400">
                {isKm
                  ? "បើទុកទំនេរ ប្រព័ន្ធនឹងប្រើ KHQR របស់ Sophea Mart ដោយស្វ័យប្រវត្តិ"
                  : "Leave empty to share Sophea Mart's KHQR automatically"}
              </div>
            )}
            <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
              {draft.khqr.static_qr_image
                ? isKm
                  ? "រូបភាព QR របស់ដេប៉ូ"
                  : "Depot Static QR"
                : khqrPreview.qr
                  ? `${khqrPreviewPresentation.merchantName} • ${khqrPreviewPresentation.subtitle}`
                  : isKm
                    ? "មើលជាមុន KHQR"
                    : "KHQR Preview"}
            </div>
            {!draft.khqr.static_qr_image && khqrPreview.qr && (
              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                {isKm
                  ? "អាចយកទូរស័ព្ទស្កេនសាកល្បងជាមួយ ABA ឥឡូវនេះបាន"
                  : "Scan-test live with ABA Mobile right now"}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 3. Saved Drivers & Driver Pick-List Preferences */}
      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4 shadow-sm">
        <div>
          <h2 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <FiTruck size={15} />
            {isKm
              ? "៣. បញ្ជីអ្នកបើកបរ & ការកំណត់ប័ណ្ណផ្ញើអ្នកដឹក"
              : "3. Saved Drivers & Pick-List Slip Preferences"}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {isKm
              ? "រក្សាទុកឈ្មោះអ្នកដឹកជញ្ជូនប្រចាំដេប៉ូ ដើម្បីចុចផ្ញើប័ណ្ណរៀបទំនិញឱ្យពួកគាត់រៀបឡើងឡានបានភ្លាមៗ ដោយមិនបាច់ហៅទូរស័ព្ទ"
              : "Save regular depot drivers so you can send a clean item pick-list directly from any invoice in 1 tap"}
          </p>
        </div>

        {/* Driver Slip Checkboxes */}
        <div className="flex flex-wrap gap-4 p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={draft.hide_prices_on_driver_slip}
              onChange={(e) =>
                setDraft({ ...draft, hide_prices_on_driver_slip: e.target.checked })
              }
              className="accent-slate-900 dark:accent-white"
            />
            {isKm
              ? "លាក់តម្លៃមុខទំនិញលើប័ណ្ណផ្ញើអ្នកដឹក (ណែនាំ)"
              : "Hide item prices on Driver Pick-List (Recommended)"}
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={draft.show_cod_on_driver_slip}
              onChange={(e) =>
                setDraft({ ...draft, show_cod_on_driver_slip: e.target.checked })
              }
              className="accent-slate-900 dark:accent-white"
            />
            {isKm
              ? "បង្ហាញប្រាក់ត្រូវប្រមូល (COD) បើអតិថិជនមិនទាន់បង់គ្រប់"
              : "Show COD balance to collect if unpaid"}
          </label>
        </div>

        {/* Add Driver Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 text-xs">
          <input
            type="text"
            value={newDriver.name}
            onChange={(e) => setNewDriver({ ...newDriver, name: e.target.value })}
            onKeyDown={handleDriverKeyDown}
            placeholder={isKm ? "ឈ្មោះអ្នកដឹក (ឧ. បង ធី)" : "Driver name"}
            className="sm:col-span-3 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-semibold outline-none"
          />
          <input
            type="text"
            value={newDriver.phone}
            onChange={(e) => setNewDriver({ ...newDriver, phone: e.target.value })}
            onKeyDown={handleDriverKeyDown}
            placeholder={isKm ? "លេខទូរស័ព្ទ" : "Phone"}
            className="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 outline-none"
          />
          <input
            type="text"
            value={newDriver.vehicle}
            onChange={(e) => setNewDriver({ ...newDriver, vehicle: e.target.value })}
            onKeyDown={handleDriverKeyDown}
            placeholder={isKm ? "ឡាន / ផ្លាកលេខ" : "Truck / Plate"}
            className="sm:col-span-3 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 outline-none"
          />
          <input
            type="text"
            value={newDriver.telegram}
            onChange={(e) => setNewDriver({ ...newDriver, telegram: e.target.value })}
            onKeyDown={handleDriverKeyDown}
            placeholder={isKm ? "@telegram (ជម្រើស)" : "@telegram (opt)"}
            className="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 outline-none"
          />
          <Button
            small
            variant="secondary"
            onClick={handleAddDriver}
            className="sm:col-span-2"
          >
            <FiPlus size={14} /> {isKm ? "បន្ថែមអ្នកដឹក" : "Add Driver"}
          </Button>
        </div>

        {/* Saved Drivers List */}
        {draft.drivers.length === 0 ? (
          <div className="text-xs text-slate-400 py-3 text-center">
            {isKm
              ? "មិនទាន់មានឈ្មោះអ្នកដឹកប្រចាំទេ — បន្ថែមខាងលើ រួចចុច «រក្សាទុកការកំណត់ទាំងអស់»"
              : "No saved drivers yet — add one above, then click Save All Settings"}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {draft.drivers.map((drv) => (
              <div
                key={drv.id}
                className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-bold text-slate-900 dark:text-white truncate">
                    {drv.name}{" "}
                    {drv.vehicle && (
                      <span className="font-normal text-slate-500">• {drv.vehicle}</span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-2">
                    {drv.phone && (
                      <span className="inline-flex items-center gap-1">
                        <FiPhone size={11} /> {drv.phone}
                      </span>
                    )}
                    {drv.telegram && <span className="font-mono">@{drv.telegram}</span>}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleRemoveDriver(drv.id)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/15 cursor-pointer"
                >
                  <FiTrash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 4. Customizable Delivery Fee Places (Nearby Communes, Villages & Districts) */}
      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <FiMapPin size={15} />
              {isKm
                ? "៤. តារាងថ្លៃដឹកជញ្ជូនតាមទីតាំង (អាចបន្ថែម/ប្តូរ/លុបឃុំ ភូមិ ឬស្រុកបានសេរី)"
                : "4. Customizable Delivery Fee Places (Local Communes, Villages & Districts)"}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {isKm
                ? "បន្ថែមទីតាំងជិតដេប៉ូ (ឧ. ឃុំ ភូមិ ផ្សារ ឬស្រុកជិតខាង) កែឈ្មោះ ឬលុបស្រុកឆ្ងាយចេញ — ប្រព័ន្ធបំពេញថ្លៃដឹកស្វ័យប្រវត្តិលើវិក្កយបត្រ"
                : "Add nearby communes/villages/markets, rename places, or remove far districts — auto-matches on invoices & POS"}
            </p>
          </div>
          <Button
            small
            loading={savingZones}
            loadingText={isKm ? "កំពុងរក្សាទុក..." : "Saving..."}
            onClick={handleSaveZones}
            className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
          >
            <FiCheck size={13} /> {isKm ? "រក្សាទុកតារាងថ្លៃដឹក" : "Save Fees"}
          </Button>
        </div>

        <DepotDeliveryZonesEditor
          zones={zonesDraft}
          onChange={setZonesDraft}
          triggerToast={triggerToast}
        />
      </section>

      {/* 5. Backup & Telegram Diagnostics */}
      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 shadow-sm">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
              {isKm ? "៥. បម្រុងទុកទិន្នន័យដេប៉ូ & សាកល្បង Telegram" : "5. Depot Data Backup & Telegram"}
            </h2>
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-extrabold ${
                backupStatus.isDue
                  ? "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                  : "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
              }`}
            >
              {backupStatus.isDue ? (
                <FiAlertTriangle size={11} />
              ) : (
                <FiCheckCircle size={11} />
              )}
              {backupStatus.neverBackedUp
                ? isKm
                  ? "គួរ Backup ប្រចាំខែ"
                  : "Backup Recommended"
                : backupStatus.isDue
                  ? isKm
                    ? `ហួស ${backupStatus.daysSinceBackup} ថ្ងៃ`
                    : `${backupStatus.daysSinceBackup}d overdue`
                  : isKm
                    ? `Backup ${backupStatus.lastBackupAt.slice(0, 10)}`
                    : `Backed up ${backupStatus.lastBackupAt.slice(0, 10)}`}
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {isKm
              ? `សម្ភារៈ ${materials.length} • មេជាង ${customers.length} • វិក្កយបត្រ ${orders.length} • ទទួលស្តុកចូល ${stockReceipts.length}`
              : `${materials.length} materials • ${customers.length} contractors • ${orders.length} orders • ${stockReceipts.length} stock-in logs`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            small
            variant="secondary"
            loading={testingTg}
            loadingText={isKm ? "កំពុងផ្ញើ..." : "Sending..."}
            onClick={handleTestTelegram}
          >
            <FiSend size={13} />{" "}
            {isKm ? "សាកល្បង Telegram ដេប៉ូ" : "Test Depot Telegram"}
          </Button>
          <Button small variant="secondary" onClick={() => setMaintenanceOpen(true)}>
            <FiHardDrive size={13} />{" "}
            {isKm ? "សម្អាតសំរាម & Backup" : "Trash Cleaner & Backup"}
          </Button>
          <Button small variant="secondary" onClick={handleExportBackup}>
            <FiDownload size={13} />{" "}
            {isKm ? "ទាញយក Backup (JSON)" : "Export Backup (JSON)"}
          </Button>
        </div>
      </section>

      {maintenanceOpen && (
        <Suspense fallback={null}>
          <SystemMaintenanceModal
            open={maintenanceOpen}
            onClose={() => setMaintenanceOpen(false)}
            actorEmail={actorEmail}
            onDataCleaned={() => onReload?.(true)}
            onSettingsRestored={({ depotSettings: nextS, deliveryZones: nextZ }) => {
              if (nextS) {
                setDraft(normalizeDepotSettings(nextS));
                onSettingsUpdated?.(nextS);
              }
              if (nextZ) {
                setZonesDraft(initZonesDraft(nextZ));
                onZonesUpdated?.(nextZ);
              }
            }}
            triggerToast={triggerToast}
          />
        </Suspense>
      )}
    </div>
  );
}
