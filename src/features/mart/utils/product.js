export function normalizeImageUrl(productOrUrl) {
  const raw =
    typeof productOrUrl === "string"
      ? productOrUrl
      : productOrUrl?.image || productOrUrl?.image_url || "";
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";

  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith("javascript:") ||
    lower.startsWith("data:text/html") ||
    lower.startsWith("vbscript:")
  ) {
    return "";
  }

  if (
    lower.startsWith("https://") ||
    lower.startsWith("http://") ||
    lower.startsWith("blob:") ||
    lower.startsWith("data:image/") ||
    trimmed.startsWith("/")
  ) {
    return trimmed;
  }

  return `/${trimmed}`;
}

export function normalizeTagList(value) {
  if (Array.isArray(value)) {
    return value.map((v) => String(v ?? "").trim()).filter(Boolean);
  }
  if (typeof value === "string") {
    return value
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean);
  }
  if (value === null || value === undefined) return [];
  const str = String(value).trim();
  return str ? [str] : [];
}

export function normalizeTagText(value) {
  return normalizeTagList(value).join(", ");
}

export function getStockHealth(product) {
  const qty = Math.max(0, Number(product?.stock ?? 0) || 0);
  const inStock = product?.in_stock !== false;

  if (!inStock) {
    return { status: "hidden", qty, isVisible: false };
  }
  if (qty <= 0) {
    return { status: "out", qty, isVisible: true };
  }
  if (qty < 5) {
    return { status: "low", qty, isVisible: true };
  }
  return { status: "healthy", qty, isVisible: true };
}

export function getProfitMetrics(price, costPrice) {
  const sell = Number(price || 0);
  const cost = Number(costPrice);
  if (!Number.isFinite(cost) || cost <= 0) {
    return { hasCost: false, cost: 0, profit: 0, marginPct: 0, isLoss: false };
  }
  const profit = Math.round((sell - cost) * 100) / 100;
  const marginPct = sell > 0 ? Math.round((profit / sell) * 1000) / 10 : 0;
  return {
    hasCost: true,
    cost,
    profit,
    marginPct,
    isLoss: profit < 0,
  };
}

