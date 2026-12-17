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
  customerName = "អតិថិជនទូទៅ",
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
    "🛒 <b>[SOPHEA MART] — បច្ចុប្បន្នភាពការបញ្ជាទិញ</b>",
    "----------------------------------------",
    `🆔 លេខកូដវិក្កយបត្រ៖ <b>${escapeHtml(orderId || "N/A")}</b>`,
    `👤 បុគ្គលិក / អតិថិជន៖ ${escapeHtml(customerName)}`,
    `📅 កាលបរិច្ឆេទ៖ ${escapeHtml(dateStr)}`,
  ];

  if (paymentMethod) {
    const methodLabel =
      paymentMethod === "bank"
        ? `ធនាគារ / KHQR${bankName ? ` (${escapeHtml(bankName)})` : ""}`
        : paymentMethod === "credit"
          ? "កត់ជំពាក់"
          : "សាច់ប្រាក់";
    lines.push(`💳 វិធីទូទាត់៖ <b>${methodLabel}</b>`);
  }

  if (phoneNumber) {
    lines.push(`📞 លេខទូរស័ព្ទ៖ <b>${escapeHtml(phoneNumber)}</b>`);
  }

  lines.push("");
  lines.push(`💵 សរុបទឹកប្រាក់៖ <b>$${usdFormatted} (៛${khrFormatted})</b>`);
  lines.push(`📦 ចំនួនទំនិញ៖ ${Number(itemCount || 1)} មុខ`);

  if (Array.isArray(items) && items.length > 0) {
    lines.push("");
    lines.push("📋 <b>បញ្ជីទំនិញ៖</b>");
    items.slice(0, 20).forEach((item) => {
      const qty = Number(item?.quantity ?? item?.qty ?? 1);
      const price = Number(item?.price || 0);
      const lineTotal = (price * qty).toFixed(2);
      const itemName = escapeHtml(item?.name || item?.product_name || "ទំនិញ");
      lines.push(`  • ${itemName} ×${qty} ($${lineTotal})`);
    });
    if (items.length > 20) {
      lines.push(`  • ...និង ${items.length - 20} មុខទៀត`);
    }
  }

  if (receiptUrl) {
    const safeUrl = String(receiptUrl).trim().replace(/"/g, "%22");
    lines.push("");
    lines.push(`🖼 <a href="${safeUrl}">មើលរូបភាពវិក្កយបត្រ</a>`);
  }

  return lines.join("\n");
}

async function postTelegramPayload(payload) {
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();

    let accessToken = session?.access_token;
    if (!accessToken) {
      return { ok: false, status: 401, error: "Not signed in (no session token)" };
    }

    const sendOnce = async (token) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7000);
      try {
        const response = await fetch("/api/send-telegram", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(payload),
          keepalive: true,
          signal: controller.signal,
        });
        const data = await response.json().catch(() => ({}));
        return { response, data };
      } finally {
        clearTimeout(timer);
      }
    };

    let { response, data } = await sendOnce(accessToken);

    // Retry once if JWT expired and refresh succeeds
    if (response.status === 401) {
      const refreshed = await supabase.auth.refreshSession().catch(() => null);
      const freshToken = refreshed?.data?.session?.access_token;
      if (freshToken && freshToken !== accessToken) {
        ({ response, data } = await sendOnce(freshToken));
      }
    }

    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        error:
          data?.error ||
          (response.status === 404
            ? "Telegram API (/api/send-telegram) ដំណើរការលើ Vercel (sopheamart.store) មិនដំណើរការលើ localhost ទេ"
            : `HTTP ${response.status}`),
      };
    }

    const ok = Boolean(data?.success || data?.ok || data?.configured);
    return {
      ok,
      status: response.status,
      error: ok ? null : data?.error || "Telegram dispatch failed",
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error:
        err?.name === "AbortError"
          ? "Telegram request timed out"
          : err?.message || "Network error contacting /api/send-telegram",
    };
  }
}

export async function sendTelegramDetailed(payloadOrText, parseMode = "HTML") {
  if (!payloadOrText) {
    return { ok: false, status: 400, error: "Empty Telegram payload" };
  }

  const rawText =
    typeof payloadOrText === "object"
      ? formatOrderTelegramMessage(payloadOrText)
      : String(payloadOrText);

  const trimmed = rawText.trim();
  if (!trimmed) {
    return { ok: false, status: 400, error: "Empty Telegram message" };
  }

  const finalMessage =
    trimmed.length > 3900
      ? `${stripHtml(trimmed).slice(0, 3900)}\n...(truncated)`
      : trimmed;

  return postTelegramPayload({
    message: finalMessage,
    parse_mode: trimmed.length > 3900 ? undefined : parseMode,
  });
}

export async function checkTelegramConfig() {
  return postTelegramPayload({ checkOnly: true });
}

export async function sendTelegramNotification(payloadOrText, parseMode = "HTML") {
  const res = await sendTelegramDetailed(payloadOrText, parseMode);
  return Boolean(res.ok);
}

export const sendOrderNotification = sendTelegramNotification;
export const sendTelegramAlert = sendTelegramNotification;
