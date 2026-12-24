import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import {
  FiBox,
  FiDollarSign,
  FiUsers,
  FiShoppingCart,
  FiTrendingUp,
  FiAward,
  FiAlertTriangle,
  FiImage,
  FiArrowRight,
  FiClock,
  FiFileText,
  FiLayers,
  FiPercent,
} from "react-icons/fi";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { fmt } from "../../../shared/utils/currency";
import { getExpiryHealth, getStockHealth, toCambodiaDateKey } from "../utils/product";
import { useTheme } from "../../../shared/hooks/useTheme";
import Button from "../../../shared/components/ui/Button";

export default function OverviewTab({
  products = [],
  orders = [],
  totalOrdersCount,
  revenue = 0,
  todayRevenue = 0,
  todayOrders = 0,
  usersCount = 0,
  rawChartSeries = [],
  topItems = [],
  isLoading = false,
  isAdmin = false,
  processingId,
  onToggleOrderStatus,
  onInspectOrder,
  onViewReceipt,
  onInspectProduct,
  onGoToProducts,
  onOpenDailyClosing,
  onOpenExpiryAssistant,
  onOpenOwnerDashboard,
}) {
  const { t, i18n } = useTranslation();
  const { isDark } = useTheme();
  const lang = i18n.language || "en";

  const chartData = useMemo(() => {
    return rawChartSeries.map((pt) => {
      const displayDate = pt.dateObj.toLocaleDateString(
        lang.startsWith("km") ? "km-KH" : "en-US",
        { timeZone: "Asia/Phnom_Penh", month: "short", day: "numeric" },
      );
      return { name: displayDate, Revenue: pt.total };
    });
  }, [rawChartSeries, lang]);

  const lowStockProducts = useMemo(() => {
    return products
      .filter((p) => {
        const h = getStockHealth(p);
        return h.status === "low" || h.status === "out";
      })
      .sort((a, b) => Number(a.stock || 0) - Number(b.stock || 0))
      .slice(0, 6);
  }, [products]);

  const expiringProducts = useMemo(() => {
    return products
      .map((p) => ({ product: p, exp: getExpiryHealth(p.expiry_date) }))
      .filter((x) => x.exp.status === "expired" || x.exp.status === "soon")
      .sort((a, b) => (a.exp.daysLeft ?? 999) - (b.exp.daysLeft ?? 999))
      .slice(0, 5);
  }, [products]);

  const inventoryValue = useMemo(() => {
    return products.reduce(
      (sum, p) => sum + Number(p.price || 0) * Math.max(0, Number(p.stock || 0)),
      0,
    );
  }, [products]);

  const recentOrders = useMemo(() => orders.slice(0, 6), [orders]);
  const displayOrdersTotal = totalOrdersCount ?? orders.length;

  const stats = useMemo(() => {
    const base = [
      {
        label: t("admin.stats.total_products", "Total Products"),
        value: products.length,
        sub: `${lowStockProducts.length} ${t("products_table.low_stock", "low")} • ${expiringProducts.length} ${t("admin.overview.expired", "expiry")}`,
        icon: <FiBox size={20} />,
        tone: "bg-blue-50 text-blue-700 border-blue-200/70 dark:bg-blue-500/10 dark:text-blue-300 dark:border-blue-500/20",
      },
      {
        label: t("admin.stats.total_orders", "Total Orders"),
        value: displayOrdersTotal,
        sub: t("admin.overview.orders_today", "{{count}} order(s) today ({{revenue}})", {
          count: todayOrders,
          revenue: fmt(todayRevenue),
        }),
        icon: <FiShoppingCart size={20} />,
        tone: "bg-emerald-50 text-emerald-700 border-emerald-200/70 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/20",
      },
    ];

    if (isAdmin) {
      base.push(
        {
          label: t("admin.stats.total_revenue", "Total Revenue"),
          value: fmt(revenue),
          sub: `${t("admin.overview.today", "Today")} ${fmt(todayRevenue)} • ${t("admin.overview.stock_value", "Stock")} ${fmt(inventoryValue)}`,
          icon: <FiDollarSign size={20} />,
          tone: "bg-amber-50 text-amber-800 border-amber-200/70 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/20",
        },
        {
          label: t("admin.stats.total_users", "Total Users"),
          value: usersCount,
          sub: t("admin.overview.registered_accounts", "Registered accounts"),
          icon: <FiUsers size={20} />,
          tone: "bg-violet-50 text-violet-700 border-violet-200/70 dark:bg-violet-500/10 dark:text-violet-300 dark:border-violet-500/20",
        },
      );
    }
    return base;
  }, [
    products.length,
    lowStockProducts.length,
    expiringProducts.length,
    displayOrdersTotal,
    todayOrders,
    isAdmin,
    revenue,
    todayRevenue,
    inventoryValue,
    usersCount,
    t,
  ]);

  return (
    <div className="space-y-6">
      {/* Header action bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
          {isLoading
            ? t("admin.overview.syncing", "Syncing summary analytics from Supabase...")
            : `${t("admin.overview.live_summary", "Phnom Penh Live Summary")} • ${t("admin.overview.orders_today", "{{count}} order(s) today ({{revenue}})", {
                count: todayOrders,
                revenue: fmt(todayRevenue),
              })}`}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && onOpenOwnerDashboard && (
            <Button small variant="secondary" onClick={onOpenOwnerDashboard}>
              <FiLayers size={14} />{" "}
              {lang.startsWith("km") ? "សរុប ២ ហាង (ម៉ាត + ដេប៉ូ)" : "Mart + Depot Brief"}
            </Button>
          )}
          {isAdmin && onOpenExpiryAssistant && (
            <Button small variant="secondary" onClick={onOpenExpiryAssistant}>
              <FiPercent size={14} className="text-amber-600 dark:text-amber-400" />{" "}
              {lang.startsWith("km") ? "បញ្ចុះតម្លៃជិតផុតកំណត់" : "Clearance Assistant"}
            </Button>
          )}
          {onOpenDailyClosing && (
            <Button small variant="primary" onClick={onOpenDailyClosing}>
              <FiFileText size={14} />{" "}
              {t("admin.overview.daily_closing_btn", "Daily Closing Report")}
            </Button>
          )}
        </div>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {stats.map((s) => (
          <div
            key={s.label}
            className={`rounded-2xl border p-5 transition-all ${s.tone}`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider opacity-80">
                {s.label}
              </span>
              <span className="p-2 rounded-xl bg-white/70 dark:bg-slate-900/50">
                {s.icon}
              </span>
            </div>
            <div className="text-2xl sm:text-3xl font-extrabold mt-3 tracking-tight">
              {s.value}
            </div>
            <div className="text-xs font-medium opacity-75 mt-1">{s.sub}</div>
          </div>
        ))}
      </div>

      {/* Charts + Top Items (Admin Only) */}
      {isAdmin && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-sm">
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2 mb-4">
              <FiTrendingUp className="text-blue-600 dark:text-blue-400" />
              {t("admin.charts.last_7_days", "Last 7 Days Revenue")}
            </h3>
            <div className="w-full h-72">
              <ResponsiveContainer>
                <AreaChart data={chartData} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
                  <defs>
                    <linearGradient id="revGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#2563EB" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#2563EB" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    vertical={false}
                    stroke={isDark ? "#1e293b" : "#e2e8f0"}
                  />
                  <XAxis
                    dataKey="name"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 12, fill: isDark ? "#94a3b8" : "#64748b" }}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 12, fill: isDark ? "#94a3b8" : "#64748b" }}
                    tickFormatter={(val) => `$${val}`}
                  />
                  <Tooltip
                    contentStyle={{
                      borderRadius: 12,
                      border: isDark ? "1px solid #334155" : "1px solid #e2e8f0",
                      background: isDark ? "#0f172a" : "#ffffff",
                      color: isDark ? "#f8fafc" : "#0f172a",
                    }}
                    formatter={(value) => [fmt(value), "Revenue"]}
                  />
                  <Area
                    type="monotone"
                    dataKey="Revenue"
                    stroke="#2563EB"
                    strokeWidth={3}
                    fillOpacity={1}
                    fill="url(#revGrad)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="lg:col-span-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-sm flex flex-col">
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2 mb-4">
              <FiAward className="text-amber-500" />
              {t("admin.charts.top_selling", "Top Selling Items")}
            </h3>
            <div className="flex-1 space-y-3">
              {topItems.length === 0 ? (
                <div className="text-center text-sm text-slate-400 py-12">
                  {t("admin.charts.no_sales_data", "No sales data yet.")}
                </div>
              ) : (
                topItems.map((item, idx) => (
                  <div
                    key={item.name}
                    className="flex items-center gap-3 pb-3 border-b last:border-b-0 border-slate-100 dark:border-slate-800"
                  >
                    <div
                      className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-extrabold shrink-0 ${
                        idx === 0
                          ? "bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300"
                          : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                      }`}
                    >
                      {idx + 1}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                        {item.name}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {item.qty} {t("admin.charts.units_sold", "units sold")}
                      </div>
                    </div>
                    <div className="font-bold text-sm text-blue-600 dark:text-blue-400">
                      {fmt(item.revenue)}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Low Stock Watchlist + Recent Orders */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Low Stock Alert Card */}
        <div className="lg:col-span-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <FiAlertTriangle className="text-amber-500" />
              {t("admin.overview.low_stock_title", "Low / Out-of-Stock Alerts")}
            </h3>
            <button
              type="button"
              onClick={onGoToProducts}
              className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1 cursor-pointer"
            >
              {t("admin.overview.manage", "Manage")} <FiArrowRight size={12} />
            </button>
          </div>

          {lowStockProducts.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-400">
              {t("admin.overview.all_healthy", "All visible products have healthy stock!")}
            </div>
          ) : (
            <div className="space-y-2.5">
              {lowStockProducts.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onInspectProduct?.(p)}
                  className="w-full flex items-center justify-between gap-3 p-2.5 rounded-xl bg-slate-50 hover:bg-slate-100 dark:bg-slate-800/50 dark:hover:bg-slate-800 transition text-left cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                      {p.name}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {fmt(p.price)} {p.barcode ? `• #${p.barcode}` : ""}
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold shrink-0 ${
                      Number(p.stock || 0) <= 0
                        ? "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
                        : "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                    }`}
                  >
                    {Number(p.stock || 0)} left
                  </span>
                </button>
              ))}
            </div>
          )}

          {expiringProducts.length > 0 && (
            <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800">
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                  <FiClock size={13} />{" "}
                  {t("admin.overview.expiry_watchlist", "Expiry Watchlist (≤30d / Expired)")}
                </h4>
                {isAdmin && onOpenExpiryAssistant && (
                  <button
                    type="button"
                    onClick={onOpenExpiryAssistant}
                    className="text-[11px] font-bold text-amber-700 dark:text-amber-300 hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <FiPercent size={11} />{" "}
                    {lang.startsWith("km") ? "បញ្ចុះតម្លៃរហ័ស" : "Quick Markdown"}
                  </button>
                )}
              </div>
              <div className="space-y-2">
                {expiringProducts.map(({ product: p, exp }) => (
                  <button
                    key={`exp-${p.id}`}
                    type="button"
                    onClick={() => onInspectProduct?.(p)}
                    className="w-full flex items-center justify-between gap-2 p-2 rounded-xl bg-rose-50/70 hover:bg-rose-100/70 dark:bg-rose-500/10 dark:hover:bg-rose-500/20 transition text-left cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-xs text-slate-900 dark:text-white truncate">
                        {p.name}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {exp.formatted}
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[11px] font-bold shrink-0 ${
                        exp.status === "expired"
                          ? "bg-rose-600 text-white"
                          : "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                      }`}
                    >
                      {exp.status === "expired"
                        ? t("admin.overview.expired", "Expired")
                        : `${exp.daysLeft}d`}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Recent Orders Table */}
        <div className="lg:col-span-7 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {t("admin.overview_table.recent_orders", "Recent Orders")}
            </h3>
          </div>
          <div className="overflow-x-auto custom-scroll">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950/60 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">{t("admin.overview_table.order", "Order")}</th>
                  <th className="py-3 px-3">{t("admin.overview_table.date", "Date")}</th>
                  <th className="py-3 px-3">{t("admin.overview_table.payment", "Payment")}</th>
                  <th className="py-3 px-3">{t("admin.overview_table.total", "Total")}</th>
                  <th className="py-3 px-3">{t("admin.overview_table.status", "Status")}</th>
                  <th className="py-3 px-4 text-right">{t("admin.overview_table.items", "Items")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {recentOrders.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-400">
                      {t("admin.overview_table.no_orders", "No recent orders.")}
                    </td>
                  </tr>
                ) : (
                  recentOrders.map((o) => {
                    const receiptUrl = o.receipt_url || o.payment_proof_url || null;
                    return (
                      <tr key={o.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4 font-bold text-blue-600 dark:text-blue-400 whitespace-nowrap">
                          {o.id}
                        </td>
                        <td className="py-3 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {o.created_at ? toCambodiaDateKey(o.created_at) : "-"}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="font-semibold capitalize text-slate-800 dark:text-slate-200">
                            {o.payment_method || "cash"}
                            {o.bank_name ? ` (${o.bank_name})` : ""}
                          </div>
                          {o.payment_method === "bank" && receiptUrl && (
                            <button
                              type="button"
                              onClick={() => onViewReceipt?.(receiptUrl)}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                            >
                              <FiImage size={11} />{" "}
                              {t("admin.overview_table.view_receipt", "Receipt")}
                            </button>
                          )}
                        </td>
                        <td className="py-3 px-3 font-bold text-slate-900 dark:text-white whitespace-nowrap">
                          {fmt(o.total_usd)}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <button
                            type="button"
                            disabled={processingId === o.id || o.status === "voided"}
                            onClick={() =>
                              onToggleOrderStatus?.(o.id, o.status, o.user_id, o.total_usd, o)
                            }
                            className={`px-2.5 py-1 rounded-lg text-xs font-bold capitalize transition ${
                              o.status === "voided"
                                ? "bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400 cursor-not-allowed"
                                : o.status === "completed"
                                  ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300 cursor-pointer"
                                  : "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300 cursor-pointer"
                            }`}
                          >
                            {processingId === o.id
                              ? "..."
                              : t(`order_modal.status_val.${o.status}`, o.status)}
                          </button>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onInspectOrder?.(o.id)}
                            className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                          >
                            {t("admin.overview_table.items", "Items")}
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