export function getExpiryHealth(expiryDate) {
  if (!expiryDate) {
    return { hasExpiry: false, status: "none", daysLeft: null, formatted: "" };
  }
  const parsed = new Date(`${String(expiryDate).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) {
    return { hasExpiry: false, status: "none", daysLeft: null, formatted: "" };
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diffDays = Math.round((parsed.getTime() - today.getTime()) / 86400000);
  const formatted = String(expiryDate).slice(0, 10);

  if (diffDays <= 0) {
    return { hasExpiry: true, status: "expired", daysLeft: diffDays, formatted };
  }
  if (diffDays <= 30) {
    return { hasExpiry: true, status: "soon", daysLeft: diffDays, formatted };
  }
  return { hasExpiry: true, status: "ok", daysLeft: diffDays, formatted };
}

export function toCambodiaDateKey(dateInput) {
  try {
    const d = dateInput ? new Date(dateInput) : new Date();
    return d.toLocaleDateString("en-CA", { timeZone: "Asia/Phnom_Penh" });
  } catch {
    return "";
  }
}

export function extractLinkedOrderId(itemsDesc) {
  if (!itemsDesc || typeof itemsDesc !== "string") return null;
  const match = itemsDesc.match(/\[([A-Za-z]+-[A-Za-z0-9-]+)\]/);
  return match ? match[1].trim() : null;
}

export function formatCambodiaDateTime(dateInput, lang = "en") {
  try {
    const d = dateInput ? new Date(dateInput) : new Date();
    return d.toLocaleString(lang?.startsWith("km") ? "km-KH" : "en-US", {
      timeZone: "Asia/Phnom_Penh",
      dateStyle: "medium",
      timeStyle: "short",
    });
  } catch {
    return "";
  }
}

/**
 * Compute a clean retail clearance price after applying a percentage discount.
 * Rounds down/nearest to `step` (default $0.05) so cashier prices stay clean in USD & KHR.
 */
export function computeClearancePrice(currentPrice, discountPct, step = 0.05) {
  const price = Math.max(0, Number(currentPrice || 0));
  const pct = Math.min(90, Math.max(0, Number(discountPct || 0)));
  if (price <= 0) return 0;
  const raw = price * (1 - pct / 100);
  const safeStep = Number(step) > 0 ? Number(step) : 0.01;
  const rounded = Math.round(raw / safeStep) * safeStep;
  return Math.max(0.05, Math.round(rounded * 100) / 100);
}

/**
 * Categorize Sophea Mart products into actionable clearance buckets:
 *  - expired: expiry_date <= today (should be hidden from active POS/catalog immediately)
 *  - urgent7d: expiring within 1..7 days (recommend -30% to -50% fast markdown)
 *  - soon30d: expiring within 8..30 days (recommend -15% to -25% markdown)
 *  - slowMovers: visible products with stock >= slowStockThreshold and 0 sales in recent 30 days
 */
export function computeMartExpiryAndSlowMovers({
  products = [],
  recentSoldProductIds = null,
  slowStockThreshold = 10,
} = {}) {
  const soldSet =
    recentSoldProductIds instanceof Set
      ? recentSoldProductIds
      : new Set(Array.isArray(recentSoldProductIds) ? recentSoldProductIds : []);
  const hasSalesLookup = recentSoldProductIds !== null && recentSoldProductIds !== undefined;

  const expired = [];
  const urgent7d = [];
  const soon30d = [];
  const slowMovers = [];

  for (const p of products || []) {
    if (!p) continue;
    const stock = Math.max(0, Number(p.stock ?? 0) || 0);
    const isVisible = p.in_stock !== false;
    const exp = getExpiryHealth(p.expiry_date);
    const price = Number(p.price || 0);
    const cost = Number(p.cost_price || 0);
    const stockValueUsd = Math.round(stock * (cost > 0 ? cost : price) * 100) / 100;

    if (exp.hasExpiry && exp.status === "expired") {
      expired.push({
        ...p,
        expiryHealth: exp,
        stockValueUsd,
        suggestedDiscountPct: 50,
      });
      continue;
    }

    if (exp.hasExpiry && exp.status === "soon") {
      if (exp.daysLeft <= 7) {
        urgent7d.push({
          ...p,
          expiryHealth: exp,
          stockValueUsd,
          suggestedDiscountPct: 30,
        });
      } else {
        soon30d.push({
          ...p,
          expiryHealth: exp,
          stockValueUsd,
          suggestedDiscountPct: 15,
        });
      }
      continue;
    }

    if (
      hasSalesLookup &&
      isVisible &&
      stock >= Math.max(1, Number(slowStockThreshold || 10)) &&
      !soldSet.has(String(p.id)) &&
      !soldSet.has(Number(p.id))
    ) {
      slowMovers.push({
        ...p,
        expiryHealth: exp,
        stockValueUsd,
        suggestedDiscountPct: 15,
      });
    }
  }

  expired.sort((a, b) => (a.expiryHealth.daysLeft ?? 0) - (b.expiryHealth.daysLeft ?? 0));
  urgent7d.sort((a, b) => (a.expiryHealth.daysLeft ?? 0) - (b.expiryHealth.daysLeft ?? 0));
  soon30d.sort((a, b) => (a.expiryHealth.daysLeft ?? 0) - (b.expiryHealth.daysLeft ?? 0));
  slowMovers.sort((a, b) => b.stockValueUsd - a.stockValueUsd);

  const expiringSoon = [...urgent7d, ...soon30d];
  const atRiskValueUsd =
    Math.round(
      [...expired, ...expiringSoon].reduce((sum, item) => sum + item.stockValueUsd, 0) * 100,
    ) / 100;

  return {
    expired,
    urgent7d,
    soon30d,
    expiringSoon,
    slowMovers,
    atRiskValueUsd,
    actionableCount: expired.length + expiringSoon.length,
  };
}
