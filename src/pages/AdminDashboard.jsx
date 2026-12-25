import { useState, useEffect, useCallback, Suspense } from "react";
import { useTranslation } from "react-i18next";
import { FiLoader } from "react-icons/fi";
import { useAuth } from "../shared/hooks/useAuth";
import { useStore } from "../shared/hooks/useStore";
import { lazyWithRetry } from "../shared/utils/lazyWithRetry";

import AdminLayout from "../shared/components/layout/AdminLayout";
import ConfirmModal from "../shared/components/ui/ConfirmModal";
import ErrorBoundary from "../shared/components/ui/ErrorBoundary";

// Dual-system lazy workspaces + shared Owner Combined Dashboard
const MartWorkspace = lazyWithRetry(() => import("../features/mart/MartWorkspace"));
const DepotWorkspace = lazyWithRetry(() => import("../features/depot/DepotWorkspace"));
const OwnerCombinedDashboardModal = lazyWithRetry(
  () => import("../shared/components/system/OwnerCombinedDashboardModal"),
);

const WORKSPACE_STORAGE_KEY = "sophea_active_workspace_v1";

const triggerGlobalToast = (message, type = "success") => {
  window.dispatchEvent(
    new CustomEvent("global-toast", { detail: { message, type } }),
  );
};

const WorkspaceFallback = () => (
  <div className="flex flex-col items-center justify-center py-20 text-slate-600 dark:text-slate-300 gap-3">
    <FiLoader className="animate-spin" size={28} />
    <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
      Loading workspace...
    </span>
  </div>
);

