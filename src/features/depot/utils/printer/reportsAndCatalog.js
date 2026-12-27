import { fmt, fmtKHR, getRuntimeExchangeRate } from "../../../../shared/utils/currency.js";
import { escapePrintHtml, printHtmlIsolated } from "../../../../shared/utils/thermalPrinter.js";
import { formatCambodiaDateTime } from "../../../mart/utils/product.js";
import { round2 } from "../depot.js";
import { formatKhmerDateTime, khName, khUnit, escTg, buildDepotDocCss, resolvePrintFontScale, getHeaderInfo } from "./common.js";

export function formatDepotDailyClosingTelegram({ dateKey, stats, depotSettings = null }) {
  const info = getHeaderInfo(depotSettings);
  const lines = [
    `🏗️ <b>[ដេប៉ូ សុខលាង • SOKLEANG DEPOT] — របាយការណ៍បិទបញ្ជីប្រចាំថ្ងៃ</b>`,
    `📅 កាលបរិច្ឆេទ៖ <b>${escTg(dateKey)}</b> (ភ្នំពេញ)`,
    `📞 ទូរស័ព្ទ៖ ${escTg(info.phone)}`,
    `----------------------------------------`,
    `💵 ការលក់ថ្ងៃនេះ៖ <b>${fmt(stats.todaySalesUsd)}</b> (${fmtKHR(stats.todaySalesUsd)})`,
    `🧾 វិក្កយបត្រថ្មីថ្ងៃនេះ៖ <b>${stats.todayOrdersCount}</b>`,
    `💰 ប្រមូលប្រាក់បានថ្ងៃនេះ៖ <b>${fmt(stats.todayCollectedUsd)}</b>`,
    `  • សាច់ប្រាក់៖ ${fmt(stats.todayCashUsd)}`,
    `  • ធនាគារ / KHQR៖ ${fmt(stats.todayBankUsd)}`,
    Number(stats.todayExpensesUsd || 0) > 0
      ? `⛽ ចំណាយដេប៉ូថ្ងៃនេះ៖ <b>-${fmt(stats.todayExpensesUsd)}</b>`
      : null,
    `----------------------------------------`,
    `💳 បំណុលមេជាងមិនទាន់សងសរុប៖ <b>${fmt(stats.totalReceivablesUsd)}</b>`,
    `🚚 វិក្កយបត្រកំពុងរង់ចាំដឹក៖ <b>${stats.pendingDeliveriesCount}</b>`,
    `⚠️ សម្ភារៈស្តុកទាប / អស់ស្តុក៖ <b>${stats.lowOrOutCount} មុខ</b>`,
  ].filter(Boolean);
  return lines.join("\n");
}

/**
 * Prints an Executive A4 Financial Profit & Loss Report for Sokleang Depot.
 */
