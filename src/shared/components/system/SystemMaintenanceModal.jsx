import { useState, useEffect, useCallback } from "react";
import { useTranslation } from "react-i18next";
import {
  FiHardDrive,
  FiUploadCloud,
  FiCheckCircle,
  FiAlertTriangle,
  FiArchive,
  FiDownload,
  FiTrash2,
  FiRefreshCw,
  FiShield,
  FiImage,
  FiDatabase,
  FiZap,
} from "react-icons/fi";
import Modal from "../ui/Modal";
import Button from "../ui/Button";
import { supabase } from "../../services/supabase";
import { analyticsApi } from "../../../features/mart/services/analyticsApi";
import { depotApi } from "../../../features/depot/services/depotApi";
import {
  clearSafeLocalBrowserCache,
  findArchivableOldRecords,
  findTrashRecords,
  inspectBackupJsonText,
} from "../../utils/backupPrefs";
import { downloadBlobFile } from "../../utils/security";

export default function SystemMaintenanceModal({
  open = false,
  onClose,
  actorEmail = "",
  initialTab = "trash", // "trash" | "verify" | "archive"
  onSettingsRestored,
  onDataCleaned,
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");

  const [tab, setTab] = useState(initialTab || "trash");

  useEffect(() => {
    if (open && initialTab) setTab(initialTab);
  }, [open, initialTab]);

  // Tab 1: Clear Trash & Performance Cleaner (Voided Depot/Mart, Audit Logs, Orphan Photos, Cache)
  const [trashScanning, setTrashScanning] = useState(false);
  const [trashResult, setTrashResult] = useState(null);
  const [logKeepDays, setLogKeepDays] = useState(60);
  const [cleaningAction, setCleaningAction] = useState(""); // "" | "depot_void" | "mart_void" | "logs" | "photos" | "cache" | "all"

  // Tab 2: JSON Backup Inspector & Safe Settings Restore
  const [backupFileName, setBackupFileName] = useState("");
  const [inspection, setInspection] = useState(null);
  const [restoringPrefs, setRestoringPrefs] = useState(false);

  // Tab 3: Free-Tier Annual Settled Invoice Archiver (>1 Year)
  const [olderThanDays, setOlderThanDays] = useState(365);
  const [scanning, setScanning] = useState(false);
  const [scanResult, setScanResult] = useState(null);
  const [archiveDownloaded, setArchiveDownloaded] = useState(false);
  const [pruning, setPruning] = useState(false);

  const scanTrashData = useCallback(async () => {
    setTrashScanning(true);
    try {
      const [depotRes, martRes, storageHealthRes, orphanRes] = await Promise.all([
        depotApi.fetchAll(true).catch(() => ({ orders: [] })),
        supabase
          .from("Orders")
          .select("id, status, created_at")
          .in("status", ["voided", "cancelled", "canceled"])
          .limit(500)
          .then((r) => r)
          .catch(() => ({ data: [] })),
        analyticsApi.fetchStorageHealth().catch(() => ({ data: null })),
        analyticsApi.auditUnusedStorageImages().catch(() => ({ orphaned: [], orphanedBytes: 0 })),
      ]);

      const trashOrders = findTrashRecords({
        depotOrders: depotRes?.orders || [],
        martOrders: Array.isArray(martRes?.data) ? martRes.data : [],
      });

      setTrashResult({
        ...trashOrders,
        auditLogsCount: Number(storageHealthRes?.data?.audit_logs_count || 0),
        dbBytes: storageHealthRes?.data?.db_bytes ?? null,
        orphanedPhotos: Array.isArray(orphanRes?.orphaned) ? orphanRes.orphaned : [],
        orphanedBytes: Number(orphanRes?.orphanedBytes || 0),
      });
    } finally {
      setTrashScanning(false);
    }
  }, []);

  useEffect(() => {
    if (open && tab === "trash" && !trashResult && !trashScanning) {
      scanTrashData();
    }
  }, [open, tab, trashResult, trashScanning, scanTrashData]);

  const handlePurgeVoidedDepot = async () => {
    if (!trashResult?.voidedDepotOrders?.length || cleaningAction) return;
    setCleaningAction("depot_void");
    try {
      const ids = trashResult.voidedDepotOrders.map((o) => o.id);
      const { deletedCount, error } = await depotApi.purgeVoidedDepotTrash(ids, actorEmail);
      if (error) throw error;
      triggerToast?.(
        isKm
          ? `បានសម្អាតវិក្កយបត្រ និងការកក់បោះបង់ដេប៉ូចំនួន ${deletedCount}!`
          : `Purged ${deletedCount} voided Depot order(s) & cancelled booking(s)!`,
        "success",
      );
      onDataCleaned?.();
      await scanTrashData();
    } catch (err) {
      triggerToast?.(err?.message || "Failed to purge Depot trash", "error");
    } finally {
      setCleaningAction("");
    }
  };

  const handlePurgeVoidedMart = async () => {
    if (!trashResult?.voidedMartOrders?.length || cleaningAction) return;
    setCleaningAction("mart_void");
    try {
      const ids = trashResult.voidedMartOrders.map((o) => o.id);
      const { deletedCount, error } = await analyticsApi.deleteOrders({ orderIds: ids });
      if (error) throw error;
      triggerToast?.(
        isKm
          ? `បានសម្អាតវិក្កយបត្រលុបចោល Mart ចំនួន ${deletedCount}!`
          : `Purged ${deletedCount} voided/cancelled Mart order(s)!`,
        "success",
      );
      onDataCleaned?.();
      await scanTrashData();
    } catch (err) {
      triggerToast?.(err?.message || "Failed to purge Mart trash", "error");
    } finally {
      setCleaningAction("");
    }
  };

  const handlePruneAuditLogs = async () => {
    if (cleaningAction) return;
    setCleaningAction("logs");
    try {
      const { data, error } = await analyticsApi.pruneOldLogs(logKeepDays);
      if (error) throw error;
      const total = Number(data?.deleted_logs || 0) + Number(data?.deleted_tombstones || 0);
      triggerToast?.(
        isKm
          ? `បានសម្អាតកំណត់ត្រា Audit ចាស់ជាង ${logKeepDays} ថ្ងៃចំនួន ${total}!`
          : `Pruned ${total} audit log & tombstone record(s) older than ${logKeepDays}d!`,
        "success",
      );
      onDataCleaned?.();
      await scanTrashData();
    } catch (err) {
      triggerToast?.(err?.message || "Log pruning requires security_v2.sql", "info");
    } finally {
      setCleaningAction("");
    }
  };

  const handlePurgeOrphanPhotos = async () => {
    if (!trashResult?.orphanedPhotos?.length || cleaningAction) return;
    setCleaningAction("photos");
    try {
      const { deletedCount, error } = await analyticsApi.deleteUnusedStorageImages(
        trashResult.orphanedPhotos,
      );
      if (error) throw error;
      triggerToast?.(
        isKm
          ? `បានលុបរូបភាពសំរាមមិនប្រើចំនួន ${deletedCount} ពី Supabase Storage!`
          : `Deleted ${deletedCount} unused image(s) from Supabase Storage!`,
        "success",
      );
      onDataCleaned?.();
      await scanTrashData();
    } catch (err) {
      triggerToast?.(err?.message || "Failed to clean unused images", "error");
    } finally {
      setCleaningAction("");
    }
  };

  const handleClearBrowserCache = () => {
    const res = clearSafeLocalBrowserCache();
    depotApi.clearCache();
    onDataCleaned?.();
    triggerToast?.(
      isKm
        ? `បានសម្អាត Cache ក្នុងកម្មវិធី (${res.clearedKeys} ធាតុ • ${res.freedKb} KB) ដោយមិនប៉ះពាល់ការចូលគណនី និងការកំណត់ទេ!`
        : `Cleared local app cache (${res.clearedKeys} items • ${res.freedKb} KB) — session & settings preserved!`,
      "success",
    );
  };

  const handleClearAllTrash = async () => {
    if (!trashResult || cleaningAction) return;
    setCleaningAction("all");
    try {
      const summaryParts = [];
      if (trashResult.voidedDepotOrders.length > 0) {
        const res = await depotApi.purgeVoidedDepotTrash(
          trashResult.voidedDepotOrders.map((o) => o.id),
          actorEmail,
        );
        if (!res.error && res.deletedCount > 0) {
          summaryParts.push(`Depot ${res.deletedCount}`);
        }
      }
      if (trashResult.voidedMartOrders.length > 0) {
        const res = await analyticsApi.deleteOrders({
          orderIds: trashResult.voidedMartOrders.map((o) => o.id),
        });
        if (!res.error && res.deletedCount > 0) {
          summaryParts.push(`Mart ${res.deletedCount}`);
        }
      }
      if (trashResult.orphanedPhotos.length > 0) {
        const res = await analyticsApi.deleteUnusedStorageImages(trashResult.orphanedPhotos);
        if (!res.error && res.deletedCount > 0) {
          summaryParts.push(`${res.deletedCount} Photos`);
        }
      }
      const logRes = await analyticsApi.pruneOldLogs(logKeepDays).catch(() => ({ data: null }));
      const prunedLogs =
        Number(logRes?.data?.deleted_logs || 0) + Number(logRes?.data?.deleted_tombstones || 0);
      if (prunedLogs > 0) {
        summaryParts.push(`${prunedLogs} Logs`);
      }
      const cacheRes = clearSafeLocalBrowserCache();
      depotApi.clearCache();
      if (cacheRes.clearedKeys > 0) {
        summaryParts.push(`Cache ${cacheRes.freedKb}KB`);
      }

      triggerToast?.(
        isKm
          ? summaryParts.length > 0
            ? `បានសម្អាតទិន្នន័យសំរាមរួចរាល់ (${summaryParts.join(" • ")})!`
            : "ប្រព័ន្ធរបស់អ្នកស្អាត និងលឿនល្អរួចហើយ!"
          : summaryParts.length > 0
            ? `Trash cleaned successfully (${summaryParts.join(" • ")})!`
            : "System is already clean & optimized!",
        "success",
      );
      onDataCleaned?.();
      await scanTrashData();
    } catch (err) {
      triggerToast?.(err?.message || "Trash cleanup failed", "error");
    } finally {
      setCleaningAction("");
    }
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBackupFileName(file.name);
    try {
      const text = await file.text();
      setInspection(inspectBackupJsonText(text));
    } catch {
      setInspection({ valid: false, error: "Could not read selected file." });
    }
  };

  const handleRestoreSettingsOnly = async () => {
    if (!inspection?.valid || restoringPrefs) return;
    const { depotSettings, deliveryZones } = inspection.restorable || {};
    if (!depotSettings && !deliveryZones) return;
    setRestoringPrefs(true);
    try {
      if (depotSettings) {
        const res = await depotApi.saveDepotSettings(depotSettings, actorEmail);
        onSettingsRestored?.({ depotSettings: res.settings });
      }
      if (deliveryZones) {
        const res = await depotApi.saveDeliveryZones(deliveryZones, actorEmail);
        onSettingsRestored?.({ deliveryZones: res.zones });
      }
      triggerToast?.(
        isKm
          ? "បានស្ដារការកំណត់ដេប៉ូ និងតារាងថ្លៃដឹកពី Backup រួចរាល់!"
          : "Restored Depot settings & delivery zones safely from backup!",
        "success",
      );
    } finally {
      setRestoringPrefs(false);
    }
  };

  const scanOldRecords = useCallback(async (days = olderThanDays) => {
    setScanning(true);
    setArchiveDownloaded(false);
    try {
      const [depotRes, martRes] = await Promise.all([
        depotApi.fetchAll(false).catch(() => ({ orders: [] })),
        supabase
          .from("Orders")
          .select("id, created_at, total_usd, status, payment_method")
          .order("created_at", { ascending: true })
          .limit(1000),
      ]);
      const res = findArchivableOldRecords({
        depotOrders: depotRes?.orders || [],
        martOrders: Array.isArray(martRes.data) ? martRes.data : [],
        olderThanDays: days,
      });
      setScanResult(res);
    } finally {
      setScanning(false);
    }
  }, [olderThanDays]);

  useEffect(() => {
    if (open && tab === "archive" && !scanResult && !scanning) {
      scanOldRecords(olderThanDays);
    }
  }, [open, tab, scanResult, scanning, scanOldRecords, olderThanDays]);

  const handleDownloadArchive = () => {
    if (!scanResult || scanResult.totalArchivableCount === 0) return;
    const payload = {
      schema_version: "V1.0.0-archive",
      archived_at: new Date().toISOString(),
      cutoff_date: scanResult.cutoffIso,
      older_than_days: olderThanDays,
      counts: {
        depot_orders: scanResult.depotArchiveOrders.length,
        mart_orders: scanResult.martArchiveOrders.length,
      },
      depot_orders: scanResult.depotArchiveOrders,
      mart_orders: scanResult.martArchiveOrders,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json;charset=utf-8;",
    });
    downloadBlobFile(blob, `sophea-archive-before-${scanResult.cutoffIso}.json`);
    setArchiveDownloaded(true);
    triggerToast?.(
      isKm
        ? `បានទាញយកប័ណ្ណសារចាស់ (${scanResult.totalArchivableCount} វិក្កយបត្រ) — ឥឡូវអាចសម្អាតដើម្បីសន្សំទំហំបាន!`
        : `Downloaded archive (${scanResult.totalArchivableCount} settled orders) — prune unlocked!`,
      "success",
    );
  };

  const handlePruneArchived = async () => {
    if (!scanResult || !archiveDownloaded || pruning) return;
    setPruning(true);
    try {
      let deletedDepot = 0;
      let deletedMart = 0;

      if (scanResult.depotArchiveOrders.length > 0) {
        const ids = scanResult.depotArchiveOrders.map((o) => o.id);
        const { deletedCount, error } = await depotApi.pruneArchivedDepotOrders(
          ids,
          actorEmail,
        );
        if (error) throw error;
        deletedDepot = deletedCount;
      }

      if (scanResult.martArchiveOrders.length > 0) {
        const ids = scanResult.martArchiveOrders.map((o) => o.id);
        for (let i = 0; i < ids.length; i += 50) {
          const batch = ids.slice(i, i + 50);
          const { error } = await supabase.from("Orders").delete().in("id", batch);
          if (error) throw error;
          deletedMart += batch.length;
        }
      }

      triggerToast?.(
        isKm
          ? `បានសម្អាតវិក្កយបត្រចាស់រួចរាល់ (Depot ${deletedDepot} + Mart ${deletedMart})!`
          : `Pruned archived settled orders (Depot ${deletedDepot} + Mart ${deletedMart})!`,
        "success",
      );
      onDataCleaned?.();
      await scanOldRecords(olderThanDays);
    } catch (err) {
      triggerToast?.(err?.message || "Archive prune failed", "error");
    } finally {
      setPruning(false);
    }
  };

  const isBusy = Boolean(pruning || restoringPrefs || cleaningAction);
  const totalTrashItems =
    (trashResult?.totalTrashCount || 0) + (trashResult?.orphanedPhotos?.length || 0);

  return (
    <Modal
      open={open}
      onClose={() => !isBusy && onClose?.()}
      title={
        <span className="flex items-center gap-2">
          <FiHardDrive className="text-slate-700 dark:text-slate-300" />
          {isKm
            ? "ថែទាំប្រព័ន្ធ — សម្អាតសំរាម, Backup & ប័ណ្ណសារ"
            : "System Maintenance — Trash Cleaner, Backup & Archiver"}
        </span>
      }
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4">
        {/* 3-Tab Mode Switcher */}
        <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] sm:text-xs font-extrabold">
          <button
            type="button"
            onClick={() => setTab("trash")}
            className={`py-2 px-1.5 rounded-xl transition cursor-pointer flex items-center justify-center gap-1.5 ${
              tab === "trash"
                ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-sm"
                : "text-slate-600 dark:text-slate-300"
            }`}
          >
            <FiTrash2 size={13} />
            <span className="truncate">{isKm ? "សម្អាតសំរាម" : "Clear Trash"}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("verify")}
            className={`py-2 px-1.5 rounded-xl transition cursor-pointer flex items-center justify-center gap-1.5 ${
              tab === "verify"
                ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-sm"
                : "text-slate-600 dark:text-slate-300"
            }`}
          >
            <FiUploadCloud size={13} />
            <span className="truncate">{isKm ? "ពិនិត្យ Backup" : "Verify Backup"}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("archive")}
            className={`py-2 px-1.5 rounded-xl transition cursor-pointer flex items-center justify-center gap-1.5 ${
              tab === "archive"
                ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-sm"
                : "text-slate-600 dark:text-slate-300"
            }`}
          >
            <FiArchive size={13} />
            <span className="truncate">{isKm ? "ប័ណ្ណសារ >១ឆ្នាំ" : "Archive >1Yr"}</span>
          </button>
        </div>

        {/* TAB 1: CLEAR TRASH DATA & PERFORMANCE CLEANER */}
        {tab === "trash" && (
          <div className="space-y-3.5">
            <div className="rounded-xl p-3 bg-emerald-50/70 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 text-xs text-emerald-900 dark:text-emerald-200 flex items-start gap-2">
              <FiShield size={16} className="shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
              <div>
                <div className="font-extrabold">
                  {isKm
                    ? "សម្អាតទិន្នន័យសំរាមដោយសុវត្ថិភាព ១០០% — បង្កើនល្បឿន Supabase Free Tier"
                    : "100% Safe Trash Cleaner — Keeps Supabase Free Tier Fast & Lightweight"}
                </div>
                <div className="text-[11px] opacity-85 mt-0.5">
                  {isKm
                    ? "លុបតែវិក្កយបត្របោះបង់ (Voided) ការកក់បោះបង់ រូបភាពមិនប្រើ Log ចាស់ៗ និង Cache ក្នុងកម្មវិធីប៉ុណ្ណោះ — មិនប៉ះពាល់ការលក់សកម្ម ឬសៀវភៅបំណុលឡើយ។"
                    : "Removes ONLY voided orders, cancelled bookings, orphaned Storage photos, old audit logs & disposable cache — active sales and open debts are never touched."}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              {trashResult?.dbBytes != null ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-700 dark:text-slate-200">
                  <FiDatabase size={13} className="text-emerald-600 dark:text-emerald-400" />
                  Supabase DB: {(Number(trashResult.dbBytes) / (1024 * 1024)).toFixed(1)} MB / 500 MB
                </span>
              ) : (
                <span className="text-xs font-bold text-slate-500">
                  {isKm ? "ស្ថានភាពទិន្នន័យសំរាម (Mart + Depot)" : "Trash Scan (Mart + Depot)"}
                </span>
              )}
              <div className="flex items-center gap-1.5">
                <Button
                  small
                  variant="secondary"
                  disabled={trashScanning || Boolean(cleaningAction)}
                  onClick={scanTrashData}
                >
                  <FiRefreshCw size={13} className={trashScanning ? "animate-spin" : ""} />{" "}
                  {isKm ? "ស្កេនម្តងទៀត" : "Rescan"}
                </Button>
                <Button
                  small
                  variant="primary"
                  loading={cleaningAction === "all"}
                  loadingText={isKm ? "កំពុងសម្អាត..." : "Cleaning..."}
                  disabled={trashScanning || Boolean(cleaningAction)}
                  onClick={handleClearAllTrash}
                  className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
                >
                  <FiZap size={13} />{" "}
                  {isKm
                    ? `សម្អាតសំរាមទាំងអស់${totalTrashItems > 0 ? ` (${totalTrashItems})` : ""}`
                    : `Clean All Trash${totalTrashItems > 0 ? ` (${totalTrashItems})` : ""}`}
                </Button>
              </div>
            </div>

            {trashScanning ? (
              <div className="py-10 text-center text-xs text-slate-500">
                {isKm
                  ? "កំពុងស្កេនវិក្កយបត្របោះបង់ ការកក់បោះបង់ រូបភាពមិនប្រើ និងកំណត់ត្រាចាស់ៗ..."
                  : "Scanning voided orders, cancelled bookings, unused Storage images & logs..."}
              </div>
            ) : trashResult ? (
              <div className="space-y-2.5 text-xs">
                {/* 1. Voided Depot Orders & Cancelled Phone Bookings */}
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-extrabold text-slate-900 dark:text-white">
                      {isKm
                        ? `វិក្កយបត្រ & ការកក់បោះបង់ដេប៉ូ (Voided Depot): ${trashResult.voidedDepotOrders.length}`
                        : `Voided Depot Orders & Cancelled Bookings: ${trashResult.voidedDepotOrders.length}`}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {isKm
                        ? `ការកក់បោះបង់ ${trashResult.cancelledBookings.length} • វិក្កយបត្រលុបចោល ${trashResult.voidedDepotInvoices.length}`
                        : `${trashResult.cancelledBookings.length} cancelled bookings • ${trashResult.voidedDepotInvoices.length} voided invoices`}
                    </div>
                  </div>
                  <Button
                    small
                    variant="secondary"
                    disabled={trashResult.voidedDepotOrders.length === 0 || Boolean(cleaningAction)}
                    loading={cleaningAction === "depot_void"}
                    onClick={handlePurgeVoidedDepot}
                  >
                    <FiTrash2 size={12} /> {isKm ? "លុបចោល" : "Purge"}
                  </Button>
                </div>

                {/* 2. Voided / Cancelled Mart Orders */}
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-extrabold text-slate-900 dark:text-white">
                      {isKm
                        ? `វិក្កយបត្រលុបចោល Sophea Mart (Voided): ${trashResult.voidedMartOrders.length}`
                        : `Voided / Cancelled Mart Orders: ${trashResult.voidedMartOrders.length}`}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {isKm
                        ? "សម្អាតវិក្កយបត្រ Void ដើម្បីកាត់បន្ថយជួរទិន្នន័យលើ Supabase"
                        : "Removes voided retail receipts & linked order items"}
                    </div>
                  </div>
                  <Button
                    small
                    variant="secondary"
                    disabled={trashResult.voidedMartOrders.length === 0 || Boolean(cleaningAction)}
                    loading={cleaningAction === "mart_void"}
                    onClick={handlePurgeVoidedMart}
                  >
                    <FiTrash2 size={12} /> {isKm ? "លុបចោល" : "Purge"}
                  </Button>
                </div>

                {/* 3. Orphaned Supabase Storage Photos */}
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <FiImage size={13} className="text-amber-600 dark:text-amber-400" />
                      {isKm
                        ? `រូបភាពសំរាមមិនប្រើក្នុង Storage: ${trashResult.orphanedPhotos.length} រូប`
                        : `Unused Orphaned Storage Images: ${trashResult.orphanedPhotos.length}`}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {trashResult.orphanedPhotos.length > 0
                        ? isKm
                          ? `អាចសន្សំទំហំបានប្រហែល ${(trashResult.orphanedBytes / 1024).toFixed(0)} KB ក្នុង Supabase Storage`
                          : `Reclaims ~${(trashResult.orphanedBytes / 1024).toFixed(0)} KB in Supabase Storage`
                        : isKm
                          ? "គ្មានរូបភាពសំរាមទេ — ទំហំផ្ទុករូបភាពស្អាតល្អ!"
                          : "No orphaned images found — Storage is clean!"}
                    </div>
                  </div>
                  <Button
                    small
                    variant="secondary"
                    disabled={trashResult.orphanedPhotos.length === 0 || Boolean(cleaningAction)}
                    loading={cleaningAction === "photos"}
                    onClick={handlePurgeOrphanPhotos}
                  >
                    <FiTrash2 size={12} /> {isKm ? "លុបរូបសំរាម" : "Delete"}
                  </Button>
                </div>

                {/* 4. Old Audit Logs & Tombstones */}
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="font-extrabold text-slate-900 dark:text-white">
                      {isKm
                        ? `កំណត់ត្រា Audit Logs សរុប៖ ${trashResult.auditLogsCount}`
                        : `Server Audit Logs Total: ${trashResult.auditLogsCount}`}
                    </div>
                    <div className="flex items-center gap-1">
                      {[30, 60, 90].map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => setLogKeepDays(d)}
                          className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold border cursor-pointer ${
                            logKeepDays === d
                              ? "bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white"
                              : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                          }`}
                        >
                          {isKm ? `លុបចាស់ >${d} ថ្ងៃ` : `>${d}d old`}
                        </button>
                      ))}
                    </div>
                  </div>
                  <Button
                    small
                    variant="secondary"
                    disabled={Boolean(cleaningAction)}
                    loading={cleaningAction === "logs"}
                    onClick={handlePruneAuditLogs}
                  >
                    <FiTrash2 size={12} /> {isKm ? "សម្អាត Logs" : "Prune Logs"}
                  </Button>
                </div>

                {/* 5. Disposable Browser Cache Reset */}
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-extrabold text-slate-900 dark:text-white">
                      {isKm
                        ? "សម្អាត Cache ក្នុងទូរស័ព្ទ / កុំព្យូទ័រ (បង្កើនល្បឿន)"
                        : "Clear Local App Cache (Speed Boost)"}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {isKm
                        ? "រក្សាទុកការចូលគណនី KHQR ការកំណត់ និងបញ្ជីលក់ Offline ដោយសុវត្ថិភាព"
                        : "Safely preserves login session, KHQR settings & pending offline sales"}
                    </div>
                  </div>
                  <Button
                    small
                    variant="secondary"
                    disabled={Boolean(cleaningAction)}
                    onClick={handleClearBrowserCache}
                  >
                    <FiZap size={12} /> {isKm ? "សម្អាត Cache" : "Clear Cache"}
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        )}

        {/* TAB 2: JSON BACKUP INSPECTOR */}
        {tab === "verify" && (
          <div className="space-y-4">
            <label className="block rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-6 text-center cursor-pointer hover:border-slate-500 transition">
              <FiUploadCloud size={26} className="mx-auto text-slate-500 mb-2" />
              <div className="text-sm font-extrabold text-slate-900 dark:text-white">
                {backupFileName ||
                  (isKm
                    ? "ជ្រើសឯកសារ Backup JSON ដើម្បីពិនិត្យសុវត្ថិភាព"
                    : "Choose a Backup JSON File to Inspect")}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {isKm
                  ? "គាំទ្រទាំង Backup រួម (Mart + Depot) និង Backup ដេប៉ូ — មិនកែប្រែទិន្នន័យលើ Supabase ដោយស្វ័យប្រវត្តិទេ"
                  : "Supports Combined (Mart + Depot) & Depot-only backups — read-only inspection, zero automatic overwrites"}
              </p>
              <input
                type="file"
                accept="application/json,.json"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>

            {inspection && !inspection.valid && (
              <div className="rounded-2xl p-4 bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 flex items-start gap-2.5 text-xs text-rose-700 dark:text-rose-300 font-semibold">
                <FiAlertTriangle size={16} className="shrink-0 mt-0.5" />
                <div>{inspection.error}</div>
              </div>
            )}

            {inspection?.valid && (
              <div className="rounded-2xl p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400 font-extrabold text-sm">
                    <FiCheckCircle size={16} />
                    {isKm ? "ឯកសារ Backup ត្រឹមត្រូវ ១០០%" : "Backup Integrity Verified"}
                  </div>
                  <span className="text-[11px] font-mono text-slate-500">
                    {inspection.schemaVersion} • {inspection.exportedAt?.slice(0, 10) || "—"}
                  </span>
                </div>

                {inspection.warnings?.length > 0 && (
                  <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 text-[11px] text-amber-800 dark:text-amber-300 font-semibold space-y-0.5">
                    {inspection.warnings.map((w, i) => (
                      <div key={i}>• {w}</div>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                  {[
                    { label: isKm ? "ផលិតផល Mart" : "Mart Products", val: inspection.counts.martProducts },
                    { label: isKm ? "វិក្កយបត្រ Mart" : "Mart Orders", val: inspection.counts.martOrders },
                    { label: isKm ? "បំណុល Mart" : "Mart Credits", val: inspection.counts.martCredits },
                    { label: isKm ? "សម្ភារៈដេប៉ូ" : "Depot Materials", val: inspection.counts.depotMaterials },
                    { label: isKm ? "អតិថិជន / មេជាង" : "Depot Customers", val: inspection.counts.depotCustomers },
                    { label: isKm ? "វិក្កយបត្រដេប៉ូ" : "Depot Orders", val: inspection.counts.depotOrders },
                    { label: isKm ? "ការទូទាត់ដេប៉ូ" : "Depot Payments", val: inspection.counts.depotPayments },
                    { label: isKm ? "ទទួលស្តុកចូល" : "Stock-In Bills", val: inspection.counts.depotStockReceipts },
                    { label: isKm ? "ចំណាយដេប៉ូ" : "Depot Expenses", val: inspection.counts.depotExpenses },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    >
                      <div className="text-[10.5px] font-bold text-slate-500">{item.label}</div>
                      <div className="text-base font-black text-slate-900 dark:text-white tabular-nums">
                        {item.val.toLocaleString()}
                      </div>
                    </div>
                  ))}
                </div>

                {(inspection.restorable?.depotSettings || inspection.restorable?.deliveryZones) && (
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-500">
                      {isKm
                        ? "អាចស្ដារការកំណត់ដេប៉ូ (KHQR, អ្នកដឹក, តារាងថ្លៃដឹក) ដោយសុវត្ថិភាព ដោយមិនប៉ះពាល់ស្តុក ឬបំណុល"
                        : "Safely restore Depot settings (KHQR, drivers, delivery rates) without touching live orders or debts"}
                    </span>
                    <Button
                      small
                      loading={restoringPrefs}
                      onClick={handleRestoreSettingsOnly}
                      className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
                    >
                      <FiShield size={13} />{" "}
                      {isKm ? "ស្ដារការកំណត់ដេប៉ូ" : "Restore Settings Only"}
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: ANNUAL SETTLED INVOICE ARCHIVER */}
        {tab === "archive" && (
          <div className="space-y-4">
            <div className="rounded-xl p-3 bg-emerald-50/70 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 text-xs text-emerald-900 dark:text-emerald-200 flex items-start gap-2">
              <FiShield size={16} className="shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
              <div>
                <div className="font-extrabold">
                  {isKm
                    ? "ការពារសុវត្ថិភាព ១០០% — មិនប៉ះពាល់បំណុលអតិថិជនឡើយ"
                    : "100% Debt-Safe Archiving — Unpaid Credits Are Protected"}
                </div>
                <div className="text-[11px] opacity-85 mt-0.5">
                  {isKm
                    ? "ប្រព័ន្ធជ្រើសតែវិក្កយបត្រចាស់ដែលបានបង់ដាច់ និងដឹកជញ្ជូនរួចរាល់ប៉ុណ្ណោះ។ សៀវភៅជំពាក់ (១–៥ ឆ្នាំ) និងបំណុលនៅសល់ត្រូវបានការពារជានិច្ច។"
                    : "Only fully paid & delivered invoices older than the cutoff are selected. Multi-year Credit Book (CR-*) and unpaid balances are NEVER touched."}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs">
                {[
                  { days: 365, label: isKm ? "> ១ ឆ្នាំ" : "> 1 Year" },
                  { days: 545, label: isKm ? "> ១៨ ខែ" : "> 18 Months" },
                  { days: 730, label: isKm ? "> ២ ឆ្នាំ" : "> 2 Years" },
                ].map((opt) => (
                  <button
                    key={opt.days}
                    type="button"
                    onClick={() => {
                      setOlderThanDays(opt.days);
                      scanOldRecords(opt.days);
                    }}
                    className={`px-3 py-1.5 rounded-xl font-bold border transition cursor-pointer ${
                      olderThanDays === opt.days
                        ? "bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white"
                        : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <Button small variant="secondary" disabled={scanning} onClick={() => scanOldRecords(olderThanDays)}>
                <FiRefreshCw size={13} className={scanning ? "animate-spin" : ""} />{" "}
                {isKm ? "ស្កេនម្តងទៀត" : "Rescan"}
              </Button>
            </div>

            {scanning ? (
              <div className="py-8 text-center text-xs text-slate-500">
                {isKm ? "កំពុងស្កេនវិក្កយបត្រចាស់ៗដែលបង់ដាច់..." : "Scanning settled historical invoices..."}
              </div>
            ) : scanResult ? (
              <div className="space-y-3">
                <div className="grid grid-cols-3 gap-2.5 text-xs">
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    <div className="text-[10.5px] font-bold text-slate-500">
                      {isKm ? "វិក្កយបត្រដេប៉ូអាចរក្សាទុក" : "Depot Settled Old"}
                    </div>
                    <div className="text-lg font-black text-slate-900 dark:text-white mt-0.5 tabular-nums">
                      {scanResult.depotArchiveOrders.length}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    <div className="text-[10.5px] font-bold text-slate-500">
                      {isKm ? "វិក្កយបត្រ Mart អាចរក្សាទុក" : "Mart Completed Old"}
                    </div>
                    <div className="text-lg font-black text-slate-900 dark:text-white mt-0.5 tabular-nums">
                      {scanResult.martArchiveOrders.length}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30">
                    <div className="text-[10.5px] font-bold text-emerald-700 dark:text-emerald-300">
                      {isKm ? "បានការពារ (នៅជំពាក់)" : "Protected (Unpaid/CR)"}
                    </div>
                    <div className="text-lg font-black text-emerald-700 dark:text-emerald-300 mt-0.5 tabular-nums">
                      {scanResult.skippedUnpaidCount}
                    </div>
                  </div>
                </div>

                {scanResult.totalArchivableCount === 0 ? (
                  <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-center text-xs font-semibold text-slate-500">
                    {isKm
                      ? `គ្មានវិក្កយបត្របង់ដាច់ណាចាស់ជាង ${scanResult.cutoffIso} ទេ — ទិន្នន័យ Supabase របស់អ្នកស្អាតល្អ!`
                      : `No settled orders older than ${scanResult.cutoffIso} — your Free-Tier database is clean!`}
                  </div>
                ) : (
                  <div className="p-4 rounded-xl bg-amber-50/70 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 space-y-3 text-xs">
                    <div className="font-bold text-amber-900 dark:text-amber-200">
                      {isKm
                        ? `ជំហានសុវត្ថិភាព ២ ដំណាក់កាល (មុនថ្ងៃ ${scanResult.cutoffIso})៖ ទាញយកប័ណ្ណសារ JSON ជាមុន រួចទើបបើកប៊ូតុងសម្អាត`
                        : `Safe 2-Step Workflow (before ${scanResult.cutoffIso}): Download JSON Archive first to unlock Prune`}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button small variant="secondary" onClick={handleDownloadArchive}>
                        <FiDownload size={13} />{" "}
                        {isKm
                          ? `១. ទាញយកប័ណ្ណសារ JSON (${scanResult.totalArchivableCount})`
                          : `1. Download JSON Archive (${scanResult.totalArchivableCount})`}
                      </Button>
                      <Button
                        small
                        variant="danger"
                        disabled={!archiveDownloaded || pruning}
                        onClick={handlePruneArchived}
                      >
                        <FiTrash2 size={13} />{" "}
                        {pruning
                          ? isKm
                            ? "កំពុងសម្អាត..."
                            : "Pruning..."
                          : isKm
                            ? "២. សម្អាតវិក្កយបត្រដែលបានទាញយក"
                            : "2. Prune Archived Orders"}
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        )}
      </div>
    </Modal>
  );
}
