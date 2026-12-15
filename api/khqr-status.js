// api/khqr-status.js
// Verifies a dynamic KHQR payload against the National Bank of Cambodia (Bakong) Open API.
// Requires a valid Supabase staff (admin/cashier) JWT. If BAKONG_API_TOKEN is not configured
// on Vercel yet, responds gracefully with { configured: false, paid: false } (manual mode).

const crypto = require("crypto");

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

function computeKhqrMd5(qrString) {
  return crypto.createHash("md5").update(String(qrString)).digest("hex");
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
    console.error("KHQR auth check failed:", err?.message);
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
