import { useState, useEffect, useCallback } from "react";
import { useTranslation } from "react-i18next";
import {
  FiBox,
  FiZap,
  FiTrendingUp,
  FiShoppingCart,
  FiUsers,
  FiSettings,
  FiSearch,
  FiSun,
  FiMoon,
  FiGlobe,
  FiLogOut,
  FiRefreshCw,
  FiMenu,
  FiX,
  FiShield,
  FiFileText,
  FiWifiOff,
  FiSidebar,
  FiBarChart2,
  FiClock,
  FiLayers,
  FiTruck,
  FiRepeat,
  FiBookOpen,
  FiPhoneCall,
} from "react-icons/fi";
import { useTheme } from "../../hooks/useTheme";
import BrandLogo from "../ui/BrandLogo";

const SIDEBAR_STORAGE_KEY = "sophea_sidebar_collapsed_v2";

export default function AdminLayout({
  workspace = "mart",
  onSwitchWorkspace,
  activeTab,
  onSelectTab,
  isAdmin = false,
  userEmail = "",
  userRole = "staff",
  lowStockCount = 0,
  pendingOrdersCount = 0,
  depotLowStockCount = 0,
  depotPendingDeliveriesCount = 0,
  depotActiveBookingsCount = 0,
  depotUnpaidCreditsCount = 0,
  depotOfflinePosCount = 0,
  offlineCount = 0,
  isRefreshing = false,
  onRefresh,
  onOpenCommandPalette,
  onOpenDailyClosing,
  onOpenShift,
  hasActiveShift = false,
  onLogout,
  children,
}) {
  const { t, i18n } = useTranslation();
  const { isDark, toggleTheme } = useTheme();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem(SIDEBAR_STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  });

  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        toggleSidebar();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleSidebar]);

  const isEnglish = (i18n.language || "en").startsWith("en");
  const isDepot = workspace === "depot";

  const navItems = isDepot
    ? [
        {
          id: "materials",
          label: t("depot.tabs.materials", isEnglish ? "Materials & Pricing" : "សម្ភារៈ & តម្លៃ"),
          icon: <FiLayers size={18} />,
          badge: depotLowStockCount > 0 ? depotLowStockCount : null,
          badgeTone: "bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-white",
        },
        {
          id: "depot_pos",
          label: isEnglish ? "Depot POS" : "គិតលុយដេប៉ូ (POS)",
          icon: <FiZap size={18} />,
          badge: depotOfflinePosCount > 0 ? depotOfflinePosCount : null,
          badgeTone: "bg-amber-500 text-white",
        },
        {
          id: "depot_bookings",
          label: isEnglish ? "Phone Bookings" : "ការកក់ទំនិញ",
          icon: <FiPhoneCall size={18} />,
          badge: depotActiveBookingsCount > 0 ? depotActiveBookingsCount : null,
          badgeTone: "bg-amber-500 text-white",
        },
        {
          id: "invoices",
          label: t("depot.tabs.invoices", isEnglish ? "Quotes & Sales" : "សម្រង់តម្លៃ & លក់"),
          icon: <FiFileText size={18} />,
          badge: depotPendingDeliveriesCount > 0 ? depotPendingDeliveriesCount : null,
          badgeTone: "bg-amber-500 text-white",
        },
        {
          id: "depot_credits",
          label: isEnglish ? "Credit & Debt Book" : "បញ្ជីជំពាក់ (Credit)",
          icon: <FiBookOpen size={18} />,
          badge: depotUnpaidCreditsCount > 0 ? depotUnpaidCreditsCount : null,
          badgeTone: "bg-rose-600 text-white",
        },
        {
          id: "contractors",
          label: isEnglish ? "Contractors & Sites" : "មេជាង & ការដ្ឋាន",
          icon: <FiUsers size={18} />,
        },
        isAdmin
          ? {
              id: "depot_reports",
              label: t("depot.tabs.reports", isEnglish ? "Depot Reports" : "របាយការណ៍ដេប៉ូ"),
              icon: <FiBarChart2 size={18} />,
            }
          : null,
        isAdmin
          ? {
              id: "depot_settings",
              label: isEnglish ? "Depot Settings" : "ការកំណត់ដេប៉ូ",
              icon: <FiSettings size={18} />,
            }
          : null,
      ].filter(Boolean)
    : [
        {
          id: "products",
          label: t("admin.tabs.products", "Products & Lookup"),
          icon: <FiBox size={18} />,
          badge: lowStockCount > 0 ? lowStockCount : null,
          badgeTone: "bg-amber-500 text-white",
        },
        {
          id: "pos",
          label: t("admin.tabs.pos", "POS Cashier"),
          icon: <FiZap size={18} />,
        },
        {
          id: "overview",
          label: t("admin.tabs.overview", "Overview"),
          icon: <FiTrendingUp size={18} />,
        },
        isAdmin
          ? {
              id: "reports",
              label: t("admin.tabs.reports", "Financial Reports"),
              icon: <FiBarChart2 size={18} />,
            }
          : null,
        {
          id: "orders",
          label: t("admin.tabs.orders", "Orders"),
          icon: <FiShoppingCart size={18} />,
          badge: pendingOrdersCount > 0 ? pendingOrdersCount : null,
          badgeTone: "bg-blue-600 text-white",
        },
        {
          id: "credits",
          label: t("admin.tabs.credits", "Customer Credits"),
          icon: <FiUsers size={18} />,
        },
        isAdmin
          ? {
              id: "settings",
              label: t("admin.tabs.settings", "Settings & Security"),
              icon: <FiSettings size={18} />,
            }
          : null,
      ].filter(Boolean);

  const handleSelect = (id) => {
    onSelectTab?.(id);
    setMobileMenuOpen(false);
  };

  const roleDisplay =
    userRole === "admin"
      ? t("nav.role_admin", "Admin")
      : userRole === "cashier"
        ? t("nav.role_cashier", "Cashier")
        : userRole;

  const SidebarContent = ({ collapsed = false }) => (
    <div className="flex flex-col h-full bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
      {/* Brand */}
      <div
        className={`h-16 flex items-center border-b border-slate-100 dark:border-slate-800 shrink-0 ${
          collapsed ? "justify-center px-2" : "justify-between px-4"
        }`}
      >
        <div className={`flex items-center gap-2.5 min-w-0 ${collapsed ? "justify-center" : ""}`}>
          <BrandLogo
            variant="icon"
            alt={isDepot ? "Sokleang Depot" : "Sophea Mart"}
            className="w-9 h-9 rounded-xl object-contain border border-slate-200 dark:border-slate-700 shrink-0"
          />
          {!collapsed && (
            <div className="min-w-0">
              <div className="text-sm font-extrabold tracking-tight text-slate-900 dark:text-white truncate">
                {isDepot ? "SOKLEANG" : "SOPHEA"}{" "}
                <span
                  className={
                    isDepot
                      ? "text-amber-600 dark:text-amber-400"
                      : "text-blue-600 dark:text-blue-400"
                  }
                >
                  {isDepot ? "DEPOT" : "MART"}
                </span>
              </div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 truncate">
                {isDepot
                  ? t("workspace.depot_sub", "ដេប៉ូគ្រឿងសំណង់ សុខលាង")
                  : t("nav.portal_tag", "V1.0.0")}
              </div>
            </div>
          )}
        </div>
        {!collapsed && (
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <FiX size={18} />
          </button>
        )}
      </div>

      {/* Store / Business Switcher: Sophea Mart ⇄ Construction Depot */}
      {onSwitchWorkspace && (
        <div
          className={`border-b border-slate-100 dark:border-slate-800 shrink-0 ${
            collapsed ? "p-2 flex justify-center" : "p-2.5"
          }`}
        >
          {collapsed ? (
            <button
              type="button"
              onClick={() => onSwitchWorkspace(isDepot ? "mart" : "depot")}
              title={
                isDepot
                  ? t("workspace.switch_to_mart", "Switch to Sophea Mart")
                  : t("workspace.switch_to_depot", "Switch to Construction Depot")
              }
              className={`w-11 h-9 rounded-xl flex items-center justify-center transition cursor-pointer ${
                isDepot
                  ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                  : "bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300"
              }`}
            >
              <FiRepeat size={16} />
            </button>
          ) : (
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  onSwitchWorkspace("mart");
                  setMobileMenuOpen(false);
                }}
                className={`px-2 py-1.5 rounded-lg text-[11px] font-extrabold transition cursor-pointer inline-flex items-center justify-center gap-1 truncate ${
                  !isDepot
                    ? "bg-blue-600 text-white shadow-sm"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                <FiShoppingCart size={12} className="shrink-0" />
                <span className="truncate">{t("workspace.mart", "Mart")}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onSwitchWorkspace("depot");
                  setMobileMenuOpen(false);
                }}
                className={`px-2 py-1.5 rounded-lg text-[11px] font-extrabold transition cursor-pointer inline-flex items-center justify-center gap-1 truncate ${
                  isDepot
                    ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-sm"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                <FiLayers size={12} className="shrink-0" />
                <span className="truncate">{t("workspace.depot", "Depot")}</span>
              </button>
            </div>
          )}
        </div>
      )}

        {/* Mobile quick shift & daily report actions inside drawer (Mart mode) */}
        {!collapsed && !isDepot && (onOpenShift || onOpenDailyClosing) && (
          <div className="sm:hidden px-3 pt-3 grid grid-cols-2 gap-2 shrink-0">
            {onOpenShift && (
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenShift();
                }}
                className={`px-2.5 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border cursor-pointer ${
                  hasActiveShift
                    ? "bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300"
                    : "bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                }`}
              >
                <FiClock size={14} />
                <span className="truncate">
                  {hasActiveShift
                    ? t("shift.open_badge", "Shift Open")
                    : t("shift.start_btn", "Shift")}
                </span>
              </button>
            )}
            {!isDepot && onOpenDailyClosing && (
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenDailyClosing();
                }}
                className="px-2.5 py-2 rounded-xl bg-blue-50 dark:bg-blue-500/15 border border-blue-200 dark:border-blue-500/30 text-blue-700 dark:text-blue-300 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <FiFileText size={14} />
                <span className="truncate">{t("nav.daily_report", "Daily Report")}</span>
              </button>
            )}
          </div>
        )}

      {/* Nav Items */}
      <nav
        className={`flex-1 space-y-1.5 overflow-y-auto custom-scroll ${
          collapsed ? "p-2.5" : "p-3"
        }`}
      >
        {navItems.map((item) => {
          const active = activeTab === item.id;
          if (collapsed) {
            return (
              <button
                key={item.id}
                type="button"
                title={item.label}
                aria-label={item.label}
                onClick={() => handleSelect(item.id)}
                className={`relative w-12 h-11 mx-auto flex items-center justify-center rounded-2xl transition cursor-pointer ${
                  active
                    ? isDepot
                      ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-sm"
                      : "bg-blue-600 text-white shadow-md shadow-blue-600/25"
                    : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80"
                }`}
              >
                {item.icon}
                {item.badge !== null && item.badge !== undefined && (
                  <span
                    className={`absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full text-[9px] font-extrabold flex items-center justify-center ring-2 ring-white dark:ring-slate-900 ${item.badgeTone}`}
                  >
                    {item.badge > 99 ? "99+" : item.badge}
                  </span>
                )}
              </button>
            );
          }

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelect(item.id)}
              className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-sm font-semibold transition cursor-pointer ${
                active
                  ? isDepot
                    ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-sm"
                    : "bg-blue-600 text-white shadow-sm shadow-blue-600/20"
                  : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70"
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0 truncate">
                {item.icon}
                <span className="truncate">{item.label}</span>
              </span>
              {item.badge !== null && item.badge !== undefined && (
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold shrink-0 ${
                    active ? "bg-white/25 text-white" : item.badgeTone
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Bottom User Card */}
      <div
        className={`border-t border-slate-100 dark:border-slate-800 shrink-0 ${
          collapsed ? "p-2.5 space-y-2" : "p-3 space-y-2"
        }`}
      >
        {collapsed ? (
          <>
            <div
              title={`${userEmail || t("nav.role_staff", "Staff")} (${roleDisplay})`}
              className={`w-11 h-10 mx-auto rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800 flex items-center justify-center ${
                isDepot
                  ? "text-slate-700 dark:text-slate-200"
                  : "text-blue-600 dark:text-blue-400"
              }`}
            >
              <FiShield size={16} />
            </div>
            <button
              type="button"
              onClick={onLogout}
              title={t("nav.sign_out", "Sign Out")}
              aria-label={t("nav.sign_out", "Sign Out")}
              className="w-11 h-10 mx-auto flex items-center justify-center rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-500/10 dark:hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 transition cursor-pointer"
            >
              <FiLogOut size={16} />
            </button>
          </>
        ) : (
          <>
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800 flex items-center gap-2.5">
              <div
                className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                  isDepot
                    ? "bg-slate-900/10 text-slate-800 dark:bg-white/10 dark:text-slate-200"
                    : "bg-blue-600/10 text-blue-600 dark:text-blue-400"
                }`}
              >
                <FiShield size={16} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                  {userEmail || t("nav.role_staff", "Staff")}
                </div>
                <div className="text-[10px] font-semibold uppercase text-slate-400">
                  {roleDisplay}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={onLogout}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-500/10 dark:hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 text-xs font-bold transition cursor-pointer"
            >
              <FiLogOut size={14} /> {t("nav.sign_out", "Sign Out")}
            </button>
          </>
        )}
      </div>
    </div>
  );

  const mobileBottomItems = isDepot
    ? [
        {
          id: "materials",
          label: isEnglish ? "Materials" : "សម្ភារៈ",
          icon: <FiLayers size={19} />,
          badge: depotLowStockCount > 0 ? depotLowStockCount : null,
          badgeTone: "bg-slate-700 text-white",
        },
        {
          id: "depot_pos",
          label: isEnglish ? "POS" : "គិតលុយ",
          icon: <FiZap size={19} />,
          badge: depotOfflinePosCount > 0 ? depotOfflinePosCount : null,
          badgeTone: "bg-amber-500 text-white",
        },
        {
          id: "invoices",
          label: isEnglish ? "Sales" : "វិក្កយបត្រ",
          icon: <FiFileText size={19} />,
          badge: depotPendingDeliveriesCount > 0 ? depotPendingDeliveriesCount : null,
          badgeTone: "bg-amber-500 text-white",
        },
        {
          id: "depot_credits",
          label: isEnglish ? "Credits" : "បញ្ជីជំពាក់",
          icon: <FiBookOpen size={19} />,
          badge: depotUnpaidCreditsCount > 0 ? depotUnpaidCreditsCount : null,
          badgeTone: "bg-rose-600 text-white",
        },
      ]
    : [
        {
          id: "products",
          label: isEnglish ? "Products" : "ផលិតផល",
          icon: <FiBox size={19} />,
          badge: lowStockCount > 0 ? lowStockCount : null,
          badgeTone: "bg-amber-500 text-white",
        },
        {
          id: "pos",
          label: isEnglish ? "POS" : "គិតលុយ",
          icon: <FiZap size={19} />,
          badge: offlineCount > 0 ? offlineCount : null,
          badgeTone: "bg-amber-500 text-white",
        },
        {
          id: "orders",
          label: isEnglish ? "Orders" : "ការបញ្ជាទិញ",
          icon: <FiShoppingCart size={19} />,
          badge: pendingOrdersCount > 0 ? pendingOrdersCount : null,
          badgeTone: "bg-blue-600 text-white",
        },
        {
          id: "credits",
          label: isEnglish ? "Credits" : "បញ្ជីជំពាក់",
          icon: <FiUsers size={19} />,
        },
      ];
  const isMoreTabActive = isDepot
    ? activeTab === "depot_bookings" ||
      activeTab === "contractors" ||
      activeTab === "depot_reports" ||
      activeTab === "depot_settings"
    : activeTab === "overview" ||
      activeTab === "reports" ||
      activeTab === "settings";

  return (
    <div className="min-h-dvh flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 sticky top-0 h-screen transition-all duration-200 ${
          sidebarCollapsed ? "w-19" : "w-64"
        }`}
      >
        <SidebarContent collapsed={sidebarCollapsed} />
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex"
        >
          <div onClick={(e) => e.stopPropagation()} className="w-72 max-w-[85vw] h-full">
            <SidebarContent collapsed={false} />
          </div>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 h-15 sm:h-16 px-3 sm:px-6 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden h-9 w-9 shrink-0 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center cursor-pointer"
              aria-label="Open menu"
            >
              <FiMenu size={18} />
            </button>

            <button
              type="button"
              onClick={toggleSidebar}
              title={
                sidebarCollapsed
                  ? t("nav.expand_sidebar", "Expand sidebar (Ctrl/⌘+B)")
                  : t("nav.collapse_sidebar", "Collapse sidebar (Ctrl/⌘+B)")
              }
              aria-label={
                sidebarCollapsed
                  ? t("nav.expand_sidebar", "Expand sidebar")
                  : t("nav.collapse_sidebar", "Collapse sidebar")
              }
              className="hidden lg:inline-flex h-9 w-9 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 items-center justify-center transition cursor-pointer shrink-0"
            >
              <FiSidebar size={17} />
            </button>

            {/* Quick Command Search (Mart) OR Active Store Switch Pill (Depot) */}
            {!isDepot ? (
              <button
                type="button"
                onClick={onOpenCommandPalette}
                className="flex items-center gap-2 px-2.5 sm:px-3 h-9 sm:h-10 rounded-xl bg-slate-100 hover:bg-slate-200/80 dark:bg-slate-800 dark:hover:bg-slate-700/80 border border-slate-200/80 dark:border-slate-700 text-xs sm:text-sm text-slate-500 dark:text-slate-300 transition cursor-pointer flex-1 min-w-0 max-w-80 justify-between"
              >
                <span className="flex items-center gap-2 min-w-0 truncate">
                  <FiSearch size={15} className="text-blue-600 dark:text-blue-400 shrink-0" />
                  <span className="truncate">
                    {t("nav.quick_find", "Quick find product...")}
                  </span>
                </span>
                <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] font-bold text-slate-400 shrink-0">
                  ⌘K
                </kbd>
              </button>
            ) : (
              <div className="flex items-center gap-2 min-w-0 flex-1 max-w-96">
                <button
                  type="button"
                  onClick={onOpenCommandPalette}
                  className="flex items-center gap-2 px-2.5 sm:px-3 h-9 sm:h-10 rounded-xl bg-slate-100 hover:bg-slate-200/80 dark:bg-slate-800 dark:hover:bg-slate-700/80 border border-slate-200/80 dark:border-slate-700 text-xs sm:text-sm text-slate-500 dark:text-slate-300 transition cursor-pointer flex-1 min-w-0 justify-between"
                >
                  <span className="flex items-center gap-2 min-w-0 truncate">
                    <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                    <FiSearch size={14} className="text-slate-600 dark:text-slate-300 shrink-0" />
                    <span className="truncate font-semibold">
                      {isEnglish ? "Quick find material, debtor..." : "ស្វែងរកសម្ភារៈ មេជាង ឬបំណុល..."}
                    </span>
                  </span>
                  <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] font-bold text-slate-400 shrink-0">
                    ⌘K
                  </kbd>
                </button>
              </div>
            )}

            {onSwitchWorkspace && (
              <button
                type="button"
                onClick={() => onSwitchWorkspace(isDepot ? "mart" : "depot")}
                title={
                  isDepot
                    ? t("workspace.switch_to_mart", "Switch to Sophea Mart")
                    : t("workspace.switch_to_depot", "Switch to Construction Depot")
                }
                className={`inline-flex items-center gap-1.5 h-9 px-2.5 rounded-xl border text-xs font-extrabold transition cursor-pointer shrink-0 ${
                  isDepot
                    ? "bg-white hover:bg-slate-100 dark:bg-slate-900 dark:hover:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                    : "bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100"
                }`}
              >
                <FiRepeat size={13} />
                <span className="max-w-20 sm:max-w-none truncate">
                  {isDepot
                    ? t("workspace.mart", "Mart")
                    : t("workspace.depot", "Depot")}
                </span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {!isDepot && offlineCount > 0 && (
              <button
                type="button"
                onClick={() => onSelectTab("pos")}
                title="Offline POS sales queued to sync"
                className="h-9 px-2.5 rounded-xl bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <FiWifiOff size={14} />
                <span>{offlineCount}</span>
              </button>
            )}

            {!isDepot && onOpenShift && (
              <button
                type="button"
                onClick={onOpenShift}
                title={
                  hasActiveShift
                    ? t("shift.open_badge", "Shift Open")
                    : t("shift.start_btn", "Start Shift")
                }
                className={`hidden sm:inline-flex h-9 px-2.5 rounded-xl text-xs font-bold items-center gap-1.5 transition cursor-pointer ${
                  hasActiveShift
                    ? "bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30"
                    : "bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200"
                }`}
              >
                <FiClock size={14} />
                <span className="hidden xl:inline">
                  {hasActiveShift
                    ? t("shift.open_badge", "Shift Open")
                    : t("shift.start_btn", "Shift")}
                </span>
              </button>
            )}

            {!isDepot && onOpenDailyClosing && (
              <button
                type="button"
                onClick={onOpenDailyClosing}
                title={t("nav.daily_report", "Daily Report")}
                className="hidden sm:inline-flex h-9 px-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 items-center gap-1.5 transition cursor-pointer"
              >
                <FiFileText size={14} className="text-blue-600 dark:text-blue-400" />
                <span className="hidden md:inline">
                  {t("nav.daily_report", "Daily Report")}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={onRefresh}
              disabled={isRefreshing}
              title={t("nav.refresh_data", "Refresh data")}
              className="h-9 w-9 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center transition cursor-pointer"
            >
              <FiRefreshCw size={15} className={isRefreshing ? "animate-spin" : ""} />
            </button>

            <button
              type="button"
              onClick={() => i18n.changeLanguage(isEnglish ? "km" : "en")}
              title={t("nav.switch_language", "Switch Language")}
              className="h-9 px-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 transition cursor-pointer"
            >
              <FiGlobe size={14} className="text-blue-600 dark:text-blue-400" />
              <span>{isEnglish ? "EN" : "ខ្មែរ"}</span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              title={t("nav.toggle_theme", "Toggle theme")}
              aria-label={t("nav.toggle_theme", "Toggle theme")}
              className="h-9 w-9 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center transition cursor-pointer"
            >
              {isDark ? <FiSun size={16} className="text-amber-400" /> : <FiMoon size={16} />}
            </button>
          </div>
        </header>

        {/* Workspace Content */}
        <main className="flex-1 p-3 sm:p-6 pb-mobile-nav lg:pb-6 max-w-360 w-full mx-auto">
          {children}
        </main>

        {/* Native-Style Mobile App Bottom Tab Bar */}
        <nav
          aria-label="Mobile Navigation"
          className="no-print lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 pb-safe"
        >
          <div className="grid grid-cols-5 h-15">
            {mobileBottomItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelect(item.id)}
                  className={`relative flex flex-col items-center justify-center gap-0.5 transition cursor-pointer ${
                    active
                      ? isDepot
                        ? "text-slate-900 dark:text-white"
                        : "text-blue-600 dark:text-blue-400"
                      : "text-slate-500 dark:text-slate-400"
                  }`}
                >
                  <span className="relative">
                    {item.icon}
                    {item.badge !== null && item.badge !== undefined && (
                      <span
                        className={`absolute -top-1.5 -right-2.5 min-w-4 h-4 px-1 rounded-full text-[9px] font-extrabold flex items-center justify-center ring-2 ring-white dark:ring-slate-900 ${item.badgeTone}`}
                      >
                        {item.badge > 99 ? "99+" : item.badge}
                      </span>
                    )}
                  </span>
                  <span className="text-[10px] font-bold leading-none truncate max-w-full px-1">
                    {item.label}
                  </span>
                  {active && (
                    <span
                      className={`absolute top-0 inset-x-3 h-0.5 rounded-full ${
                        isDepot
                          ? "bg-slate-900 dark:bg-white"
                          : "bg-blue-600 dark:bg-blue-400"
                      }`}
                    />
                  )}
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className={`relative flex flex-col items-center justify-center gap-0.5 transition cursor-pointer ${
                isMoreTabActive
                  ? isDepot
                    ? "text-slate-900 dark:text-white"
                    : "text-blue-600 dark:text-blue-400"
                  : "text-slate-500 dark:text-slate-400"
              }`}
            >
              <span className="relative">
                <FiMenu size={19} />
                {isDepot && depotActiveBookingsCount > 0 && (
                  <span className="absolute -top-1.5 -right-2.5 min-w-4 h-4 px-1 rounded-full text-[9px] font-extrabold flex items-center justify-center ring-2 ring-white dark:ring-slate-900 bg-amber-500 text-white">
                    {depotActiveBookingsCount > 99 ? "99+" : depotActiveBookingsCount}
                  </span>
                )}
              </span>
              <span className="text-[10px] font-bold leading-none">
                {isEnglish ? "More" : "ផ្សេងៗ"}
              </span>
              {isMoreTabActive && (
                <span
                  className={`absolute top-0 inset-x-3 h-0.5 rounded-full ${
                    isDepot
                      ? "bg-slate-900 dark:bg-white"
                      : "bg-blue-600 dark:bg-blue-400"
                  }`}
                />
              )}
            </button>
          </div>
        </nav>
      </div>
    </div>
  );
}