export function printDepotFinancialReport({
  periodLabel = "",
  analytics = {},
  stockStats = {},
  depotSettings = null,
} = {}) {
  const info = getHeaderInfo(depotSettings);
  const rate = getRuntimeExchangeRate();
  const fmtSigned = (v) => {
    const n = Number(v || 0);
    return n < 0 ? `-${fmt(Math.abs(n))}` : fmt(n);
  };

  const topMatRows = (analytics.topMaterials || [])
    .map(
      (m, i) => `
      <tr>
        <td class="center">${i + 1}</td>
        <td><strong>${escapePrintHtml(m.name)}</strong></td>
        <td class="num">${round2(m.baseQty ?? m.qty ?? 0)} ${escapePrintHtml(m.baseUnit || m.unit || "")}</td>
        <td class="num"><strong>${fmt(m.revenueUsd)}</strong></td>
        <td class="num" style="color:${Number(m.profitUsd || 0) < 0 ? "#b91c1c" : "#047857"}">${fmtSigned(m.profitUsd || 0)}</td>
      </tr>`,
    )
    .join("");

  const topCustRows = (analytics.topCustomers || [])
    .map(
      (c, i) => `
      <tr>
        <td class="center">${i + 1}</td>
        <td><strong>${escapePrintHtml(c.name)}</strong>${c.phone ? ` <span class="sub">(${escapePrintHtml(c.phone)})</span>` : ""}</td>
        <td class="center">${c.ordersCount ?? c.orders ?? 0}</td>
        <td class="num"><strong>${fmt(c.billedUsd ?? c.salesUsd ?? 0)}</strong></td>
        <td class="num" style="color:${Number(c.unpaidUsd ?? c.dueUsd ?? 0) > 0 ? "#b91c1c" : "#047857"}">${fmt(c.unpaidUsd ?? c.dueUsd ?? 0)}</td>
      </tr>`,
    )
    .join("");

  const html = `
    <div class="doc">
      <div class="head">
        <div>
          <div class="brand">${escapePrintHtml(info.nameKm)}</div>
          <div class="sub">${escapePrintHtml(info.nameEn)} • ${escapePrintHtml(info.address)}</div>
          <div class="sub">ទូរស័ព្ទ៖ ${escapePrintHtml(info.phone)}</div>
        </div>
        <div>
          <div class="doc-title">របាយការណ៍ហិរញ្ញវត្ថុ & ចំណេញ-ខាត (P&amp;L)</div>
          <div class="doc-code">${escapePrintHtml(periodLabel || "All Time")}</div>
          <div class="sub" style="text-align:right">${escapePrintHtml(formatCambodiaDateTime(new Date().toISOString(), "en"))}</div>
        </div>
      </div>

      <div class="meta-grid">
        <div>
          <div><strong>វិក្កយបត្រលក់៖</strong> ${analytics.invoicesCount || 0} វិក្កយបត្រ</div>
          <div><strong>ប្រាក់ប្រមូលបានសរុប៖</strong> ${fmt(analytics.collectedUsd || 0)} (សាច់ប្រាក់ ${fmt(analytics.cashUsd || 0)} • ធនាគារ ${fmt(analytics.bankUsd || 0)})</div>
        </div>
        <div>
          <div><strong>តម្លៃស្តុកក្នុងដេប៉ូ (ថ្លៃដើម)៖</strong> ${fmt(stockStats.stockCostValue || 0)} (${stockStats.materialsCount || 0} មុខ)</div>
          <div><strong>បំណុលមេជាងមិនទាន់សង៖</strong> ${fmt(stockStats.totalReceivablesUsd || 0)} • <strong>ជំពាក់រោងចក្រ៖</strong> ${fmt(stockStats.totalSupplierPayable || 0)}</div>
        </div>
      </div>

      <h3 style="margin:12px 0 4px;font-size:12.5px">១. តារាងចំណេញ-ខាត (Profit &amp; Loss Statement)</h3>
      <table>
        <thead>
          <tr>
            <th>បរិយាយ (Line Item)</th>
            <th class="num">ទឹកប្រាក់ ($ USD)</th>
            <th class="num">គិតជារៀល (KHR)</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td><strong>ការលក់សរុប (Total Sales Revenue)</strong></td>
            <td class="num"><strong>${fmt(analytics.salesUsd || 0)}</strong></td>
            <td class="num">${fmtKHR(analytics.salesUsd || 0, rate)}</td>
          </tr>
          <tr>
            <td>ដក៖ ថ្លៃដើមទំនិញលក់ (Cost of Goods Sold)</td>
            <td class="num">-${fmt(analytics.costUsd || 0)}</td>
            <td class="num">-${fmtKHR(analytics.costUsd || 0, rate)}</td>
          </tr>
          <tr style="background:#f8fafc">
            <td><strong>ចំណេញដុល (Gross Profit • Margin ${analytics.grossMarginPct || 0}%)</strong></td>
            <td class="num" style="font-weight:800;color:${(analytics.grossProfitUsd || 0) < 0 ? "#b91c1c" : "#047857"}">${fmtSigned(analytics.grossProfitUsd || 0)}</td>
            <td class="num">${fmtKHR(Math.abs(analytics.grossProfitUsd || 0), rate)}</td>
          </tr>
          <tr>
            <td>ដក៖ ចំណាយប្រតិបត្តិការដេប៉ូ (Operating Expenses: Fuel, Labor, Truck)</td>
            <td class="num" style="color:#b91c1c">-${fmt(analytics.expensesUsd || 0)}</td>
            <td class="num">-${fmtKHR(analytics.expensesUsd || 0, rate)}</td>
          </tr>
          <tr style="background:#f1f5f9">
            <td><strong>ចំណេញសុទ្ធ (NET PROFIT)</strong></td>
            <td class="num" style="font-size:13px;font-weight:800;color:${(analytics.netProfitUsd || 0) < 0 ? "#b91c1c" : "#047857"}">${fmtSigned(analytics.netProfitUsd || 0)}</td>
            <td class="num" style="font-weight:700">${(analytics.netProfitUsd || 0) < 0 ? "-" : ""}${fmtKHR(Math.abs(analytics.netProfitUsd || 0), rate)}</td>
          </tr>
        </tbody>
      </table>

      ${
        topMatRows
          ? `<h3 style="margin:14px 0 4px;font-size:12.5px">២. សម្ភារៈលក់ដាច់ជាងគេ (Top Selling Materials)</h3>
             <table>
               <thead><tr><th class="center" style="width:28px">#</th><th>ឈ្មោះសម្ភារៈ</th><th class="num">បរិមាណ</th><th class="num">ចំណូលលក់</th><th class="num">ចំណេញដុល</th></tr></thead>
               <tbody>${topMatRows}</tbody>
             </table>`
          : ""
      }

      ${
        topCustRows
          ? `<h3 style="margin:14px 0 4px;font-size:12.5px">៣. មេជាង / អតិថិជនទិញច្រើនជាងគេ (Top Contractors)</h3>
             <table>
               <thead><tr><th class="center" style="width:28px">#</th><th>ឈ្មោះមេជាង / អតិថិជន</th><th class="center">វិក្កយបត្រ</th><th class="num">ទិញសរុប</th><th class="num">នៅជំពាក់</th></tr></thead>
               <tbody>${topCustRows}</tbody>
             </table>`
          : ""
      }

      <div class="sigs">
        <div><div class="sig-line">អ្នករៀបចំរបាយការណ៍</div></div>
        <div><div class="sig-line">គណនេយ្យ</div></div>
        <div><div class="sig-line">ម្ចាស់ដេប៉ូ (${escapePrintHtml(info.nameEn)})</div></div>
      </div>
    </div>
  `;

  printHtmlIsolated({
    pageCss: "@page { size: A4 portrait; margin: 8mm; }",
    bodyCss: buildDepotDocCss(resolvePrintFontScale(depotSettings)),
    html,
    docTitle: `របាយការណ៍ហិរញ្ញវត្ថុ-${periodLabel || "ដេប៉ូ"}`,
  });
}

