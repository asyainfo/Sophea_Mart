// src/services/telegram.js
// High-security relay: never stores or reads Telegram bot tokens in client-side code.
import { supabase } from "./supabase";

const escapeHtml = (str) =>
  String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const stripHtml = (str) => String(str ?? "").replace(/<[^>]*>/g, "");

export function formatOrderTelegramMessage({
  orderId,
  customerName = "Walk-in Customer",
  dateFormatted,
  totalUsd = 0,
  totalKhr = 0,
  itemCount = 1,
  paymentMethod,
  bankName,
  phoneNumber,
  receiptUrl,
  items = [],
}) {
  const usdFormatted = Number(totalUsd || 0).toFixed(2);
  const khrFormatted = Math.round(Number(totalKhr || 0)).toLocaleString("en-US");
  const dateStr =
    dateFormatted ||
    new Date().toLocaleString("en-US", {
      timeZone: "Asia/Phnom_Penh",
      dateStyle: "medium",
      timeStyle: "short",
    });

  const lines = [
    "🧾 <b>SOPHEA MART — Order Update</b>",
    "----------------------------------------",
    `🆔 Order ID: <b>${escapeHtml(orderId || "N/A")}</b>`,
    `👤 Staff/Customer: ${escapeHtml(customerName)}`,
    `📅 Date: ${escapeHtml(dateStr)}`,
  ];

  if (paymentMethod) {
    const methodLabel =
      paymentMethod === "bank"
        ? `Bank Transfer${bankName ? ` (${escapeHtml(bankName)})` : ""}`
        : "Cash";
    lines.push(`💳 Payment: <b>${methodLabel}</b>`);
  }

  if (phoneNumber) {
    lines.push(`📞 Phone: <b>${escapeHtml(phoneNumber)}</b>`);
  }

  lines.push("");
  lines.push(`💵 Total: <b>$${usdFormatted} (${khrFormatted}៛)</b>`);
  lines.push(`📦 Items: ${Number(itemCount || 1)}`);

  if (Array.isArray(items) && items.length > 0) {
    lines.push("");
    lines.push("📋 <b>Items:</b>");
    items.slice(0, 20).forEach((item) => {
      const qty = Number(item?.quantity ?? item?.qty ?? 1);
      const price = Number(item?.price || 0);
      const lineTotal = (price * qty).toFixed(2);
      const itemName = escapeHtml(item?.name || item?.product_name || "Item");
      lines.push(`  • ${itemName} ×${qty} ($${lineTotal})`);
    });
    if (items.length > 20) {
      lines.push(`  • ...+${items.length - 20} more`);
    }
  }

  if (receiptUrl) {
    const safeUrl = String(receiptUrl).trim().replace(/"/g, "%22");
    lines.push("");
    lines.push(`🖼 <a href="${safeUrl}">View Receipt</a>`);
  }

  return lines.join("\n");
}

export async function sendTelegramNotification(payloadOrText, parseMode = "HTML") {
  if (!payloadOrText) return false;

  const rawText =
    typeof payloadOrText === "object"
      ? formatOrderTelegramMessage(payloadOrText)
      : String(payloadOrText);

  const trimmed = rawText.trim();
  if (!trimmed) return false;

  const finalMessage =
    trimmed.length > 3900
      ? `${stripHtml(trimmed).slice(0, 3900)}\n...(truncated)`
      : trimmed;

  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();

    const accessToken = session?.access_token;
    if (!accessToken) {
      return false;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);

    try {
      const response = await fetch("/api/send-telegram", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          message: finalMessage,
          parse_mode: trimmed.length > 3900 ? undefined : parseMode,
        }),
        keepalive: true,
        signal: controller.signal,
      });

      if (!response.ok) return false;
      const result = await response.json();
      return Boolean(result?.success || result?.ok);
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return false;
  }
}

export const sendOrderNotification = sendTelegramNotification;
export const sendTelegramAlert = sendTelegramNotification;
