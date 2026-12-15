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
