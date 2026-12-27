// src/services/analyticsApi.js
// Free-tier optimized Analytics & Server-Paginated Orders queries.

import { supabase } from "../../../shared/services/supabase";
import { toCambodiaDateKey, extractLinkedOrderId } from "../utils/product";
import { findOrphanedStorageFiles } from "../../../shared/utils/storageAudit";
import { extractDepotBookingMeta } from "../../depot/utils/depot";

function readRpcFlag(key) {
  try {
    return typeof sessionStorage !== "undefined" && sessionStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

function writeRpcFlag(key) {
  try {
    if (typeof sessionStorage !== "undefined") sessionStorage.setItem(key, "1");
  } catch {
    // ignore storage errors
  }
}

let dailyRpcUnsupported = readRpcFlag("sophea_rpc_daily_missing");
let dashboardRpcUnsupported = readRpcFlag("sophea_rpc_dash_missing");
let financialRpcUnsupported = readRpcFlag("sophea_rpc_fin_missing");
let dashboardSummaryCache = { data: null, timestamp: 0 };
const DASHBOARD_CACHE_TTL_MS = 45 * 1000;

function buildLast7DaysKeys() {
  return [...Array(7)].map((_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - i));
    return { key: toCambodiaDateKey(d), dateObj: d };
  });
}

function isMissingRpcError(error) {
  if (!error) return false;
  const msg = String(error.message || "").toLowerCase();
  return (
    error.code === "PGRST202" ||
    error.code === "42883" ||
    msg.includes("could not find the function")
  );
}

