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

/**
 * Formats product `sizes` and `variants` fields to match the live PostgreSQL column types
 * (`text[]` array vs plain `text`), preventing `22P02: malformed array literal: ""` 400 errors.
 */
export function formatProductPayloadForDb(
  payload = {},
  caps = {},
  forceArrayTags = false,
) {
  const next = { ...payload };
  if (Object.prototype.hasOwnProperty.call(next, "sizes")) {
    next.sizes =
      forceArrayTags || caps?.sizes_is_array
        ? normalizeTagList(next.sizes)
        : normalizeTagText(next.sizes);
  }
  if (Object.prototype.hasOwnProperty.call(next, "variants")) {
    next.variants =
      forceArrayTags || caps?.variants_is_array
        ? normalizeTagList(next.variants)
        : normalizeTagText(next.variants);
  }
  return next;
}

export function extractMartCreditPhone(itemsDesc) {
  if (!itemsDesc || typeof itemsDesc !== "string") return "";
  const match = itemsDesc.match(/\[TEL:([^\]]+)\]/i);
  return match ? match[1].trim() : "";
}

export function stripMartCreditMeta(itemsDesc) {
  if (!itemsDesc || typeof itemsDesc !== "string") return "";
  return itemsDesc
    .replace(/\s*\[TEL:[^\]]+\]/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function composeMartCreditDesc(rawDesc = "", phone = "") {
  const cleanDesc = stripMartCreditMeta(rawDesc);
  const cleanPhone = String(phone || "").replace(/[\[\]]/g, "").trim();
  if (!cleanPhone) return cleanDesc;
  return cleanDesc ? `${cleanDesc} [TEL:${cleanPhone}]` : `[TEL:${cleanPhone}]`;
}

export function getMartCreditOverdueInfo(credit, todayKey = toCambodiaDateKey(new Date())) {
  const dueStr = credit?.due_date ? String(credit.due_date).trim().slice(0, 10) : "";
  if (credit?.status === "Paid") {
    return { isOverdue: false, overdueDays: 0, dueDate: dueStr, bucket: "paid" };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueStr) || !/^\d{4}-\d{2}-\d{2}$/.test(todayKey)) {
    return { isOverdue: false, overdueDays: 0, dueDate: dueStr, bucket: "upcoming" };
  }
  const diffDays = Math.round(
    (new Date(`${todayKey}T00:00:00`).getTime() - new Date(`${dueStr}T00:00:00`).getTime()) /
      86400000,
  );
  if (diffDays > 0) {
    return { isOverdue: true, overdueDays: diffDays, dueDate: dueStr, bucket: "overdue" };
  }
  if (diffDays === 0) {
    return { isOverdue: false, overdueDays: 0, dueDate: dueStr, bucket: "due_today" };
  }
  return { isOverdue: false, overdueDays: 0, dueDate: dueStr, bucket: "upcoming" };
}

export function groupMartCreditsByCustomer(
  credits = [],
  todayKey = toCambodiaDateKey(new Date()),
) {
  const map = new Map();
  for (const c of credits || []) {
    if (!c) continue;
    const displayName = String(c.customer_name || "Walk-in").trim() || "Walk-in";
    const key = displayName.toLowerCase();
    const phone = extractMartCreditPhone(c.items_desc);
    const amount = Math.max(0, Number(c.total_usd || 0));
    const overdueInfo = getMartCreditOverdueInfo(c, todayKey);

    if (!map.has(key)) {
      map.set(key, {
        key,
        customerName: displayName,
        phone: phone || "",
        unpaidTotalUsd: 0,
        paidTotalUsd: 0,
        unpaidCount: 0,
        paidCount: 0,
        overdueCount: 0,
        maxOverdueDays: 0,
        nearestDueDate: "",
        latestActivityAt: c.created_at || "",
        records: [],
      });
    }

    const group = map.get(key);
    if (!group.phone && phone) group.phone = phone;
    if (c.created_at && (!group.latestActivityAt || c.created_at > group.latestActivityAt)) {
      group.latestActivityAt = c.created_at;
    }

    if (c.status === "Paid") {
      group.paidTotalUsd = Math.round((group.paidTotalUsd + amount) * 100) / 100;
      group.paidCount += 1;
    } else {
      group.unpaidTotalUsd = Math.round((group.unpaidTotalUsd + amount) * 100) / 100;
      group.unpaidCount += 1;
      if (overdueInfo.isOverdue) {
        group.overdueCount += 1;
        group.maxOverdueDays = Math.max(group.maxOverdueDays, overdueInfo.overdueDays);
      }
      if (
        overdueInfo.dueDate &&
        (!group.nearestDueDate || overdueInfo.dueDate < group.nearestDueDate)
      ) {
        group.nearestDueDate = overdueInfo.dueDate;
      }
    }

    group.records.push({
      ...c,
      phone,
      cleanDesc: stripMartCreditMeta(c.items_desc),
      overdueInfo,
    });
  }

  return Array.from(map.values()).sort((a, b) => {
    if (b.unpaidTotalUsd !== a.unpaidTotalUsd) return b.unpaidTotalUsd - a.unpaidTotalUsd;
    if (b.maxOverdueDays !== a.maxOverdueDays) return b.maxOverdueDays - a.maxOverdueDays;
    return String(b.latestActivityAt || "").localeCompare(String(a.latestActivityAt || ""));
  });
}