function getTierPrice(mat, tier = "retail") {
  if (tier === "contractor") {
    return Number(mat.contractor_price_usd ?? mat.retail_price_usd ?? 0);
  }
  return Number(mat.retail_price_usd ?? 0);
}

function formatSectionsBrief(mat, tier = "retail") {
  const secs = Array.isArray(mat.price_sections) ? mat.price_sections : [];
  if (!secs.length) {
    if (mat.bulk_unit && Number(mat.bulk_price_usd || 0) > 0) {
      return `1 ${mat.bulk_unit}: ${fmt(mat.bulk_price_usd)}`;
    }
    return "";
  }
  return secs
    .slice(0, 4)
    .map((s) => {
      const p = tier === "contractor" ? Number(s.contractor_usd ?? s.retail_usd ?? 0) : Number(s.retail_usd ?? 0);
      return `${s.label}: ${fmt(p)}`;
    })
    .join("  •  ");
}

/**
 * Formats a clean Khmer text Daily Price List for Sokleang Depot to copy/paste into Telegram or Messenger.
 */
export function formatDepotPriceListText({
  materials = [],
  tier = "retail",
  showSections = true,
  depotSettings = null,
} = {}) {
  const info = getHeaderInfo(depotSettings);
  const tierLabel = tier === "contractor" ? "តម្លៃមេជាង (Contractor)" : "តម្លៃលក់រាយ (Retail)";
  const dateStr = formatCambodiaDateTime(new Date().toISOString(), "en");
  const grouped = new Map();
  for (const m of materials) {
    const cat = m.category || "ទូទៅ";
    if (!grouped.has(cat)) grouped.set(cat, []);
    grouped.get(cat).push(m);
  }

  const lines = [
    `🏗️ ${info.nameKm} (${info.nameEn})`,
    `📋 តារាងតម្លៃសម្ភារៈសំណង់ — ${tierLabel}`,
    `📅 ${dateStr} • 📞 ${info.phone}`,
    `----------------------------------------`,
  ];

  for (const [cat, list] of grouped.entries()) {
    lines.push(`\n▸ ${cat}`);
    list.forEach((m) => {
      const price = getTierPrice(m, tier);
      const specTxt = m.spec ? ` (${m.spec})` : "";
      lines.push(`• ${m.name}${specTxt}: ${fmt(price)} / ${m.base_unit} (${fmtKHR(price)})`);
      if (showSections) {
        const secTxt = formatSectionsBrief(m, tier);
        if (secTxt) lines.push(`   ↳ ${secTxt}`);
      }
    });
  }

  lines.push(`\n📞 ទំនាក់ទំនងកម្ម៉ង់៖ ${info.phone} (${info.address})`);
  return lines.join("\n");
}

/**
 * Prints an Executive A4 Daily Price List Sheet for Sokleang Depot (Retail or Contractor tier).
 */
