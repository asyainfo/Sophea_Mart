import { useState, useEffect, useCallback, useMemo } from "react";
import {
  FiHardDrive,
  FiRefreshCw,
  FiTrash2,
  FiCheckCircle,
  FiCheckSquare,
  FiSquare,
  FiImage,
} from "react-icons/fi";
import { useTranslation } from "react-i18next";
import Modal from "../ui/Modal";
import Button from "../ui/Button";
import ConfirmModal from "../ui/ConfirmModal";
import { analyticsApi } from "../../../features/mart/services/analyticsApi";
import { formatCambodiaDateTime } from "../../../features/mart/utils/product";

function formatBytes(bytes) {
  const b = Math.max(0, Number(bytes || 0));
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}

export default function StorageAuditModal({ open, onClose, triggerToast }) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");

  const [scanning, setScanning] = useState(false);
  const [auditResult, setAuditResult] = useState(null);
  const [selectedKeys, setSelectedKeys] = useState(() => new Set());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const runScan = useCallback(async () => {
    setScanning(true);
    try {
      const res = await analyticsApi.auditUnusedStorageImages();
      setAuditResult(res);
      setSelectedKeys(new Set((res.orphaned || []).map((o) => `${o.bucket}:${o.path}`)));
    } catch (err) {
      triggerToast?.(
        `Storage scan failed: ${err?.message || "Check storage permissions"}`,
        "error",
      );
    } finally {
      setScanning(false);
    }
  }, [triggerToast]);

  useEffect(() => {
    if (open) runScan();
  }, [open, runScan]);

  const orphaned = auditResult?.orphaned || [];
  const selectedItems = useMemo(
    () => orphaned.filter((o) => selectedKeys.has(`${o.bucket}:${o.path}`)),
    [orphaned, selectedKeys],
  );
  const selectedBytes = useMemo(
    () => selectedItems.reduce((s, it) => s + Number(it.sizeBytes || 0), 0),
    [selectedItems],
  );
  const allSelected = orphaned.length > 0 && selectedItems.length === orphaned.length;

  const toggleAll = () => {
    if (allSelected) setSelectedKeys(new Set());
    else setSelectedKeys(new Set(orphaned.map((o) => `${o.bucket}:${o.path}`)));
  };

  const toggleOne = (key) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleDeleteSelected = async () => {
    if (!selectedItems.length || deleting) return;
    setDeleting(true);
    try {
      const { deletedCount, error } = await analyticsApi.deleteUnusedStorageImages(
        selectedItems,
      );
      if (error) throw error;
      triggerToast?.(
        isKm
          ? `បានលុបរូបភាពដែលមិនប្រើចំនួន ${deletedCount} (${formatBytes(selectedBytes)})`
          : `Removed ${deletedCount} unused file(s), freed ${formatBytes(selectedBytes)}`,
        "success",
      );
      setConfirmOpen(false);
      await runScan();
    } catch (err) {
      triggerToast?.(`Delete failed: ${err?.message || "Permission error"}`, "error");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <Modal
        open={open}
        onClose={() => !deleting && onClose?.()}
        title={
          isKm
            ? "ស្វែងរក និងសម្អាតរូបភាពដែលមិនប្រើក្នុង Supabase Storage"
            : "Unused Supabase Storage Image Audit"
        }
        subtitle={
          isKm
            ? "ពិនិត្យថត Storage (product-images, gifts, credit_images) ដើម្បីសន្សំទំហំ Free-Tier 1GB"
            : "Scans product-images, gifts, and credit_images buckets for files no longer referenced in DB"
        }
        size="lg"
      >
        <div className="space-y-4">
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-3 font-bold text-slate-700 dark:text-slate-200">
              <span className="flex items-center gap-1.5">
                <FiHardDrive className="text-blue-600 dark:text-blue-400" size={14} />
                {isKm ? "ឯកសារបានស្កេន" : "Scanned"}:{" "}
                <strong className="text-slate-900 dark:text-white">
                  {auditResult?.totalScanned ?? 0}
                </strong>
              </span>
              <span>•</span>
              <span>
                {isKm ? "មិនប្រើ" : "Unused"}:{" "}
                <strong
                  className={
                    orphaned.length > 0
                      ? "text-amber-600 dark:text-amber-400"
                      : "text-emerald-600 dark:text-emerald-400"
                  }
                >
                  {orphaned.length} ({formatBytes(auditResult?.totalOrphanBytes ?? 0)})
                </strong>
              </span>
            </div>

            <div className="flex items-center gap-2">
              <Button small variant="secondary" onClick={runScan} loading={scanning}>
                <FiRefreshCw size={13} /> {isKm ? "ស្កេនម្តងទៀត" : "Rescan"}
              </Button>
              {selectedItems.length > 0 && (
                <Button
                  small
                  variant="danger"
                  onClick={() => setConfirmOpen(true)}
                  disabled={scanning}
                >
                  <FiTrash2 size={13} />{" "}
                  {isKm ? "លុប" : "Delete"} ({selectedItems.length})
                </Button>
              )}
            </div>
          </div>

          {scanning && !auditResult ? (
            <div className="py-12 text-center text-xs text-slate-400">
              {isKm
                ? "កំពុងផ្ទៀងផ្ទាត់រូបភាពក្នុង Supabase Storage..."
                : "Scanning Supabase Storage buckets against database records..."}
            </div>
          ) : orphaned.length === 0 ? (
            <div className="py-12 text-center space-y-2 text-xs text-slate-500 dark:text-slate-400">
              <FiCheckCircle size={32} className="mx-auto text-emerald-500" />
              <div className="font-bold text-slate-800 dark:text-slate-200">
                {isKm
                  ? "គ្មានរូបភាពលើស ឬមិនប្រើទេ — Supabase Storage របស់អ្នកស្អាតល្អ!"
                  : "No orphaned images found — your Supabase Storage is 100% clean!"}
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
              <div className="px-3.5 py-2 bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
                <button
                  type="button"
                  onClick={toggleAll}
                  className="inline-flex items-center gap-2 font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  {allSelected ? (
                    <FiCheckSquare size={15} className="text-blue-600" />
                  ) : (
                    <FiSquare size={15} className="text-slate-400" />
                  )}
                  {isKm ? "ជ្រើសរើសទាំងអស់" : "Select All Unused"} ({orphaned.length})
                </button>
                <span className="text-slate-500 font-semibold">
                  {formatBytes(selectedBytes)} {isKm ? "ដែលបានជ្រើស" : "selected"}
                </span>
              </div>

              <div className="max-h-72 overflow-y-auto custom-scroll divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {orphaned.map((item) => {
                  const key = `${item.bucket}:${item.path}`;
                  const checked = selectedKeys.has(key);
                  return (
                    <div
                      key={key}
                      onClick={() => toggleOne(key)}
                      className={`p-3 flex items-center gap-3 cursor-pointer transition ${
                        checked
                          ? "bg-rose-50/50 dark:bg-rose-500/10"
                          : "hover:bg-slate-50 dark:hover:bg-slate-800/40"
                      }`}
                    >
                      <span className="shrink-0">
                        {checked ? (
                          <FiCheckSquare size={15} className="text-blue-600" />
                        ) : (
                          <FiSquare size={15} className="text-slate-400" />
                        )}
                      </span>
                      <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 overflow-hidden flex items-center justify-center shrink-0">
                        {item.publicUrl ? (
                          <img
                            src={item.publicUrl}
                            alt={item.path}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <FiImage size={15} className="text-slate-400" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="font-mono font-bold text-slate-900 dark:text-white truncate">
                          {item.path}
                        </div>
                        <div className="text-[11px] text-slate-500 flex items-center gap-2">
                          <span className="px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-800 font-semibold">
                            {item.bucket}
                          </span>
                          <span>{formatBytes(item.sizeBytes)}</span>
                          {item.updatedAt && (
                            <span>• {formatCambodiaDateTime(item.updatedAt, i18n.language)}</span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </Modal>

      <ConfirmModal
        open={confirmOpen}
        onClose={() => !deleting && setConfirmOpen(false)}
        onConfirm={handleDeleteSelected}
        loading={deleting}
        variant="danger"
        iconType="danger"
        title={isKm ? "លុបរូបភាពដែលមិនប្រើចោល" : "Delete Unused Storage Images"}
        subtitle={`${selectedItems.length} file(s) • ${formatBytes(selectedBytes)}`}
        message={
          isKm
            ? `តើអ្នកប្រាកដជាចង់លុបរូបភាពចំនួន ${selectedItems.length} ដែលមិនត្រូវបានភ្ជាប់ជាមួយផលិតផល ឬបង្កាន់ដៃណាមួយមែនទេ?`
            : `Permanently delete ${selectedItems.length} orphaned file(s) from Supabase Storage (${formatBytes(selectedBytes)})? Active product & receipt images are untouched.`
        }
        confirmLabel={isKm ? "លុបឥឡូវនេះ" : "Delete Files"}
        cancelLabel={isKm ? "បោះបង់" : "Cancel"}
      />
    </>
  );
}