export default function AdminDashboard() {
  const { t } = useTranslation();
  const { user, profile, logout, isAdmin, isStaff } = useAuth();
  const { products: dbProducts = [] } = useStore() || {};

  // Active Business Workspace ("mart" | "depot")
  const [workspace, setWorkspace] = useState(() => {
    try {
      return localStorage.getItem(WORKSPACE_STORAGE_KEY) === "depot"
        ? "depot"
        : "mart";
    } catch {
      return "mart";
    }
  });

  // Active Tabs per Workspace
  const [martTab, setMartTab] = useState("products");
  const [depotTab, setDepotTab] = useState("materials");

  // Live Badge Telemetry reported by each Workspace
  const [martBadges, setMartBadges] = useState({
    lowStockCount: 0,
    pendingOrdersCount: 0,
    offlineCount: 0,
    hasActiveShift: false,
    isRefreshing: false,
  });
  const [depotBadges, setDepotBadges] = useState({
    lowStockCount: 0,
    pendingDeliveriesCount: 0,
    activeBookingsCount: 0,
    unpaidCreditsCount: 0,
    offlinePosCount: 0,
  });

  // Cross-workspace Action Signals (Topbar buttons & Cmd+K)
  const [martRefreshSignal, setMartRefreshSignal] = useState(0);
  const [martPaletteSignal, setMartPaletteSignal] = useState(0);
  const [martDailyClosingSignal, setMartDailyClosingSignal] = useState(0);
  const [martShiftSignal, setMartShiftSignal] = useState(0);
  const [depotRefreshSignal, setDepotRefreshSignal] = useState(0);
  const [depotPaletteSignal, setDepotPaletteSignal] = useState(0);

  // Shared Owner Modals & Logout Confirmation
  const [ownerDashboardOpen, setOwnerDashboardOpen] = useState(false);
  const [logoutModalOpen, setLogoutModalOpen] = useState(false);
  const [logoutBusy, setLogoutBusy] = useState(false);

  const handleSwitchWorkspace = useCallback((nextWorkspace) => {
    const clean = nextWorkspace === "depot" ? "depot" : "mart";
    setWorkspace(clean);
    try {
      localStorage.setItem(WORKSPACE_STORAGE_KEY, clean);
    } catch {
      // Ignore storage errors
    }
  }, []);

  // Reset scroll smoothly when switching workspaces or tabs
  useEffect(() => {
    try {
      window.scrollTo({ top: 0, behavior: "instant" });
    } catch {
      window.scrollTo(0, 0);
    }
  }, [workspace, martTab, depotTab]);

  // Global Cmd+K / Ctrl+K shortcut for instant lookup (routes to active workspace!)
  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (workspace === "depot") setDepotPaletteSignal((n) => n + 1);
        else setMartPaletteSignal((n) => n + 1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [workspace]);

  const handleRefreshAll = useCallback(() => {
    if (workspace === "depot") {
      setDepotRefreshSignal((n) => n + 1);
      triggerGlobalToast(
        t("admin.toasts.data_refreshed", "Data refreshed"),
        "success",
      );
      return;
    }
    setMartRefreshSignal((n) => n + 1);
  }, [workspace, t]);

  const effectiveMartTab =
    !isAdmin && (martTab === "reports" || martTab === "settings")
      ? "products"
      : martTab;

  return (
    <AdminLayout
      workspace={workspace}
      onSwitchWorkspace={handleSwitchWorkspace}
      activeTab={workspace === "depot" ? depotTab : effectiveMartTab}
      onSelectTab={workspace === "depot" ? setDepotTab : setMartTab}
      isAdmin={isAdmin}
      userEmail={user?.email || ""}
      userRole={profile?.role || "staff"}
      lowStockCount={martBadges.lowStockCount}
      pendingOrdersCount={martBadges.pendingOrdersCount}
      depotLowStockCount={depotBadges.lowStockCount}
      depotPendingDeliveriesCount={depotBadges.pendingDeliveriesCount}
      depotActiveBookingsCount={depotBadges.activeBookingsCount || 0}
      depotUnpaidCreditsCount={depotBadges.unpaidCreditsCount}
      depotOfflinePosCount={depotBadges.offlinePosCount}
      offlineCount={martBadges.offlineCount}
      isRefreshing={workspace === "mart" && martBadges.isRefreshing}
      onRefresh={handleRefreshAll}
      onOpenCommandPalette={() => {
        if (workspace === "depot") setDepotPaletteSignal((n) => n + 1);
        else setMartPaletteSignal((n) => n + 1);
      }}
      onOpenDailyClosing={() => setMartDailyClosingSignal((n) => n + 1)}
      onOpenShift={() => setMartShiftSignal((n) => n + 1)}
      hasActiveShift={martBadges.hasActiveShift}
      onLogout={() => setLogoutModalOpen(true)}
    >
      {workspace === "depot" ? (
        <ErrorBoundary compact resetKey={`depot:${depotTab}`}>
          <Suspense fallback={<WorkspaceFallback />}>
            <DepotWorkspace
              activeTab={depotTab}
              onSelectTab={setDepotTab}
              isAdmin={isAdmin}
              actorEmail={user?.email || ""}
              refreshSignal={depotRefreshSignal}
              paletteSignal={depotPaletteSignal}
              onBadgesChange={setDepotBadges}
              onOpenOwnerDashboard={
                isAdmin ? () => setOwnerDashboardOpen(true) : undefined
              }
              triggerToast={triggerGlobalToast}
            />
          </Suspense>
        </ErrorBoundary>
      ) : (
        <ErrorBoundary compact resetKey={`mart:${effectiveMartTab}`}>
          <Suspense fallback={<WorkspaceFallback />}>
            <MartWorkspace
              activeTab={effectiveMartTab}
              onSelectTab={setMartTab}
              user={user}
              profile={profile}
              isAdmin={isAdmin}
              isStaff={isStaff}
              refreshSignal={martRefreshSignal}
              paletteSignal={martPaletteSignal}
              dailyClosingSignal={martDailyClosingSignal}
              shiftSignal={martShiftSignal}
              onBadgesChange={setMartBadges}
              onOpenOwnerDashboard={
                isAdmin ? () => setOwnerDashboardOpen(true) : undefined
              }
              ownerDashboardOpen={ownerDashboardOpen}
              triggerToast={triggerGlobalToast}
            />
          </Suspense>
        </ErrorBoundary>
      )}

      {/* Shared Owner Combined Executive Dashboard (Mart + Depot) */}
      {ownerDashboardOpen && isAdmin && (
        <Suspense fallback={null}>
          <OwnerCombinedDashboardModal
            open={ownerDashboardOpen}
            onClose={() => setOwnerDashboardOpen(false)}
            martProducts={dbProducts}
            triggerToast={triggerGlobalToast}
          />
        </Suspense>
      )}

      {/* Custom Clean Sign-Out Confirmation Modal */}
      <ConfirmModal
        open={logoutModalOpen}
        onClose={() => !logoutBusy && setLogoutModalOpen(false)}
        title={t("admin.logout_modal.title", "Confirm Sign Out")}
        subtitle={user?.email || ""}
        message={t(
          "admin.logout_modal.message",
          "Are you sure you want to sign out and lock the Admin dashboard? Your local catalog cache remains safely stored, and you will need to enter your email and password again to continue.",
        )}
        confirmLabel={t("admin.logout_modal.confirm", "Yes, Sign Out")}
        cancelLabel={t("admin.logout_modal.cancel", "Cancel")}
        variant="danger"
        iconType="logout"
        loading={logoutBusy}
        onConfirm={async () => {
          if (logoutBusy) return;
          setLogoutBusy(true);
          try {
            await logout("Manual sign out");
            setLogoutModalOpen(false);
            triggerGlobalToast(
              t("admin.toasts.signed_out", "Signed out successfully!"),
              "info",
            );
          } finally {
            setLogoutBusy(false);
          }
        }}
      />
    </AdminLayout>
  );
}
