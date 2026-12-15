const ALLOWED_IMAGE_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
]);

const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10MB max raw upload before compression

export function validateImageFile(file) {
  if (!file) return { valid: false, error: "No file selected." };
  if (!ALLOWED_IMAGE_MIME_TYPES.has((file.type || "").toLowerCase())) {
    return {
      valid: false,
      error: "Only JPG, PNG, WebP, or GIF images are allowed.",
    };
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return {
      valid: false,
      error: "Image is too large (max 10MB).",
    };
  }
  return { valid: true, error: null };
}

export function sanitizeText(value, maxLen = 240) {
  return String(value ?? "")
    .replace(/[\u0000-\u001F\u007F]/g, "")
    .trim()
    .slice(0, maxLen);
}

// Neutralizes Excel/Google Sheets CSV formula injection (=, +, -, @, tab, CR)
export function sanitizeCsvCell(value) {
  const str = String(value ?? "").replace(/"/g, '""');
  const trimmedStart = str.replace(/^\s+/, "");
  const needsEscape = /^[=+\-@\t\r]/.test(trimmedStart);
  return `"${needsEscape ? `'${str}` : str}"`;
}

// Lightweight local session audit trail (non-sensitive operational log)
const AUDIT_KEY = "sophea_admin_audit_v2";
const MAX_AUDIT_ITEMS = 60;

export function recordAdminActivity(action, summary, actorEmail = "") {
  try {
    const existing = JSON.parse(sessionStorage.getItem(AUDIT_KEY) || "[]");
    const entry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      at: new Date().toISOString(),
      action,
      summary: sanitizeText(summary, 180),
      actor: sanitizeText(actorEmail, 100),
    };
    const next = [entry, ...(Array.isArray(existing) ? existing : [])].slice(
      0,
      MAX_AUDIT_ITEMS,
    );
    sessionStorage.setItem(AUDIT_KEY, JSON.stringify(next));
    window.dispatchEvent(new Event("admin-audit-updated"));
  } catch {
    // Ignore storage quota errors
  }
}

export function getAdminActivityLog() {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(AUDIT_KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function clearAdminActivityLog() {
  try {
    sessionStorage.removeItem(AUDIT_KEY);
    window.dispatchEvent(new Event("admin-audit-updated"));
  } catch {
    // Ignore storage errors
  }
}
