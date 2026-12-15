// api/send-telegram.js
// Hardened server-side Telegram relay: requires a valid Supabase staff (admin/cashier) JWT.

const cleanEnvVar = (val) =>
  (val || "")
    .toString()
    .trim()
    .replace(/^["']|["']$/g, "");

async function verifyStaffJwt(authHeader) {
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return { ok: false, status: 401, error: "Missing bearer token" };
  }

  const jwt = authHeader.slice(7).trim();
  if (!jwt || jwt.length > 4096) {
    return { ok: false, status: 401, error: "Invalid token" };
  }

  const supabaseUrl = cleanEnvVar(
    process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL,
  );
  const supabaseAnonKey = cleanEnvVar(
    process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY,
  );

  if (!supabaseUrl || !supabaseAnonKey) {
    return {
      ok: false,
      status: 500,
      error: "Server is missing Supabase auth configuration",
    };
  }

  const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: {
      apikey: supabaseAnonKey,
      Authorization: `Bearer ${jwt}`,
    },
    signal: AbortSignal.timeout ? AbortSignal.timeout(5000) : undefined,
  });

  if (!userRes.ok) {
    return { ok: false, status: 401, error: "Unauthorized session" };
  }

  const userData = await userRes.json();
  const userId = userData?.id;
  if (!userId) {
    return { ok: false, status: 401, error: "Invalid user session" };
  }

  const profileRes = await fetch(
    `${supabaseUrl}/rest/v1/profiles?id=eq.${encodeURIComponent(userId)}&select=role`,
    {
      headers: {
        apikey: supabaseAnonKey,
        Authorization: `Bearer ${jwt}`,
      },
      signal: AbortSignal.timeout ? AbortSignal.timeout(5000) : undefined,
    },
  );

  if (!profileRes.ok) {
    return { ok: false, status: 403, error: "Unable to verify staff role" };
  }

  const rows = await profileRes.json();
  const role = rows?.[0]?.role;
  if (role !== "admin" && role !== "cashier") {
    return { ok: false, status: 403, error: "Forbidden: Staff role required" };
  }

  return { ok: true, userId, role };
}

async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "POST") {
    res.setHeader("Allow", ["POST"]);
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const auth = await verifyStaffJwt(req.headers?.authorization);
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }
  } catch (err) {
    console.error("Auth check failed:", err?.message);
    return res.status(500).json({ error: "Authentication check failed" });
  }

  let body = req.body || {};
  if (typeof body === "string") {
    if (body.length > 8192) {
      return res.status(413).json({ error: "Payload too large" });
    }
    try {
      body = JSON.parse(body);
    } catch {
      body = {};
    }
  }

  const { message, text, parse_mode = "HTML", checkOnly = false } = body;
  const token = cleanEnvVar(process.env.TELEGRAM_BOT_TOKEN);
  const chatId = cleanEnvVar(process.env.TELEGRAM_CHAT_ID);

  const missingVars = [];
  if (!token) missingVars.push("TELEGRAM_BOT_TOKEN");
  if (!chatId) missingVars.push("TELEGRAM_CHAT_ID");

  if (missingVars.length > 0) {
    return res.status(500).json({
      configured: false,
      error: `Missing server env var(s) on Vercel: ${missingVars.join(" & ")}`,
    });
  }

  if (checkOnly) {
    return res.status(200).json({
      ok: true,
      configured: true,
      message: "Telegram bot token and chat ID are configured on server.",
    });
  }

  const rawMessage = (message || text || "").toString().trim();

  if (!rawMessage) {
    return res.status(400).json({ error: "Valid message text is required" });
  }

  const finalMessage =
    rawMessage.length > 4000
      ? `${rawMessage.slice(0, 4000)}\n...(truncated)`
      : rawMessage;

  const endpoint = `https://api.telegram.org/bot${token}/sendMessage`;

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: finalMessage,
        parse_mode: parse_mode === "HTML" ? "HTML" : undefined,
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined,
    });

    const data = await response.json();
    if (response.ok && data?.ok) {
      return res.status(200).json({ ok: true, success: true });
    }

    if (parse_mode && data?.description?.includes("can't parse entities")) {
      const retryRes = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          text: finalMessage,
          disable_web_page_preview: true,
        }),
        signal: AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined,
      });
      const retryData = await retryRes.json();
      if (retryRes.ok && retryData?.ok) {
        return res.status(200).json({ ok: true, success: true });
      }
    }

    return res.status(400).json({
      error: data?.description || "Telegram API failed to send message",
    });
  } catch (error) {
    console.error("Telegram API Error:", error);
    return res.status(500).json({ error: "Internal server error" });
  }
}

module.exports = handler;
