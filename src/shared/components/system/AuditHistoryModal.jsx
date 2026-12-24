import { useState, useEffect, useMemo, useCallback } from "react";
import { FiActivity, FiRefreshCw, FiSearch, FiX } from "react-icons/fi";
import { useTranslation } from "react-i18next";
import Modal from "../ui/Modal";
import { analyticsApi } from "../../../features/mart/services/analyticsApi";
import { fmt } from "../../utils/currency";
import { formatCambodiaDateTime } from "../../../features/mart/utils/product";

function describeAuditChanges(row, isKm) {
  const d = row?.details || {};
  const parts = [];

  if (d.old_price !== undefined && d.new_price !== undefined && d.old_price !== d.new_price) {
    parts.push(`${isKm ? "តម្លៃ" : "Price"}: ${fmt(d.old_price)} → ${fmt(d.new_price)}`);
  }
  if (d.old_stock !== undefined && d.new_stock !== undefined && d.old_stock !== d.new_stock) {
    parts.push(`${isKm ? "ស្តុក" : "Stock"}: ${d.old_stock} → ${d.new_stock}`);
  }
  if (
    d.old_in_stock !== undefined &&
    d.new_in_stock !== undefined &&
    d.old_in_stock !== d.new_in_stock
  ) {
    parts.push(
      d.new_in_stock
        ? isKm
          ? "បើកបង្ហាញ"
          : "Shown"
        : isKm
          ? "បានលាក់"
          : "Hidden",
    );
  }
  if (row.action === "INSERT" && d.price !== undefined) {
    parts.push(`${fmt(d.price)} • ${isKm ? "ស្តុក" : "Stock"}: ${d.stock ?? 0}`);
  }
  if (row.action === "DELETE" && d.barcode) {
    parts.push(`#${d.barcode}`);
  }
  return parts.join(" • ");
}

export default function AuditHistoryModal({ open, onClose, triggerToast }) {
  const { t, i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");

  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [actionFilter, setActionFilter] = useState("all");
  const [search, setSearch] = useState("");

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const { rows: fetched, error } = await analyticsApi.fetchAuditLogs({
        actionFilter,
        limit: 60,
      });
      if (error) throw error;
      setRows(fetched || []);
    } catch (err) {
      triggerToast?.(
        `Failed to load audit logs: ${err.message || "Error"}`,
        "error",
      );
    } finally {
      setLoading(false);
    }
  }, [actionFilter, triggerToast]);

  useEffect(() => {
    if (!open) return;
    loadLogs();
  }, [open, loadLogs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => {
      const name = String(r.details?.name || "").toLowerCase();
      const actor = String(r.actorName || "").toLowerCase();
      const rec = String(r.record_id || "").toLowerCase();
      return name.includes(q) || actor.includes(q) || rec.includes(q);
    });
  }, [rows, search]);

  const actionBadges = {
    INSERT: {
      label: t("audit_modal.added", isKm ? "បន្ថែមថ្មី" : "Added"),
      tone: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
    },
    UPDATE: {
      label: t("audit_modal.edited", isKm ? "កែប្រែ" : "Edited"),
      tone: "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300",
    },
    DELETE: {
      label: t("audit_modal.deleted", isKm ? "បានលុប" : "Deleted"),
      tone: "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300",
    },
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("audit_modal.title", isKm ? "ប្រវត្តិកែប្រែទូទាំងប្រព័ន្ធ" : "Global Server Audit History")}
      subtitle={t(
        "audit_modal.subtitle",
        isKm
          ? "កត់ត្រាការបន្ថែម កែតម្លៃ ស្តុក និងការលុបទំនិញពីគ្រប់ឧបករណ៍"
          : "Cross-device inventory additions, price/stock edits, and deletions recorded in Supabase",
      )}
      size="lg"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: "all", label: t("audit_modal.filter_all", isKm ? "ទាំងអស់" : "All") },
              { id: "INSERT", label: t("audit_modal.added", isKm ? "បន្ថែមថ្មី" : "Added") },
              { id: "UPDATE", label: t("audit_modal.edited", isKm ? "កែប្រែ" : "Edited") },
              { id: "DELETE", label: t("audit_modal.deleted", isKm ? "បានលុប" : "Deleted") },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActionFilter(tab.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                  actionFilter === tab.id
                    ? "bg-blue-600 text-white"
                    : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs">
              <FiSearch size={13} className="text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={isKm ? "ស្វែងរកទំនិញ ឬបុគ្គលិក..." : "Filter product or staff..."}
                className="bg-transparent outline-none text-slate-900 dark:text-white w-36 sm:w-44"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  className="text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <FiX size={12} />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={loadLogs}
              disabled={loading}
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              title="Refresh"
            >
              <FiRefreshCw size={14} className={loading ? "animate-spin" : ""} />
            </button>
          </div>
        </div>

        <div className="max-h-[55vh] overflow-y-auto custom-scroll rounded-2xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
          {loading && filtered.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">
              {isKm ? "កំពុងទាញយកប្រវត្តិ..." : "Loading audit history..."}
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400 space-y-2">
              <FiActivity size={28} className="mx-auto opacity-40" />
              <p>
                {isKm
                  ? "មិនទាន់មានកំណត់ត្រានៅក្នុង admin_audit_logs នៅឡើយទេ។"
                  : "No product changes logged yet."}
              </p>
            </div>
          ) : (
            filtered.map((row) => {
              const badge = actionBadges[row.action] || {
                label: row.action,
                tone: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
              };
              const changeSummary = describeAuditChanges(row, isKm);
              return (
                <div
                  key={row.id}
                  className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold ${badge.tone}`}>
                        {badge.label}
                      </span>
                      <span className="font-bold text-slate-900 dark:text-white truncate">
                        {row.details?.name || `#${row.record_id || row.table_name}`}
                      </span>
                      {row.record_id && (
                        <span className="text-[11px] text-slate-400 font-mono">
                          #{row.record_id}
                        </span>
                      )}
                    </div>
                    {changeSummary && (
                      <div className="text-slate-600 dark:text-slate-300 font-medium">
                        {changeSummary}
                      </div>
                    )}
                  </div>

                  <div className="text-left sm:text-right shrink-0 space-y-0.5">
                    <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      {row.actorName}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {formatCambodiaDateTime(row.created_at, i18n.language)}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </Modal>
  );
}
