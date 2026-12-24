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
} from "react-icons/fi";
import Modal from "../ui/Modal";
import Button from "../ui/Button";
import { supabase } from "../../services/supabase";
import { depotApi } from "../../../features/depot/services/depotApi";
import {
  findArchivableOldRecords,
  inspectBackupJsonText,
} from "../../utils/backupPrefs";
import { downloadBlobFile } from "../../utils/security";

export default function SystemMaintenanceModal({
  open = false,
  onClose,
  actorEmail = "",
  onSettingsRestored,
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");

  const [tab, setTab] = useState("verify"); // "verify" | "archive"

  // Tab 1: JSON Backup Inspector & Safe Settings Restore
  const [backupFileName, setBackupFileName] = useState("");
  const [inspection, setInspection] = useState(null);
  const [restoringPrefs, setRestoringPrefs] = useState(false);

  // Tab 2: Free-Tier Annual Settled Invoice Archiver (>1 Year)
  const [olderThanDays, setOlderThanDays] = useState(365);
  const [scanning, setScanning] = useState(false);
  const [scanResult, setScanResult] = useState(null);
  const [archiveDownloaded, setArchiveDownloaded] = useState(false);
  const [pruning, setPruning] = useState(false);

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
      await scanOldRecords(olderThanDays);
    } catch (err) {
      triggerToast?.(err?.message || "Archive prune failed", "error");
    } finally {
      setPruning(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => !pruning && !restoringPrefs && onClose?.()}
      title={
        <span className="flex items-center gap-2">
          <FiHardDrive className="text-slate-700 dark:text-slate-300" />
          {isKm
            ? "ថែទាំប្រព័ន្ធ — ពិនិត្យ Backup & ប័ណ្ណសារ >១ឆ្នាំ"
            : "System Maintenance — Backup Verifier & Annual Archiver"}
        </span>
      }
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4">
        {/* Mode Switcher */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-extrabold">
          <button
            type="button"
            onClick={() => setTab("verify")}
            className={`py-2 rounded-xl transition cursor-pointer flex items-center justify-center gap-1.5 ${
              tab === "verify"
                ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-sm"
                : "text-slate-600 dark:text-slate-300"
            }`}
          >
            <FiUploadCloud size={14} />{" "}
            {isKm ? "ពិនិត្យឯកសារ Backup" : "Verify / Preview Backup"}
          </button>
          <button
            type="button"
            onClick={() => setTab("archive")}
            className={`py-2 rounded-xl transition cursor-pointer flex items-center justify-center gap-1.5 ${
              tab === "archive"
                ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-sm"
                : "text-slate-600 dark:text-slate-300"
            }`}
          >
            <FiArchive size={14} />{" "}
            {isKm ? "ប័ណ្ណសារ >១ឆ្នាំ (Free Tier)" : "Annual Archiver (>1 Yr)"}
          </button>
        </div>

        {/* TAB 1: JSON BACKUP INSPECTOR */}
        {tab === "verify" ? (
          <div className="space-y-4">
            <label className="block rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-6 text-center cursor-pointer hover:border-slate-500 transition">
              <FiUploadCloud size={26} className="mx-auto text-slate-500 mb-2" />
              <div className="text-sm font-extrabold text-slate-900 dark:text-white">
                {backupFileName ||
                  (isKm
                    ? "ជ្រើសឯកសារ JSON Backup ដើម្បីផ្ទៀងផ្ទាត់សុវត្ថិភាព"
                    : "Choose a downloaded JSON Backup file to verify")}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                {isKm
                  ? "គាំទ្រទាំង Backup រួម (Mart + Depot) និង Backup ដេប៉ូ សុខលាង • មិនលុបទិន្នន័យបច្ចុប្បន្នទេ"
                  : "Supports Combined (Mart + Depot) and Depot-only JSON files • Read-only verification"}
              </div>
              <input
                type="file"
                accept=".json,application/json"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>

            {inspection && !inspection.valid && (
              <div className="rounded-xl p-3.5 bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-xs font-bold text-rose-700 dark:text-rose-300 flex items-center gap-2">
                <FiAlertTriangle size={16} className="shrink-0" />
                <span>{inspection.error}</span>
              </div>
            )}

            {inspection && inspection.valid && (
              <div className="space-y-3">
                <div className="rounded-2xl p-3.5 bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-200 font-extrabold">
                    <FiCheckCircle size={16} />
                    <span>
                      {inspection.format === "combined"
                        ? isKm
                          ? "ឯកសារ Backup រួមត្រឹមត្រូវ ១០០% (Sophea Mart + ដេប៉ូ សុខលាង)"
                          : "Valid Combined Backup (Sophea Mart + Sokleang Depot)"
                        : isKm
                          ? "ឯកសារ Backup ដេប៉ូត្រឹមត្រូវ ១០០%"
                          : "Valid Sokleang Depot Backup"}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-300">
                    {inspection.exportedAt ? inspection.exportedAt.slice(0, 19).replace("T", " ") : inspection.schemaVersion}
                  </span>
                </div>

                {inspection.warnings.length > 0 && (
                  <div className="rounded-xl p-3 bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 text-xs text-amber-800 dark:text-amber-200 space-y-1">
                    {inspection.warnings.map((w, i) => (
                      <div key={i} className="flex items-center gap-1.5 font-semibold">
                        <FiAlertTriangle size={13} /> {w}
                      </div>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-3 gap-2 text-xs">
                  {[
                    { label: isKm ? "ទំនិញ Mart" : "Mart Products", val: inspection.counts.martProducts },
                    { label: isKm ? "វិក្កយបត្រ Mart" : "Mart Orders", val: inspection.counts.martOrders },
                    { label: isKm ? "ជំពាក់ Mart" : "Mart Credits", val: inspection.counts.martCredits },
                    { label: isKm ? "សម្ភារៈដេប៉ូ" : "Depot Materials", val: inspection.counts.depotMaterials },
                    { label: isKm ? "មេជាង / អតិថិជន" : "Contractors", val: inspection.counts.depotCustomers },
                    { label: isKm ? "វិក្កយបត្រដេប៉ូ" : "Depot Orders", val: inspection.counts.depotOrders },
                    { label: isKm ? "ការបង់ប្រាក់ដេប៉ូ" : "Depot Payments", val: inspection.counts.depotPayments },
                    { label: isKm ? "ទទួលស្តុករោងចក្រ" : "Stock-In Bills", val: inspection.counts.depotStockReceipts },
                    { label: isKm ? "ចំណាយដេប៉ូ" : "Depot Expenses", val: inspection.counts.depotExpenses },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
                    >
                      <div className="text-[10.5px] font-bold text-slate-500">{item.label}</div>
                      <div className="text-base font-black text-slate-900 dark:text-white tabular-nums">
                        {item.val}
                      </div>
                    </div>
                  ))}
                </div>

                {(inspection.restorable?.depotSettings || inspection.restorable?.deliveryZones) && (
                  <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs">
                    <span className="font-semibold text-slate-600 dark:text-slate-300">
                      {isKm
                        ? "រកឃើញការកំណត់ដេប៉ូ (KHQR, អ្នកដឹក, តារាងថ្លៃដឹក) ក្នុងឯកសារនេះ"
                        : "Depot settings (KHQR, drivers, delivery zone rates) found in backup"}
                    </span>
                    <Button
                      small
                      variant="secondary"
                      loading={restoringPrefs}
                      onClick={handleRestoreSettingsOnly}
                    >
                      <FiRefreshCw size={13} />{" "}
                      {isKm ? "ស្ដារការកំណត់ដេប៉ូ" : "Restore Settings"}
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          /* TAB 2: ANNUAL FREE-TIER ARCHIVER */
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