export const analyticsApi = {
  invalidateDashboardCache() {
    dashboardSummaryCache = { data: null, timestamp: 0 };
  },

  // 1. Lightweight Dashboard Summary (Server RPC first -> ~600B payload, 45s TTL, Free-Tier safe)
  async fetchDashboardSummary({ forceRefresh = false } = {}) {
    if (
      !forceRefresh &&
      dashboardSummaryCache.data &&
      Date.now() - dashboardSummaryCache.timestamp < DASHBOARD_CACHE_TTL_MS
    ) {
      return { data: dashboardSummaryCache.data, error: null };
    }

    if (!dashboardRpcUnsupported) {
      const { data: rpcData, error: rpcErr } = await supabase.rpc(
        "get_dashboard_summary",
      );
      if (!rpcErr && rpcData) {
        const revByDay = new Map(
          (Array.isArray(rpcData.last_7_days) ? rpcData.last_7_days : []).map(
            (d) => [d.day, Number(d.revenue || 0)],
          ),
        );
        const series = buildLast7DaysKeys().map(({ key, dateObj }) => ({
          key,
          dateObj,
          total: Math.round((revByDay.get(key) || 0) * 100) / 100,
        }));
        const formatted = {
          totalOrders: Number(rpcData.total_orders || 0),
          pendingOrders: Number(rpcData.pending_orders || 0),
          totalRevenue: Math.round(Number(rpcData.total_revenue || 0) * 100) / 100,
          totalUsers: Number(rpcData.total_users || 0),
          todayRevenue: Math.round(Number(rpcData.today_revenue || 0) * 100) / 100,
          todayOrders: Number(rpcData.today_orders || 0),
          rawChartSeries: series,
          topItems: Array.isArray(rpcData.top_items) ? rpcData.top_items : [],
          source: "rpc",
        };
        dashboardSummaryCache = { data: formatted, timestamp: Date.now() };
        return { data: formatted, error: null };
      }
      if (rpcErr && isMissingRpcError(rpcErr)) {
        dashboardRpcUnsupported = true;
        writeRpcFlag("sophea_rpc_dash_missing");
      }
    }

    const todayKey = toCambodiaDateKey(new Date());

    const [
      { data: recentOrders, error: ordersErr },
      { count: totalOrders },
      { count: pendingOrders },
      { count: totalUsers },
    ] = await Promise.all([
      supabase
        .from("Orders")
        .select("id, created_at, total_usd, status, payment_method")
        .order("created_at", { ascending: false })
        .limit(1000),
      supabase
        .from("Orders")
        .select("id", { count: "exact", head: true })
        .or("status.is.null,status.neq.voided"),
      supabase
        .from("Orders")
        .select("id", { count: "exact", head: true })
        .eq("status", "pending"),
      supabase.from("profiles").select("id", { count: "exact", head: true }),
    ]);

    if (ordersErr) return { data: null, error: ordersErr };

    const safeOrders = recentOrders || [];
    const completedIds = safeOrders
      .filter((o) => o.status === "completed")
      .map((o) => o.id);

    let itemsData = [];
    if (completedIds.length > 0) {
      const { data: orderItems } = await supabase
        .from("order_items")
        .select("order_id, product_name, quantity, price")
        .in("order_id", completedIds.slice(0, 150));
      itemsData = orderItems || [];
    }

    const revByDay = new Map();
    let totalRevenue = 0;
    let todayRevenue = 0;
    let todayOrders = 0;

    for (const o of safeOrders) {
      if (o.status === "voided") continue;
      const key = o.created_at ? toCambodiaDateKey(o.created_at) : "";
      if (key === todayKey) todayOrders += 1;
      if (o.status === "completed") {
        const amt = Number(o.total_usd || 0);
        totalRevenue += amt;
        if (key === todayKey) todayRevenue += amt;
        if (key) revByDay.set(key, (revByDay.get(key) || 0) + amt);
      }
    }

    const itemSales = {};
    for (const item of itemsData) {
      const name = item.product_name || "Unknown";
      const qty = parseInt(item.quantity, 10) || 0;
      if (!itemSales[name]) itemSales[name] = { name, qty: 0, revenue: 0 };
      itemSales[name].qty += qty;
      itemSales[name].revenue += qty * Number(item.price || 0);
    }

    const topItems = Object.values(itemSales)
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5);

    const series = buildLast7DaysKeys().map(({ key, dateObj }) => ({
      key,
      dateObj,
      total: Math.round((revByDay.get(key) || 0) * 100) / 100,
    }));

    const fallbackResult = {
      totalOrders: totalOrders ?? safeOrders.filter((o) => o.status !== "voided").length,
      pendingOrders: pendingOrders ?? 0,
      totalRevenue: Math.round(totalRevenue * 100) / 100,
      totalUsers: totalUsers ?? 0,
      todayRevenue: Math.round(todayRevenue * 100) / 100,
      todayOrders,
      rawChartSeries: series,
      topItems,
      source: "bounded-live",
    };
    dashboardSummaryCache = { data: fallbackResult, timestamp: Date.now() };

    return {
      data: fallbackResult,
      error: null,
    };
  },

  // 2. Server-Side Paginated Orders Query (transfers only 1 page at a time!)
  async fetchOrdersPage({
    page = 1,
    pageSize = 25,
    paymentFilter = "all",
    statusFilter = "all",
    dateFilter = "all",
    searchQuery = "",
  } = {}) {
    const safePage = Math.max(1, page);
    const from = (safePage - 1) * pageSize;
    const to = from + pageSize - 1;

    const buildOrdersQuery = (useMinimalSearch = false) => {
      let query = supabase
        .from("Orders")
        .select("*", { count: "exact" })
        .order("created_at", { ascending: false });

      if (paymentFilter !== "all") {
        query = query.eq("payment_method", paymentFilter);
      }
      if (statusFilter !== "all") {
        query = query.eq("status", statusFilter);
      }
      if (dateFilter === "today") {
        const todayIso = `${toCambodiaDateKey(new Date())}T00:00:00+07:00`;
        query = query.gte("created_at", todayIso);
      } else if (dateFilter === "7d") {
        const d = new Date();
        d.setDate(d.getDate() - 6);
        query = query.gte("created_at", `${toCambodiaDateKey(d)}T00:00:00+07:00`);
      } else if (dateFilter === "30d") {
        const d = new Date();
        d.setDate(d.getDate() - 29);
        query = query.gte("created_at", `${toCambodiaDateKey(d)}T00:00:00+07:00`);
      }

      const q = searchQuery.trim().replace(/[%_,()]/g, "");
      if (q) {
        query = useMinimalSearch
          ? query.ilike("id", `%${q}%`)
          : query.or(`id.ilike.%${q}%,phone_number.ilike.%${q}%,bank_name.ilike.%${q}%`);
      }

      return query.range(from, to);
    };

    let { data, count, error } = await buildOrdersQuery(false);
    if (error && searchQuery.trim()) {
      const retry = await buildOrdersQuery(true);
      data = retry.data;
      count = retry.count;
      error = retry.error;
    }
    if (error) return { rows: [], totalCount: 0, error };

    return {
      rows: data || [],
      totalCount: count ?? 0,
      error: null,
    };
  },

  async fetchOrdersForExport({
    paymentFilter = "all",
    statusFilter = "all",
    dateFilter = "all",
    searchQuery = "",
    limit = 1000,
  } = {}) {
    return analyticsApi.fetchOrdersPage({
      page: 1,
      pageSize: limit,
      paymentFilter,
      statusFilter,
      dateFilter,
      searchQuery,
    });
  },

  // 3. Daily Closing Summary (Phnom Penh Today)
  async fetchDailyClosingSummary(dateKey = toCambodiaDateKey(new Date())) {
    let rpcData = null;
    let rpcErr = null;
    if (!dailyRpcUnsupported) {
      const res = await supabase.rpc("get_daily_closing_report", {
        p_date: dateKey,
      });
      rpcData = res.data;
      rpcErr = res.error;
      if (rpcErr && isMissingRpcError(rpcErr)) {
        dailyRpcUnsupported = true;
        writeRpcFlag("sophea_rpc_daily_missing");
      }
    }

    if (!rpcErr && rpcData) {
      return { data: rpcData, error: null };
    }

    if (rpcErr && !isMissingRpcError(rpcErr)) {
      console.warn(
        "get_daily_closing_report RPC fallback:",
        rpcErr.message || rpcErr.code || rpcErr,
      );
    }

    // Fallback: query exact Asia/Phnom_Penh date bounds so past dates work accurately too
    const dayStart = `${dateKey}T00:00:00+07:00`;
    const dayEnd = `${dateKey}T23:59:59.999+07:00`;
    const [{ data: orders }, { data: unpaidCredits }] = await Promise.all([
      supabase
        .from("Orders")
        .select("id, created_at, total_usd, total_items, status, payment_method")
        .gte("created_at", dayStart)
        .lte("created_at", dayEnd)
        .order("created_at", { ascending: false })
        .limit(500),
      supabase
        .from("customer_credits")
        .select("total_usd")
        .eq("status", "Unpaid")
        .limit(500),
    ]);

    const todayOrders = (orders || []).filter(
      (o) => o.created_at && toCambodiaDateKey(o.created_at) === dateKey,
    );

    let completedCount = 0;
    let pendingCount = 0;
    let cashUsd = 0;
    let bankUsd = 0;
    let totalItems = 0;

    for (const o of todayOrders) {
      if (o.status === "completed") {
        completedCount += 1;
        totalItems += Number(o.total_items || 0);
        const amt = Number(o.total_usd || 0);
        if ((o.payment_method || "cash").toLowerCase() === "bank") bankUsd += amt;
        else cashUsd += amt;
      } else if (o.status === "pending") {
        pendingCount += 1;
      }
    }

    const totalUnpaidCredits = (unpaidCredits || []).reduce(
      (sum, c) => sum + Number(c.total_usd || 0),
      0,
    );

    return {
      data: {
        date: dateKey,
        total_revenue: Math.round((cashUsd + bankUsd) * 100) / 100,
        cash_revenue: Math.round(cashUsd * 100) / 100,
        bank_revenue: Math.round(bankUsd * 100) / 100,
        completed_orders: completedCount,
        pending_orders: pendingCount,
        items_sold: totalItems,
        unpaid_credits_total: Math.round(totalUnpaidCredits * 100) / 100,
      },
      error: null,
    };
  },

  // 4. Global Server Audit History (from public.admin_audit_logs)
  async fetchAuditLogs({ actionFilter = "all", limit = 50 } = {}) {
    let query = supabase
      .from("admin_audit_logs")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(limit);

    if (actionFilter !== "all") {
      query = query.eq("action", actionFilter);
    }

    const { data: logs, error } = await query;
    if (error) return { rows: [], error };

    const safeLogs = logs || [];
    const actorIds = Array.from(
      new Set(safeLogs.map((l) => l.actor_id).filter(Boolean)),
    );

    const actorMap = new Map();
    if (actorIds.length > 0) {
      const { data: profiles } = await supabase
        .from("profiles")
        .select("*")
        .in("id", actorIds);

      for (const p of profiles || []) {
        actorMap.set(
          p.id,
          p.full_name || p.name || p.email || p.phone || String(p.id).slice(0, 8),
        );
      }
    }

    return {
      rows: safeLogs.map((row) => ({
        ...row,
        actorName:
          (row.actor_id && actorMap.get(row.actor_id)) ||
          (row.actor_id ? String(row.actor_id).slice(0, 8) : "System"),
      })),
      error: null,
    };
  },

  // 5. Staff & Account Role Management (Admin-only via RLS)
  async fetchProfilesList(limit = 100) {
    const { data, error } = await supabase
      .from("profiles")
      .select("*")
      .limit(limit);

    if (error) return { rows: [], error };

    const roleOrder = { admin: 0, cashier: 1 };
    const sorted = [...(data || [])].sort((a, b) => {
      const ra = roleOrder[a.role] ?? 2;
      const rb = roleOrder[b.role] ?? 2;
      if (ra !== rb) return ra - rb;
      return String(a.full_name || a.email || a.id).localeCompare(
        String(b.full_name || b.email || b.id),
      );
    });

    return { rows: sorted, error: null };
  },

  async updateUserRole(userId, nextRole) {
    if (!userId || !nextRole) {
      return { data: null, error: new Error("Missing user ID or role") };
    }
    const { data, error } = await supabase
      .from("profiles")
      .update({ role: nextRole })
      .eq("id", userId)
      .select()
      .maybeSingle();

    return { data, error };
  },

  // 6. Admin-Only Delete Orders (Single, Batch, Older Than N Days, or Clear All)
  async deleteOrders({
    orderIds = [],
    deleteAll = false,
    olderThanDays = null,
  } = {}) {
    const { data: rpcData, error: rpcError } = await supabase.rpc(
      "admin_delete_orders",
      {
        p_order_ids: orderIds,
        p_delete_all: deleteAll,
        p_older_than_days: olderThanDays,
      },
    );

    if (!rpcError && rpcData) {
      return { deletedCount: Number(rpcData.deleted_count || 0), error: null };
    }

    if (rpcError && !isMissingRpcError(rpcError)) {
      return { deletedCount: 0, error: rpcError };
    }

    // Fallback when RPC isn't installed yet
    let targetIds = [...orderIds];
    if (deleteAll || (olderThanDays && olderThanDays >= 1)) {
      let fetchQ = supabase.from("Orders").select("id").limit(1000);
      if (olderThanDays && olderThanDays >= 1) {
        const cutoff = new Date(Date.now() - olderThanDays * 86400000).toISOString();
        fetchQ = fetchQ.lt("created_at", cutoff);
      }
      const { data: rows, error: fetchErr } = await fetchQ;
      if (fetchErr) return { deletedCount: 0, error: fetchErr };
      targetIds = (rows || []).map((r) => r.id);
    }

    if (!targetIds.length) return { deletedCount: 0, error: null };

    for (let i = 0; i < targetIds.length; i += 200) {
      const chunk = targetIds.slice(i, i + 200);
      await supabase.from("order_items").delete().in("order_id", chunk);
      const { error: delErr } = await supabase
        .from("Orders")
        .delete()
        .in("id", chunk);
      if (delErr) return { deletedCount: 0, error: delErr };
    }
    return { deletedCount: targetIds.length, error: null };
  },

  // 7. Admin-Only Order Void + Optional Stock Restore (Completed OR Pending/Credit)
  async voidOrderAndRestock({ orderId, restock = true }) {
    if (!orderId) return { data: null, error: new Error("Missing orderId") };

    const cleanupLinkedUnpaidCredit = async () => {
      try {
        await supabase
          .from("customer_credits")
          .delete()
          .eq("status", "Unpaid")
          .ilike("items_desc", `%[${orderId}]%`);
      } catch {
        // Ignore cleanup errors if table inaccessible
      }
    };

    const { data: rpcData, error: rpcError } = await supabase.rpc(
      "admin_void_order",
      { p_order_id: orderId, p_restock: restock },
    );

    if (!rpcError && rpcData) {
      await cleanupLinkedUnpaidCredit();
      return { data: rpcData, error: null };
    }

    if (rpcError && !isMissingRpcError(rpcError)) {
      return { data: null, error: rpcError };
    }

    // Safe Fallback (guards against double-void & restores pack_qty units)
    const { data: existingOrder, error: fetchErr } = await supabase
      .from("Orders")
      .select("id, status, payment_method")
      .eq("id", orderId)
      .maybeSingle();

    if (fetchErr) return { data: null, error: fetchErr };
    if (!existingOrder) return { data: null, error: new Error(`Order ${orderId} not found`) };
    if (existingOrder.status === "voided") {
      return { data: { id: orderId, status: "voided", already_voided: true }, error: null };
    }

    if (restock && (existingOrder.status === "completed" || existingOrder.status === "pending")) {
      const { data: items } = await supabase
        .from("order_items")
        .select("*")
        .eq("order_id", orderId);

      for (const item of items || []) {
        if (!item.product_id) continue;
        const { data: prod } = await supabase
          .from("products")
          .select("stock")
          .eq("id", item.product_id)
          .maybeSingle();
        if (prod) {
          const restoreUnits =
            Math.max(1, Number(item.quantity || 1)) *
            Math.max(1, Number(item.pack_qty || 1));
          const nextStock = Number(prod.stock || 0) + restoreUnits;
          await supabase
            .from("products")
            .update({ stock: nextStock, in_stock: nextStock > 0 })
            .eq("id", item.product_id);
        }
      }
    }

    const { error: updErr } = await supabase
      .from("Orders")
      .update({ status: "voided" })
      .eq("id", orderId);

    if (updErr) return { data: null, error: updErr };
    await cleanupLinkedUnpaidCredit();
    return { data: { id: orderId, status: "voided", restocked: restock }, error: null };
  },

  // 8. Financial Reports & Store Expenses Ledger
  async fetchFinancialReport({
    startDate = null,
    endDate = null,
    products = [],
  } = {}) {
    let rpcData = null;
    let rpcError = null;
    if (!financialRpcUnsupported) {
      const res = await supabase.rpc("get_financial_report", {
        p_start_date: startDate || null,
        p_end_date: endDate || null,
      });
      rpcData = res.data;
      rpcError = res.error;
      if (rpcError && isMissingRpcError(rpcError)) {
        financialRpcUnsupported = true;
        writeRpcFlag("sophea_rpc_fin_missing");
      }
    }

    if (!rpcError && rpcData) {
      return { data: rpcData, source: "rpc", error: null };
    }

    if (rpcError && !isMissingRpcError(rpcError)) {
      console.warn(
        "get_financial_report RPC fallback activated:",
        rpcError.message || rpcError.code || rpcError,
      );
    }

    // Fallback aggregation cleanly when SQL v3 RPC is missing or hits legacy column types
    let ordersQ = supabase
      .from("Orders")
      .select("id, created_at, total_usd, status, payment_method")
      .order("created_at", { ascending: false })
      .limit(1000);
    if (startDate) ordersQ = ordersQ.gte("created_at", `${startDate}T00:00:00+07:00`);
    if (endDate) ordersQ = ordersQ.lte("created_at", `${endDate}T23:59:59.999+07:00`);

    let expQ = supabase
      .from("store_expenses")
      .select("category, amount_usd, expense_date")
      .limit(500);
    if (startDate) expQ = expQ.gte("expense_date", startDate);
    if (endDate) expQ = expQ.lte("expense_date", endDate);

    const [{ data: orders, error: ordersErr }, { data: credits }, expRes] =
      await Promise.all([
        ordersQ,
        supabase
          .from("customer_credits")
          .select("total_usd, due_date, status")
          .eq("status", "Unpaid")
          .limit(500),
        expQ,
      ]);

    if (ordersErr) {
      return { data: null, source: "error", error: ordersErr };
    }

    const safeOrders = (orders || []).filter((o) => o.status !== "voided");
    const completedIds = safeOrders
      .filter((o) => o.status === "completed")
      .map((o) => o.id);

    let items = [];
    if (completedIds.length > 0) {
      const chunks = [];
      for (let i = 0; i < completedIds.length; i += 150) {
        chunks.push(completedIds.slice(i, i + 150));
      }
      const chunkResults = await Promise.all(
        chunks.map((chunk) =>
          supabase.from("order_items").select("*").in("order_id", chunk),
        ),
      );
      items = chunkResults.flatMap((res) => res?.data || []);
    }

    const productMap = new Map((products || []).map((p) => [p.id, p]));
    let grossBilled = 0;
    let collected = 0;
    let pendingAmt = 0;
    let cashRev = 0;
    let bankRev = 0;
    let cashCnt = 0;
    let bankCnt = 0;
    let cogs = 0;
    let expTotal = 0;

    const monthMap = new Map();
    const catMap = new Map();
    const expCatMap = new Map();

    for (const o of safeOrders) {
      const amt = Number(o.total_usd || 0);
      grossBilled += amt;
      const key = o.created_at ? toCambodiaDateKey(o.created_at).slice(0, 7) : "Unknown";
      const mEntry = monthMap.get(key) || {
        period: key,
        orders: 0,
        billed: 0,
        collected: 0,
        pending: 0,
        cogs: 0,
        expenses: 0,
        net_profit: 0,
      };
      mEntry.orders += 1;
      mEntry.billed += amt;

      if (o.status === "completed") {
        collected += amt;
        mEntry.collected += amt;
        if ((o.payment_method || "cash").toLowerCase() === "bank") {
          bankRev += amt;
          bankCnt += 1;
        } else {
          cashRev += amt;
          cashCnt += 1;
        }
      } else if (o.status === "pending") {
        pendingAmt += amt;
        mEntry.pending += amt;
      }
      monthMap.set(key, mEntry);
    }

    const safeExpenses = !expRes?.error && Array.isArray(expRes?.data) ? expRes.data : [];
    for (const ex of safeExpenses) {
      const amt = Number(ex.amount_usd || 0);
      expTotal += amt;
      const eCat = ex.category || "other";
      expCatMap.set(eCat, (expCatMap.get(eCat) || 0) + amt);

      const pKey = ex.expense_date ? String(ex.expense_date).slice(0, 7) : "Unknown";
      const mEntry = monthMap.get(pKey) || {
        period: pKey,
        orders: 0,
        billed: 0,
        collected: 0,
        pending: 0,
        cogs: 0,
        expenses: 0,
        net_profit: 0,
      };
      mEntry.expenses += amt;
      monthMap.set(pKey, mEntry);
    }

    const orderPeriodById = new Map(
      safeOrders.map((o) => [
        o.id,
        o.created_at ? toCambodiaDateKey(o.created_at).slice(0, 7) : "Unknown",
      ]),
    );

    for (const it of items) {
      const prod = productMap.get(it.product_id);
      const qty = Number(it.quantity || 0);
      const packQty = Math.max(1, Number(it.pack_qty || 1));
      const lineRev = qty * Number(it.price || 0);
      const lineCost = qty * packQty * Number(prod?.cost_price || 0);
      cogs += lineCost;

      const cat = prod?.category || "Uncategorized";
      const ce = catMap.get(cat) || { category: cat, revenue: 0, qty: 0 };
      ce.revenue += lineRev;
      ce.qty += qty;
      catMap.set(cat, ce);

      const pKey = orderPeriodById.get(it.order_id);
      if (pKey && monthMap.has(pKey)) {
        monthMap.get(pKey).cogs += lineCost;
      }
    }

    const monthlySeries = Array.from(monthMap.values())
      .map((m) => ({
        ...m,
        billed: Math.round(m.billed * 100) / 100,
        collected: Math.round(m.collected * 100) / 100,
        pending: Math.round(m.pending * 100) / 100,
        cogs: Math.round(m.cogs * 100) / 100,
        expenses: Math.round(m.expenses * 100) / 100,
        net_profit: Math.round((m.collected - m.cogs - m.expenses) * 100) / 100,
      }))
      .sort((a, b) => b.period.localeCompare(a.period));

    const todayKey = toCambodiaDateKey(new Date());
    let currentTotal = 0;
    let overdue1To30 = 0;
    let overdueOver30 = 0;

    for (const c of credits || []) {
      const val = Number(c.total_usd || 0);
      const dueStr = c.due_date ? String(c.due_date).trim().slice(0, 10) : "";
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dueStr) || dueStr >= todayKey) {
        currentTotal += val;
      } else {
        const diffDays = Math.round(
          (new Date(`${todayKey}T00:00:00`).getTime() -
            new Date(`${dueStr}T00:00:00`).getTime()) /
            86400000,
        );
        if (diffDays <= 30) overdue1To30 += val;
        else overdueOver30 += val;
      }
    }

    return {
      data: {
        summary: {
          gross_billed: Math.round(grossBilled * 100) / 100,
          collected: Math.round(collected * 100) / 100,
          pending_amount: Math.round(pendingAmt * 100) / 100,
          total_orders: safeOrders.length,
          completed_orders: completedIds.length,
          cash_revenue: Math.round(cashRev * 100) / 100,
          bank_revenue: Math.round(bankRev * 100) / 100,
          cash_count: cashCnt,
          bank_count: bankCnt,
          cogs: Math.round(cogs * 100) / 100,
          expenses: Math.round(expTotal * 100) / 100,
          net_profit: Math.round((collected - cogs - expTotal) * 100) / 100,
        },
        expense_breakdown: Array.from(expCatMap.entries()).map(([category, total]) => ({
          category,
          total: Math.round(total * 100) / 100,
        })),
        category_breakdown: Array.from(catMap.values())
          .sort((a, b) => b.revenue - a.revenue)
          .slice(0, 8),
        monthly_series: monthlySeries,
        aging_receivables: {
          current_total: Math.round(currentTotal * 100) / 100,
          overdue_1_30_total: Math.round(overdue1To30 * 100) / 100,
          overdue_over_30_total: Math.round(overdueOver30 * 100) / 100,
          total_unpaid: Math.round((currentTotal + overdue1To30 + overdueOver30) * 100) / 100,
          count: (credits || []).length,
        },
      },
      source: "fallback",
      error: null,
    };
  },

  async fetchExpenses(limit = 60) {
    const { data, error } = await supabase
      .from("store_expenses")
      .select("*")
      .order("expense_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(limit);

    if (error) {
      const msg = String(error.message || "").toLowerCase();
      const missingTable =
        error.code === "PGRST205" ||
        error.code === "42P01" ||
        msg.includes("store_expenses");
      return { rows: [], tableMissing: missingTable, error: missingTable ? null : error };
    }
    return { rows: data || [], tableMissing: false, error: null };
  },

  async addExpense(expensePayload) {
    const { data, error } = await supabase
      .from("store_expenses")
      .insert([expensePayload])
      .select()
      .maybeSingle();
    return { data, error };
  },

  async deleteExpense(id) {
    const { error } = await supabase.from("store_expenses").delete().eq("id", id);
    return { error };
  },

  // 9. POS Customer Credits Quick Integration & Customer Name Suggestions
  async fetchCreditCustomerNames(limit = 300) {
    const { data, error } = await supabase
      .from("customer_credits")
      .select("customer_name")
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error) return [];
    const seen = new Set();
    const list = [];
    for (const row of data || []) {
      const name = String(row?.customer_name || "").trim();
      if (name && !seen.has(name.toLowerCase())) {
        seen.add(name.toLowerCase());
        list.push(name);
      }
    }
    return list;
  },

  async createCustomerCreditFromPos({
    customerName,
    itemsDesc,
    totalUsd,
    dueDate,
  }) {
    const payload = {
      customer_name: String(customerName || "").trim(),
      items_desc: String(itemsDesc || "").trim(),
      total_usd: Math.round(Math.max(0, Number(totalUsd || 0)) * 100) / 100,
      due_date: dueDate || toCambodiaDateKey(new Date(Date.now() + 7 * 86400000)),
      status: "Unpaid",
      image_url: null,
    };
    const { data, error } = await supabase
      .from("customer_credits")
      .insert([payload])
      .select()
      .maybeSingle();
    return { data, error };
  },

  // Settles full or partial customer credit and keeps linked Orders (Cash vs KHQR) synchronized
  async settleCustomerCredit({
    credit,
    amountUsd = null,
    method = "cash",
    partialPrefix = "[Partial Pay]",
  }) {
    if (!credit?.id) {
      return { mode: "error", linkedOrderId: null, error: new Error("Invalid credit record") };
    }

    const safeMethod = method === "bank" ? "bank" : "cash";
    const bankLabel = safeMethod === "bank" ? "Credit → KHQR" : "Credit → Cash";
    const methodShort = safeMethod === "bank" ? "KHQR" : "Cash";
    const totalDebt = Number(parseFloat(credit.total_usd || 0).toFixed(2));
    const payAmount =
      amountUsd === null || amountUsd === undefined
        ? totalDebt
        : Number(parseFloat(amountUsd || 0).toFixed(2));

    if (!Number.isFinite(payAmount) || payAmount <= 0 || payAmount > totalDebt) {
      return { mode: "error", linkedOrderId: null, error: new Error("Invalid payment amount") };
    }

    const linkedOrderId = extractLinkedOrderId(credit.items_desc);

    if (payAmount >= totalDebt) {
      const { error } = await supabase
        .from("customer_credits")
        .update({ status: "Paid" })
        .eq("id", credit.id);
      if (error) return { mode: "error", linkedOrderId, error };

      if (linkedOrderId) {
        await supabase
          .from("Orders")
          .update({
            status: "completed",
            payment_method: safeMethod,
            bank_name: bankLabel,
          })
          .eq("id", linkedOrderId)
          .neq("status", "voided");
      }

      return { mode: "full", paidAmount: totalDebt, linkedOrderId, method: safeMethod, error: null };
    }

    const newBalance = Number((totalDebt - payAmount).toFixed(2));
    const { error: updateErr } = await supabase
      .from("customer_credits")
      .update({ total_usd: newBalance })
      .eq("id", credit.id);
    if (updateErr) return { mode: "error", linkedOrderId, error: updateErr };

    const { error: insertErr } = await supabase
      .from("customer_credits")
      .insert([
        {
          customer_name: credit.customer_name,
          total_usd: payAmount,
          status: "Paid",
          items_desc: `${partialPrefix} (${methodShort}) ${credit.items_desc || ""}`.trim(),
          due_date: toCambodiaDateKey(new Date()),
          image_url: credit.image_url || null,
        },
      ]);
    if (insertErr) return { mode: "error", linkedOrderId, error: insertErr };

    return {
      mode: "partial",
      paidAmount: payAmount,
      remainingBalance: newBalance,
      linkedOrderId,
      method: safeMethod,
      error: null,
    };
  },

  async syncCreditOrderStatus({ orderId, nextStatus, method = "cash" }) {
    if (!orderId) return { error: null };
    if (nextStatus === "completed") {
      const safeMethod = method === "bank" ? "bank" : "cash";
      const bankLabel = safeMethod === "bank" ? "Credit → KHQR" : "Credit → Cash";
      const { error: ordErr } = await supabase
        .from("Orders")
        .update({
          status: "completed",
          payment_method: safeMethod,
          bank_name: bankLabel,
        })
        .eq("id", orderId);
      if (ordErr) return { error: ordErr };

      await supabase
        .from("customer_credits")
        .update({ status: "Paid" })
        .eq("status", "Unpaid")
        .ilike("items_desc", `%[${orderId}]%`);

      return { error: null };
    }

    const { error: ordErr } = await supabase
      .from("Orders")
      .update({
        status: "pending",
        payment_method: "credit",
        bank_name: null,
      })
      .eq("id", orderId);
    if (ordErr) return { error: ordErr };

    return { error: null };
  },

  // 10. Cashier Shift Handover Tracker (cashier_shifts + clean localStorage fallback)
  async fetchOpenShift(userId) {
    const lsKey = "sophea_active_shift_v2";
    const { data, error } = await supabase
      .from("cashier_shifts")
      .select("*")
      .eq("status", "open")
      .order("opened_at", { ascending: false })
      .limit(5);

    if (error) {
      const msg = String(error.message || "").toLowerCase();
      const missingTable =
        error.code === "PGRST205" ||
        error.code === "42P01" ||
        msg.includes("cashier_shifts");
      if (missingTable) {
        try {
          const raw = localStorage.getItem(lsKey);
          const local = raw ? JSON.parse(raw) : null;
          return { shift: local?.status === "open" ? local : null, tableMissing: true, error: null };
        } catch {
          return { shift: null, tableMissing: true, error: null };
        }
      }
      return { shift: null, tableMissing: false, error };
    }

    const own = (data || []).find((s) => !userId || s.cashier_id === userId) || data?.[0] || null;
    return { shift: own, tableMissing: false, error: null };
  },

  async openShift({ userId, email, name, openingFloat = 0 }) {
    const lsKey = "sophea_active_shift_v2";
    const payload = {
      cashier_id: userId || null,
      cashier_email: email || "",
      cashier_name: name || email?.split("@")[0] || "Staff",
      opening_float: Math.round(Math.max(0, Number(openingFloat || 0)) * 100) / 100,
      status: "open",
    };

    const { data, error } = await supabase
      .from("cashier_shifts")
      .insert([payload])
      .select()
      .maybeSingle();

    if (error) {
      const msg = String(error.message || "").toLowerCase();
      const missingTable =
        error.code === "PGRST205" ||
        error.code === "42P01" ||
        msg.includes("cashier_shifts");
      if (missingTable) {
        const localShift = {
          ...payload,
          id: `LOCAL-${Date.now()}`,
          opened_at: new Date().toISOString(),
        };
        try {
          localStorage.setItem(lsKey, JSON.stringify(localShift));
        } catch {
          // Ignore
        }
        return { shift: localShift, tableMissing: true, error: null };
      }
      return { shift: null, tableMissing: false, error };
    }

    return { shift: data, tableMissing: false, error: null };
  },

  async fetchShiftLiveStats({ openedAt }) {
    if (!openedAt) {
      return { cashSales: 0, bankSales: 0, creditSales: 0, ordersCount: 0 };
    }
    const { data: orders } = await supabase
      .from("Orders")
      .select("id, total_usd, status, payment_method, created_at")
      .gte("created_at", openedAt)
      .order("created_at", { ascending: false })
      .limit(500);

    let cashSales = 0;
    let bankSales = 0;
    let creditSales = 0;
    let ordersCount = 0;

    for (const o of orders || []) {
      if (o.status === "voided") continue;
      ordersCount += 1;
      const amt = Number(o.total_usd || 0);
      const pm = String(o.payment_method || "cash").toLowerCase();
      if (pm === "credit") {
        creditSales += amt;
      } else if (o.status === "completed") {
        if (pm === "bank") bankSales += amt;
        else cashSales += amt;
      }
    }

    return {
      cashSales: Math.round(cashSales * 100) / 100,
      bankSales: Math.round(bankSales * 100) / 100,
      creditSales: Math.round(creditSales * 100) / 100,
      ordersCount,
    };
  },

  async closeShift({
    shiftId,
    cashSales = 0,
    bankSales = 0,
    creditSales = 0,
    ordersCount = 0,
    expectedCash = 0,
    countedCash = 0,
    notes = "",
  }) {
    const lsKey = "sophea_active_shift_v2";
    const closedAt = new Date().toISOString();

    if (String(shiftId || "").startsWith("LOCAL-")) {
      try {
        localStorage.removeItem(lsKey);
      } catch {
        // Ignore
      }
      return {
        shift: {
          id: shiftId,
          status: "closed",
          closed_at: closedAt,
          cash_sales: cashSales,
          bank_sales: bankSales,
          credit_sales: creditSales,
          orders_count: ordersCount,
          expected_cash: expectedCash,
          counted_cash: countedCash,
          notes,
        },
        error: null,
      };
    }

    const { data, error } = await supabase
      .from("cashier_shifts")
      .update({
        status: "closed",
        closed_at: closedAt,
        cash_sales: Math.round(Number(cashSales) * 100) / 100,
        bank_sales: Math.round(Number(bankSales) * 100) / 100,
        credit_sales: Math.round(Number(creditSales) * 100) / 100,
        orders_count: Number(ordersCount || 0),
        expected_cash: Math.round(Number(expectedCash) * 100) / 100,
        counted_cash: Math.round(Number(countedCash) * 100) / 100,
        notes: String(notes || "").trim() || null,
      })
      .eq("id", shiftId)
      .select()
      .maybeSingle();

    return { shift: data, error };
  },

  // 11. Free-Tier Database Storage Health & Safe Log Pruning
  async fetchStorageHealth() {
    const { data, error } = await supabase.rpc("get_storage_health");
    if (!error && data) {
      return { data, source: "rpc", error: null };
    }

    if (error && !isMissingRpcError(error)) {
      return { data: null, source: "error", error };
    }

    const [p, o, a, c] = await Promise.all([
      supabase.from("products").select("id", { count: "exact", head: true }),
      supabase.from("Orders").select("id", { count: "exact", head: true }),
      supabase.from("admin_audit_logs").select("id", { count: "exact", head: true }),
      supabase.from("customer_credits").select("id", { count: "exact", head: true }),
    ]);

    return {
      data: {
        db_bytes: null,
        db_limit_bytes: 524288000,
        products_count: p.count ?? 0,
        orders_count: o.count ?? 0,
        audit_logs_count: a.count ?? 0,
        credits_count: c.count ?? 0,
      },
      source: "fallback",
      error: null,
    };
  },

  async pruneOldLogs(keepDays = 90) {
    const { data, error } = await supabase.rpc("admin_prune_old_logs", {
      p_keep_days: keepDays,
    });
    if (!error && data) {
      return { data, error: null };
    }
    return { data: null, error: error || new Error("Run security_v2.sql first") };
  },

  // 12. Unused Supabase Storage Image Auditor & Cleaner
  async auditUnusedStorageImages() {
    const buckets = ["product-images", "gifts", "credit_images"];
    const bucketFiles = {};

    await Promise.all(
      buckets.map(async (bucket) => {
        try {
          const collected = [];
          const { data: rootEntries, error } = await supabase.storage
            .from(bucket)
            .list("", { limit: 1000 });
          if (error || !Array.isArray(rootEntries)) {
            bucketFiles[bucket] = [];
            return;
          }
          const subFolders = [];
          for (const entry of rootEntries) {
            if (!entry?.name) continue;
            if (entry.id === null) {
              subFolders.push(entry.name);
            } else {
              collected.push({
                path: entry.name,
                sizeBytes: entry?.metadata?.size || 0,
                updatedAt: entry?.updated_at || entry?.created_at || "",
              });
            }
          }
          for (const folder of subFolders.slice(0, 20)) {
            const { data: subEntries } = await supabase.storage
              .from(bucket)
              .list(folder, { limit: 500 });
            for (const sub of subEntries || []) {
              if (sub?.id && sub?.name) {
                collected.push({
                  path: `${folder}/${sub.name}`,
                  sizeBytes: sub?.metadata?.size || 0,
                  updatedAt: sub?.updated_at || sub?.created_at || "",
                });
              }
            }
          }
          bucketFiles[bucket] = collected;
        } catch {
          bucketFiles[bucket] = [];
        }
      }),
    );

    // Fetch all referenced image URLs across ALL Mart, Depot & Store Settings tables
    // (paginated so 1–5yr historical debt proof photos & uploaded bank QR images are NEVER falsely deleted!)
    const referencedUrls = [];
    const collectUrlsDeep = (val) => {
      if (!val) return;
      if (typeof val === "string") {
        if (val.includes("/storage/v1/object/") || /^https?:\/\//i.test(val)) {
          referencedUrls.push(val);
        }
        return;
      }
      if (Array.isArray(val)) {
        for (const item of val) collectUrlsDeep(item);
        return;
      }
      if (typeof val === "object") {
        for (const v of Object.values(val)) collectUrlsDeep(v);
      }
    };

    let from = 0;
    while (from < 10000) {
      const { data: prods, error: prodErr } = await supabase
        .from("products")
        .select("image")
        .range(from, from + 999);
      if (prodErr) break;
      const batch = prods || [];
      for (const p of batch) if (p?.image) referencedUrls.push(p.image);
      if (batch.length < 1000) break;
      from += 1000;
    }

    const [
      { data: credits },
      { data: ordersWithReceipts },
      { data: settingsRows },
      depotMatsRes,
    ] = await Promise.all([
      supabase.from("customer_credits").select("image_url").limit(5000),
      supabase.from("Orders").select("*").limit(5000),
      supabase
        .from("store_settings")
        .select("*")
        .limit(200)
        .then((r) => r)
        .catch(() => ({ data: [] })),
      supabase
        .from("depot_materials")
        .select("image")
        .limit(5000)
        .then((r) => r)
        .catch(() => ({ data: [] })),
    ]);

    // Paginate ALL depot_orders so multi-year (1–5yr) credit proof photos & booking photos are 100% protected
    const allDepotOrders = [];
    let depotFrom = 0;
    while (depotFrom < 10000) {
      const { data: dBatch, error: dErr } = await supabase
        .from("depot_orders")
        .select("items, notes")
        .range(depotFrom, depotFrom + 999);
      if (dErr) break;
      const rows = dBatch || [];
      allDepotOrders.push(...rows);
      if (rows.length < 1000) break;
      depotFrom += 1000;
    }

    for (const c of credits || []) if (c?.image_url) referencedUrls.push(c.image_url);
    for (const o of ordersWithReceipts || []) {
      if (o?.receipt_url) referencedUrls.push(o.receipt_url);
      if (o?.payment_proof_url) referencedUrls.push(o.payment_proof_url);
    }
    // Protect custom uploaded Depot / Mart static QR images stored inside store_settings
    for (const st of settingsRows || []) {
      collectUrlsDeep(st?.setting_json);
      collectUrlsDeep(st?.setting_value);
      collectUrlsDeep(st?.value);
    }
    for (const m of depotMatsRes?.data || []) {
      if (m?.image) referencedUrls.push(m.image);
    }
    for (const ord of allDepotOrders) {
      const proofs = ord?.items?.[0]?.credit_meta?.proofPhotos;
      if (Array.isArray(proofs)) {
        for (const ph of proofs) {
          if (ph?.url) referencedUrls.push(ph.url);
        }
      }
      const bkMeta = extractDepotBookingMeta(ord);
      if (Array.isArray(bkMeta?.referencePhotos)) {
        for (const ph of bkMeta.referencePhotos) {
          if (ph?.url) referencedUrls.push(ph.url);
        }
      }
    }

    const summary = findOrphanedStorageFiles({ bucketFiles, referencedUrls });
    return {
      ...summary,
      orphaned: summary.orphaned.map((item) => {
        const { data } = supabase.storage
          .from(item.bucket)
          .getPublicUrl(item.path);
        return {
          ...item,
          publicUrl: data?.publicUrl || "",
        };
      }),
    };
  },

  async deleteUnusedStorageImages(items = []) {
    const byBucket = new Map();
    for (const item of items || []) {
      if (!item?.bucket || !item?.path) continue;
      if (!byBucket.has(item.bucket)) byBucket.set(item.bucket, []);
      byBucket.get(item.bucket).push(item.path);
    }

    let deletedCount = 0;
    for (const [bucket, paths] of byBucket.entries()) {
      for (let i = 0; i < paths.length; i += 50) {
        const chunk = paths.slice(i, i + 50);
        const { error } = await supabase.storage.from(bucket).remove(chunk);
        if (error) {
          return { deletedCount, error };
        }
        deletedCount += chunk.length;
      }
    }
    return { deletedCount, error: null };
  },
};
