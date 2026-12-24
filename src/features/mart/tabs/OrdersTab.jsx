import { useState, useMemo } from "react";
import { useTranslation } from "react-i18next";
import {
  FiDollarSign,
  FiImage,
  FiSearch,
  FiX,
  FiChevronLeft,
  FiChevronRight,
  FiRefreshCw,
  FiTrash2,
  FiRotateCcw,
  FiDownload,
  FiCheckSquare,
  FiSquare,
  FiAlertTriangle,
} from "react-icons/fi";
import { fmt, fmtKHR } from "../../../shared/utils/currency";
import { toCambodiaDateKey } from "../utils/product";
import Modal from "../../../shared/components/ui/Modal";
import Button from "../../../shared/components/ui/Button";

export default function OrdersTab({
  orders = [],
  totalCount = 0,
  page = 1,
  pageSize = 25,
  loading = false,
  searchQuery = "",
  statusFilter = "all",
  paymentFilter = "all",
  dateFilter = "all",
  onSearchChange,
  onStatusFilterChange,
  onPaymentFilterChange,
  onDateFilterChange,
  onPageChange,
  onRefresh,
  onExportCsv,
  isAdmin = false,
  processingId,
  onToggleOrderStatus,
  onInspectOrder,
  onViewReceipt,
  onDeleteOrder,
  onBulkDeleteOrders,
  onClearOrders,
  onVoidOrder,
}) {
  const { t, i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");

  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [clearConfirmInput, setClearConfirmInput] = useState("");
  const [clearingBusy, setClearingBusy] = useState(false);

  const visibleIdSet = useMemo(() => new Set(orders.map((o) => o.id)), [orders]);
  const validSelectedIds = useMemo(
    () => Array.from(selectedIds).filter((id) => visibleIdSet.has(id)),
    [selectedIds, visibleIdSet],
  );
  const allPageSelected =
    orders.length > 0 && validSelectedIds.length === orders.length;

  const toggleSelectAll = () => {
    if (allPageSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(orders.map((o) => o.id)));
    }
  };

  const toggleSelectRow = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const totalPages = Math.max(1, Math.ceil((totalCount || 0) / pageSize));
  const startRow = totalCount === 0 ? 0 : (page - 1) * pageSize + 1;
  const endRow = Math.min(totalCount, page * pageSize);

  const pageCollectedRevenue = useMemo(() => {
    return orders.reduce((sum, o) => {
      return o.status === "completed" ? sum + Number(o.total_usd || 0) : sum;
    }, 0);
  }, [orders]);

  const handleRunClear = async (options) => {
    if (!onClearOrders || clearingBusy) return;
    setClearingBusy(true);
    try {
      const ok = await onClearOrders(options);
      if (ok) {
        setClearModalOpen(false);
        setClearConfirmInput("");
        setSelectedIds(new Set());
      }
    } finally {
      setClearingBusy(false);
    }
  };

  const colSpan = isAdmin ? 9 : 8;

  return (
    <>
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-center gap-3 flex-wrap">
              <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                {t("admin.orders_tab.all_orders", "All Orders")} ({totalCount})
              </h2>
              {isAdmin && (
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 text-xs font-bold">
                  <FiDollarSign size={13} />
                  {t("admin.orders_tab.collected", "Page Collected")}:{" "}
                  {fmt(pageCollectedRevenue)}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {onExportCsv && (
                <Button small variant="secondary" onClick={onExportCsv}>
                  <FiDownload size={13} />{" "}
                  {t("admin.orders_tab.export_csv", "Export CSV")}
                </Button>
              )}
              {isAdmin && onClearOrders && totalCount > 0 && (
                <Button
                  small
                  variant="danger"
                  onClick={() => {
                    setClearConfirmInput("");
                    setClearModalOpen(true);
                  }}
                >
                  <FiTrash2 size={13} />{" "}
                  {t("admin.orders_tab.clear_history", "Clear History")}
                </Button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm flex-1 min-w-[200px]">
              <FiSearch size={15} className="text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => onSearchChange?.(e.target.value)}
                placeholder={t(
                  "admin.orders_tab.search_placeholder",
                  "Search order ID or phone...",
                )}
                className="bg-transparent outline-none text-slate-900 dark:text-white placeholder:text-slate-400 w-full"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => onSearchChange?.("")}
                  className="text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <FiX size={14} />
                </button>
              )}
            </div>

            <select
              value={dateFilter}
              onChange={(e) => onDateFilterChange?.(e.target.value)}
              className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 outline-none"
            >
              <option value="all">{t("admin.orders_tab.date_all", "All Time")}</option>
              <option value="today">{t("admin.orders_tab.date_today", "Today")}</option>
              <option value="7d">{t("admin.orders_tab.date_7d", "Last 7 Days")}</option>
              <option value="30d">{t("admin.orders_tab.date_30d", "Last 30 Days")}</option>
            </select>

            <select
              value={statusFilter}
              onChange={(e) => onStatusFilterChange?.(e.target.value)}
              className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 outline-none"
            >
              <option value="all">{t("admin.orders_tab.all_status", "All Status")}</option>
              <option value="completed">{t("admin.orders_tab.completed", "Completed")}</option>
              <option value="pending">{t("admin.orders_tab.pending", "Pending")}</option>
              <option value="voided">{t("admin.orders_tab.voided", "Voided")}</option>
            </select>

            <select
              value={paymentFilter}
              onChange={(e) => onPaymentFilterChange?.(e.target.value)}
              className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 outline-none"
            >
              <option value="all">
                {t("admin.orders_tab.all_payment_methods", "All Payments")}
              </option>
              <option value="cash">{t("admin.orders_tab.cash_only", "Cash Only")}</option>
              <option value="bank">{t("admin.orders_tab.bank_only", "ABA KHQR / Bank")}</option>
              <option value="credit">{t("admin.orders_tab.credit_only", "Credit (Pending)")}</option>
            </select>

            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                disabled={loading}
                title="Refresh orders page"
                className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <FiRefreshCw size={15} className={loading ? "animate-spin" : ""} />
              </button>
            )}
          </div>

          {isAdmin && validSelectedIds.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30">
              <div className="flex items-center gap-2 text-xs font-bold text-rose-700 dark:text-rose-300">
                <span>
                  {validSelectedIds.length}{" "}
                  {t("products_table.selected_count", "selected")}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set())}
                  className="underline font-semibold cursor-pointer"
                >
                  {t("products_table.clear_selection", "Clear")}
                </button>
              </div>
              <Button
                small
                variant="danger"
                onClick={() => {
                  onBulkDeleteOrders?.(validSelectedIds, () => setSelectedIds(new Set()));
                }}
              >
                <FiTrash2 size={13} />{" "}
                {t("admin.orders_tab.delete_selected", "Delete Selected")} (
                {validSelectedIds.length})
              </Button>
            </div>
          )}
        </div>

        {/* Mobile-First Order Cards (Zero Horizontal Scroll on Smartphones) */}
        <div className="lg:hidden divide-y divide-slate-100 dark:divide-slate-800">
          {loading && orders.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-400">
              {t("admin.orders_tab.loading_page", "Loading paginated orders from Supabase...")}
            </div>
          ) : orders.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-400">
              {t("admin.orders_tab.no_match", "No orders match your filters.")}
            </div>
          ) : (
            orders.map((o) => {
              const receiptUrl = o.receipt_url || o.payment_proof_url || null;
              const isChecked = validSelectedIds.includes(o.id);
              const isVoided = o.status === "voided";
              const payMethodLabel =
                o.payment_method === "bank"
                  ? isKm
                    ? "ABA KHQR / ធនាគារ"
                    : "ABA KHQR / Bank"
                  : o.payment_method === "credit"
                    ? isKm
                      ? "ជំពាក់ (Credit)"
                      : "Credit"
                    : isKm
                      ? "សាច់ប្រាក់"
                      : "Cash";

              return (
                <div
                  key={o.id}
                  className={`p-4 space-y-2.5 transition-colors ${
                    isChecked ? "bg-rose-50/60 dark:bg-rose-500/10" : ""
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => toggleSelectRow(o.id)}
                          className="mt-0.5 text-slate-400 hover:text-blue-600 cursor-pointer shrink-0"
                          aria-label={`Select order ${o.id}`}
                        >
                          {isChecked ? (
                            <FiCheckSquare size={17} className="text-blue-600" />
                          ) : (
                            <FiSquare size={17} />
                          )}
                        </button>
                      )}
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => onInspectOrder?.(o.id)}
                          className={`text-sm font-extrabold text-blue-600 dark:text-blue-400 hover:underline text-left break-all cursor-pointer ${
                            isVoided ? "line-through opacity-60" : ""
                          }`}
                        >
                          {o.id}
                        </button>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {o.created_at ? toCambodiaDateKey(o.created_at) : "-"} • {o.total_items}{" "}
                          {t("admin.overview_table.items", "items")}
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div
                        className={`text-base font-extrabold text-slate-900 dark:text-white tabular-nums ${
                          isVoided ? "line-through opacity-60" : ""
                        }`}
                      >
                        {fmt(o.total_usd)}
                      </div>
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                        {fmtKHR(o.total_usd)}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold">
                        {payMethodLabel}
                        {o.bank_name ? ` (${o.bank_name})` : ""}
                      </span>
                      {o.payment_method === "bank" && receiptUrl && (
                        <button
                          type="button"
                          onClick={() => onViewReceipt?.(receiptUrl)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-blue-50 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400 font-semibold cursor-pointer"
                        >
                          <FiImage size={11} />{" "}
                          {t("admin.overview_table.view_receipt", "Receipt")}
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={processingId === o.id || isVoided}
                      onClick={() =>
                        onToggleOrderStatus?.(o.id, o.status, o.user_id, o.total_usd, o)
                      }
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold capitalize ${
                        isVoided
                          ? "bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400 cursor-not-allowed"
                          : o.status === "completed"
                            ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300 cursor-pointer"
                            : "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300 cursor-pointer"
                      }`}
                    >
                      {processingId === o.id
                        ? "..."
                        : isVoided
                          ? t("admin.orders_tab.voided", "Voided")
                          : t(`order_modal.status_val.${o.status}`, o.status)}
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/80">
                    <button
                      type="button"
                      onClick={() => onInspectOrder?.(o.id)}
                      className="flex-1 py-2 px-3 rounded-xl bg-blue-50 hover:bg-blue-100 dark:bg-blue-500/15 dark:hover:bg-blue-500/25 text-blue-700 dark:text-blue-300 text-xs font-bold cursor-pointer text-center"
                    >
                      {t("admin.orders_tab.view_items", "View Items")}
                    </button>

                    {isAdmin &&
                      (o.status === "completed" || o.status === "pending") &&
                      onVoidOrder && (
                        <button
                          type="button"
                          disabled={processingId === o.id}
                          onClick={() => onVoidOrder(o)}
                          title={t("admin.orders_tab.void_restock", "Void & Restock Items")}
                          className="p-2 rounded-xl bg-amber-50 hover:bg-amber-100 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 cursor-pointer disabled:opacity-40"
                        >
                          <FiRotateCcw size={15} />
                        </button>
                      )}

                    {isAdmin && onDeleteOrder && (
                      <button
                        type="button"
                        disabled={processingId === o.id}
                        onClick={() => onDeleteOrder(o)}
                        title={t("admin.confirm_delete.confirm", "Delete")}
                        className="p-2 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400 cursor-pointer disabled:opacity-40"
                      >
                        <FiTrash2 size={15} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Desktop Full Table */}
        <div className="hidden lg:block overflow-x-auto custom-scroll">
          <table className="w-full text-left border-collapse text-sm min-w-[820px]">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {isAdmin && (
                  <th className="py-3 pl-4 pr-2 w-10">
                    <button
                      type="button"
                      onClick={toggleSelectAll}
                      className="text-slate-400 hover:text-blue-600 cursor-pointer"
                      aria-label="Select all on page"
                    >
                      {allPageSelected ? (
                        <FiCheckSquare size={16} className="text-blue-600" />
                      ) : (
                        <FiSquare size={16} />
                      )}
                    </button>
                  </th>
                )}
                <th className="py-3 px-4">{t("admin.orders_tab.order_id", "Order ID")}</th>
                <th className="py-3 px-3">{t("admin.overview_table.date", "Date")}</th>
                <th className="py-3 px-3">{t("admin.overview_table.payment", "Payment")}</th>
                <th className="py-3 px-3">{t("admin.orders_tab.items_count", "Items")}</th>
                <th className="py-3 px-3">{t("admin.orders_tab.usd", "USD")}</th>
                <th className="py-3 px-3">{t("admin.orders_tab.khr", "KHR")}</th>
                <th className="py-3 px-3">{t("admin.overview_table.status", "Status")}</th>
                <th className="py-3 px-4 text-right">{t("admin.orders_tab.details", "Details")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading && orders.length === 0 ? (
                <tr>
                  <td colSpan={colSpan} className="py-12 text-center text-slate-400">
                    {t(
                      "admin.orders_tab.loading_page",
                      "Loading paginated orders from Supabase...",
                    )}
                  </td>
                </tr>
              ) : orders.length === 0 ? (
                <tr>
                  <td colSpan={colSpan} className="py-12 text-center text-slate-400">
                    {t("admin.orders_tab.no_match", "No orders match your filters.")}
                  </td>
                </tr>
              ) : (
                orders.map((o) => {
                  const receiptUrl = o.receipt_url || o.payment_proof_url || null;
                  const isChecked = validSelectedIds.includes(o.id);
                  const isVoided = o.status === "voided";
                  return (
                    <tr
                      key={o.id}
                      className={`transition-colors ${
                        isChecked
                          ? "bg-rose-50/50 dark:bg-rose-500/10"
                          : "hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                      }`}
                    >
                      {isAdmin && (
                        <td className="py-3 pl-4 pr-2">
                          <button
                            type="button"
                            onClick={() => toggleSelectRow(o.id)}
                            className="text-slate-400 hover:text-blue-600 cursor-pointer"
                          >
                            {isChecked ? (
                              <FiCheckSquare size={16} className="text-blue-600" />
                            ) : (
                              <FiSquare size={16} />
                            )}
                          </button>
                        </td>
                      )}
                      <td className="py-3 px-4 font-bold text-blue-600 dark:text-blue-400">
                        <span className={isVoided ? "line-through opacity-60" : ""}>
                          {o.id}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-slate-600 dark:text-slate-300">
                        {o.created_at ? toCambodiaDateKey(o.created_at) : "-"}
                      </td>
                      <td className="py-3 px-3">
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
                      <td className="py-3 px-3 text-slate-600 dark:text-slate-300">
                        {o.total_items} {t("admin.overview_table.items", "items")}
                      </td>
                      <td className="py-3 px-3 font-extrabold text-slate-900 dark:text-white">
                        <span className={isVoided ? "line-through opacity-60" : ""}>
                          {fmt(o.total_usd)}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-slate-500 dark:text-slate-400">
                        {fmtKHR(o.total_usd)}
                      </td>
                      <td className="py-3 px-3">
                        <button
                          type="button"
                          disabled={processingId === o.id || isVoided}
                          onClick={() =>
                            onToggleOrderStatus?.(o.id, o.status, o.user_id, o.total_usd, o)
                          }
                          className={`px-3 py-1 rounded-lg text-xs font-bold capitalize ${
                            isVoided
                              ? "bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400 cursor-not-allowed"
                              : o.status === "completed"
                                ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300 cursor-pointer"
                                : "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300 cursor-pointer"
                          }`}
                        >
                          {processingId === o.id
                            ? "..."
                            : isVoided
                              ? t("admin.orders_tab.voided", "Voided")
                              : t(`order_modal.status_val.${o.status}`, o.status)}
                        </button>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onInspectOrder?.(o.id)}
                            className="px-2.5 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 dark:bg-blue-500/15 dark:hover:bg-blue-500/25 text-blue-700 dark:text-blue-300 text-xs font-bold cursor-pointer"
                          >
                            {t("admin.orders_tab.view_items", "View Items")}
                          </button>

                          {isAdmin && (o.status === "completed" || o.status === "pending") && onVoidOrder && (
                            <button
                              type="button"
                              disabled={processingId === o.id}
                              onClick={() => onVoidOrder(o)}
                              title={t("admin.orders_tab.void_restock", "Void & Restock Items")}
                              className="p-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 dark:bg-amber-500/15 dark:hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 cursor-pointer disabled:opacity-40"
                            >
                              <FiRotateCcw size={14} />
                            </button>
                          )}

                          {isAdmin && onDeleteOrder && (
                            <button
                              type="button"
                              disabled={processingId === o.id}
                              onClick={() => onDeleteOrder(o)}
                              title={t("admin.confirm_delete.confirm", "Delete")}
                              className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-500/15 dark:hover:bg-rose-500/25 text-rose-600 dark:text-rose-400 cursor-pointer disabled:opacity-40"
                            >
                              <FiTrash2 size={14} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Server-side Pagination Footer */}
        <div className="px-4 sm:px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 flex flex-wrap items-center justify-between gap-3 text-xs font-semibold text-slate-600 dark:text-slate-400">
          <div>
            {t("admin.orders_tab.showing", "Showing")}{" "}
            <span className="text-slate-900 dark:text-white">{startRow}</span>–
            <span className="text-slate-900 dark:text-white">{endRow}</span>{" "}
            {t("products_table.of", "of")}{" "}
            <span className="text-slate-900 dark:text-white">{totalCount}</span>{" "}
            {t("admin.orders_tab.orders_unit", "orders")}
            {loading ? ` • ${t("admin.orders_tab.updating", "Updating...")}` : ""}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => onPageChange?.(page - 1)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 disabled:opacity-40 cursor-pointer"
            >
              <FiChevronLeft size={14} /> {t("admin.orders_tab.prev", "Prev")}
            </button>
            <span className="px-2 font-bold text-slate-800 dark:text-slate-200">
              {t("products_table.page_label", "Page")} {page} / {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages || loading}
              onClick={() => onPageChange?.(page + 1)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 disabled:opacity-40 cursor-pointer"
            >
              {t("admin.orders_tab.next", "Next")} <FiChevronRight size={14} />
            </button>
          </div>
        </div>
      </div>

      {/* Safe Admin-Only Clear Order History Modal */}
      <Modal
        open={clearModalOpen}
        onClose={() => !clearingBusy && setClearModalOpen(false)}
        title={t("admin.orders_tab.clear_modal_title", isKm ? "សម្អាតប្រវត្តិការបញ្ជាទិញ" : "Clear Order History")}
        subtitle={
          isKm
            ? `បច្ចុប្បន្នមានការបញ្ជាទិញសរុប ${totalCount} នៅក្នុង Supabase`
            : `${totalCount} total orders currently stored in Supabase`
        }
        size="md"
      >
        <div className="space-y-4 text-xs sm:text-sm">
          <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/25 flex items-start gap-2.5 text-amber-800 dark:text-amber-200 text-xs">
            <FiAlertTriangle size={18} className="shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-bold">
                {isKm
                  ? "សូមទាញយក Export CSV មុនពេលលុបទិន្នន័យ!"
                  : "Export a CSV backup before clearing orders."}
              </p>
              <p className="opacity-90">
                {isKm
                  ? "ការលុបការបញ្ជាទិញនឹងប៉ះពាល់ដល់ចំណូល និងរបាយការណ៍ប្រចាំថ្ងៃ។ ជ្រើសរើសសម្អាតទិន្នន័យចាស់ៗ ដើម្បីរក្សា Supabase Free Tier ឱ្យលឿន។"
                  : "Deleting orders removes linked order items and updates financial analytics. Pruning old orders (>30 or >90 days) keeps Supabase Free Tier fast cleanly."}
              </p>
            </div>
          </div>

          {onExportCsv && (
            <Button
              small
              variant="secondary"
              full
              onClick={onExportCsv}
              disabled={clearingBusy}
            >
              <FiDownload size={14} />{" "}
              {isKm ? "ទាញយក Export Orders CSV ជាមុន" : "Download Orders Backup CSV First"}
            </Button>
          )}

          {/* Retention Quick Prune Options */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <Button
              variant="secondary"
              small
              loading={clearingBusy}
              onClick={() => handleRunClear({ olderThanDays: 30 })}
            >
              {isKm ? "លុបទិន្នន័យចាស់ជាង ៣០ ថ្ងៃ" : "Prune Older Than 30 Days"}
            </Button>
            <Button
              variant="secondary"
              small
              loading={clearingBusy}
              onClick={() => handleRunClear({ olderThanDays: 90 })}
            >
              {isKm ? "លុបទិន្នន័យចាស់ជាង ៩០ ថ្ងៃ" : "Prune Older Than 90 Days"}
            </Button>
          </div>

          {/* Nuclear Wipe — Requires Explicit Typed Confirmation */}
          <div className="p-4 rounded-2xl bg-rose-50/70 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/25 space-y-3">
            <div className="text-xs font-extrabold text-rose-700 dark:text-rose-300">
              {isKm
                ? 'លុបការបញ្ជាទិញទាំងអស់ (វាយពាក្យ "DELETE ALL" ដើម្បីបញ្ជាក់)'
                : 'Clear ALL Orders & Reset Sales History (Type "DELETE ALL")'}
            </div>
            <input
              type="text"
              value={clearConfirmInput}
              onChange={(e) => setClearConfirmInput(e.target.value)}
              placeholder="DELETE ALL"
              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-950 border border-rose-300 dark:border-rose-500/40 text-xs font-mono font-bold text-slate-900 dark:text-white outline-none focus:border-rose-500"
            />
            <Button
              variant="danger"
              full
              loading={clearingBusy}
              disabled={clearConfirmInput.trim().toUpperCase() !== "DELETE ALL"}
              onClick={() => handleRunClear({ deleteAll: true })}
            >
              <FiTrash2 size={14} />{" "}
              {isKm ? "លុបប្រវត្តិការបញ្ជាទិញទាំងអស់" : "Permanently Clear All Orders"}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
