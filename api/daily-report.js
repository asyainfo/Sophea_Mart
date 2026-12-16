// api/daily-report.js
// Generates and dispatches the daily store closing report to Telegram.
// Accepts either:
//   1. Vercel Cron / Scheduled webhook: Authorization: Bearer <CRON_SECRET>
//   2. Authenticated Staff (admin/cashier) session JWT

const crypto = require("crypto");

const cleanEnvVar = (val) =>
  (val || "")
    .toString()
    .trim()
    .replace(/^["']|["']$/g, "");

function safeTimingEqual(a, b) {
  const bufA = Buffer.from(String(a || ""), "utf8");
  const bufB = Buffer.from(String(b || ""), "utf8");
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function toCambodiaDateKey(dateInput) {
  return new Date(dateInput || Date.now()).toLocaleDateString("en-CA", {
    timeZone: "Asia/Phnom_Penh",
  });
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

  // Fallback to Supabase Staff JWT verification
  const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: { apikey: supabaseAnonKey, Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout ? AbortSignal.timeout(5000) : undefined,
  });
  if (!userRes.ok) {
    return { ok: false, status: 401, error: "Unauthorized session" };
  }
  const userData = await userRes.json();
  if (!userData?.id) {
    return { ok: false, status: 401, error: "Invalid user session" };
  }

  const profileRes = await fetch(
    `${supabaseUrl}/rest/v1/profiles?id=eq.${encodeURIComponent(userData.id)}&select=role`,
    {
      headers: { apikey: supabaseAnonKey, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout ? AbortSignal.timeout(5000) : undefined,
    },
  );
  const rows = profileRes.ok ? await profileRes.json() : [];
  const role = rows?.[0]?.role;
  if (role !== "admin" && role !== "cashier") {
    return { ok: false, status: 403, error: "Forbidden: Staff role required" };
  }

  return { ok: true, mode: "staff", apiKey: supabaseAnonKey, bearer: token };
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

async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "GET" && req.method !== "POST") {
    res.setHeader("Allow", ["GET", "POST"]);
    return res.status(405).json({ error: "Method not allowed" });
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

    const [summary, rateRes] = await Promise.all([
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
      `📊 <b>SOPHEA MART — របាយការណ៍បិទបញ្ជីប្រចាំថ្ងៃ</b>`,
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

    const tgRes = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: lines.join("\n"),
        parse_mode: "HTML",
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined,
    });

    const tgData = await tgRes.json();
    if (!tgRes.ok || !tgData?.ok) {
      return res.status(400).json({
        error: tgData?.description || "Telegram delivery failed",
      });
    }

    return res.status(200).json({ ok: true, summary });
  } catch (err) {
    console.error("Daily report error:", err?.message);
    return res.status(500).json({ error: "Internal server error" });
  }
}

module.exports = handler;