export function printDepotPriceList({
  materials = [],
  tier = "retail",
  showSections = true,
  showStock = false,
  depotSettings = null,
} = {}) {
  if (!materials.length) return;
  const info = getHeaderInfo(depotSettings);
  const rate = getRuntimeExchangeRate();
  const tierTitle =
    tier === "contractor"
      ? "តារាងតម្លៃសម្ភារៈសំណង់ (តម្លៃមេជាង)"
      : "តារាងតម្លៃសម្ភារៈសំណង់ (តម្លៃលក់រាយ)";

  const grouped = new Map();
  for (const m of materials) {
    const cat = m.category || "ទូទៅ";
    if (!grouped.has(cat)) grouped.set(cat, []);
    grouped.get(cat).push(m);
  }

  let sectionsHtml = "";
  for (const [cat, list] of grouped.entries()) {
    const rows = list
      .map((m, idx) => {
        const price = getTierPrice(m, tier);
        const secBrief = showSections ? formatSectionsBrief(m, tier) : "";
        return `
          <tr>
            <td class="center" style="width:26px">${idx + 1}</td>
            <td>
              <strong>${escapePrintHtml(khName(m.name))}</strong>
              ${m.spec || m.brand ? `<span class="sub"> (${escapePrintHtml([m.spec, m.brand].filter(Boolean).join(" • "))})</span>` : ""}
              ${secBrief ? `<div class="sub" style="margin-top:2px">${escapePrintHtml(secBrief)}</div>` : ""}
            </td>
            <td class="center">${escapePrintHtml(khUnit(m.base_unit || ""))}</td>
            <td class="num"><strong>${fmt(price)}</strong></td>
            <td class="num">${fmtKHR(price, rate)}</td>
            ${showStock ? `<td class="num">${m.stock_qty ?? 0} ${escapePrintHtml(khUnit(m.base_unit || ""))}</td>` : ""}
          </tr>`;
      })
      .join("");

    sectionsHtml += `
      <h3 style="margin:11px 0 4px;font-size:12px;color:#0f172a;border-left:3px solid #d97706;padding-left:6px">
        ${escapePrintHtml(cat)} (${list.length} មុខ)
      </h3>
      <table>
        <thead>
          <tr>
            <th class="center">ល.រ</th>
            <th>ឈ្មោះសម្ភារៈ & ខ្នាត</th>
            <th class="center">ឯកតា</th>
            <th class="num">តម្លៃ (USD)</th>
            <th class="num">តម្លៃ (រៀល)</th>
            ${showStock ? `<th class="num">ស្តុក</th>` : ""}
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>`;
  }

  const html = `
    <div class="doc">
      <div class="head">
        <div>
          <div class="brand">${escapePrintHtml(info.nameKm)}</div>
          <div class="sub">${escapePrintHtml(info.address)} • ទូរស័ព្ទ៖ ${escapePrintHtml(info.phone)}</div>
        </div>
        <div>
          <div class="doc-title">${tierTitle}</div>
          <div class="sub" style="text-align:right">កាលបរិច្ឆេទ៖ ${escapePrintHtml(formatKhmerDateTime(new Date().toISOString()))}</div>
          <div class="sub" style="text-align:right">សម្ភារៈសរុប ${materials.length} មុខ</div>
        </div>
      </div>
      ${sectionsHtml}
      <div class="foot-note">តម្លៃអាចប្រែប្រួលតាមទីផ្សារ • សូមទំនាក់ទំនង ${escapePrintHtml(info.phone)} មុនកម្ម៉ង់ឡានធំ — ${escapePrintHtml(info.nameKm)}</div>
    </div>
  `;

  printHtmlIsolated({
    pageCss: "@page { size: A4 portrait; margin: 8mm; }",
    bodyCss: buildDepotDocCss(resolvePrintFontScale(depotSettings)),
    html,
    docTitle: `តារាងតម្លៃ-${tier === "contractor" ? "មេជាង" : "លក់រាយ"}`,
  });
}

/**
 * Generates a crisp high-DPI Khmer Daily Price List PNG image for Sokleang Depot
 * and shares via mobile Share Sheet or downloads on desktop.
 */
