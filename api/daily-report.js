// api/daily-report.js
// Generates and dispatches the daily store closing report to Telegram.
// Accepts either:
//   1. Vercel Cron / Scheduled webhook: Authorization: Bearer <CRON_SECRET>
//   2. Authenticated Staff (admin/cashier) session JWT

const {
  cleanEnvVar,
  safeTimingEqual,
  applySecurityHeaders,
  getClientIp,
  isAllowedRequestOrigin,
  checkRateLimit,
  verifyStaffJwt,
} = require("./_security");

function parseBookingMetaJson(notesStr = "") {
  const str = String(notesStr || "");
  const marker = "[BOOKING:";
  const start = str.indexOf(marker);
  if (start === -1) return null;
  const jsonStart = start + marker.length;
  if (str[jsonStart] !== "{") return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = jsonStart; i < str.length; i += 1) {
    const ch = str[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0 && str[i + 1] === "]") {
        try {
          return JSON.parse(str.slice(jsonStart, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function toCambodiaDateKey(dateInput) {
  return new Date(dateInput || Date.now()).toLocaleDateString("en-CA", {
    timeZone: "Asia/Phnom_Penh",
  });
}

function escHtml(v) {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

async function sendTelegramHtml(botToken, chatId, text) {
  const post = async (useHtml) => {
    const payload = {
      chat_id: chatId,
      text,
      disable_web_page_preview: true,
      ...(useHtml ? { parse_mode: "HTML" } : {}),
    };
    const r = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined,
    });
    const data = await r.json().catch(() => ({}));
    return { ok: r.ok && Boolean(data?.ok), data };
  };

  const first = await post(true);
  if (first.ok) return first;
  const desc = String(first.data?.description || "").toLowerCase();
  if (desc.includes("can't parse entities") || desc.includes("parse entities")) {
    return post(false);
  }
  return first;
}

async function authorizeRequest(req, supabaseUrl, supabaseAnonKey) {
  const authHeader = req.headers?.authorization || "";
  if (!authHeader.startsWith("Bearer ")) {
    return { ok: false, status: 401, error: "Missing bearer token" };
  }

  const token = authHeader.slice(7).trim();
  const cronSecret = cleanEnvVar(process.env.CRON_SECRET);

  if (cronSecret && safeTimingEqual(token, cronSecret)) {
    const serviceKey = cleanEnvVar(process.env.SUPABASE_SERVICE_ROLE_KEY);
    if (!serviceKey) {
      return {
        ok: false,
        status: 500,
        error: "SUPABASE_SERVICE_ROLE_KEY is required for cron mode",
      };
    }
    return { ok: true, mode: "cron", apiKey: serviceKey, bearer: serviceKey };
  }

  // Fallback to hardened Supabase Staff JWT verification
  const staffAuth = await verifyStaffJwt(authHeader);
  if (!staffAuth.ok) {
    return staffAuth;
  }
  return { ok: true, mode: "staff", apiKey: supabaseAnonKey, bearer: staffAuth.token };
}

async function fetchSummaryFromSupabase({ supabaseUrl, apiKey, bearer, dateKey }) {
  const headers = {
    apikey: apiKey,
    Authorization: `Bearer ${bearer}`,
    "Content-Type": "application/json",
  };

  // Prefer v2 server RPC when installed
  const rpcRes = await fetch(`${supabaseUrl}/rest/v1/rpc/get_daily_closing_report`, {
    method: "POST",
    headers,
    body: JSON.stringify({ p_date: dateKey }),
    signal: AbortSignal.timeout ? AbortSignal.timeout(6000) : undefined,
  });

  if (rpcRes.ok) {
    const data = await rpcRes.json();
    if (data) return data;
  }

  // Fallback: fetch exact Cambodia date bounds + unpaid credits
  const dayStart = `${dateKey}T00:00:00+07:00`;
  const dayEnd = `${dateKey}T23:59:59.999+07:00`;
  const [ordersRes, creditsRes] = await Promise.all([
    fetch(
      `${supabaseUrl}/rest/v1/Orders?select=id,created_at,total_usd,total_items,status,payment_method&created_at=gte.${encodeURIComponent(dayStart)}&created_at=lte.${encodeURIComponent(dayEnd)}&order=created_at.desc&limit=500`,
      { headers },
    ),
    fetch(
      `${supabaseUrl}/rest/v1/customer_credits?select=total_usd&status=eq.Unpaid&limit=500`,
      { headers },
    ),
  ]);

  const orders = ordersRes.ok ? await ordersRes.json() : [];
  const credits = creditsRes.ok ? await creditsRes.json() : [];

  const todayOrders = orders.filter(
    (o) => o.created_at && toCambodiaDateKey(o.created_at) === dateKey,
  );

  let cashRevenue = 0;
  let bankRevenue = 0;
  let completedOrders = 0;
  let pendingOrders = 0;
  let itemsSold = 0;

  for (const o of todayOrders) {
    if (o.status === "completed") {
      completedOrders += 1;
      itemsSold += Number(o.total_items || 0);
      const amt = Number(o.total_usd || 0);
      if ((o.payment_method || "cash").toLowerCase() === "bank") bankRevenue += amt;
      else cashRevenue += amt;
    } else if (o.status === "pending") {
      pendingOrders += 1;
    }
  }

  const unpaidCredits = credits.reduce((s, c) => s + Number(c.total_usd || 0), 0);

  return {
    date: dateKey,
    total_revenue: Math.round((cashRevenue + bankRevenue) * 100) / 100,
    cash_revenue: Math.round(cashRevenue * 100) / 100,
    bank_revenue: Math.round(bankRevenue * 100) / 100,
    completed_orders: completedOrders,
    pending_orders: pendingOrders,
    items_sold: itemsSold,
    unpaid_credits_total: Math.round(unpaidCredits * 100) / 100,
  };
}

async function fetchDepotSummaryFromSupabase({ supabaseUrl, apiKey, bearer, dateKey }) {
  try {
    const headers = { apikey: apiKey, Authorization: `Bearer ${bearer}` };
    const orderCols =
      "id,doc_type,status,customer_name,customer_phone,items,total_usd,paid_usd,delivery_status,notes,created_at";
    const [ordRes, openOrdRes, payRes, delRes, matRes, expRes] = await Promise.all([
      fetch(
        `${supabaseUrl}/rest/v1/depot_orders?select=${orderCols}&order=created_at.desc&limit=1000`,
        { headers, signal: AbortSignal.timeout ? AbortSignal.timeout(5000) : undefined },
      ),
      fetch(
        `${supabaseUrl}/rest/v1/depot_orders?select=${orderCols}&status=in.(confirmed,quoted)&order=created_at.desc&limit=1000`,
        { headers, signal: AbortSignal.timeout ? AbortSignal.timeout(5000) : undefined },
      ).catch(() => null),
      fetch(
        `${supabaseUrl}/rest/v1/depot_payments?select=amount_usd,payment_method,reference_note,created_at&order=created_at.desc&limit=500`,
        { headers, signal: AbortSignal.timeout ? AbortSignal.timeout(5000) : undefined },
      ),
      fetch(
        `${supabaseUrl}/rest/v1/depot_deliveries?select=status,cod_amount_usd,created_at&order=created_at.desc&limit=300`,
        { headers, signal: AbortSignal.timeout ? AbortSignal.timeout(5000) : undefined },
      ),
      fetch(
        `${supabaseUrl}/rest/v1/depot_materials?select=stock_qty,low_stock_threshold,is_active&limit=1000`,
        { headers, signal: AbortSignal.timeout ? AbortSignal.timeout(5000) : undefined },
      ),
      fetch(
        `${supabaseUrl}/rest/v1/depot_expenses?select=amount_usd,expense_date,created_at&order=created_at.desc&limit=300`,
        { headers, signal: AbortSignal.timeout ? AbortSignal.timeout(5000) : undefined },
      ).catch(() => null),
    ]);

    if (!ordRes.ok || !matRes.ok) return null;

    const recentOrders = await ordRes.json();
    const openOrders = openOrdRes && openOrdRes.ok ? await openOrdRes.json() : [];
    const orderMap = new Map();
    for (const o of [...(recentOrders || []), ...(openOrders || [])]) {
      if (o?.id && !orderMap.has(o.id)) orderMap.set(o.id, o);
    }
    const orders = Array.from(orderMap.values());
    const payments = payRes.ok ? await payRes.json() : [];
    const deliveries = delRes.ok ? await delRes.json() : [];
    const materials = await matRes.json();
    const expenses = expRes && expRes.ok ? await expRes.json() : [];

    let todaySalesUsd = 0;
    let todayOrdersCount = 0;
    let totalReceivablesUsd = 0;
    let longTermReceivablesUsd = 0;
    let longTermCount = 0;
    let pendingDeliveriesCount = 0;
    let activeBookingsCount = 0;
    let todayBookingsCount = 0;
    let overdueBookingsCount = 0;
    let readyBookingsCount = 0;
    let staleNoDepositBookingsCount = 0;
    const urgentBookingsList = [];
    const refNowMs = new Date(`${dateKey}T12:00:00+07:00`).getTime();
    const refDayStartMs = Date.parse(`${dateKey}T00:00:00Z`);

    for (const o of orders || []) {
      // Track active Phone Bookings (BK-...) for Morning / Daily Depot Digest
      const parsedBookingMeta = parseBookingMetaJson(o.notes || "");
      const isBooking = String(o.id || "").startsWith("BK-") || Boolean(parsedBookingMeta);
      if (isBooking && o.doc_type === "quotation" && o.status !== "voided") {
        activeBookingsCount += 1;
        const meta = parsedBookingMeta || {};
        const sched = String(meta.scheduledDate || "").slice(0, 10);
        const stage = String(meta.stage || "pending");
        const depositUsd = Math.max(0, Number(meta.depositUsd || 0));
        if (stage === "ready") readyBookingsCount += 1;
        const isOverdue = Boolean(sched && sched < dateKey);
        const isToday = !sched || sched === dateKey;
        if (isOverdue) {
          overdueBookingsCount += 1;
          const schedMs = Date.parse(`${sched}T00:00:00Z`);
          const daysLate =
            Number.isFinite(schedMs) && Number.isFinite(refDayStartMs)
              ? Math.floor((refDayStartMs - schedMs) / 86400000)
              : 0;
          if (depositUsd <= 0.009 && daysLate >= 3) {
            staleNoDepositBookingsCount += 1;
          }
        } else if (isToday) {
          todayBookingsCount += 1;
        }
        if ((isOverdue || isToday) && urgentBookingsList.length < 5) {
          urgentBookingsList.push({
            id: o.id,
            customerName: o.customer_name || "អតិថិជន",
            customerPhone: o.customer_phone || "",
            fulfillment: meta.fulfillment === "delivery" ? "delivery" : "pickup",
            totalUsd: Math.round(Number(o.total_usd || 0) * 100) / 100,
            isOverdue,
          });
        }
        continue;
      }

      if (o.doc_type !== "invoice" || o.status === "voided") continue;
      const tot = Number(o.total_usd || 0);
      const paid = Number(o.paid_usd || 0);
      const bal = Math.max(0, tot - paid);
      const carriedInt = Math.max(
        0,
        Number(
          (Array.isArray(o.items) && o.items[0]?.credit_meta?.carriedInterestUsd) || 0,
        ),
      );
      const openDue = bal + carriedInt;
      totalReceivablesUsd += openDue;

      if (openDue > 0.009 && o.created_at) {
        const ageDays = Math.floor((refNowMs - new Date(o.created_at).getTime()) / 86400000);
        if (ageDays >= 365) {
          longTermReceivablesUsd += openDue;
          longTermCount += 1;
        }
      }

      const isLegacy =
        String(o.id || "").startsWith("CR-") ||
        (Array.isArray(o.items) && Boolean(o.items[0]?.is_legacy_credit));

      if (!isLegacy && (o.delivery_status === "pending" || o.delivery_status === "partial")) {
        pendingDeliveriesCount += 1;
      }

      if (!isLegacy && o.created_at && toCambodiaDateKey(o.created_at) === dateKey) {
        todaySalesUsd += tot;
        todayOrdersCount += 1;
      }
    }

    let todayCashUsd = 0;
    let todayBankUsd = 0;
    for (const p of payments || []) {
      if (p.created_at && toCambodiaDateKey(p.created_at) === dateKey) {
        const isRefund = String(p.reference_note || "").trim().startsWith("[REFUND]");
        const rawAmt = Number(p.amount_usd || 0);
        const amt = isRefund ? -Math.abs(rawAmt) : rawAmt;
        if (p.payment_method === "bank") todayBankUsd += amt;
        else todayCashUsd += amt;
      }
    }

    let todayExpensesUsd = 0;
    for (const e of expenses || []) {
      const expKey = e.expense_date || (e.created_at ? toCambodiaDateKey(e.created_at) : "");
      if (expKey === dateKey) {
        todayExpensesUsd += Math.max(0, Number(e.amount_usd || 0));
      }
    }

    const todayTripsCount = (deliveries || []).filter(
      (d) => d.created_at && toCambodiaDateKey(d.created_at) === dateKey,
    ).length;

    const pendingDriverCodUsd = (deliveries || [])
      .filter((d) => d.status === "dispatched")
      .reduce((sum, d) => sum + Math.max(0, Number(d.cod_amount_usd || 0)), 0);

    const lowOrOutCount = (materials || []).filter((m) => {
      if (m.is_active === false) return false;
      const qty = Number(m.stock_qty || 0);
      const thr = Number(m.low_stock_threshold ?? 10);
      return qty <= 0 || qty <= thr;
    }).length;

    return {
      date: dateKey,
      todaySalesUsd: Math.round(todaySalesUsd * 100) / 100,
      todayOrdersCount,
      todayCollectedUsd: Math.round((todayCashUsd + todayBankUsd) * 100) / 100,
      todayCashUsd: Math.round(todayCashUsd * 100) / 100,
      todayBankUsd: Math.round(todayBankUsd * 100) / 100,
      todayExpensesUsd: Math.round(todayExpensesUsd * 100) / 100,
      todayTripsCount,
      pendingDriverCodUsd: Math.round(pendingDriverCodUsd * 100) / 100,
      totalReceivablesUsd: Math.round(totalReceivablesUsd * 100) / 100,
      longTermReceivablesUsd: Math.round(longTermReceivablesUsd * 100) / 100,
      longTermCount,
      pendingDeliveriesCount,
      activeBookingsCount,
      todayBookingsCount,
      overdueBookingsCount,
      readyBookingsCount,
      staleNoDepositBookingsCount,
      urgentBookingsList,
      lowOrOutCount,
      materialsCount: (materials || []).length,
    };
  } catch {
    return null;
  }
}

async function handler(req, res) {
  applySecurityHeaders(res);

  if (req.method !== "GET" && req.method !== "POST") {
    res.setHeader("Allow", ["GET", "POST"]);
    return res.status(405).json({ error: "Method not allowed" });
  }

  if (!isAllowedRequestOrigin(req)) {
    return res.status(403).json({ error: "Forbidden request origin" });
  }

  const rl = checkRateLimit(`daily-report:${getClientIp(req)}`, {
    maxRequests: 15,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    res.setHeader("Retry-After", String(rl.retryAfterSec));
    return res.status(429).json({ error: "Too many report requests. Please wait." });
  }

  const supabaseUrl = cleanEnvVar(
    process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL,
  );
  const supabaseAnonKey = cleanEnvVar(
    process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY,
  );
  const botToken = cleanEnvVar(process.env.TELEGRAM_BOT_TOKEN);
  const chatId = cleanEnvVar(process.env.TELEGRAM_CHAT_ID);

  if (!supabaseUrl || !supabaseAnonKey) {
    return res.status(500).json({ error: "Missing Supabase server configuration" });
  }
  if (!botToken || !chatId) {
    return res.status(500).json({ error: "Missing Telegram server configuration" });
  }

  try {
    const auth = await authorizeRequest(req, supabaseUrl, supabaseAnonKey);
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }

    const reqDate =
      typeof req.query?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
        ? req.query.date
        : toCambodiaDateKey(new Date());

    const [summary, rateRes, depotSummary] = await Promise.all([
      fetchSummaryFromSupabase({
        supabaseUrl,
        apiKey: auth.apiKey,
        bearer: auth.bearer,
        dateKey: reqDate,
      }),
      fetch(
        `${supabaseUrl}/rest/v1/store_settings?setting_key=eq.exchange_rate_khr&select=setting_json&limit=1`,
        {
          headers: { apikey: auth.apiKey, Authorization: `Bearer ${auth.bearer}` },
          signal: AbortSignal.timeout ? AbortSignal.timeout(4000) : undefined,
        },
      ).catch(() => null),
      fetchDepotSummaryFromSupabase({
        supabaseUrl,
        apiKey: auth.apiKey,
        bearer: auth.bearer,
        dateKey: reqDate,
      }),
    ]);

    let exchangeRate = 4000;
    if (rateRes && rateRes.ok) {
      const rateRows = await rateRes.json().catch(() => []);
      const parsedRate = Number(rateRows?.[0]?.setting_json);
      if (Number.isFinite(parsedRate) && parsedRate >= 3000 && parsedRate <= 6000) {
        exchangeRate = Math.round(parsedRate);
      }
    }

    const totalUsd = Number(summary.total_revenue || 0);
    const khr = Math.round((totalUsd * exchangeRate) / 100) * 100;

    const lines = [
      `🛒 <b>[SOPHEA MART] — របាយការណ៍បិទបញ្ជីប្រចាំថ្ងៃ</b>`,
      `📅 កាលបរិច្ឆេទ៖ <b>${summary.date}</b> (ភ្នំពេញ)`,
      `----------------------------------------`,
      `💵 ចំណូលសរុប៖ <b>$${totalUsd.toFixed(2)}</b> (៛${khr.toLocaleString("en-US")})`,
      `  • សាច់ប្រាក់៖ $${Number(summary.cash_revenue || 0).toFixed(2)}`,
      `  • ធនាគារ / KHQR៖ $${Number(summary.bank_revenue || 0).toFixed(2)}`,
      `🧾 វិក្កយបត្របានបញ្ចប់៖ <b>${summary.completed_orders ?? 0}</b>`,
      `⏳ វិក្កយបត្រកំពុងរង់ចាំ៖ ${summary.pending_orders ?? 0}`,
      `📦 ចំនួនទំនិញលក់បាន៖ ${summary.items_sold ?? 0}`,
      `💳 ប្រាក់ជំពាក់មិនទាន់សង៖ $${Number(summary.unpaid_credits_total || 0).toFixed(2)}`,
    ];

    if (summary.estimated_profit != null && Number(summary.estimated_cost || 0) > 0) {
      lines.push(
        `📈 ប្រាក់ចំណេញប៉ាន់ស្មាន៖ <b>$${Number(summary.estimated_profit || 0).toFixed(2)}</b>`,
      );
    }

    const tgResult = await sendTelegramHtml(botToken, chatId, lines.join("\n"));
    if (!tgResult.ok) {
      return res.status(400).json({
        error: tgResult.data?.description || "Telegram delivery failed",
      });
    }

    // Also deliver Sokleang Depot nightly report clearly tagged when Depot tables are active
    if (
      depotSummary &&
      (depotSummary.materialsCount > 0 ||
        depotSummary.todayOrdersCount > 0 ||
        depotSummary.totalReceivablesUsd > 0 ||
        depotSummary.activeBookingsCount > 0)
    ) {
      const depotKhr = Math.round((depotSummary.todaySalesUsd * exchangeRate) / 100) * 100;
      const combinedTodayUsd = Math.round((totalUsd + depotSummary.todayCollectedUsd) * 100) / 100;
      const depotLines = [
        `🏗️ <b>[ដេប៉ូ សុខលាង • SOKLEANG DEPOT] — របាយការណ៍បិទបញ្ជីប្រចាំថ្ងៃ</b>`,
        `📅 កាលបរិច្ឆេទ៖ <b>${depotSummary.date}</b> (ភ្នំពេញ)`,
        `📞 ទូរស័ព្ទ៖ 012 239 140`,
        `----------------------------------------`,
        `💵 ការលក់ថ្ងៃនេះ៖ <b>$${depotSummary.todaySalesUsd.toFixed(2)}</b> (៛${depotKhr.toLocaleString("en-US")})`,
        `🧾 វិក្កយបត្រថ្មីថ្ងៃនេះ៖ <b>${depotSummary.todayOrdersCount}</b>`,
        `💰 ប្រមូលប្រាក់សុទ្ធថ្ងៃនេះ៖ <b>$${depotSummary.todayCollectedUsd.toFixed(2)}</b>`,
        `  • សាច់ប្រាក់៖ $${depotSummary.todayCashUsd.toFixed(2)}`,
        `  • ធនាគារ / KHQR៖ $${depotSummary.todayBankUsd.toFixed(2)}`,
      ];
      if (depotSummary.todayExpensesUsd > 0) {
        depotLines.push(
          `💸 ចំណាយប្រតិបត្តិការថ្ងៃនេះ៖ <b>-$${depotSummary.todayExpensesUsd.toFixed(2)}</b>`,
        );
      }
      depotLines.push(
        `🚚 ជើងដឹកជញ្ជូនថ្ងៃនេះ៖ <b>${depotSummary.todayTripsCount} ជើង</b>`,
      );
      if (depotSummary.pendingDriverCodUsd > 0.009) {
        depotLines.push(
          `💵 ប្រាក់ COD នៅជាប់នឹងអ្នកដឹក៖ <b>$${depotSummary.pendingDriverCodUsd.toFixed(2)}</b>`,
        );
      }
      depotLines.push(
        `----------------------------------------`,
        `💳 បំណុលអតិថិជន/មេជាងសរុប៖ <b>$${depotSummary.totalReceivablesUsd.toFixed(2)}</b>`,
      );
      if (depotSummary.longTermCount > 0) {
        depotLines.push(
          `⏳ បំណុលចាស់ ១–៥ ឆ្នាំ+៖ <b>$${depotSummary.longTermReceivablesUsd.toFixed(2)}</b> (${depotSummary.longTermCount} បញ្ជី)`,
        );
      }
      depotLines.push(
        `📦 វិក្កយបត្ររង់ចាំដឹកជញ្ជូន៖ <b>${depotSummary.pendingDeliveriesCount}</b>`,
        `⚠️ សម្ភារៈស្តុកទាប / អស់ស្តុក៖ <b>${depotSummary.lowOrOutCount} មុខ</b>`,
      );
      if (depotSummary.activeBookingsCount > 0) {
        depotLines.push(
          `----------------------------------------`,
          `📞 <b>ការកក់ទំនិញតាមទូរស័ព្ទ (Phone Bookings)៖ ${depotSummary.activeBookingsCount} បញ្ជី</b>`,
          `  • ណាត់ថ្ងៃនេះ៖ <b>${depotSummary.todayBookingsCount}</b> | ហួសថ្ងៃណាត់៖ <b>${depotSummary.overdueBookingsCount}</b> | រៀបរួច៖ <b>${depotSummary.readyBookingsCount}</b>`,
        );
        if (depotSummary.staleNoDepositBookingsCount > 0) {
          depotLines.push(
            `  • ប្រយ័ត្ន៖ ${depotSummary.staleNoDepositBookingsCount} បញ្ជីគ្មានប្រាក់កក់ ហួសលើស ៣ ថ្ងៃ`,
          );
        }
        for (const bk of depotSummary.urgentBookingsList || []) {
          const modeLabel = bk.fulfillment === "delivery" ? "ដឹក" : "យក";
          const tag = bk.isOverdue ? "[ហួសម៉ោង]" : "[ថ្ងៃនេះ]";
          const safeName = escHtml(bk.customerName || "អតិថិជន");
          const safePhone = bk.customerPhone ? ` (${escHtml(bk.customerPhone)})` : "";
          depotLines.push(
            `  • ${tag} ${safeName}${safePhone} — [${modeLabel}] $${Number(bk.totalUsd || 0).toFixed(2)}`,
          );
        }
      }
      depotLines.push(
        `----------------------------------------`,
        `📊 <b>សរុបប្រាក់ចូលទាំង ២ ហាងថ្ងៃនេះ (ម៉ាត + ដេប៉ូ)៖ $${combinedTodayUsd.toFixed(2)}</b>`,
      );
      await sendTelegramHtml(botToken, chatId, depotLines.join("\n")).catch(() => {});
    }

    return res.status(200).json({ ok: true, summary, depotSummary });
  } catch (err) {
    console.error("Daily report error:", err?.message);
    return res.status(500).json({ error: "Internal server error" });
  }
}

module.exports = handler;
