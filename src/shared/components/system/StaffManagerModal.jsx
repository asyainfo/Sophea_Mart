import { useState, useEffect, useMemo, useCallback } from "react";
import { FiUsers, FiRefreshCw, FiSearch, FiShield, FiInfo, FiX } from "react-icons/fi";
import { useTranslation } from "react-i18next";
import Modal from "../ui/Modal";
import ConfirmModal from "../ui/ConfirmModal";
import { analyticsApi } from "../../../features/mart/services/analyticsApi";
import { useAuth } from "../../hooks/useAuth";

export default function StaffManagerModal({ open, onClose, triggerToast }) {
  const { user, refreshProfile } = useAuth();
  const { t, i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");

  const [profiles, setProfiles] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [pendingRoleChange, setPendingRoleChange] = useState(null); // { profile, nextRole }
  const [savingRole, setSavingRole] = useState(false);

  const loadProfiles = useCallback(async () => {
    setLoading(true);
    try {
      const { rows, error } = await analyticsApi.fetchProfilesList(150);
      if (error) throw error;
      setProfiles(rows || []);
    } catch (err) {
      triggerToast?.(
        `Failed to load staff profiles: ${err.message || "Error"}`,
        "error",
      );
    } finally {
      setLoading(false);
    }
  }, [triggerToast]);

  useEffect(() => {
    if (!open) return;
    loadProfiles();
  }, [open, loadProfiles]);

  const counts = useMemo(() => {
    let admins = 0;
    let cashiers = 0;
    for (const p of profiles) {
      if (p.role === "admin") admins += 1;
      else if (p.role === "cashier") cashiers += 1;
    }
    return { admins, cashiers, total: profiles.length };
  }, [profiles]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return profiles;
    return profiles.filter((p) =>
      [p.full_name, p.name, p.email, p.phone, p.role, p.id]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q)),
    );
  }, [profiles, search]);

  const executeRoleChange = async () => {
    if (!pendingRoleChange) return;
    const { profile: target, nextRole } = pendingRoleChange;
    if (target.id === user?.id) {
      setPendingRoleChange(null);
      triggerToast?.(
        isKm
          ? "មិនអាចផ្លាស់ប្តូរសិទ្ធិគណនីខ្លួនឯងបានទេ"
          : "You cannot modify your own active admin role.",
        "error",
      );
      return;
    }

    setSavingRole(true);
    try {
      const { error } = await analyticsApi.updateUserRole(target.id, nextRole);
      if (error) throw error;

      setProfiles((prev) =>
        prev.map((p) => (p.id === target.id ? { ...p, role: nextRole } : p)),
      );
      triggerToast?.(
        isKm
          ? `បានប្តូរសិទ្ធិទៅជា ${nextRole} ដោយជោគជ័យ`
          : `Updated role to "${nextRole}" cleanly`,
        "success",
      );
      setPendingRoleChange(null);
      refreshProfile?.();
    } catch (err) {
      triggerToast?.(
        `Role update failed: ${err.message || "Admin permission required"}`,
        "error",
      );
    } finally {
      setSavingRole(false);
    }
  };

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title={t("staff_modal.title", isKm ? "គ្រប់គ្រងគណនីបុគ្គលិក និងសិទ្ធិ" : "Staff & Role Management")}
        subtitle={
          isKm
            ? `${counts.admins} Admin • ${counts.cashiers} Cashier • សរុប ${counts.total}`
            : `${counts.admins} Admin • ${counts.cashiers} Cashier • ${counts.total} Total Profiles`
        }
        size="lg"
      >
        <div className="space-y-4">
          <div className="p-3 rounded-xl bg-blue-50/70 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-500/20 flex items-start gap-2.5 text-xs text-blue-800 dark:text-blue-200">
            <FiInfo size={16} className="shrink-0 mt-0.5 text-blue-600 dark:text-blue-400" />
            <span>
              {t(
                "staff_modal.security_note",
                isKm
                  ? "សម្រាប់សុវត្ថិភាព គណនីថ្មីត្រូវបានបង្កើតក្នុង Supabase Authentication → Users បន្ទាប់មកអ្នកអាចកំណត់សិទ្ធិ Admin ឬ Cashier នៅទីនេះ។"
                  : "For security, new logins are created inside Supabase Dashboard → Authentication → Users, then promoted to Admin or Cashier here.",
              )}
            </span>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex-1 flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs">
              <FiSearch size={14} className="text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  isKm
                    ? "ស្វែងរកឈ្មោះ អ៊ីមែល ឬតួនាទី..."
                    : "Search staff by name, email, or role..."
                }
                className="flex-1 bg-transparent outline-none text-slate-900 dark:text-white"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  className="text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <FiX size={13} />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={loadProfiles}
              disabled={loading}
              className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              title="Refresh"
            >
              <FiRefreshCw size={14} className={loading ? "animate-spin" : ""} />
            </button>
          </div>

          <div className="max-h-[50vh] overflow-y-auto custom-scroll rounded-2xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
            {loading && filtered.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-400">
                {isKm ? "កំពុងទាញយកគណនី..." : "Loading profiles..."}
              </div>
            ) : filtered.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-400 space-y-2">
                <FiUsers size={28} className="mx-auto opacity-40" />
                <p>{isKm ? "រកមិនឃើញគណនីទេ។" : "No matching accounts found."}</p>
              </div>
            ) : (
              filtered.map((p) => {
                const isSelf = p.id === user?.id;
                const displayName =
                  p.full_name || p.name || p.email || `User #${String(p.id).slice(0, 8)}`;
                const secondary =
                  p.email && p.email !== displayName
                    ? p.email
                    : p.phone || String(p.id).slice(0, 14);
                const roleBadgeTone =
                  p.role === "admin"
                    ? "bg-blue-600 text-white"
                    : p.role === "cashier"
                      ? "bg-emerald-600 text-white"
                      : "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300";

                return (
                  <div
                    key={p.id}
                    className="p-3.5 flex items-center justify-between gap-3 text-xs hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 dark:text-slate-300 shrink-0">
                        <FiShield size={15} />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold text-slate-900 dark:text-white truncate">
                            {displayName}
                          </span>
                          {isSelf && (
                            <span className="px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400 text-[10px] font-bold">
                              {isKm ? "អ្នក" : "You"}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {secondary}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase ${roleBadgeTone}`}
                      >
                        {p.role || "customer"}
                      </span>
                      <select
                        disabled={isSelf}
                        value={p.role || "customer"}
                        onChange={(e) => {
                          const nextRole = e.target.value;
                          if (nextRole !== (p.role || "customer")) {
                            setPendingRoleChange({ profile: p, nextRole });
                          }
                        }}
                        className="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 outline-none disabled:opacity-40 cursor-pointer"
                      >
                        <option value="admin">{t("nav.role_admin", "Admin")}</option>
                        <option value="cashier">{t("nav.role_cashier", "Cashier")}</option>
                        <option value="customer">
                          {isKm ? "ដកសិទ្ធិ (អតិថិជន)" : "Revoke (Customer)"}
                        </option>
                      </select>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </Modal>

      <ConfirmModal
        open={Boolean(pendingRoleChange)}
        onClose={() => !savingRole && setPendingRoleChange(null)}
        onConfirm={executeRoleChange}
        loading={savingRole}
        title={isKm ? "បញ្ជាក់ការផ្លាស់ប្តូរសិទ្ធិគណនី" : "Confirm Staff Role Change"}
        subtitle={
          pendingRoleChange?.profile?.full_name ||
          pendingRoleChange?.profile?.email ||
          pendingRoleChange?.profile?.id
        }
        message={
          isKm
            ? `តើអ្នកចង់ប្តូរតួនាទីគណនីនេះទៅជា "${pendingRoleChange?.nextRole}" មែនទេ?`
            : `Change this account's role to "${pendingRoleChange?.nextRole}"? Access permissions update immediately.`
        }
        confirmLabel={isKm ? "បញ្ជាក់ការផ្លាស់ប្តូរ" : "Update Role"}
        cancelLabel={isKm ? "បោះបង់" : "Cancel"}
        variant={pendingRoleChange?.nextRole === "customer" ? "danger" : "primary"}
        iconType="shield"
      />
    </>
  );
}