/**
 * Pure calculator for Sophea Mart Bulk Category Price Updates (USD amount or Percent + rounding).
 * Also supports proportional wholesale `case_price` updates and detects below-cost margin alerts.
 */
export function computeMartBulkPriceUpdates(
  products = [],
  {
    category = "All",
    mode = "amount_usd", // "amount_usd" | "percent"
    value = 0,
    roundingStep = 0.05,
    includeCasePrice = true,
  } = {},
) {
  const numVal = Number(value);
  if (!Number.isFinite(numVal) || numVal === 0) {
    return { updates: [], affectedCount: 0, belowCostCount: 0 };
  }

  const safeStep = Number(roundingStep) > 0 ? Number(roundingStep) : 0.01;
  const roundToStep = (raw) => {
    const clamped = Math.max(0.05, raw);
    const rounded = Math.round(clamped / safeStep) * safeStep;
    return Math.max(0.05, Math.round(rounded * 100) / 100);
  };

  const updates = [];
  let belowCostCount = 0;

  for (const p of products || []) {
    if (!p?.id) continue;
    if (category && category !== "All") {
      const cat = String(p.category || "").trim() || "__uncategorized__";
      if (cat !== category) continue;
    }

    const oldPrice = Math.max(0, Number(p.price || 0));
    if (oldPrice <= 0 && mode === "percent") continue;

    const rawNext =
      mode === "percent" ? oldPrice * (1 + numVal / 100) : oldPrice + numVal;
    const nextPrice = roundToStep(rawNext);
    const deltaUsd = Math.round((nextPrice - oldPrice) * 100) / 100;

    let nextCasePrice = null;
    const oldCasePrice =
      p.case_price !== null && p.case_price !== undefined && Number(p.case_price) > 0
        ? Number(p.case_price)
        : null;
    const packQty = Math.max(1, Number(p.case_pack_qty || 1));

    if (includeCasePrice && oldCasePrice !== null && packQty > 1) {
      const rawCase =
        mode === "percent"
          ? oldCasePrice * (1 + numVal / 100)
          : oldCasePrice + numVal * packQty;
      nextCasePrice = roundToStep(rawCase);
    }

    const priceChanged = Math.abs(nextPrice - oldPrice) >= 0.005;
    const caseChanged =
      nextCasePrice !== null && Math.abs(nextCasePrice - oldCasePrice) >= 0.005;
    if (!priceChanged && !caseChanged) continue;

    const cost = Number(p.cost_price || 0);
    const isBelowCost = cost > 0 && nextPrice < cost;
    if (isBelowCost) belowCostCount += 1;

    updates.push({
      id: p.id,
      name: p.name || `#${p.id}`,
      category: p.category || "",
      costPrice: cost > 0 ? cost : null,
      oldPrice,
      nextPrice,
      deltaUsd,
      oldCasePrice,
      nextCasePrice: caseChanged ? nextCasePrice : null,
      isBelowCost,
    });
  }

  return {
    updates,
    affectedCount: updates.length,
    belowCostCount,
  };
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

const KM_MONTH_NAMES = [
  "មករា",
  "កុម្ភៈ",
  "មីនា",
  "មេសា",
  "ឧសភា",
  "មិថុនា",
  "កក្កដា",
  "សីហា",
  "កញ្ញា",
  "តុលា",
  "វិច្ឆិកា",
  "ធ្នូ",
];

export function formatCambodiaDateTime(dateInput, lang = "en") {
  try {
    const d = dateInput ? new Date(dateInput) : new Date();
    if (Number.isNaN(d.getTime())) return "";
    if (String(lang || "").toLowerCase().startsWith("km")) {
      const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Phnom_Penh",
        day: "numeric",
        month: "numeric",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).formatToParts(d);
      const get = (t) => parts.find((p) => p.type === t)?.value || "";
      const mIdx = Math.max(0, Math.min(11, Number(get("month") || 1) - 1));
      return `${get("day")} ${KM_MONTH_NAMES[mIdx]} ${get("year")} • ${get("hour")}:${get("minute")}`;
    }
    return d.toLocaleString("en-US", {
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

const CLEARANCE_TAG_REGEX = /\s*\[CLEARANCE:(\d+(?:\.\d+)?)(?::(\d+(?:\.\d+)?))?\]/gi;

/**
 * Strips internal `[CLEARANCE:<originalPrice>:<pct>]` tag from user-visible descriptions.
 */
export function stripClearanceMeta(description) {
  if (!description || typeof description !== "string") return "";
  return description
    .replace(CLEARANCE_TAG_REGEX, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/**
 * Parses clearance original-price metadata from a product without requiring any SQL schema migration.
 * Automatically deactivates if the current price was raised back to or above the original price.
 */
export function extractClearanceDiscount(product) {
  const currentPrice = Math.max(
    0,
    Math.round(Number(product?.price ?? product?.price_usd ?? 0) * 100) / 100,
  );
  const desc = typeof product?.description === "string" ? product.description : "";
  const match = desc.match(/\[CLEARANCE:(\d+(?:\.\d+)?)(?::(\d+(?:\.\d+)?))?\]/i);
  if (!match) {
    return {
      isDiscounted: false,
      originalPrice: currentPrice,
      currentPrice,
      discountPct: 0,
      savedUsd: 0,
    };
  }
  const originalPrice = Math.round((parseFloat(match[1]) || 0) * 100) / 100;
  if (!Number.isFinite(originalPrice) || originalPrice <= currentPrice + 0.005) {
    return {
      isDiscounted: false,
      originalPrice: currentPrice,
      currentPrice,
      discountPct: 0,
      savedUsd: 0,
    };
  }
  const savedUsd = Math.round((originalPrice - currentPrice) * 100) / 100;
  const computedPct = Math.max(
    1,
    Math.min(99, Math.round(((originalPrice - currentPrice) / originalPrice) * 100)),
  );
  return {
    isDiscounted: true,
    originalPrice,
    currentPrice,
    discountPct: computedPct,
    savedUsd,
  };
}

/**
 * Attaches `[CLEARANCE:<origPrice>:<pct>]` cleanly onto a product description, preserving
 * the true original price even if a clearance markdown is applied multiple times.
 */
export function attachClearanceMeta(description = "", originalPrice = 0, discountPct = 0) {
  const clean = stripClearanceMeta(description);
  const existing = extractClearanceDiscount({ description, price: 0 });
  const trueOrig = Math.max(
    existing.isDiscounted ? existing.originalPrice : 0,
    Math.round((Number(originalPrice) || 0) * 100) / 100,
  );
  if (!Number.isFinite(trueOrig) || trueOrig <= 0) return clean;
  const pct = Math.max(1, Math.min(99, Math.round(Number(discountPct) || 0)));
  const tag = `[CLEARANCE:${trueOrig.toFixed(2)}:${pct}]`;
  return clean ? `${clean} ${tag}` : tag;
}

/**
 * Keeps or removes clearance metadata when an admin edits a product's price or description.
 */
export function reconcileClearanceDescription(rawDescription = "", previousProduct = null, nextPrice = 0) {
  const clean = stripClearanceMeta(rawDescription);
  if (!previousProduct) return clean;
  const prev = extractClearanceDiscount(previousProduct);
  const safeNext = Math.max(0, Math.round((Number(nextPrice) || 0) * 100) / 100);
  if (!prev.isDiscounted || safeNext <= 0 || safeNext >= prev.originalPrice - 0.005) {
    return clean;
  }
  const nextPct = Math.max(
    1,
    Math.min(99, Math.round(((prev.originalPrice - safeNext) / prev.originalPrice) * 100)),
  );
  return attachClearanceMeta(clean, prev.originalPrice, nextPct);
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
