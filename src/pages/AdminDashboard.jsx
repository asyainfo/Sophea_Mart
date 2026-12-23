import { useState, useMemo, useEffect, useRef, useCallback, lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import { FiX, FiLoader, FiDollarSign, FiSmartphone } from "react-icons/fi";
import { supabase } from "../services/supabase";
import { adminApi } from "../services/adminApi";
import { analyticsApi } from "../services/analyticsApi";
import { useAuth } from "../hooks/useAuth";
import { useStore } from "../hooks/useStore";
import { getStockHealth, normalizeImageUrl } from "../utils/product";
import { sanitizeCsvCell } from "../utils/security";
import {
  loadLocalExchangeRate,
  saveLocalExchangeRate,
  loadLocalKhqrConfig,
  saveLocalKhqrConfig,
} from "../utils/storePrefs";

import AdminLayout from "../components/layout/AdminLayout";
import ProductsTable from "../components/admin/ProductsTable";
import ProductFormModal from "../components/product/ProductFormModal";
import ProductQuickInspector from "../components/admin/ProductQuickInspector";
import QuickCommandPalette from "../components/admin/QuickCommandPalette";
import Button from "../components/ui/Button";
import Modal from "../components/ui/Modal";
import ConfirmModal from "../components/ui/ConfirmModal";

// Lazy load secondary heavy tabs
const OverviewTab = lazy(() => import("../components/admin/OverviewTab"));
const FinancialReportsTab = lazy(() => import("../components/admin/FinancialReportsTab"));
const PosCashierTab = lazy(() => import("../components/admin/PosCashierTab"));
const OrdersTab = lazy(() => import("../components/admin/OrdersTab"));
const CustomerCredits = lazy(() => import("../components/admin/CustomerCredits"));
const SettingsTab = lazy(() => import("../components/admin/SettingsTab"));
const OrderDetailsModal = lazy(() => import("../components/order/OrderDetailsModal"));
const BarcodeLabelPrinter = lazy(() => import("../components/admin/BarcodeLabelPrinter"));
const DailyClosingModal = lazy(() => import("../components/admin/DailyClosingModal"));
const SupplierRestockModal = lazy(() => import("../components/admin/SupplierRestockModal"));
const ShiftManagerModal = lazy(() => import("../components/admin/ShiftManagerModal"));
const StockReceiveModal = lazy(() => import("../components/admin/StockReceiveModal"));
const StocktakeModal = lazy(() => import("../components/admin/StocktakeModal"));
const MartExpiryMarkdownModal = lazy(() => import("../components/admin/MartExpiryMarkdownModal"));
const OwnerCombinedDashboardModal = lazy(
  () => import("../components/admin/OwnerCombinedDashboardModal"),
);
const DepotWorkspace = lazy(() => import("../components/depot/DepotWorkspace"));

const WORKSPACE_STORAGE_KEY = "sophea_active_workspace_v1";

const triggerGlobalToast = (message, type = "success") => {
  window.dispatchEvent(
    new CustomEvent("global-toast", { detail: { message, type } }),
  );
};

const TabFallback = () => (
  <div className="flex flex-col items-center justify-center py-20 text-blue-600 dark:text-blue-400 gap-3">
    <FiLoader className="animate-spin" size={28} />
    <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
      Loading module...
    </span>
  </div>
);

export default function AdminDashboard() {
  const { t } = useTranslation();
  const { user, profile, logout, isAdmin, isStaff } = useAuth();
  const {
    products: dbProducts = [],
    syncMode = "synced",
    refreshProducts,
    syncProductsDelta,
  } = useStore() || {};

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
  const [depotTab, setDepotTab] = useState("materials");
  const [depotBadges, setDepotBadges] = useState({
    lowStockCount: 0,
    pendingDeliveriesCount: 0,
    unpaidCreditsCount: 0,
    offlinePosCount: 0,
  });
  const [depotRefreshSignal, setDepotRefreshSignal] = useState(0);
  const [depotPaletteSignal, setDepotPaletteSignal] = useState(0);

  const handleSwitchWorkspace = useCallback((nextWorkspace) => {
    const clean = nextWorkspace === "depot" ? "depot" : "mart";
    // Close any open Mart overlays cleanly when swapping workspaces
    setPaletteOpen(false);
    setInspectedProduct(null);
    setShowAddModal(false);
    setShowOrderModal(false);
    setWorkspace(clean);
    try {
      localStorage.setItem(WORKSPACE_STORAGE_KEY, clean);
    } catch {
      // Ignore storage errors
    }
  }, []);

  // Default to Products & Fast Lookup as requested
  const [tab, setTab] = useState("products");
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [processingId, setProcessingId] = useState(null);
  const [isSavingProduct, setIsSavingProduct] = useState(false);

  // Modals & Inspector
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [inspectedProduct, setInspectedProduct] = useState(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [labelProducts, setLabelProducts] = useState([]);
  const [dailyClosingOpen, setDailyClosingOpen] = useState(false);
  const [restockOpen, setRestockOpen] = useState(false);
  const [shiftOpen, setShiftOpen] = useState(false);
  const [activeShift, setActiveShift] = useState(null);
  const [receiveOpen, setReceiveOpen] = useState(false);
  const [stocktakeOpen, setStocktakeOpen] = useState(false);
  const [expiryAssistantOpen, setExpiryAssistantOpen] = useState(false);
  const [ownerDashboardOpen, setOwnerDashboardOpen] = useState(false);
  const [exchangeRate, setExchangeRate] = useState(() => loadLocalExchangeRate());
  const [khqrConfig, setKhqrConfig] = useState(() => loadLocalKhqrConfig());
  const [offlineQueueCount, setOfflineQueueCount] = useState(0);
  const [confirmDialog, setConfirmDialog] = useState(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [creditSettleModal, setCreditSettleModal] = useState(null);
  const [creditSettleBusy, setCreditSettleBusy] = useState(false);

  const [showOrderModal, setShowOrderModal] = useState(false);
  const [selectedOrderId, setSelectedOrderId] = useState(null);
  const [receiptImage, setReceiptImage] = useState(null);

  // Lazy Summary Analytics State (loaded only when Overview is opened)
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [overviewOrders, setOverviewOrders] = useState([]);
  const [pendingOrdersBadge, setPendingOrdersBadge] = useState(0);
  const [summary, setSummary] = useState({
    totalOrders: 0,
    pendingOrders: 0,
    totalRevenue: 0,
    todayRevenue: 0,
    todayOrders: 0,
    totalUsers: 0,
    rawChartSeries: [],
    topItems: [],
  });
  const summaryLoadedRef = useRef(false);
  const localPosOrderIdsRef = useRef(new Set());
  const ordersFilterRef = useRef({
    page: 1,
    statusFilter: "all",
    search: "",
  });

  // Server-Paginated Orders State (loaded only when Orders tab is active)
  const [ordersPageRows, setOrdersPageRows] = useState([]);
  const [ordersTotalCount, setOrdersTotalCount] = useState(0);
  const [ordersPage, setOrdersPage] = useState(1);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersSearch, setOrdersSearch] = useState("");
  const [debouncedOrdersSearch, setDebouncedOrdersSearch] = useState("");
  const [ordersStatusFilter, setOrdersStatusFilter] = useState("all");
  const [ordersPaymentFilter, setOrdersPaymentFilter] = useState("all");
  const [ordersDateFilter, setOrdersDateFilter] = useState("all");
  const ORDERS_PAGE_SIZE = 25;

  // Smoothly reset scroll to top whenever swapping workspaces or tabs
  useEffect(() => {
    try {
      window.scrollTo({ top: 0, behavior: "instant" });
    } catch {
      window.scrollTo(0, 0);
    }
  }, [workspace, tab, depotTab]);

  // Global Cmd+K / Ctrl+K shortcut for instant lookup (opens Mart palette OR Depot palette!)
  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (workspace === "depot") {
          setDepotPaletteSignal((n) => n + 1);
        } else {
          setPaletteOpen((prev) => !prev);
        }
      } else if (
        e.key === "/" &&
        workspace === "mart" &&
        !showAddModal &&
        !inspectedProduct &&
        !paletteOpen
      ) {
        const tag = e.target?.tagName;
        if (
          tag !== "INPUT" &&
          tag !== "TEXTAREA" &&
          tag !== "SELECT" &&
          !e.target?.isContentEditable
        ) {
          e.preventDefault();
          setPaletteOpen(true);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [workspace, showAddModal, inspectedProduct, paletteOpen]);

  // Keep inspectedProduct synced when products update
  useEffect(() => {
    if (!inspectedProduct?.id) return;
    const latest = dbProducts.find((p) => p.id === inspectedProduct.id);
    if (latest) setInspectedProduct(latest);
  }, [dbProducts, inspectedProduct?.id]);

  // Debounce server-side Orders search so typing causes zero extra Supabase queries
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedOrdersSearch(ordersSearch);
    }, 300);
    return () => clearTimeout(timer);
  }, [ordersSearch]);

  // Reset to page 1 when Orders filters change
  useEffect(() => {
    setOrdersPage(1);
  }, [debouncedOrdersSearch, ordersStatusFilter, ordersPaymentFilter, ordersDateFilter]);

  // Track offline POS queue count across tabs
  useEffect(() => {
    const updateQueueCount = () => {
      adminApi
        .getOfflineQueue()
        .then((q) => setOfflineQueueCount(q.length))
        .catch(() => {});
    };
    updateQueueCount();
    window.addEventListener("pos-offline-queue-changed", updateQueueCount);
    return () =>
      window.removeEventListener("pos-offline-queue-changed", updateQueueCount);
  }, []);

  // Lazy Summary Fetch (Server RPC ~600B + 45s TTL; never on startup unless Overview opened)
  const loadSummaryData = useCallback(async (forceRefresh = false) => {
    if (!user || !isStaff) return;
    setSummaryLoading(true);
    try {
      const [{ data: sumData, error: sumErr }, { rows: recentRows }] =
        await Promise.all([
          analyticsApi.fetchDashboardSummary({ forceRefresh }),
          analyticsApi.fetchOrdersPage({ page: 1, pageSize: 6 }),
        ]);

      if (sumErr) throw sumErr;
      if (sumData) {
        setSummary(sumData);
        setPendingOrdersBadge(sumData.pendingOrders || 0);
        summaryLoadedRef.current = true;
      }
      setOverviewOrders(recentRows || []);
    } catch (error) {
      console.error("Error loading overview analytics:", error.message);
      triggerGlobalToast(
        t("admin.toasts.failed_load_dashboard", "Failed to load dashboard data"),
        "error",
      );
    } finally {
      setSummaryLoading(false);
    }
  }, [user, isStaff, t]);

  // Server-Paginated Orders Fetch (only 25 rows transferred per page!)
  const loadOrdersPage = useCallback(async () => {
    if (!user || !isStaff) return;
    setOrdersLoading(true);
    try {
      const { rows, totalCount, error } = await analyticsApi.fetchOrdersPage({
        page: ordersPage,
        pageSize: ORDERS_PAGE_SIZE,
        paymentFilter: ordersPaymentFilter,
        statusFilter: ordersStatusFilter,
        dateFilter: ordersDateFilter,
        searchQuery: debouncedOrdersSearch,
      });
      if (error) throw error;
      setOrdersPageRows(rows);
      setOrdersTotalCount(totalCount);
    } catch (error) {
      console.error("Error loading paginated orders:", error.message);
      triggerGlobalToast("Failed to load orders page", "error");
    } finally {
      setOrdersLoading(false);
    }
  }, [
    user,
    isStaff,
    ordersPage,
    ordersPaymentFilter,
    ordersStatusFilter,
    ordersDateFilter,
    debouncedOrdersSearch,
  ]);

  // Tiny ~150-byte head query on boot + open shift + store preferences sync
  useEffect(() => {
    if (!user || !isStaff) return;
    supabase
      .from("Orders")
      .select("id", { count: "exact", head: true })
      .eq("status", "pending")
      .then(({ count }) => {
        if (typeof count === "number") setPendingOrdersBadge(count);
      })
      .catch(() => {});

    analyticsApi.fetchOpenShift(user.id).then(({ shift }) => {
      if (shift) setActiveShift(shift);
    });

    adminApi.getSetting("exchange_rate_khr").then(({ value }) => {
      if (value && Number(value) >= 3000) {
        setExchangeRate(saveLocalExchangeRate(value));
      }
    });

    adminApi.getSetting("khqr_config").then(({ value }) => {
      if (value && typeof value === "object") {
        setKhqrConfig(saveLocalKhqrConfig(value));
      }
    });
  }, [user, isStaff]);

  const handleSaveExchangeRate = async (nextRate) => {
    const clean = saveLocalExchangeRate(nextRate);
    setExchangeRate(clean);
    const { success, localOnly } = await adminApi.updateSetting(
      "exchange_rate_khr",
      clean,
      user?.email || "",
    );
    triggerGlobalToast(
      success
        ? `Exchange rate saved: $1 = ${clean.toLocaleString()} ៛`
        : localOnly
          ? `Saved locally ($1 = ${clean.toLocaleString()} ៛). Run security_v2.sql to sync across devices.`
          : "Saved locally (check Supabase permissions)",
      success ? "success" : "info",
    );
  };

  const handleSaveKhqrConfig = async (nextCfg) => {
    const clean = saveLocalKhqrConfig(nextCfg);
    setKhqrConfig(clean);
    const { success, localOnly } = await adminApi.updateSetting(
      "khqr_config",
      clean,
      user?.email || "",
    );
    triggerGlobalToast(
      success
        ? "KHQR payment configuration saved!"
        : localOnly
          ? "KHQR saved on this device. Run security_v2.sql to sync across devices."
          : "Saved locally (check Supabase permissions)",
      success ? "success" : "info",
    );
  };

  // Lazy load per active tab
  useEffect(() => {
    if (!user || !isStaff) return;
    if (tab === "overview") {
      loadSummaryData();
    } else if (tab === "orders") {
      loadOrdersPage();
    }
  }, [tab, user, isStaff, loadSummaryData, loadOrdersPage]);

  useEffect(() => {
    ordersFilterRef.current = {
      page: ordersPage,
      statusFilter: ordersStatusFilter,
      search: debouncedOrdersSearch,
    };
  }, [ordersPage, ordersStatusFilter, debouncedOrdersSearch]);

  // Single persistent Realtime Orders listener (never churns on page/search changes!)
  useEffect(() => {
    if (!user || !isStaff) return;

    const channel = supabase
      .channel("admin-orders-sync")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "Orders" },
        (payload) => {
          const { eventType, new: nextRow, old: oldRow } = payload || {};
          if (eventType === "INSERT" && nextRow) {
            const isLocalPos = localPosOrderIdsRef.current.has(nextRow.id);
            if (!String(nextRow.id || "").startsWith("POS-")) {
              window.dispatchEvent(
                new CustomEvent("sophea-new-external-order", { detail: nextRow }),
              );
            }
            if (!isLocalPos && nextRow.status === "pending") {
              setPendingOrdersBadge((c) => c + 1);
            }
            analyticsApi.invalidateDashboardCache();
            setOverviewOrders((prev) =>
              prev.some((o) => o.id === nextRow.id)
                ? prev
                : [nextRow, ...prev].slice(0, 6),
            );
            const { page: curPage, statusFilter: curStatus, search: curSearch } =
              ordersFilterRef.current;
            if (curPage === 1 && curStatus === "all" && !curSearch) {
              setOrdersPageRows((prev) =>
                prev.some((o) => o.id === nextRow.id)
                  ? prev
                  : [nextRow, ...prev].slice(0, ORDERS_PAGE_SIZE),
              );
              if (!isLocalPos) {
                setOrdersTotalCount((c) => c + 1);
              }
            }
          } else if (eventType === "UPDATE" && nextRow) {
            analyticsApi.invalidateDashboardCache();
            const wasPending = oldRow?.status === "pending";
            const isPending = nextRow.status === "pending";
            if (wasPending !== isPending) {
              setPendingOrdersBadge((c) =>
                Math.max(0, c + (isPending ? 1 : -1)),
              );
            }
            setOverviewOrders((prev) =>
              prev.map((o) => (o.id === nextRow.id ? { ...o, ...nextRow } : o)),
            );
            setOrdersPageRows((prev) =>
              prev.map((o) => (o.id === nextRow.id ? { ...o, ...nextRow } : o)),
            );
          } else if (eventType === "DELETE" && oldRow?.id) {
            analyticsApi.invalidateDashboardCache();
            if (oldRow.status === "pending") {
              setPendingOrdersBadge((c) => Math.max(0, c - 1));
            }
            setOverviewOrders((prev) => prev.filter((o) => o.id !== oldRow.id));
            setOrdersPageRows((prev) => prev.filter((o) => o.id !== oldRow.id));
          }
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user, isStaff]);

  const handleRefreshAll = async () => {
    if (workspace === "depot") {
      setDepotRefreshSignal((n) => n + 1);
      triggerGlobalToast(
        t("admin.toasts.data_refreshed", "Data refreshed"),
        "success",
      );
      return;
    }
    setIsRefreshing(true);
    try {
      analyticsApi.invalidateDashboardCache();
      const tasks = [refreshProducts?.()];
      if (tab === "overview") tasks.push(loadSummaryData(true));
      else if (tab === "orders") tasks.push(loadOrdersPage());
      await Promise.all(tasks);
      triggerGlobalToast(
        t("admin.toasts.data_refreshed", "Data refreshed"),
        "success",
      );
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleLogout = () => {
    setConfirmDialog({
      title: t("admin.logout_modal.title", "Confirm Sign Out"),
      subtitle: user?.email || "",
      message: t(
        "admin.logout_modal.message",
        "Are you sure you want to sign out and lock the Admin dashboard? Your local catalog cache remains safely stored, and you will need to enter your email and password again to continue.",
      ),
      confirmLabel: t("admin.logout_modal.confirm", "Yes, Sign Out"),
      cancelLabel: t("admin.logout_modal.cancel", "Cancel"),
      variant: "danger",
      iconType: "logout",
      onConfirm: async () => {
        await logout("Manual sign out");
        triggerGlobalToast(
          t("admin.toasts.signed_out", "Signed out successfully!"),
          "info",
        );
      },
    });
  };

  // --- PRODUCT CRUD HANDLERS ---
  const handleSaveProduct = async (payload, replacedOldImageUrl = "") => {
    if (!isAdmin) return;
    setIsSavingProduct(true);
    try {
      if (editingProduct?.id) {
        const { error } = await adminApi.updateProduct(
          editingProduct.id,
          payload,
          user?.email || "",
        );
        if (error) throw error;
        if (replacedOldImageUrl && replacedOldImageUrl !== payload.image) {
          const isSharedWithOtherProduct = dbProducts.some(
            (p) => p.id !== editingProduct.id && p.image === replacedOldImageUrl,
          );
          if (!isSharedWithOtherProduct) {
            const oldPath = replacedOldImageUrl.split("/product-images/")[1]?.split("?")[0];
            if (oldPath) {
              supabase.storage.from("product-images").remove([decodeURIComponent(oldPath)]).catch(() => {});
            }
          }
        }
        triggerGlobalToast(
          t("admin.toasts.product_updated", "Product updated successfully!"),
          "success",
        );
      } else {
        const { error } = await adminApi.addProduct(payload, user?.email || "");
        if (error) throw error;
        triggerGlobalToast(
          t("admin.toasts.product_added", "Product added successfully!"),
          "success",
        );
      }
      setShowAddModal(false);
      setEditingProduct(null);
    } catch (error) {
      triggerGlobalToast(`Failed: ${error.message}`, "error");
      throw error;
    } finally {
      setIsSavingProduct(false);
    }
  };

  const handleDeleteProduct = (id, name, imageUrl = "") => {
    if (!isAdmin) return;
    setConfirmDialog({
      title: t("admin.confirm_delete.product_title", "Delete Product"),
      subtitle: name || `#${id}`,
      message: t(
        "admin.confirm_delete.product_message",
        `Permanently remove "${name}" from your Supabase catalog? This cannot be undone.`,
        { name },
      ),
      confirmLabel: t("admin.confirm_delete.confirm", "Delete"),
      cancelLabel: t("admin.logout_modal.cancel", "Cancel"),
      variant: "danger",
      iconType: "danger",
      onConfirm: async () => {
        setProcessingId(id);
        const { error } = await adminApi.deleteProduct(
          id,
          name,
          imageUrl,
          user?.email || "",
        );
        setProcessingId(null);

        if (error) {
          triggerGlobalToast(
            t("admin.toasts.failed_delete_product", "Failed to delete product"),
            "error",
          );
        } else {
          triggerGlobalToast(
            `${name} ${t("admin.toasts.deleted", "deleted!")}`,
            "success",
          );
        }
      },
    });
  };

  const handleToggleStock = async (id, currentStockStatus, name) => {
    if (!isAdmin) return;
    setProcessingId(id);
    const { newStatus, error } = await adminApi.toggleStock(
      id,
      currentStockStatus,
      name,
      user?.email || "",
    );
    setProcessingId(null);

    if (error) {
      triggerGlobalToast(
        t("admin.toasts.failed_stock", "Failed to update visibility"),
        "error",
      );
    } else {
      triggerGlobalToast(
        `${name} is now ${newStatus ? "Visible" : "Hidden"}`,
        "success",
      );
    }
  };

  const handleQuickStockChange = async (id, nextStock, name) => {
    if (!isAdmin) return;
    setProcessingId(id);
    const { error } = await adminApi.quickAdjustStock(
      id,
      nextStock,
      name,
      user?.email || "",
    );
    setProcessingId(null);

    if (error) {
      triggerGlobalToast(`Failed to update stock: ${error.message}`, "error");
    } else {
      triggerGlobalToast(`${name}: stock set to ${nextStock}`, "success");
    }
  };

  const handleQuickPriceChange = async (id, nextPrice, name) => {
    if (!isAdmin) return;
    setProcessingId(id);
    const { error } = await adminApi.quickUpdatePrice(
      id,
      nextPrice,
      name,
      user?.email || "",
    );
    setProcessingId(null);

    if (error) {
      triggerGlobalToast(`Failed to update price: ${error.message}`, "error");
    } else {
      triggerGlobalToast(
        `${name}: price updated to $${Number(nextPrice).toFixed(2)}`,
        "success",
      );
    }
  };

  const handleBulkUpdate = async (ids, patch) => {
    if (!isAdmin || !ids.length) return;
    const { error } = await adminApi.bulkUpdateProducts(
      ids,
      patch,
      user?.email || "",
    );
    if (error) {
      triggerGlobalToast(`Bulk update failed: ${error.message}`, "error");
    } else {
      triggerGlobalToast(`Updated ${ids.length} products`, "success");
    }
  };

  // --- ORDER STATUS ---
  const toggleOrderStatus = async (
    orderId,
    currentStatus,
    orderUserId,
    totalUsd,
    orderRow = null,
  ) => {
    if (currentStatus === "voided") return;
    const matchedOrder =
      orderRow ||
      ordersPageRows.find((o) => o.id === orderId) ||
      overviewOrders.find((o) => o.id === orderId);

    const newStatus = currentStatus === "completed" ? "pending" : "completed";

    // When marking a Credit order Completed, ask whether Cash or ABA KHQR was received
    if (newStatus === "completed" && matchedOrder?.payment_method === "credit") {
      setCreditSettleModal(matchedOrder);
      return;
    }

    setProcessingId(orderId);
    const pointsToAward = Math.floor(Number(totalUsd || 0) / 1.25);
    const revertCreditPayment =
      newStatus === "pending" &&
      String(matchedOrder?.bank_name || "").startsWith("Credit →");

    const patchStatus = (list, statusVal) =>
      list.map((o) =>
        o.id === orderId
          ? {
              ...o,
              status: statusVal,
              ...(revertCreditPayment ? { payment_method: "credit", bank_name: null } : {}),
            }
          : o,
      );

    setOverviewOrders((prev) => patchStatus(prev, newStatus));
    setOrdersPageRows((prev) => patchStatus(prev, newStatus));
    setPendingOrdersBadge((c) =>
      Math.max(0, c + (newStatus === "pending" ? 1 : -1)),
    );

    try {
      if (revertCreditPayment) {
        const { error: syncErr } = await analyticsApi.syncCreditOrderStatus({
          orderId,
          nextStatus: "pending",
        });
        if (syncErr) throw syncErr;
      } else {
        const { error: orderError } = await supabase
          .from("Orders")
          .update({ status: newStatus })
          .eq("id", orderId);
        if (orderError) throw orderError;
      }

      // Only award loyalty points to non-staff customer accounts on online orders
      if (
        isAdmin &&
        orderUserId &&
        !String(orderId).startsWith("POS-") &&
        pointsToAward > 0
      ) {
        const { data: profileData } = await supabase
          .from("profiles")
          .select("points, role")
          .eq("id", orderUserId)
          .maybeSingle();

        const isCustomerAccount =
          profileData &&
          profileData.role !== "admin" &&
          profileData.role !== "cashier";

        if (isCustomerAccount) {
          const currentPoints = Number(profileData.points || 0);
          const newPointsTotal =
            newStatus === "completed"
              ? currentPoints + pointsToAward
              : Math.max(0, currentPoints - pointsToAward);

          await supabase
            .from("profiles")
            .update({ points: newPointsTotal })
            .eq("id", orderUserId);
        }
      }

      triggerGlobalToast(`Order ${orderId} marked ${newStatus}`, "success");
      summaryLoadedRef.current = false;
      analyticsApi.invalidateDashboardCache();
      if (tab === "overview") loadSummaryData(true);
    } catch (error) {
      console.error("Error updating status:", error.message);
      setOverviewOrders((prev) => patchStatus(prev, currentStatus));
      setOrdersPageRows((prev) => patchStatus(prev, currentStatus));
      setPendingOrdersBadge((c) =>
        Math.max(0, c + (currentStatus === "pending" ? 1 : -1)),
      );
      triggerGlobalToast(
        t("admin.toasts.failed_status", "Failed to update status"),
        "error",
      );
    } finally {
      setProcessingId(null);
    }
  };

  const handleConfirmCreditOrderSettlement = async (method) => {
    if (!creditSettleModal?.id || creditSettleBusy) return;
    const order = creditSettleModal;
    const safeMethod = method === "bank" ? "bank" : "cash";
    const bankLabel = safeMethod === "bank" ? "Credit → KHQR" : "Credit → Cash";

    setCreditSettleBusy(true);
    setProcessingId(order.id);
    try {
      const { error } = await analyticsApi.syncCreditOrderStatus({
        orderId: order.id,
        nextStatus: "completed",
        method: safeMethod,
      });
      if (error) throw error;

      const patchCompleted = (list) =>
        list.map((o) =>
          o.id === order.id
            ? {
                ...o,
                status: "completed",
                payment_method: safeMethod,
                bank_name: bankLabel,
              }
            : o,
        );
      setOrdersPageRows((prev) => patchCompleted(prev));
      setOverviewOrders((prev) => patchCompleted(prev));
      setPendingOrdersBadge((c) => Math.max(0, c - 1));
      summaryLoadedRef.current = false;
      analyticsApi.invalidateDashboardCache();
      if (tab === "overview") loadSummaryData(true);
      setCreditSettleModal(null);
      triggerGlobalToast(
        `Order ${order.id} settled (${safeMethod === "bank" ? "ABA KHQR" : "Cash"})`,
        "success",
      );
    } catch (err) {
      triggerGlobalToast(`Failed to settle order: ${err.message}`, "error");
    } finally {
      setCreditSettleBusy(false);
      setProcessingId(null);
    }
  };

  // --- ADMIN ORDERS CLEANUP, VOID & EXPORT ---
  const handleExportOrdersCsv = async () => {
    try {
      const { rows, error } = await analyticsApi.fetchOrdersForExport({
        paymentFilter: ordersPaymentFilter,
        statusFilter: ordersStatusFilter,
        dateFilter: ordersDateFilter,
        searchQuery: debouncedOrdersSearch,
        limit: 2000,
      });
      if (error) throw error;
      if (!rows?.length) {
        triggerGlobalToast("No matching orders to export", "info");
        return;
      }

      const headers = [
        "Order ID",
        "Created At",
        "Payment",
        "Bank",
        "Items",
        "Discount (USD)",
        "Total (USD)",
        "Status",
      ];
      const csvRows = rows.map((o) => [
        o.id || "",
        o.created_at || "",
        o.payment_method || "",
        o.bank_name || "",
        o.total_items ?? 0,
        Number(o.discount_usd || 0).toFixed(2),
        Number(o.total_usd || 0).toFixed(2),
        o.status || "",
      ]);

      const csvContent =
        "\uFEFF" +
        [headers, ...csvRows]
          .map((row) => row.map((cell) => sanitizeCsvCell(cell)).join(","))
          .join("\n");

      const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `sophea_orders_${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      triggerGlobalToast(`Exported ${rows.length} orders to CSV`, "success");
    } catch (err) {
      triggerGlobalToast(
        `Export failed: ${err.message || "Error"}`,
        "error",
      );
    }
  };

  const refreshPendingCountBadge = useCallback(async () => {
    const { count } = await supabase
      .from("Orders")
      .select("id", { count: "exact", head: true })
      .eq("status", "pending");
    if (typeof count === "number") setPendingOrdersBadge(count);
  }, []);

  const handleDeleteOrder = (order) => {
    if (!isAdmin || !order?.id) return;
    setConfirmDialog({
      title: t("admin.orders_tab.delete_single_title", "Delete Order"),
      subtitle: `#${order.id}`,
      message: t(
        "admin.orders_tab.delete_single_msg",
        `Permanently remove order #${order.id} ($${Number(order.total_usd || 0).toFixed(2)})? This cannot be undone.`,
        {
          id: order.id,
          amount: `$${Number(order.total_usd || 0).toFixed(2)}`,
        },
      ),
      confirmLabel: t("admin.confirm_delete.confirm", "Delete"),
      cancelLabel: t("admin.logout_modal.cancel", "Cancel"),
      variant: "danger",
      iconType: "danger",
      onConfirm: async () => {
        setProcessingId(order.id);
        const { error } = await analyticsApi.deleteOrders({
          orderIds: [order.id],
        });
        setProcessingId(null);
        if (error) {
          triggerGlobalToast(
            `Failed to delete order: ${error.message || "Permission denied"}`,
            "error",
          );
          return;
        }
        setOrdersPageRows((prev) => prev.filter((o) => o.id !== order.id));
        setOverviewOrders((prev) => prev.filter((o) => o.id !== order.id));
        setOrdersTotalCount((c) => Math.max(0, c - 1));
        if (order.status === "pending") {
          setPendingOrdersBadge((c) => Math.max(0, c - 1));
        }
        summaryLoadedRef.current = false;
        analyticsApi.invalidateDashboardCache();
        triggerGlobalToast(`Order #${order.id} deleted`, "success");
        loadOrdersPage();
      },
    });
  };

  const handleBulkDeleteOrders = (orderIds = [], onDone) => {
    if (!isAdmin || !orderIds.length) return;
    setConfirmDialog({
      title: t("admin.orders_tab.bulk_delete_title", "Delete Selected Orders"),
      subtitle: `${orderIds.length} orders`,
      message: t(
        "admin.orders_tab.bulk_delete_msg",
        `Permanently delete ${orderIds.length} selected order(s) and their items from Supabase?`,
        { count: orderIds.length },
      ),
      confirmLabel: t("admin.confirm_delete.confirm", "Delete"),
      cancelLabel: t("admin.logout_modal.cancel", "Cancel"),
      variant: "danger",
      iconType: "danger",
      onConfirm: async () => {
        const { deletedCount, error } = await analyticsApi.deleteOrders({
          orderIds,
        });
        if (error) {
          triggerGlobalToast(
            `Bulk delete failed: ${error.message || "Permission denied"}`,
            "error",
          );
          return;
        }
        const idSet = new Set(orderIds);
        setOrdersPageRows((prev) => prev.filter((o) => !idSet.has(o.id)));
        setOverviewOrders((prev) => prev.filter((o) => !idSet.has(o.id)));
        summaryLoadedRef.current = false;
        analyticsApi.invalidateDashboardCache();
        onDone?.();
        await Promise.all([loadOrdersPage(), refreshPendingCountBadge()]);
        triggerGlobalToast(
          `Deleted ${deletedCount || orderIds.length} order(s)`,
          "success",
        );
      },
    });
  };

  const handleClearOrders = async (options) => {
    if (!isAdmin) return false;
    const { deletedCount, error } = await analyticsApi.deleteOrders(options);
    if (error) {
      triggerGlobalToast(
        `Failed to clear orders: ${error.message || "Permission denied"}`,
        "error",
      );
      return false;
    }
    summaryLoadedRef.current = false;
    analyticsApi.invalidateDashboardCache();
    setOrdersPage(1);
    await Promise.all([loadOrdersPage(), refreshPendingCountBadge()]);
    triggerGlobalToast(
      deletedCount > 0
        ? `Cleared ${deletedCount} order(s)`
        : "No matching orders found to clear",
      deletedCount > 0 ? "success" : "info",
    );
    return true;
  };

  const handleVoidOrder = (order) => {
    if (!isAdmin || !order?.id || order.status === "voided") return;
    const isCreditOrder = order.payment_method === "credit";
    setConfirmDialog({
      title: t("admin.orders_tab.void_title", "Void Order & Restock Items"),
      subtitle: `#${order.id}`,
      message: isCreditOrder
        ? `Mark credit order #${order.id} ($${Number(order.total_usd || 0).toFixed(2)}) as Voided, return sold stock, and clear its unpaid Customer Credit entry?`
        : t(
            "admin.orders_tab.void_msg",
            `Mark order #${order.id} ($${Number(order.total_usd || 0).toFixed(2)}) as Voided and return its sold quantities back to inventory stock?`,
            {
              id: order.id,
              amount: `$${Number(order.total_usd || 0).toFixed(2)}`,
            },
          ),
      confirmLabel: t("admin.orders_tab.void_confirm", "Void & Restock"),
      cancelLabel: t("admin.logout_modal.cancel", "Cancel"),
      variant: "danger",
      iconType: "warning",
      onConfirm: async () => {
        setProcessingId(order.id);
        const { error } = await analyticsApi.voidOrderAndRestock({
          orderId: order.id,
          restock: true,
        });
        setProcessingId(null);
        if (error) {
          triggerGlobalToast(
            `Void failed: ${error.message || "Error"}`,
            "error",
          );
          return;
        }
        const patchVoid = (list) =>
          list.map((o) => (o.id === order.id ? { ...o, status: "voided" } : o));
        setOrdersPageRows((prev) => patchVoid(prev));
        setOverviewOrders((prev) => patchVoid(prev));
        if (order.status === "pending") {
          setPendingOrdersBadge((c) => Math.max(0, c - 1));
        }
        summaryLoadedRef.current = false;
        analyticsApi.invalidateDashboardCache();
        syncProductsDelta?.();
        triggerGlobalToast(
          `Order #${order.id} voided & stock returned`,
          "success",
        );
      },
    });
  };

  const lowStockCount = useMemo(
    () =>
      dbProducts.filter((p) => {
        const h = getStockHealth(p);
        return h.status === "low" || h.status === "out";
      }).length,
    [dbProducts],
  );

  const effectiveMartTab =
    !isAdmin && (tab === "reports" || tab === "settings") ? "products" : tab;

  return (
    <AdminLayout
      workspace={workspace}
      onSwitchWorkspace={handleSwitchWorkspace}
      activeTab={workspace === "depot" ? depotTab : effectiveMartTab}
      onSelectTab={workspace === "depot" ? setDepotTab : setTab}
      isAdmin={isAdmin}
      userEmail={user?.email || ""}
      userRole={profile?.role || "staff"}
      lowStockCount={lowStockCount}
      pendingOrdersCount={pendingOrdersBadge}
      depotLowStockCount={depotBadges.lowStockCount}
      depotPendingDeliveriesCount={depotBadges.pendingDeliveriesCount}
      depotUnpaidCreditsCount={depotBadges.unpaidCreditsCount}
      depotOfflinePosCount={depotBadges.offlinePosCount}
      offlineCount={offlineQueueCount}
      isRefreshing={isRefreshing}
      onRefresh={handleRefreshAll}
      onOpenCommandPalette={() => {
        if (workspace === "depot") setDepotPaletteSignal((n) => n + 1);
        else setPaletteOpen(true);
      }}
      onOpenDailyClosing={() => setDailyClosingOpen(true)}
      onOpenShift={() => setShiftOpen(true)}
      hasActiveShift={Boolean(activeShift)}
      onLogout={handleLogout}
    >
      {workspace === "depot" ? (
        <Suspense fallback={<TabFallback />}>
          <DepotWorkspace
            activeTab={depotTab}
            onSelectTab={setDepotTab}
            isAdmin={isAdmin}
            actorEmail={user?.email || ""}
            refreshSignal={depotRefreshSignal}
            paletteSignal={depotPaletteSignal}
            onBadgesChange={setDepotBadges}
            onOpenOwnerDashboard={isAdmin ? () => setOwnerDashboardOpen(true) : undefined}
            triggerToast={triggerGlobalToast}
          />
        </Suspense>
      ) : (
        <>
      {effectiveMartTab === "products" && (
        <ProductsTable
          products={dbProducts}
          isAdmin={isAdmin}
          syncMode={syncMode}
          processingId={processingId}
          modalOpen={
            showAddModal ||
            Boolean(inspectedProduct) ||
            paletteOpen ||
            labelProducts.length > 0 ||
            dailyClosingOpen ||
            restockOpen ||
            shiftOpen ||
            receiveOpen ||
            stocktakeOpen ||
            expiryAssistantOpen ||
            ownerDashboardOpen
          }
          onAddNew={() => {
            setEditingProduct(null);
            setShowAddModal(true);
          }}
          onEdit={(product) => {
            setEditingProduct(product);
            setShowAddModal(true);
          }}
          onDuplicate={(product) => {
            const { id: _id, created_at: _c, ...rest } = product;
            setEditingProduct({
              ...rest,
              name: `${product.name} (Copy)`,
              barcode: "",
            });
            setShowAddModal(true);
          }}
          onInspect={(product) => setInspectedProduct(product)}
          onPrintLabels={(items) =>
            setLabelProducts(Array.isArray(items) ? items : [items])
          }
          onOpenRestockList={() => setRestockOpen(true)}
          onOpenReceiveStock={() => setReceiveOpen(true)}
          onOpenStocktake={() => setStocktakeOpen(true)}
          onOpenExpiryAssistant={isAdmin ? () => setExpiryAssistantOpen(true) : undefined}
          onDelete={handleDeleteProduct}
          onToggleStock={handleToggleStock}
          onQuickStockChange={handleQuickStockChange}
          onQuickPriceChange={handleQuickPriceChange}
          onBulkUpdate={handleBulkUpdate}
        />
      )}

      <Suspense fallback={<TabFallback />}>
        {tab === "overview" && (
          <OverviewTab
            products={dbProducts}
            orders={overviewOrders}
            totalOrdersCount={summary.totalOrders}
            revenue={summary.totalRevenue}
            todayRevenue={summary.todayRevenue}
            todayOrders={summary.todayOrders}
            usersCount={summary.totalUsers}
            rawChartSeries={summary.rawChartSeries}
            topItems={summary.topItems}
            isLoading={summaryLoading}
            isAdmin={isAdmin}
            processingId={processingId}
            onToggleOrderStatus={toggleOrderStatus}
            onInspectOrder={(id) => {
              setSelectedOrderId(id);
              setShowOrderModal(true);
            }}
            onViewReceipt={setReceiptImage}
            onInspectProduct={(p) => setInspectedProduct(p)}
            onGoToProducts={() => setTab("products")}
            onOpenDailyClosing={() => setDailyClosingOpen(true)}
            onOpenExpiryAssistant={isAdmin ? () => setExpiryAssistantOpen(true) : undefined}
            onOpenOwnerDashboard={isAdmin ? () => setOwnerDashboardOpen(true) : undefined}
          />
        )}

        {tab === "reports" && isAdmin && (
          <FinancialReportsTab
            products={dbProducts}
            onGoToCredits={() => setTab("credits")}
            onGoToOrders={() => setTab("orders")}
            triggerToast={triggerGlobalToast}
          />
        )}

        {tab === "pos" && (
          <PosCashierTab
            products={dbProducts}
            user={user}
            profile={profile}
            khqrConfig={khqrConfig}
            activeShift={activeShift}
            onOpenShiftModal={() => setShiftOpen(true)}
            onCreditRecorded={refreshPendingCountBadge}
            triggerToast={triggerGlobalToast}
            onSaleCompleted={(newOrder) => {
              analyticsApi.invalidateDashboardCache();
              if (newOrder?.id) {
                localPosOrderIdsRef.current.add(newOrder.id);
                if (localPosOrderIdsRef.current.size > 200) {
                  localPosOrderIdsRef.current.clear();
                  localPosOrderIdsRef.current.add(newOrder.id);
                }
                const saleUsd = Number(newOrder.total_usd || 0);
                const isPendingSale = newOrder.status === "pending";
                setOverviewOrders((prev) =>
                  prev.some((o) => o.id === newOrder.id)
                    ? prev
                    : [newOrder, ...prev].slice(0, 6),
                );
                if (isPendingSale) {
                  setPendingOrdersBadge((c) => c + 1);
                }
                if (summaryLoadedRef.current) {
                  setSummary((prev) => ({
                    ...prev,
                    totalOrders: (prev.totalOrders || 0) + 1,
                    todayOrders: (prev.todayOrders || 0) + 1,
                    pendingOrders: (prev.pendingOrders || 0) + (isPendingSale ? 1 : 0),
                    totalRevenue: isPendingSale
                      ? prev.totalRevenue || 0
                      : Math.round(((prev.totalRevenue || 0) + saleUsd) * 100) / 100,
                    todayRevenue: isPendingSale
                      ? prev.todayRevenue || 0
                      : Math.round(((prev.todayRevenue || 0) + saleUsd) * 100) / 100,
                  }));
                }
              } else if (tab === "overview") {
                loadSummaryData(true);
              } else if (tab === "orders") {
                loadOrdersPage();
              }
            }}
          />
        )}

        {tab === "orders" && (
          <OrdersTab
            orders={ordersPageRows}
            totalCount={ordersTotalCount}
            page={ordersPage}
            pageSize={ORDERS_PAGE_SIZE}
            loading={ordersLoading}
            searchQuery={ordersSearch}
            statusFilter={ordersStatusFilter}
            paymentFilter={ordersPaymentFilter}
            dateFilter={ordersDateFilter}
            onSearchChange={setOrdersSearch}
            onStatusFilterChange={setOrdersStatusFilter}
            onPaymentFilterChange={setOrdersPaymentFilter}
            onDateFilterChange={setOrdersDateFilter}
            onPageChange={setOrdersPage}
            onRefresh={loadOrdersPage}
            onExportCsv={handleExportOrdersCsv}
            isAdmin={isAdmin}
            processingId={processingId}
            onToggleOrderStatus={toggleOrderStatus}
            onInspectOrder={(id) => {
              setSelectedOrderId(id);
              setShowOrderModal(true);
            }}
            onViewReceipt={setReceiptImage}
            onDeleteOrder={handleDeleteOrder}
            onBulkDeleteOrders={handleBulkDeleteOrders}
            onClearOrders={handleClearOrders}
            onVoidOrder={handleVoidOrder}
          />
        )}

        {tab === "credits" && (
          <CustomerCredits
            isAdmin={isAdmin}
            onCreditSynced={() => {
              refreshPendingCountBadge();
              summaryLoadedRef.current = false;
              analyticsApi.invalidateDashboardCache();
              if (tab === "overview") loadSummaryData(true);
              if (ordersPageRows.length > 0) loadOrdersPage();
            }}
          />
        )}

        {tab === "settings" && isAdmin && (
          <SettingsTab
            userEmail={user?.email}
            userRole={profile?.role}
            syncMode={syncMode}
            products={dbProducts}
            productsCount={dbProducts.length}
            onResyncCatalog={async () => {
              await adminApi.clearCache();
              await refreshProducts?.();
              triggerGlobalToast(
                t(
                  "admin.toasts.cache_rebuilt",
                  "Local IndexedDB rebuilt from Supabase!",
                ),
                "success",
              );
            }}
            onOpenDailyClosing={() => setDailyClosingOpen(true)}
            exchangeRate={exchangeRate}
            onSaveExchangeRate={handleSaveExchangeRate}
            khqrConfig={khqrConfig}
            onSaveKhqrConfig={handleSaveKhqrConfig}
            triggerToast={triggerGlobalToast}
          />
        )}
      </Suspense>
        </>
      )}

      {/* Global Quick Lookup Palette (Cmd+K / /) */}
      <QuickCommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        products={dbProducts}
        isAdmin={isAdmin}
        onInspectProduct={(p) => setInspectedProduct(p)}
        onEditProduct={(p) => {
          setEditingProduct(p);
          setShowAddModal(true);
        }}
      />

      {/* Quick Inspector Modal */}
      <ProductQuickInspector
        product={inspectedProduct}
        open={Boolean(inspectedProduct)}
        onClose={() => setInspectedProduct(null)}
        isAdmin={isAdmin}
        processingId={processingId}
        onEdit={(p) => {
          setEditingProduct(p);
          setShowAddModal(true);
        }}
        onDuplicate={(p) => {
          const { id: _id, created_at: _c, ...rest } = p;
          setEditingProduct({
            ...rest,
            name: `${p.name} (Copy)`,
            barcode: "",
          });
          setShowAddModal(true);
        }}
        onPrintLabel={(p) => setLabelProducts([p])}
        onDelete={handleDeleteProduct}
        onToggleStock={handleToggleStock}
        onQuickStockChange={handleQuickStockChange}
        onQuickPriceChange={handleQuickPriceChange}
      />

      {/* Lazy Printable Barcode Shelf Labels */}
      {labelProducts.length > 0 && (
        <Suspense fallback={null}>
          <BarcodeLabelPrinter
            open={labelProducts.length > 0}
            onClose={() => setLabelProducts([])}
            products={labelProducts}
          />
        </Suspense>
      )}

      {/* Lazy Daily Closing Report Modal */}
      {dailyClosingOpen && (
        <Suspense fallback={null}>
          <DailyClosingModal
            open={dailyClosingOpen}
            onClose={() => setDailyClosingOpen(false)}
            products={dbProducts}
            triggerToast={triggerGlobalToast}
          />
        </Suspense>
      )}

      {/* Lazy Supplier Low-Stock Restock Modal */}
      {restockOpen && (
        <Suspense fallback={null}>
          <SupplierRestockModal
            open={restockOpen}
            onClose={() => setRestockOpen(false)}
            products={dbProducts}
            triggerToast={triggerGlobalToast}
          />
        </Suspense>
      )}

      {/* Lazy Cashier Shift Manager Modal */}
      {shiftOpen && (
        <Suspense fallback={null}>
          <ShiftManagerModal
            open={shiftOpen}
            onClose={() => setShiftOpen(false)}
            activeShift={activeShift}
            onShiftChanged={setActiveShift}
            user={user}
            profile={profile}
            triggerToast={triggerGlobalToast}
          />
        </Suspense>
      )}

      {/* Lazy Stock Receive (Delivery In) Modal */}
      {receiveOpen && isAdmin && (
        <Suspense fallback={null}>
          <StockReceiveModal
            open={receiveOpen}
            onClose={() => setReceiveOpen(false)}
            products={dbProducts}
            user={user}
            triggerToast={triggerGlobalToast}
          />
        </Suspense>
      )}

      {/* Lazy Physical Stocktake Audit Modal */}
      {stocktakeOpen && isAdmin && (
        <Suspense fallback={null}>
          <StocktakeModal
            open={stocktakeOpen}
            onClose={() => setStocktakeOpen(false)}
            products={dbProducts}
            user={user}
            triggerToast={triggerGlobalToast}
          />
        </Suspense>
      )}

      {/* Lazy Sophea Mart Expiry & Slow-Mover Clearance Assistant */}
      {expiryAssistantOpen && isAdmin && (
        <Suspense fallback={null}>
          <MartExpiryMarkdownModal
            open={expiryAssistantOpen}
            onClose={() => setExpiryAssistantOpen(false)}
            products={dbProducts}
            actorEmail={user?.email || ""}
            onApplied={async () => {
              await syncProductsDelta?.();
            }}
            triggerToast={triggerGlobalToast}
          />
        </Suspense>
      )}

      {/* Lazy Owner Combined Executive Dashboard (Mart + Depot) */}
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

      {/* Product Add / Edit Modal */}
      {isAdmin && (
        <ProductFormModal
          open={showAddModal}
          onClose={() => {
            setShowAddModal(false);
            setEditingProduct(null);
          }}
          product={editingProduct}
          existingProducts={dbProducts}
          isSaving={isSavingProduct}
          onSave={handleSaveProduct}
        />
      )}

      {/* Order Details Modal */}
      {selectedOrderId && (
        <Suspense fallback={null}>
          <OrderDetailsModal
            open={showOrderModal}
            onClose={() => {
              setShowOrderModal(false);
              setSelectedOrderId(null);
            }}
            orderId={selectedOrderId}
          />
        </Suspense>
      )}

      {/* Receipt Lightbox */}
      {receiptImage && (
        <div
          onClick={() => setReceiptImage(null)}
          className="fixed inset-0 z-[10050] bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setReceiptImage(null)}
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 text-white flex items-center justify-center cursor-pointer"
          >
            <FiX size={20} />
          </button>
          <img
            src={normalizeImageUrl(receiptImage)}
            alt="Payment Receipt"
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[85vh] rounded-2xl object-contain"
          />
        </div>
      )}

      {/* Credit Order Settlement Method Picker (when completing credit order from Orders tab) */}
      <Modal
        open={Boolean(creditSettleModal)}
        onClose={() => !creditSettleBusy && setCreditSettleModal(null)}
        title={t("credits.payment.full_title", {
          name: creditSettleModal?.id || "",
        })}
        subtitle={
          creditSettleModal
            ? `$${Number(creditSettleModal.total_usd || 0).toFixed(2)}`
            : ""
        }
        size="sm"
      >
        <div className="space-y-4 text-xs sm:text-sm">
          <p className="text-slate-600 dark:text-slate-300">
            {t(
              "credits.payment.payment_method",
              "How did the customer pay this credit balance?",
            )}
          </p>
          <div className="grid grid-cols-2 gap-2.5">
            <Button
              variant="success"
              loading={creditSettleBusy}
              onClick={() => handleConfirmCreditOrderSettlement("cash")}
            >
              <FiDollarSign size={14} />{" "}
              {t("credits.payment.method_cash", "Cash")}
            </Button>
            <Button
              variant="primary"
              loading={creditSettleBusy}
              onClick={() => handleConfirmCreditOrderSettlement("bank")}
            >
              <FiSmartphone size={14} />{" "}
              {t("credits.payment.method_bank", "ABA KHQR / Bank")}
            </Button>
          </div>
          <Button
            full
            variant="ghost"
            disabled={creditSettleBusy}
            onClick={() => setCreditSettleModal(null)}
          >
            {t("admin.logout_modal.cancel", "Cancel")}
          </Button>
        </div>
      </Modal>

      {/* Custom Clean Confirmation Modal (Sign Out & Deletes) */}
      <ConfirmModal
        open={Boolean(confirmDialog)}
        onClose={() => !confirmBusy && setConfirmDialog(null)}
        title={confirmDialog?.title}
        subtitle={confirmDialog?.subtitle}
        message={confirmDialog?.message}
        confirmLabel={confirmDialog?.confirmLabel}
        cancelLabel={confirmDialog?.cancelLabel}
        variant={confirmDialog?.variant || "danger"}
        iconType={confirmDialog?.iconType || "danger"}
        loading={confirmBusy}
        onConfirm={async () => {
          if (!confirmDialog?.onConfirm || confirmBusy) return;
          setConfirmBusy(true);
          try {
            await confirmDialog.onConfirm();
            setConfirmDialog(null);
          } finally {
            setConfirmBusy(false);
          }
        }}
      />
    </AdminLayout>
  );
}