export async function shareOrDownloadDepotPriceListImage({
  materials = [],
  tier = "retail",
  showSections = true,
  depotSettings = null,
} = {}) {
  if (!materials.length || typeof document === "undefined") {
    return { shared: false, downloaded: false };
  }
  const info = getHeaderInfo(depotSettings);
  const rate = getRuntimeExchangeRate();
  const visible = materials.slice(0, 32);
  const tierLabel = tier === "contractor" ? "តម្លៃមេជាង" : "តម្លៃលក់រាយ";

  const W = 820;
  const PAD = 32;
  const rowHeights = visible.map((m) => (showSections && formatSectionsBrief(m, tier) ? 62 : 44));
  const bodyH = rowHeights.reduce((a, b) => a + b, 0);
  const H = 190 + bodyH + 74;

  const canvas = document.createElement("canvas");
  canvas.width = W * 2;
  canvas.height = H * 2;
  const ctx = canvas.getContext("2d");
  ctx.scale(2, 2);

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = "#0f172a";
  ctx.fillRect(0, 0, W, 114);
  ctx.fillStyle = "#d97706";
  ctx.fillRect(0, 114, W, 5);

  ctx.fillStyle = "#ffffff";
  ctx.font = '800 24px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(info.nameKm, PAD, 46, 460);
  ctx.fillStyle = "#cbd5e1";
  ctx.font = '600 14px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(`អាសយដ្ឋាន៖ ${info.address}`, PAD, 74, 460);
  ctx.fillText(`ទូរស័ព្ទ៖ ${info.phone}`, PAD, 98, 460);

  ctx.textAlign = "right";
  ctx.fillStyle = "#fbbf24";
  ctx.font = '800 18px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText("តារាងតម្លៃសម្ភារៈសំណង់", W - PAD, 46);
  ctx.fillStyle = "#ffffff";
  ctx.font = '700 14px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(tierLabel, W - PAD, 74);
  ctx.fillStyle = "#94a3b8";
  ctx.font = '500 13px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText(formatKhmerDateTime(new Date().toISOString()), W - PAD, 98);
  ctx.textAlign = "left";

  // Table Header
  let y = 136;
  ctx.fillStyle = "#f1f5f9";
  ctx.fillRect(PAD, y, W - PAD * 2, 40);
  ctx.fillStyle = "#475569";
  ctx.font = '700 14px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.fillText("ឈ្មោះសម្ភារៈ & លក្ខណៈ", PAD + 14, y + 26);
  ctx.textAlign = "right";
  ctx.fillText("ឯកតា", W - PAD - 205, y + 26);
  ctx.fillText("តម្លៃ USD", W - PAD - 108, y + 26);
  ctx.fillText("គិតជារៀល", W - PAD - 14, y + 26);
  ctx.textAlign = "left";
  y += 40;

  visible.forEach((m, idx) => {
    const rH = rowHeights[idx];
    if (idx % 2 === 1) {
      ctx.fillStyle = "#fafafa";
      ctx.fillRect(PAD, y, W - PAD * 2, rH);
    }
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(PAD, y + rH);
    ctx.lineTo(W - PAD, y + rH);
    ctx.stroke();

    const price = getTierPrice(m, tier);
    const secBrief = showSections ? formatSectionsBrief(m, tier) : "";
    const title = `${idx + 1}. ${khName(m.name)}${m.spec ? ` (${m.spec})` : ""}`;

    ctx.fillStyle = "#0f172a";
    ctx.font = '700 15px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(title, PAD + 14, y + 26, W - PAD * 2 - 275);

    if (secBrief) {
      ctx.fillStyle = "#64748b";
      ctx.font = '500 12px "Noto Sans Khmer", system-ui, sans-serif';
      ctx.fillText(secBrief, PAD + 14, y + 48, W - PAD * 2 - 275);
    }

    ctx.textAlign = "right";
    ctx.fillStyle = "#475569";
    ctx.font = '600 13.5px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(khUnit(m.base_unit || ""), W - PAD - 205, y + 27);

    ctx.fillStyle = "#0f172a";
    ctx.font = "800 15.5px system-ui, sans-serif";
    ctx.fillText(fmt(price), W - PAD - 108, y + 27);

    ctx.fillStyle = "#64748b";
    ctx.font = '600 13px "Noto Sans Khmer", system-ui, sans-serif';
    ctx.fillText(fmtKHR(price, rate), W - PAD - 14, y + 27);
    ctx.textAlign = "left";
    y += rH;
  });

  ctx.fillStyle = "#64748b";
  ctx.font = '600 13px "Noto Sans Khmer", system-ui, sans-serif';
  ctx.textAlign = "center";
  const moreTxt =
    materials.length > visible.length
      ? ` (បង្ហាញ ${visible.length}/${materials.length} មុខ — ប្រើបោះពុម្ព A4 សម្រាប់បញ្ជីពេញ)`
      : "";
  ctx.fillText(
    `${info.nameKm} • ទូរស័ព្ទ៖ ${info.phone}${moreTxt}`,
    W / 2,
    H - 26,
  );
  ctx.textAlign = "left";

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) return { shared: false, downloaded: false };
  const fileName = `sokleang-depot-pricelist-${tier}-${new Date().toISOString().slice(0, 10)}.png`;

  try {
    const file = new File([blob], fileName, { type: "image/png" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({
        title: `${info.nameEn} — Price List`,
        text: `តារាងតម្លៃសម្ភារៈ ${info.nameKm} (${tierLabel})`,
        files: [file],
      });
      return { shared: true, downloaded: false };
    }
  } catch (err) {
    if (err?.name === "AbortError") return { shared: false, downloaded: false };
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return { shared: false, downloaded: true };
}

/**
 * Prints an A4 Supplier Payable Statement (តារាងបំណុលជំពាក់រោងចក្រ / អ្នកផ្គត់ផ្គង់).
 */
export function printSupplierPayableStatement(supplier, depotSettings = null) {
  if (!supplier) return;
  const info = getHeaderInfo(depotSettings);
  const rate = getRuntimeExchangeRate();
  const rowsHtml = (supplier.receipts || [])
    .map((r, idx) => {
      const rem = round2(Math.max(0, Number(r.total_cost_usd || 0) - Number(r.paid_usd || 0)));
      return `
        <tr>
          <td class="center">${idx + 1}</td>
          <td style="font-family:monospace;">${escapePrintHtml(r.receipt_code || `#${r.id}`)}</td>
          <td>${escapePrintHtml(String(r.created_at || "").slice(0, 10))}</td>
          <td>
            <strong>${escapePrintHtml(r.material_name || "-")}</strong>
            <div style="font-size:10px;color:#64748b;">+${escapePrintHtml(String(r.qty_received || 1))} ${escapePrintHtml(r.unit_label || "")}${r.due_date ? ` • ថ្ងៃសង៖ ${escapePrintHtml(r.due_date)}` : ""}</div>
          </td>
          <td class="num">${escapePrintHtml(fmt(r.total_cost_usd || 0))}</td>
          <td class="num">${escapePrintHtml(fmt(r.paid_usd || 0))}</td>
          <td class="num"><strong>${escapePrintHtml(fmt(rem))}</strong></td>
        </tr>
      `;
    })
    .join("");

  const html = `
    <div class="doc">
      <div class="head">
        <div>
          <div class="brand">${escapePrintHtml(info.nameKm)} (${escapePrintHtml(info.nameEn)})</div>
          <div class="sub">${escapePrintHtml(info.address)} • ទូរស័ព្ទ៖ ${escapePrintHtml(info.phone)}</div>
        </div>
        <div>
          <div class="doc-title">តារាងបំណុលអ្នកផ្គត់ផ្គង់ / SUPPLIER PAYABLE</div>
          <div class="sub" style="text-align:right;">${escapePrintHtml(formatCambodiaDateTime(new Date().toISOString(), "en"))}</div>
        </div>
      </div>

      <div class="meta-grid">
        <div>
          <div><strong>ក្រុមហ៊ុន / អ្នកផ្គត់ផ្គង់៖</strong> ${escapePrintHtml(supplier.supplierName)}</div>
          <div><strong>ចំនួនប័ណ្ណទទួលស្តុក៖</strong> ${(supplier.receipts || []).length} (មិនទាន់សង ${(supplier.unpaidReceipts || []).length})</div>
        </div>
        <div>
          ${supplier.nextDueDate ? `<div><strong>ថ្ងៃកំណត់សងជិតបំផុត៖</strong> ${escapePrintHtml(supplier.nextDueDate)}</div>` : ""}
          <div><strong>នៅជំពាក់សរុប៖</strong> ${escapePrintHtml(fmt(supplier.balancePayableUsd || 0))}</div>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th class="center" style="width:28px;">ល.រ</th>
            <th>លេខកូដ</th>
            <th>កាលបរិច្ឆេទ</th>
            <th>សម្ភារៈ / ឡានទំនិញ</th>
            <th class="num">សរុប ($)</th>
            <th class="num">បានសង ($)</th>
            <th class="num">នៅជំពាក់ ($)</th>
          </tr>
        </thead>
        <tbody>${rowsHtml || `<tr><td colspan="7" class="center">គ្មានកំណត់ត្រា</td></tr>`}</tbody>
      </table>

      <div class="totals">
        <div class="t-row"><span>សរុបទិញចូលទាំងអស់៖</span><span>${escapePrintHtml(fmt(supplier.totalPurchasedUsd || 0))}</span></div>
        <div class="t-row"><span>បានសងសរុប៖</span><span>${escapePrintHtml(fmt(supplier.totalPaidUsd || 0))}</span></div>
        <div class="t-row due"><span>នៅជំពាក់រោងចក្រ (USD)៖</span><span>${escapePrintHtml(fmt(supplier.balancePayableUsd || 0))}</span></div>
        <div class="t-row"><span>សរុបជារៀល៖</span><strong>${escapePrintHtml(fmtKHR(supplier.balancePayableUsd || 0, rate))}</strong></div>
      </div>

      <div class="sigs">
        <div><div class="sig-line">ម្ចាស់ដេប៉ូ / គណនេយ្យ</div></div>
        <div></div>
        <div><div class="sig-line">អ្នកតំណាងក្រុមហ៊ុនផ្គត់ផ្គង់</div></div>
      </div>
    </div>
  `;

  printHtmlIsolated({
    pageCss: "@page { size: A4 portrait; margin: 8mm; }",
    bodyCss: buildDepotDocCss(resolvePrintFontScale(depotSettings)),
    html,
    docTitle: `បំណុលអ្នកផ្គត់ផ្គង់-${supplier.supplierName || ""}`,
  });
}

export function formatSupplierPayablesTelegram(payablesBook, depotSettings = null) {
  const info = getHeaderInfo(depotSettings);
  const rate = getRuntimeExchangeRate();
  const s = payablesBook?.summary || {};
  const unpaid = (payablesBook?.suppliers || [])
    .filter((sup) => Number(sup.balancePayableUsd || 0) > 0.009)
    .slice(0, 10);

  const lines = [
    `🏭 <b>[ដេប៉ូ សុខលាង • SOKLEANG DEPOT] — បញ្ជីជំពាក់ក្រុមហ៊ុនផ្គត់ផ្គង់</b>`,
    `📞 ទូរស័ព្ទដេប៉ូ៖ ${escTg(info.phone)}`,
    `----------------------------------------`,
    `💸 ជំពាក់រោងចក្រសរុប៖ <b>${fmt(s.totalPayableUsd || 0)}</b> (${fmtKHR(s.totalPayableUsd || 0, rate)})`,
    `🏢 ចំនួនអ្នកផ្គត់ផ្គង់៖ <b>${s.unpaidSuppliersCount || 0} ក្រុមហ៊ុន</b>`,
    s.overdueSuppliersCount > 0
      ? `🚨 ហួសថ្ងៃកំណត់សង៖ <b>${fmt(s.overduePayableUsd || 0)}</b> (${s.overdueSuppliersCount} ក្រុមហ៊ុន)`
      : `✅ មិនមានបំណុលរោងចក្រហួសថ្ងៃកំណត់ទេ`,
  ];

  if (unpaid.length > 0) {
    lines.push(`----------------------------------------`);
    unpaid.forEach((sup, idx) => {
      const flag = sup.isOverdue ? "🔴 " : sup.isDueSoon ? "🟠 " : "";
      const dueStr = sup.nextDueDate ? ` • ថ្ងៃសង ${escTg(sup.nextDueDate)}` : "";
      lines.push(
        `  ${idx + 1}. ${flag}<b>${escTg(sup.supplierName)}</b> — <b>${fmt(sup.balancePayableUsd)}</b>${dueStr}`,
      );
    });
  }
  return lines.join("\n");
}

export function printOwnerCombinedBrief(combined, { periodLabel = "", depotSettings = null } = {}) {
  if (!combined) return;
  const info = getHeaderInfo(depotSettings);
  const rate = getRuntimeExchangeRate();
  const c = combined.combined;
  const m = combined.mart;
  const d = combined.depot;

  const html = `
    <div class="doc">
      <div class="head">
        <div>
          <div class="brand">SOPHEA MART + ${escapePrintHtml(info.nameEn)}</div>
          <div class="sub">របាយការណ៍សង្ខេបរួមសម្រាប់ម្ចាស់អាជីវកម្ម (Owner Combined Brief)</div>
        </div>
        <div>
          <div class="doc-title">COMBINED EXECUTIVE BRIEF</div>
          <div class="sub" style="text-align:right;">${escapePrintHtml(periodLabel || combined.dateRef)}</div>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th>សូចនាករហិរញ្ញវត្ថុ (Metric)</th>
            <th class="num">Sophea Mart</th>
            <th class="num">${escapePrintHtml(info.nameKm)}</th>
            <th class="num">សរុបរួម (Combined)</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>ការលក់ / វិក្កយបត្រសរុប</td>
            <td class="num">${escapePrintHtml(fmt(m.revenueUsd))} (${m.ordersCount})</td>
            <td class="num">${escapePrintHtml(fmt(d.salesUsd))} (${d.invoicesCount})</td>
            <td class="num"><strong>${escapePrintHtml(fmt(c.salesUsd))}</strong></td>
          </tr>
          <tr>
            <td>ប្រាក់ប្រមូលបានពិតប្រាកដ (Cash + Bank)</td>
            <td class="num">${escapePrintHtml(fmt(m.revenueUsd))}</td>
            <td class="num">${escapePrintHtml(fmt(d.collectedUsd))}</td>
            <td class="num"><strong>${escapePrintHtml(fmt(c.cashInUsd))}</strong></td>
          </tr>
          <tr>
            <td>សាច់ប្រាក់ / ABA KHQR</td>
            <td class="num">${escapePrintHtml(fmt(m.cashUsd))} / ${escapePrintHtml(fmt(m.bankUsd))}</td>
            <td class="num">${escapePrintHtml(fmt(d.cashUsd))} / ${escapePrintHtml(fmt(d.bankUsd))}</td>
            <td class="num"><strong>${escapePrintHtml(fmt(c.cashUsd))} / ${escapePrintHtml(fmt(c.bankUsd))}</strong></td>
          </tr>
          <tr>
            <td>បំណុលអតិថិជនមិនទាន់សង (Receivables)</td>
            <td class="num">${escapePrintHtml(fmt(m.receivablesUsd))}</td>
            <td class="num">${escapePrintHtml(fmt(d.receivablesUsd))}</td>
            <td class="num"><strong>${escapePrintHtml(fmt(c.receivablesUsd))}</strong></td>
          </tr>
          <tr>
            <td>បំណុលជំពាក់រោងចក្រ (Supplier Payables)</td>
            <td class="num">—</td>
            <td class="num">${escapePrintHtml(fmt(d.supplierPayableUsd))}</td>
            <td class="num"><strong>${escapePrintHtml(fmt(c.supplierPayableUsd))}</strong></td>
          </tr>
          <tr>
            <td>តម្លៃស្តុកទំនិញសរុប (Inventory Assets)</td>
            <td class="num">${escapePrintHtml(fmt(m.stockValueUsd))}</td>
            <td class="num">${escapePrintHtml(fmt(d.stockValueUsd))}</td>
            <td class="num"><strong>${escapePrintHtml(fmt(c.inventoryUsd))}</strong></td>
          </tr>
        </tbody>
      </table>

      <div class="totals">
        <div class="t-row"><span>ចំណែកចំណូល (Mart / Depot)៖</span><span>${c.martSharePct}% / ${c.depotSharePct}%</span></div>
        <div class="t-row due"><span>ប្រាក់ចូលសរុបទាំង ២ ហាង៖</span><span>${escapePrintHtml(fmt(c.cashInUsd))} (${escapePrintHtml(fmtKHR(c.cashInUsd, rate))})</span></div>
      </div>
    </div>
  `;

  printHtmlIsolated({
    pageCss: "@page { size: A4 portrait; margin: 10mm; }",
    bodyCss: buildDepotDocCss(resolvePrintFontScale(depotSettings)),
    html,
    docTitle: `របាយការណ៍សង្ខេបរួម-${periodLabel || combined.dateRef || ""}`,
  });
}

export function formatOwnerCombinedBriefTelegram(
  combined,
  { periodLabel = "", depotSettings = null } = {},
) {
  const info = getHeaderInfo(depotSettings);
  const rate = getRuntimeExchangeRate();
  const c = combined?.combined || {};
  const m = combined?.mart || {};
  const d = combined?.depot || {};

  return [
    `📊 <b>[SOPHEA MART + ដេប៉ូ សុខលាង] — របាយការណ៍សង្ខេបម្ចាស់អាជីវកម្ម (${escTg(periodLabel || combined?.dateRef || "")})</b>`,
    `----------------------------------------`,
    `🛒 <b>Sophea Mart</b>៖ ${fmt(m.revenueUsd || 0)} (${m.ordersCount || 0} វិក្កយបត្រ)`,
    `  • សាច់ប្រាក់ ${fmt(m.cashUsd || 0)} | ABA ${fmt(m.bankUsd || 0)} | ជំពាក់ ${fmt(m.receivablesUsd || 0)}`,
    `🏗️ <b>${escTg(info.nameKm)}</b>៖ លក់ ${fmt(d.salesUsd || 0)} | ប្រមូលបាន ${fmt(d.collectedUsd || 0)}`,
    `  • ចំណេញសុទ្ធដេប៉ូ ${fmt(d.netProfitUsd || 0)} | ចំណាយ -${fmt(d.expensesUsd || 0)}`,
    `  • ជំពាក់អតិថិជន ${fmt(d.receivablesUsd || 0)} | ជំពាក់រោងចក្រ ${fmt(d.supplierPayableUsd || 0)}`,
    `----------------------------------------`,
    `💰 <b>ប្រាក់ចូលសរុបទាំង ២ ហាង៖ ${fmt(c.cashInUsd || 0)}</b> (${fmtKHR(c.cashInUsd || 0, rate)})`,
    `💳 បំណុលត្រូវទារសរុប៖ <b>${fmt(c.receivablesUsd || 0)}</b>`,
    `📦 តម្លៃស្តុកសរុបទាំង ២ ហាង៖ <b>${fmt(c.inventoryUsd || 0)}</b>`,
  ].join("\n");
}

export function formatDepotTelegramTestMessage(depotSettings = null) {
  const info = getHeaderInfo(depotSettings);
  return [
    `🏗️ <b>[ដេប៉ូ សុខលាង • SOKLEANG DEPOT] — សាកល្បងការភ្ជាប់ Telegram</b>`,
    `🏪 ដេប៉ូ៖ ${escTg(info.nameKm)}`,
    `📞 ទូរស័ព្ទ៖ ${escTg(info.phone)}`,
    `✅ ការភ្ជាប់ដំណើរការល្អ ១០០%!`,
  ].join("\n");
}
