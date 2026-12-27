// api/khqr-status.js
// Verifies a dynamic KHQR payload against the National Bank of Cambodia (Bakong) Open API.
// Enforces Origin shield, rate limit, payload validation, and verified Supabase staff JWT.

const crypto = require("crypto");
const {
  cleanEnvVar,
  applySecurityHeaders,
  getClientIp,
  isAllowedRequestOrigin,
  checkRateLimit,
  parseJsonBodySafe,
  verifyStaffJwt,
} = require("./_security");

function computeKhqrMd5(qrString) {
  return crypto.createHash("md5").update(String(qrString)).digest("hex");
}

async function handler(req, res) {
  applySecurityHeaders(res);

  if (req.method !== "POST") {
    res.setHeader("Allow", ["POST"]);
    return res.status(405).json({ error: "Method not allowed" });
  }

  if (!isAllowedRequestOrigin(req)) {
    return res.status(403).json({ error: "Forbidden request origin" });
  }

  const rl = checkRateLimit(`khqr:${getClientIp(req)}`, {
    maxRequests: 60,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    res.setHeader("Retry-After", String(rl.retryAfterSec));
    return res.status(429).json({ error: "Too many KHQR checks. Please wait." });
  }

  try {
    const auth = await verifyStaffJwt(req.headers?.authorization);
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }
  } catch (err) {
    console.error("KHQR auth check failed:", err?.message);
    return res.status(500).json({ error: "Authentication check failed" });
  }

  const parsedBody = parseJsonBodySafe(req, 4096);
  if (!parsedBody.ok) {
    return res.status(parsedBody.status).json({ error: parsedBody.error });
  }

  const body = parsedBody.body;
  const rawQr = typeof body.qr === "string" ? body.qr.trim() : "";
  const rawMd5 = typeof body.md5 === "string" ? body.md5.trim().toLowerCase() : "";

  const md5 = /^[a-f0-9]{32}$/.test(rawMd5)
    ? rawMd5
    : rawQr
      ? computeKhqrMd5(rawQr)
      : "";

  if (!md5) {
    return res.status(400).json({ error: "Valid KHQR payload or md5 is required" });
  }

  const bakongToken = cleanEnvVar(process.env.BAKONG_API_TOKEN);
  if (!bakongToken) {
    return res.status(200).json({
      configured: false,
      paid: false,
      status: "unconfigured",
      md5,
      message: "BAKONG_API_TOKEN not configured on server (manual confirmation active).",
    });
  }

  const baseUrl =
    cleanEnvVar(process.env.BAKONG_API_BASE_URL) ||
    "https://api-bakong.nbc.gov.kh/v1";

  try {
    const bakongRes = await fetch(
      `${baseUrl.replace(/\/$/, "")}/check_transaction_by_md5`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${bakongToken}`,
        },
        body: JSON.stringify({ md5 }),
        signal: AbortSignal.timeout ? AbortSignal.timeout(7000) : undefined,
      },
    );

    const payload = await bakongRes.json().catch(() => ({}));
    const paid = bakongRes.ok && Number(payload?.responseCode) === 0 && Boolean(payload?.data);

    return res.status(200).json({
      configured: true,
      paid,
      status: paid ? "paid" : "pending",
      md5,
      transaction: paid ? payload.data : null,
      message: payload?.responseMessage || (paid ? "Payment verified" : "Waiting for scan"),
    });
  } catch (err) {
    console.error("Bakong Open API request error:", err?.message);
    return res.status(502).json({
      configured: true,
      paid: false,
      status: "error",
      error: "Unable to reach Bakong API right now",
    });
  }
}

module.exports = handler;
module.exports.computeKhqrMd5 = computeKhqrMd5;
