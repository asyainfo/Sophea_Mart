import { useState, useEffect, lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import {
  FiSettings,
  FiPlus,
  FiGift,
  FiTrash2,
  FiShield,
  FiActivity,
  FiLock,
  FiCheckCircle,
  FiDatabase,
  FiRefreshCw,
  FiFileText,
  FiKey,
  FiUsers,
  FiClock,
  FiDollarSign,
  FiSmartphone,
  FiCheck,
  FiUploadCloud,
  FiHardDrive,
  FiPrinter,
  FiBluetooth,
  FiSend,
} from "react-icons/fi";
import { QRCodeSVG } from "qrcode.react";
import Button from "../ui/Button";
import { getAdminActivityLog, clearAdminActivityLog } from "../../utils/security";
import { sendTelegramDetailed } from "../../services/telegram";
import { formatCambodiaDateTime } from "../../utils/product";
import { DEFAULT_KHQR_CONFIG, clampExchangeRate } from "../../utils/storePrefs";
import { buildDynamicKhqr, parseKhqrString } from "../../utils/khqr";
import {
  connectBluetoothPrinter,
  connectSerialPrinter,
  disconnectThermalPrinter,
  getPrinterStatus,
  loadPrinterPrefs,
  savePrinterPrefs,
  printTestBluetoothReceipt,
  printReceiptSystem,
} from "../../utils/thermalPrinter";
import { supabase } from "../../services/supabase";
import { analyticsApi } from "../../services/analyticsApi";

const SecurityMfaModal = lazy(() => import("./SecurityMfaModal"));
const StaffManagerModal = lazy(() => import("./StaffManagerModal"));
const AuditHistoryModal = lazy(() => import("./AuditHistoryModal"));
const StorageAuditModal = lazy(() => import("./StorageAuditModal"));

function getFriendlyActivityMeta(action = "", t) {
  if (action === "product.stock") {
    return {
      label: t("admin.settings_tab.audit_labels.stock", "Stock"),
      tone: "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300",
    };
  }
  if (action === "product.price") {
    return {
      label: t("admin.settings_tab.audit_labels.price", "Price"),
      tone: "bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
    };
  }
  if (action === "product.create") {
    return {
      label: t("admin.settings_tab.audit_labels.create", "Added"),
      tone: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
    };
  }
  if (action === "product.update") {
    return {
      label: t("admin.settings_tab.audit_labels.update", "Updated"),
      tone: "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300",
    };
  }
  if (action === "product.delete") {
    return {
      label: t("admin.settings_tab.audit_labels.delete", "Deleted"),
      tone: "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300",
    };
  }
  if (action === "product.visibility") {
    return {
      label: t("admin.settings_tab.audit_labels.visibility", "Visibility"),
      tone: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
    };
  }
  if (action === "product.bulk") {
    return {
      label: t("admin.settings_tab.audit_labels.bulk", "Bulk Edit"),
      tone: "bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300",
    };
  }
  if (action.startsWith("pos.")) {
    return {
      label: t("admin.settings_tab.audit_labels.pos", "POS Sale"),
      tone: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
    };
  }
  if (action.startsWith("gift.")) {
    return {
      label: t("admin.settings_tab.audit_labels.gift", "Gift"),
      tone: "bg-pink-50 text-pink-700 dark:bg-pink-500/15 dark:text-pink-300",
    };
  }
  if (action.startsWith("settings.")) {
    return {
      label: t("admin.settings_tab.audit_labels.setting", "Settings"),
      tone: "bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300",
    };
  }
  return {
    label: t("admin.settings_tab.audit_labels.activity", "Activity"),
    tone: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
  };
}

export default function SettingsTab({
  promotionsEnabled,
  isLoadingSettings,
  onTogglePromotions,
  gifts = [],
  processingGiftId,
  onOpenGiftModal,
  onDeleteGift,
  userEmail,
  userRole,
  syncMode = "synced",
  productsCount = 0,
  onResyncCatalog,
  onOpenDailyClosing,
  exchangeRate = 4000,
  onSaveExchangeRate,
  khqrConfig = DEFAULT_KHQR_CONFIG,
  onSaveKhqrConfig,
  triggerToast,
}) {
  const { t, i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");
  const [activityLog, setActivityLog] = useState(() => getAdminActivityLog());
  const [mfaModalOpen, setMfaModalOpen] = useState(false);
  const [staffModalOpen, setStaffModalOpen] = useState(false);
  const [auditModalOpen, setAuditModalOpen] = useState(false);
  const [storageAuditOpen, setStorageAuditOpen] = useState(false);
  const [mfaEnabled, setMfaEnabled] = useState(false);
  const [resyncing, setResyncing] = useState(false);
  const [rateInput, setRateInput] = useState(() => String(exchangeRate || 4000));
  const [savingRate, setSavingRate] = useState(false);
  const [khqrDraft, setKhqrDraft] = useState(() => ({
    ...DEFAULT_KHQR_CONFIG,
    ...(khqrConfig || {}),
  }));
  const [savingKhqr, setSavingKhqr] = useState(false);
  const [importingQr, setImportingQr] = useState(false);
  const [storageHealth, setStorageHealth] = useState(null);
  const [loadingHealth, setLoadingHealth] = useState(false);
  const [pruningLogs, setPruningLogs] = useState(false);
  const [printerPrefs, setPrinterPrefs] = useState(() => loadPrinterPrefs());
  const [printerStatus, setPrinterStatus] = useState(() => getPrinterStatus());
  const [printerBusy, setPrinterBusy] = useState(false);
  const [testingTelegram, setTestingTelegram] = useState(false);

  const handleTestTelegram = async () => {
    if (testingTelegram) return;
    setTestingTelegram(true);
    try {
      const res = await sendTelegramDetailed(
        `✅ <b>SOPHEA MART — Telegram Connection Test</b>\n👤 Tested by: ${userEmail || "Admin"}\n🕒 ${new Date().toLocaleString("en-US", { timeZone: "Asia/Phnom_Penh" })} (ICT)`,
        "HTML",
      );
      triggerToast?.(
        res.ok
          ? isKm
            ? "✅ ភ្ជាប់ Telegram ជោគជ័យ! សូមពិនិត្យសារក្នុង Telegram ។"
            : "✅ Telegram test message delivered!"
          : isKm
            ? `មិនអាចផ្ញើ Telegram៖ ${res.error || "សូមពិនិត្យ Vercel Env"}`
            : `Telegram failed: ${res.error || "Check Vercel server env vars"}`,
        res.ok ? "success" : "error",
      );
    } finally {
      setTestingTelegram(false);
    }
  };

  const loadStorageHealth = async () => {
    setLoadingHealth(true);
    try {
      const { data } = await analyticsApi.fetchStorageHealth();
      if (data) setStorageHealth(data);
    } finally {
      setLoadingHealth(false);
    }
  };

  const handlePruneOldLogs = async () => {
    if (pruningLogs) return;
    setPruningLogs(true);
    try {
      const { data, error } = await analyticsApi.pruneOldLogs(90);
      if (error) throw error;
      const totalDeleted =
        Number(data?.deleted_logs || 0) + Number(data?.deleted_tombstones || 0);
      triggerToast?.(
        isKm
          ? `✅ បានសម្អាតកំណត់ត្រាចាស់ៗ (>៩០ ថ្ងៃ) ចំនួន ${totalDeleted}`
          : `✅ Pruned ${totalDeleted} old audit/tombstone record(s) (>90 days)`,
        "success",
      );
      loadStorageHealth();
    } catch (err) {
      triggerToast?.(
        `Storage cleanup unavailable: ${err?.message || "Run security_v2.sql"}`,
        "info",
      );
    } finally {
      setPruningLogs(false);
    }
  };

  useEffect(() => {
    setRateInput(String(exchangeRate || 4000));
  }, [exchangeRate]);

  useEffect(() => {
    if (khqrConfig) {
      setKhqrDraft({ ...DEFAULT_KHQR_CONFIG, ...khqrConfig });
    }
  }, [khqrConfig]);

  const khqrPreview = buildDynamicKhqr({
    bakongAccountID: khqrDraft.bakong_account_id,
    accountType: khqrDraft.account_type,
    merchantName: khqrDraft.merchant_name,
    merchantCity: khqrDraft.merchant_city,
    merchantID: khqrDraft.merchant_id,
    accountInformation: khqrDraft.account_information,
    acquiringBank: khqrDraft.acquiring_bank,
    amount: 1.0,
    currency: "USD",
    billNumber: "TEST-01",
    storeLabel: khqrDraft.store_label,
  });

  const handleImportKhqrImage = async (e) => {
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
          // Fall back cleanly to html5-qrcode below
        }
      }

      if (!decodedText) {
        const { Html5Qrcode } = await import("html5-qrcode");
        const scanner = new Html5Qrcode("khqr-image-scanner-tmp");
        try {
          decodedText = await scanner.scanFile(file, false);
        } finally {
          try {
            scanner.clear();
          } catch {
            // Ignore cleanup issues
          }
        }
      }

      const { data: parsed, error } = parseKhqrString(decodedText);
      if (error || !parsed) {
        throw new Error(error || "Could not extract Bakong KHQR details");
      }

      setKhqrDraft((prev) => ({
        ...prev,
        ...parsed,
      }));
      triggerToast?.(
        isKm
          ? `✅ ទាញបាន Bakong ID: ${parsed.bakong_account_id} — សូមចុច 'រក្សាទុក'`
          : `✅ Extracted Bakong ID: ${parsed.bakong_account_id} — click Save to apply`,
        "success",
      );
    } catch (err) {
      triggerToast?.(
        isKm
          ? `មិនអាចអាន QR ពីរូបភាពនេះបានទេ៖ ${err?.message || "សូមជ្រើសរូប QR ច្បាស់"}`
          : `Could not read KHQR from image: ${err?.message || "Try a clearer QR screenshot"}`,
        "error",
      );
    } finally {
      setImportingQr(false);
    }
  };

  const handleSaveRateClick = async () => {
    if (!onSaveExchangeRate || savingRate) return;
    setSavingRate(true);
    try {
      await onSaveExchangeRate(clampExchangeRate(rateInput));
    } finally {
      setSavingRate(false);
    }
  };

  const handleSaveKhqrClick = async () => {
    if (!onSaveKhqrConfig || savingKhqr) return;
    setSavingKhqr(true);
    try {
      await onSaveKhqrConfig(khqrDraft);
    } finally {
      setSavingKhqr(false);
    }
  };

  useEffect(() => {
    const sync = () => setActivityLog(getAdminActivityLog());
    window.addEventListener("admin-audit-updated", sync);
    return () => window.removeEventListener("admin-audit-updated", sync);
  }, []);

  useEffect(() => {
    let active = true;
    supabase.auth.mfa
      .listFactors()
      .then(({ data }) => {
        if (!active) return;
        const verified = (data?.totp || []).filter((f) => f.status === "verified");
        setMfaEnabled(verified.length > 0);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [mfaModalOpen]);

  useEffect(() => {
    loadStorageHealth();
    const syncPrinter = () => {
      setPrinterPrefs(loadPrinterPrefs());
      setPrinterStatus(getPrinterStatus());
    };
    window.addEventListener("thermal-printer-changed", syncPrinter);
    return () => window.removeEventListener("thermal-printer-changed", syncPrinter);
  }, []);

  const handleConnectBle = async () => {
    if (printerBusy) return;
    setPrinterBusy(true);
    try {
      const next = await connectBluetoothPrinter();
      triggerToast?.(
        isKm
          ? `✅ បានភ្ជាប់ម៉ាស៊ីនបោះពុម្ព៖ ${next.deviceName}`
          : `✅ Connected thermal printer: ${next.deviceName}`,
        "success",
      );
    } catch (err) {
      if (err?.name !== "NotFoundError") {
        triggerToast?.(err?.message || "Could not pair Bluetooth printer", "error");
      }
    } finally {
      setPrinterBusy(false);
    }
  };

  const handleConnectSerial = async () => {
    if (printerBusy) return;
    setPrinterBusy(true);
    try {
      const next = await connectSerialPrinter(printerPrefs.serialBaudRate);
      triggerToast?.(
        isKm
          ? `✅ បានភ្ជាប់ម៉ាស៊ីន Serial/USB៖ ${next.deviceName}`
          : `✅ Connected serial printer: ${next.deviceName}`,
        "success",
      );
    } catch (err) {
      if (err?.name !== "NotFoundError") {
        triggerToast?.(err?.message || "Could not open serial printer port", "error");
      }
    } finally {
      setPrinterBusy(false);
    }
  };

  const handleTestBtPrint = async () => {
    if (printerBusy) return;
    setPrinterBusy(true);
    try {
      await printTestBluetoothReceipt(printerPrefs.paperWidth);
      triggerToast?.(
        isKm ? "🖨️ បានបោះពុម្ពសាកល្បងតាម Bluetooth!" : "🖨️ Test receipt sent to Bluetooth printer!",
        "success",
      );
    } catch (err) {
      triggerToast?.(err?.message || "Test print failed", "error");
    } finally {
      setPrinterBusy(false);
    }
  };

  const handleForceResync = async () => {
    if (!onResyncCatalog || resyncing) return;
    setResyncing(true);
    try {
      await onResyncCatalog();
    } finally {
      setResyncing(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Security & Session Hardening Status */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 shadow-sm">
        <h2 className="text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2 mb-4">
          <FiShield className="text-blue-600 dark:text-blue-400" />
          {t("admin.settings_tab.security_title", "Security & Session Status")}
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          <div className="p-4 rounded-xl bg-emerald-50/70 dark:bg-emerald-500/10 border border-emerald-200/80 dark:border-emerald-500/20">
            <div className="flex items-center gap-2 text-xs font-bold uppercase text-emerald-700 dark:text-emerald-300">
              <FiCheckCircle size={14} />{" "}
              {t("admin.settings_tab.auth_role", "Authenticated Role")}
            </div>
            <div className="mt-1.5 font-bold text-sm text-slate-900 dark:text-white truncate">
              {userEmail || t("nav.role_staff", "Staff")}
            </div>
            <div className="text-xs text-slate-600 dark:text-slate-400 capitalize">
              {t("admin.settings_tab.role_prefix", "Role")}:{" "}
              {userRole === "admin"
                ? t("nav.role_admin", "Admin")
                : userRole === "cashier"
                  ? t("nav.role_cashier", "Cashier")
                  : userRole || "admin"}{" "}
              • {t("admin.settings_tab.guard_active", "Fail-Closed Guard Active")}
            </div>
          </div>

          <div className="p-4 rounded-xl bg-blue-50/70 dark:bg-blue-500/10 border border-blue-200/80 dark:border-blue-500/20">
            <div className="flex items-center gap-2 text-xs font-bold uppercase text-blue-700 dark:text-blue-300">
              <FiLock size={14} />{" "}
              {t("admin.settings_tab.session_policy", "Session & Token Policy")}
            </div>
            <div className="mt-1.5 font-bold text-sm text-slate-900 dark:text-white">
              {t("admin.settings_tab.idle_lock_title", "Keep Signed In (12h) / 30m Lock")}
            </div>
            <div className="text-xs text-slate-600 dark:text-slate-400">
              {t(
                "admin.settings_tab.idle_lock_desc",
                "5-attempt lockout • CSP & HSTS headers • Zero client secrets",
              )}
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
            <div className="flex items-center gap-2 text-xs font-bold uppercase text-slate-600 dark:text-slate-300">
              <FiKey size={14} />{" "}
              {t("admin.settings_tab.mfa_title", "Two-Factor Auth (2FA)")}
            </div>
            <div className="mt-1.5 font-bold text-sm text-slate-900 dark:text-white flex items-center justify-between gap-2">
              <span>
                {mfaEnabled
                  ? t("admin.settings_tab.mfa_enabled", "Enabled (TOTP)")
                  : t("admin.settings_tab.mfa_not_configured", "Not Configured")}
              </span>
              <button
                type="button"
                onClick={() => setMfaModalOpen(true)}
                className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
              >
                {mfaEnabled
                  ? t("admin.settings_tab.mfa_manage", "Manage")
                  : t("admin.settings_tab.mfa_enable", "Enable 2FA")}
              </button>
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {t(
                "admin.settings_tab.mfa_desc",
                "6-digit Authenticator verification at sign-in",
              )}
            </div>
          </div>
        </div>

        {/* Free-tier Sync, Daily Closing & Staff Roles */}
        <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-3.5">
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase text-slate-500 dark:text-slate-400">
                <FiDatabase size={13} />{" "}
                {t("admin.settings_tab.sync_title", "IndexedDB + Delta Sync")} (
                {syncMode})
              </div>
              <div className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                {t("admin.settings_tab.cached_count", "{{count}} products cached locally", {
                  count: productsCount,
                })}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {t(
                  "admin.settings_tab.sync_desc",
                  "Minimizes Supabase Free-Tier egress on startup",
                )}
              </div>
            </div>
            {onResyncCatalog && (
              <Button small variant="secondary" onClick={handleForceResync} loading={resyncing}>
                <FiRefreshCw size={13} />{" "}
                {t("admin.settings_tab.resync_btn", "Resync")}
              </Button>
            )}
          </div>

          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase text-slate-500 dark:text-slate-400">
                <FiActivity size={13} />{" "}
                {t("admin.settings_tab.closing_title", "Daily Closing & Telegram Report")}
              </div>
              <div className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                {t(
                  "admin.settings_tab.closing_subtitle",
                  "Cash, Bank, Credits & Profit",
                )}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {t(
                  "admin.settings_tab.closing_desc",
                  "Uses Supabase server RPC for fast daily closing summaries",
                )}
              </div>
            </div>
            <div className="flex flex-col sm:flex-row md:flex-col items-end gap-1.5 shrink-0">
              {onOpenDailyClosing && (
                <Button small variant="primary" onClick={onOpenDailyClosing}>
                  <FiFileText size={13} />{" "}
                  {t("admin.settings_tab.open_report", "Open Report")}
                </Button>
              )}
              <Button
                small
                variant="secondary"
                loading={testingTelegram}
                onClick={handleTestTelegram}
              >
                <FiSend size={12} />{" "}
                {isKm ? "សាកល្បង Telegram" : "Test Telegram"}
              </Button>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase text-slate-500 dark:text-slate-400">
                <FiUsers size={13} />{" "}
                {t("admin.settings_tab.staff_title", "Staff & Access Roles")}
              </div>
              <div className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                {t("admin.settings_tab.staff_subtitle", "Admin & Cashier Permissions")}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {t(
                  "admin.settings_tab.staff_desc",
                  "Assign or revoke staff roles securely via RLS",
                )}
              </div>
            </div>
            <Button small variant="secondary" onClick={() => setStaffModalOpen(true)}>
              <FiUsers size={13} />{" "}
              {t("admin.settings_tab.manage_staff", "Manage")}
            </Button>
          </div>
        </div>

        {/* Supabase Free-Tier DB Storage Health & Log Maintenance */}
        {storageHealth && (
          <div className="mt-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase text-slate-500 dark:text-slate-400">
                <FiDatabase size={13} className="text-emerald-500" />
                {isKm
                  ? "ទំហំ Supabase Free-Tier & ការថែទាំទិន្នន័យ"
                  : "Supabase Free-Tier DB Storage & Maintenance"}
              </div>
              <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white flex flex-wrap items-center gap-x-3 gap-y-1">
                {storageHealth.db_bytes != null && (
                  <span className="text-blue-600 dark:text-blue-400">
                    {(Number(storageHealth.db_bytes) / (1024 * 1024)).toFixed(1)} MB / 500 MB
                  </span>
                )}
                <span>
                  {storageHealth.products_count ?? 0} {isKm ? "ផលិតផល" : "Products"}
                </span>
                <span>•</span>
                <span>
                  {storageHealth.orders_count ?? 0} {isKm ? "ការបញ្ជាទិញ" : "Orders"}
                </span>
                <span>•</span>
                <span>
                  {storageHealth.audit_logs_count ?? 0} {isKm ? "កំណត់ត្រា Audit" : "Audit Logs"}
                </span>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {isKm
                  ? "រូបភាពថ្មីត្រូវបានបង្រួមជា WebP ស្វ័យប្រវត្តិ • លុបកំណត់ត្រាចាស់ជាង ៩០ ថ្ងៃដើម្បីឱ្យប្រព័ន្ធលឿន"
                  : "Uploads auto-compress to lightweight WebP • Prune >90d logs to keep DB fast & tiny"}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={loadStorageHealth}
                disabled={loadingHealth}
                title="Refresh DB stats"
                className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <FiRefreshCw size={13} className={loadingHealth ? "animate-spin" : ""} />
              </button>
              <Button small variant="secondary" onClick={handlePruneOldLogs} loading={pruningLogs}>
                <FiTrash2 size={13} />{" "}
                {isKm ? "សម្អាត Log >៩០ថ្ងៃ" : "Prune Logs >90d"}
              </Button>
              <Button small variant="secondary" onClick={() => setStorageAuditOpen(true)}>
                <FiHardDrive size={13} />{" "}
                {isKm ? "ស្កេនរូបភាពមិនប្រើ" : "Unused Images"}
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Store Settings + Free Gifts */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 shadow-sm space-y-6">
        <h2 className="text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
          <FiSettings className="text-blue-600 dark:text-blue-400" />
          {t("admin.settings_tab.title", "Store Configuration")}
        </h2>

        {/* Exchange Rate & Dynamic KHQR Payment Setup */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-1">
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                <FiDollarSign className="text-emerald-500" size={16} />
                {t("admin.settings_tab.exchange_rate_title", "USD → KHR Exchange Rate")}
              </div>
              <div className="flex items-center gap-1">
                {[4000, 4050, 4100].map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRateInput(String(r))}
                    className={`px-2 py-0.5 rounded-md text-[11px] font-bold cursor-pointer transition ${
                      Number(rateInput) === r
                        ? "bg-blue-600 text-white"
                        : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                    }`}
                  >
                    {r}៛
                  </button>
                ))}
              </div>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t(
                "admin.settings_tab.exchange_rate_desc",
                "Saved in store_settings and applied across POS Cashier, receipts, and closing reports.",
              )}
            </p>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min="3000"
                max="6000"
                step="50"
                value={rateInput}
                onChange={(e) => setRateInput(e.target.value)}
                className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-bold text-slate-900 dark:text-white outline-none focus:border-blue-500"
              />
              <Button small onClick={handleSaveRateClick} loading={savingRate}>
                <FiCheck size={13} /> {t("product_inspector.save", "Save")}
              </Button>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                <FiSmartphone className="text-blue-600 dark:text-blue-400" size={16} />
                {t("admin.settings_tab.khqr_title", "Dynamic Bakong / ABA KHQR")}
              </div>
              <div className="inline-flex shrink-0 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-bold">
                {[
                  { id: "individual", label: isKm ? "ផ្ទាល់ខ្លួន" : "Individual" },
                  { id: "merchant", label: isKm ? "អាជីវកម្ម" : "Merchant" },
                ].map((tp) => (
                  <button
                    key={tp.id}
                    type="button"
                    onClick={() => setKhqrDraft((d) => ({ ...d, account_type: tp.id }))}
                    className={`px-2.5 py-1 whitespace-nowrap cursor-pointer ${
                      khqrDraft.account_type === tp.id
                        ? "bg-blue-600 text-white"
                        : "text-slate-500"
                    }`}
                  >
                    {tp.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-blue-50/70 dark:bg-blue-500/10 border border-blue-200/80 dark:border-blue-500/20 text-xs">
              <span className="text-[11px] text-blue-800 dark:text-blue-200 font-semibold">
                {isKm
                  ? "មានរូប QR ABA / Bakong ស្រាប់មែនទេ?"
                  : "Have an existing ABA / Bakong QR photo?"}
              </span>
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-blue-300 dark:border-blue-500/30 text-blue-700 dark:text-blue-300 text-[11px] font-bold cursor-pointer hover:bg-blue-50 transition">
                <FiUploadCloud size={13} />
                <span>
                  {importingQr
                    ? isKm
                      ? "កំពុងអាន QR..."
                      : "Reading QR..."
                    : isKm
                      ? "ស្កេនយកពីរូប QR"
                      : "Import from QR Image"}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleImportKhqrImage}
                  disabled={importingQr}
                  className="hidden"
                />
              </label>
              <div id="khqr-image-scanner-tmp" className="hidden" />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={khqrDraft.bakong_account_id}
                onChange={(e) =>
                  setKhqrDraft((d) => ({ ...d, bakong_account_id: e.target.value }))
                }
                placeholder="Bakong ID (e.g. sophea@aba)"
                className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono text-slate-900 dark:text-white outline-none focus:border-blue-500"
              />
              <input
                type="text"
                value={khqrDraft.merchant_name}
                onChange={(e) =>
                  setKhqrDraft((d) => ({ ...d, merchant_name: e.target.value }))
                }
                placeholder="Merchant Name (SOPHEA MART)"
                className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white outline-none focus:border-blue-500"
              />
              {khqrDraft.account_type === "merchant" && (
                <>
                  <input
                    type="text"
                    value={khqrDraft.merchant_id}
                    onChange={(e) =>
                      setKhqrDraft((d) => ({ ...d, merchant_id: e.target.value }))
                    }
                    placeholder="Merchant ID"
                    className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono text-slate-900 dark:text-white outline-none"
                  />
                  <input
                    type="text"
                    value={khqrDraft.acquiring_bank}
                    onChange={(e) =>
                      setKhqrDraft((d) => ({ ...d, acquiring_bank: e.target.value }))
                    }
                    placeholder="Acquiring Bank (e.g. ABA Bank)"
                    className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white outline-none"
                  />
                </>
              )}
            </div>

            <label className="flex items-start gap-2 pt-0.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={Boolean(khqrDraft.auto_verify_payment)}
                onChange={(e) =>
                  setKhqrDraft((d) => ({
                    ...d,
                    auto_verify_payment: e.target.checked,
                  }))
                }
                className="mt-0.5 rounded accent-blue-600"
              />
              <span className="text-[11px] leading-snug text-slate-600 dark:text-slate-300">
                <strong className="block text-slate-800 dark:text-slate-100">
                  {isKm
                    ? "ផ្ទៀងផ្ទាត់ការបង់ប្រាក់ Bakong ស្វ័យប្រវត្តិ (Auto-Verify)"
                    : "Auto-Verify Bakong Payment Status in POS"}
                </strong>
                <span className="text-slate-400">
                  {isKm
                    ? "ប្រើជាមួយ BAKONG_API_TOKEN លើ Vercel (បិទ = បញ្ជាក់ដោយដៃ)"
                    : "Polls /api/khqr-status using Vercel BAKONG_API_TOKEN (OFF = manual confirm)"}
                </span>
              </span>
            </label>

            <div className="flex items-center justify-between gap-2 pt-0.5">
              {khqrPreview.qr ? (
                <div className="flex items-center gap-2 text-[11px] text-emerald-700 dark:text-emerald-300 font-semibold">
                  <div className="p-1 bg-white rounded-lg border border-slate-200">
                    <QRCodeSVG value={khqrPreview.qr} size={36} />
                  </div>
                  <span>{isKm ? "KHQR រួចរាល់សម្រាប់ POS ($1 Test)" : "Live KHQR ready in POS"}</span>
                </div>
              ) : (
                <span className="text-[11px] text-slate-400">
                  {isKm ? "បញ្ចូល Bakong ID ដើម្បីបង្កើត QR ស្វ័យប្រវត្តិក្នុង POS" : "Enter Bakong ID to auto-generate bill QR in POS"}
                </span>
              )}
              <Button small onClick={handleSaveKhqrClick} loading={savingKhqr}>
                <FiCheck size={13} /> {t("product_inspector.save", "Save")}
              </Button>
            </div>
          </div>
        </div>

        {/* Thermal Receipt & Bluetooth Printer Hardware Setup */}
        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
              <FiPrinter className="text-blue-600 dark:text-blue-400" size={16} />
              {isKm
                ? "ម៉ាស៊ីនបោះពុម្ពវិក្កយបត្រ & បាកូដ (Bluetooth / USB Thermal)"
                : "Thermal Receipt & Barcode Printer (Bluetooth / USB)"}
            </div>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                printerStatus.connected
                  ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                  : "bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
              }`}
            >
              {printerStatus.connected
                ? `🟢 ${printerStatus.deviceName}`
                : isKm
                  ? "មិនទាន់ភ្ជាប់ផ្ទាល់ (ប្រើ OS Print)"
                  : "Not directly paired (System Print Ready)"}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-stretch text-xs">
            <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <span className="font-semibold text-slate-600 dark:text-slate-300">
                {isKm ? "ទំហំក្រដាស៖" : "Paper Width:"}
              </span>
              <div className="inline-flex rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700">
                {["58mm", "80mm"].map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => savePrinterPrefs({ paperWidth: sz })}
                    className={`px-2.5 py-1 font-bold cursor-pointer ${
                      printerPrefs.paperWidth === sz
                        ? "bg-blue-600 text-white"
                        : "text-slate-600 dark:text-slate-300"
                    }`}
                  >
                    {sz}
                  </button>
                ))}
              </div>
            </div>

            <label className="flex items-center gap-2 p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={Boolean(printerPrefs.autoPrintReceipt)}
                onChange={(e) => savePrinterPrefs({ autoPrintReceipt: e.target.checked })}
                className="accent-blue-600 rounded"
              />
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                {isKm
                  ? "បោះពុម្ព Bluetooth ស្វ័យប្រវត្តិក្រោយគិតលុយ"
                  : "Auto-print via Bluetooth after POS checkout"}
              </span>
            </label>

            <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <span className="font-semibold text-slate-600 dark:text-slate-300">
                {isKm ? "ល្បឿន Serial:" : "Serial Baud:"}
              </span>
              <select
                value={printerPrefs.serialBaudRate}
                onChange={(e) => savePrinterPrefs({ serialBaudRate: Number(e.target.value) })}
                className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-bold text-slate-800 dark:text-slate-200"
              >
                {[9600, 19200, 38400, 57600, 115200].map((b) => (
                  <option key={b} value={b}>
                    {b} bps
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {printerStatus.bleSupported && (
              <Button small variant="primary" loading={printerBusy} onClick={handleConnectBle}>
                <FiBluetooth size={14} />{" "}
                {isKm ? "ភ្ជាប់ Bluetooth (BLE)" : "Connect Bluetooth (BLE)"}
              </Button>
            )}
            {printerStatus.serialSupported && (
              <Button small variant="secondary" loading={printerBusy} onClick={handleConnectSerial}>
                <FiPrinter size={14} />{" "}
                {isKm ? "ភ្ជាប់ Serial / USB SPP" : "Connect Serial / USB Port"}
              </Button>
            )}
            {printerStatus.connected && (
              <>
                <Button small variant="success" loading={printerBusy} onClick={handleTestBtPrint}>
                  <FiPrinter size={13} /> {isKm ? "សាកល្បងបោះពុម្ព BT" : "Test Bluetooth Print"}
                </Button>
                <Button
                  small
                  variant="ghost"
                  onClick={() => disconnectThermalPrinter()}
                >
                  {isKm ? "ផ្តាច់ម៉ាស៊ីន" : "Disconnect"}
                </Button>
              </>
            )}
            <Button
              small
              variant="secondary"
              onClick={() =>
                printReceiptSystem(
                  {
                    id: "TEST-SYS",
                    date: new Date().toLocaleString("en-US", {
                      timeZone: "Asia/Phnom_Penh",
                    }),
                    cashier: userEmail || "Admin",
                    paymentMethod: "cash",
                    items: [
                      { name: "Angkor Beer 330ml / ស្រាបៀរអង្គរ", qty: 2, price: 0.75 },
                      { name: "ម្សៅស៊ុប គ្រីក្រហម 145g", qty: 1, price: 0.75 },
                    ],
                    totalUsd: 2.25,
                  },
                  printerPrefs.paperWidth,
                )
              }
            >
              <FiPrinter size={13} />{" "}
              {isKm
                ? `សាកល្បងបោះពុម្ព (${printerPrefs.paperWidth})`
                : `Test System Print (${printerPrefs.paperWidth})`}
            </Button>
          </div>

          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            {isKm
              ? "ជំនួយ៖ Bluetooth (BLE/Serial) បោះពុម្ពអក្សរខ្មែរ និង Riel (៛) ជារូបភាព 203 DPI ភ្លាមៗដោយគ្មានផ្ទាំង Print Dialog។ សម្រាប់ម៉ាស៊ីន Xprinter / USB ដែលភ្ជាប់ក្នុង macOS/Windows System Printers ត្រូវប្រើ 'Print' — ប្រព័ន្ធកំណត់ទំហំ 58mm / 80mm / 40×30mm ស្វ័យប្រវត្តិ (គ្មានទំព័រទទេទី ២ ទេ)។"
              : "Tip: Bluetooth/Serial direct printing sends crisp 203 DPI Khmer + English bitmap receipts with zero Print dialog. For USB/OS-paired Xprinter or Barcode printers (40×30mm, 50×30mm, 58mm, 80mm), standard Print uses an isolated exact-size page (no blank page 2 or localhost URL footer)."}
          </p>
        </div>

        <div className="flex items-center justify-between gap-4 py-4 border-y border-slate-100 dark:border-slate-800">
          <div>
            <h4 className="font-bold text-sm sm:text-base text-slate-900 dark:text-white">
              {t("admin.settings_tab.enable_promotions", "Enable Free Gift Promotions")}
            </h4>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
              {t(
                "admin.settings_tab.enable_desc",
                "Toggle free gift promotion setting in store_settings.",
              )}
            </p>
          </div>

          <button
            type="button"
            disabled={isLoadingSettings}
            onClick={onTogglePromotions}
            className={`w-13 h-7 rounded-full p-0.5 transition-colors shrink-0 cursor-pointer ${
              promotionsEnabled ? "bg-emerald-500" : "bg-slate-300 dark:bg-slate-700"
            } ${isLoadingSettings ? "opacity-50" : ""}`}
          >
            <div
              className={`w-6 h-6 rounded-full bg-white shadow transition-transform ${
                promotionsEnabled ? "translate-x-6" : "translate-x-0"
              }`}
            />
          </button>
        </div>

        {/* Free Gifts Table */}
        <div>
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {t("admin.settings_tab.inventory_title", "Free Gifts Inventory")}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t(
                  "admin.settings_tab.inventory_desc",
                  "Manage promotional gift items stored in Supabase.",
                )}
              </p>
            </div>
            <Button onClick={onOpenGiftModal}>
              <FiPlus size={15} /> {t("admin.settings_tab.add_gift", "Add Gift")}
            </Button>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">
                    {t("admin.settings_tab.image", "Image")}
                  </th>
                  <th className="py-3 px-4">
                    {t("admin.settings_tab.gift_name", "Gift Name")}
                  </th>
                  <th className="py-3 px-4 text-right">
                    {t("admin.settings_tab.action", "Action")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {gifts.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="py-10 text-center text-slate-400">
                      {t("admin.settings_tab.no_gifts", "No gifts added yet.")}
                    </td>
                  </tr>
                ) : (
                  gifts.map((gift) => (
                    <tr key={gift.id}>
                      <td className="py-3 px-4">
                        {gift.image_url ? (
                          <img
                            src={gift.image_url}
                            alt={gift.name}
                            className="w-11 h-11 rounded-lg object-cover border border-slate-200 dark:border-slate-700"
                          />
                        ) : (
                          <div className="w-11 h-11 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400">
                            <FiGift />
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">
                        {gift.name}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          disabled={processingGiftId === gift.id}
                          onClick={() => onDeleteGift?.(gift.id, gift.name, gift.image_url)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400 text-xs font-bold cursor-pointer"
                        >
                          <FiTrash2 size={13} />
                          {processingGiftId === gift.id
                            ? "..."
                            : t("admin.settings_tab.remove", "Remove")}
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Session Activity Log (Operational Changes Only — clean labels) */}
      {(() => {
        const visibleActivityLog = activityLog.filter(
          (item) => !String(item.action || "").startsWith("auth."),
        );
        return (
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 shadow-sm">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <FiActivity className="text-blue-600 dark:text-blue-400" />
                {t("admin.settings_tab.audit_title", "Recent Store Activity")}
              </h3>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setAuditModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 dark:bg-blue-500/15 dark:hover:bg-blue-500/25 text-blue-700 dark:text-blue-300 text-xs font-bold transition cursor-pointer"
                >
                  <FiClock size={12} />{" "}
                  {t("admin.settings_tab.global_history", "Server History")}
                </button>
                {visibleActivityLog.length > 0 && (
                  <button
                    type="button"
                    onClick={clearAdminActivityLog}
                    className="text-xs font-semibold text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 transition cursor-pointer"
                  >
                    {t("admin.settings_tab.clear_audit", "Clear")}
                  </button>
                )}
              </div>
            </div>
            {visibleActivityLog.length === 0 ? (
              <p className="text-xs text-slate-400 py-4">
                {t(
                  "admin.settings_tab.no_audit",
                  "No inventory or store changes recorded in this session yet.",
                )}
              </p>
            ) : (
              <div className="max-h-60 overflow-y-auto custom-scroll divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {visibleActivityLog.slice(0, 20).map((item) => {
                  const meta = getFriendlyActivityMeta(item.action, t);
                  return (
                    <div key={item.id} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold shrink-0 ${meta.tone}`}
                        >
                          {meta.label}
                        </span>
                        <span className="text-slate-800 dark:text-slate-200 font-medium truncate">
                          {item.summary}
                        </span>
                      </div>
                      <span className="text-slate-400 shrink-0">
                        {formatCambodiaDateTime(item.at, i18n.language)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })()}

      {mfaModalOpen && (
        <Suspense fallback={null}>
          <SecurityMfaModal
            open={mfaModalOpen}
            onClose={() => setMfaModalOpen(false)}
            triggerToast={triggerToast}
          />
        </Suspense>
      )}

      {staffModalOpen && (
        <Suspense fallback={null}>
          <StaffManagerModal
            open={staffModalOpen}
            onClose={() => setStaffModalOpen(false)}
            triggerToast={triggerToast}
          />
        </Suspense>
      )}

      {auditModalOpen && (
        <Suspense fallback={null}>
          <AuditHistoryModal
            open={auditModalOpen}
            onClose={() => setAuditModalOpen(false)}
            triggerToast={triggerToast}
          />
        </Suspense>
      )}

      {storageAuditOpen && (
        <Suspense fallback={null}>
          <StorageAuditModal
            open={storageAuditOpen}
            onClose={() => setStorageAuditOpen(false)}
            triggerToast={triggerToast}
          />
        </Suspense>
      )}
    </div>
  );
}
