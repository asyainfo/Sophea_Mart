// api/_security.js
// Shared zero-dependency security middleware for Vercel Serverless APIs (Sophea Mart + Sokleang Depot).
// Note: Leading underscore keeps this module private (not exposed as a public Vercel HTTP endpoint).

const crypto = require("crypto");

const rateLimitStore = new Map();
const MAX_RATE_KEYS = 2000;

function cleanEnvVar(val) {
  return (val || "")
    .toString()
    .trim()
    .replace(/^["']|["']$/g, "");
}

function safeTimingEqual(a, b) {
  const bufA = Buffer.from(String(a || ""), "utf8");
  const bufB = Buffer.from(String(b || ""), "utf8");
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function applySecurityHeaders(res) {
  if (!res || typeof res.setHeader !== "function") return;
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Robots-Tag", "noindex, nofollow, noarchive");
}

function getClientIp(req) {
  const xff = req?.headers?.["x-forwarded-for"] || req?.headers?.["X-Forwarded-For"] || "";
  if (typeof xff === "string" && xff.trim()) {
    return xff.split(",")[0].trim().slice(0, 64);
  }
  const realIp = req?.headers?.["x-real-ip"] || req?.socket?.remoteAddress || "unknown";
  return String(realIp).trim().slice(0, 64);
}

/**
 * Blocks cross-origin browser requests from unknown third-party sites (CSRF / token replay shield)
 * while allowing same-origin requests, sopheamart.store, *.vercel.app preview URLs, and localhost.
 */
function isAllowedRequestOrigin(req) {
  const origin = String(req?.headers?.origin || req?.headers?.Origin || "").trim();
  if (!origin) return true; // Non-browser / server-to-server requests (still protected by Bearer JWT)

  let parsed = null;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }

  const originHost = parsed.hostname.toLowerCase();
  const reqHostRaw = String(
    req?.headers?.["x-forwarded-host"] || req?.headers?.host || "",
  )
    .split(",")[0]
    .trim()
    .toLowerCase();
  const reqHost = reqHostRaw.replace(/:\d+$/, "");

  if (reqHost && originHost === reqHost) return true;
  if (
    originHost === "sopheamart.store" ||
    originHost === "www.sopheamart.store" ||
    originHost.endsWith(".sopheamart.store") ||
    originHost.endsWith(".vercel.app") ||
    originHost === "localhost" ||
    originHost === "127.0.0.1"
  ) {
    return true;
  }

  const extra = cleanEnvVar(process.env.ALLOWED_ORIGINS);
  if (extra) {
    const allowedList = extra
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (allowedList.includes(origin.toLowerCase()) || allowedList.includes(originHost)) {
      return true;
    }
  }
  return false;
}

/**
 * In-memory sliding-window rate limiter per client IP + route bucket.
 * Stops anonymous flood / credential stuffing / Telegram spam spikes on Vercel Free Tier.
 */
function checkRateLimit(bucketKey, { maxRequests = 30, windowMs = 60_000, nowMs = Date.now() } = {}) {
  const key = String(bucketKey || "global");
  if (rateLimitStore.size > MAX_RATE_KEYS) {
    for (const [k, entry] of rateLimitStore.entries()) {
      if (nowMs >= entry.resetAt) rateLimitStore.delete(k);
    }
  }

  let entry = rateLimitStore.get(key);
  if (!entry || nowMs >= entry.resetAt) {
    entry = { count: 1, resetAt: nowMs + windowMs };
    rateLimitStore.set(key, entry);
    return { allowed: true, remaining: Math.max(0, maxRequests - 1), retryAfterSec: 0 };
  }

  entry.count += 1;
  if (entry.count > maxRequests) {
    const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - nowMs) / 1000));
    return { allowed: false, remaining: 0, retryAfterSec };
  }
  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - entry.count),
    retryAfterSec: 0,
  };
}

function resetRateLimitStore() {
  rateLimitStore.clear();
}

function isStructurallyValidJwt(token) {
  const t = String(token || "").trim();
  if (!t || t.length < 24 || t.length > 4096) return false;
  const parts = t.split(".");
  if (parts.length !== 3) return false;
  return parts.every((p) => p.length > 0 && /^[A-Za-z0-9_-]+$/.test(p));
}

function parseJsonBodySafe(req, maxBytes = 8192) {
  const raw = req?.body;
  if (raw == null || raw === "") return { ok: true, body: {} };
  if (typeof raw === "string") {
    if (Buffer.byteLength(raw, "utf8") > maxBytes) {
      return { ok: false, status: 413, error: "Payload too large" };
    }
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return { ok: false, status: 400, error: "JSON body must be an object" };
      }
      return { ok: true, body: parsed };
    } catch {
      return { ok: false, status: 400, error: "Invalid JSON payload" };
    }
  }
  if (typeof raw === "object" && !Array.isArray(raw)) {
    const serializedLen = Buffer.byteLength(JSON.stringify(raw), "utf8");
    if (serializedLen > maxBytes) {
      return { ok: false, status: 413, error: "Payload too large" };
    }
    return { ok: true, body: raw };
  }
  return { ok: false, status: 400, error: "Unsupported request body" };
}

/**
 * Verifies a Supabase authenticated staff (admin or cashier) JWT against Supabase Auth + profiles.
 * Rejects anonymous keys, malformed tokens, expired sessions, and non-staff users (fail-closed).
 */
async function verifyStaffJwt(authHeader) {
  if (!authHeader || typeof authHeader !== "string" || !authHeader.startsWith("Bearer ")) {
    return { ok: false, status: 401, error: "Missing bearer token" };
  }

  const jwt = authHeader.slice(7).trim();
  if (!isStructurallyValidJwt(jwt)) {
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

  return { ok: true, userId, role, token: jwt };
}

module.exports = {
  cleanEnvVar,
  safeTimingEqual,
  applySecurityHeaders,
  getClientIp,
  isAllowedRequestOrigin,
  checkRateLimit,
  resetRateLimitStore,
  isStructurallyValidJwt,
  parseJsonBodySafe,
  verifyStaffJwt,
};
