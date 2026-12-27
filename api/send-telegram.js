// api/send-telegram.js
// Hardened server-side Telegram relay: enforces Origin shield, sliding-window rate limit,
// payload size cap, and verified Supabase staff (admin/cashier) JWT.

const {
  cleanEnvVar,
  applySecurityHeaders,
  getClientIp,
  isAllowedRequestOrigin,
  checkRateLimit,
  parseJsonBodySafe,
  verifyStaffJwt,
} = require("./_security");

async function handler(req, res) {
  applySecurityHeaders(res);

  if (req.method !== "POST") {
    res.setHeader("Allow", ["POST"]);
    return res.status(405).json({ error: "Method not allowed" });
  }

  if (!isAllowedRequestOrigin(req)) {
    return res.status(403).json({ error: "Forbidden request origin" });
  }

  const rl = checkRateLimit(`tg:${getClientIp(req)}`, {
    maxRequests: 35,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    res.setHeader("Retry-After", String(rl.retryAfterSec));
    return res.status(429).json({ error: "Too many requests. Please slow down." });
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

  const parsedBody = parseJsonBodySafe(req, 8192);
  if (!parsedBody.ok) {
    return res.status(parsedBody.status).json({ error: parsedBody.error });
  }

  const { message, text, parse_mode = "HTML", checkOnly = false } = parsedBody.body;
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
