// src/utils/thermalPrinter.js
// Unified Thermal Receipt & Barcode Printing Engine:
// 1. Isolated hidden-iframe @media print with exact @page dimensions (58mm, 80mm, 40x30mm, 50x30mm, A4)
//    -> Eliminates blank 2nd page & browser localhost headers/footers cleanly.
// 2. Direct Web Bluetooth (BLE GATT) & Web Serial (SPP/USB) ESC/POS raster printing (GS v 0)
//    -> Renders Khmer + English + Riel symbol (៛) + Code128 barcodes at 203 DPI via Canvas bitmap.

import { fmt, fmtKHR, getRuntimeExchangeRate } from "./currency.js";

export const PRINTER_PREFS_KEY = "sophea_printer_prefs_v2";

export const DEFAULT_PRINTER_PREFS = {
  paperWidth: "80mm", // "58mm" | "80mm"
  autoPrintReceipt: false,
  serialBaudRate: 9600,
  lastDeviceName: "",
  lastTransport: "ble", // "ble" | "serial"
};

const THERMAL_BLE_SERVICES = [
  "000018f0-0000-1000-8000-00805f9b34fb",
  "e7810a71-73ae-499d-8c15-faa9aef0c3f2",
  "49535343-fe7d-4ae5-8fa9-9fafd205e455",
  "0000ff00-0000-1000-8000-00805f9b34fb",
  "0000ffe0-0000-1000-8000-00805f9b34fb",
  "0000fee7-0000-1000-8000-00805f9b34fb",
  "0000ae30-0000-1000-8000-00805f9b34fb",
  "0000af30-0000-1000-8000-00805f9b34fb",
  "6e400001-b5a3-f393-e0a9-e50e24dcca9e",
  "00001101-0000-1000-8000-00805f9b34fb",
];

const PREFERRED_CHAR_UUIDS = [
  "00002af1-0000-1000-8000-00805f9b34fb",
  "bef8d6c9-9c21-4c9e-b632-bd58c1009f9f",
  "49535343-8841-43f4-a8d4-ecbe34729bb3",
  "0000ff02-0000-1000-8000-00805f9b34fb",
  "0000ffe1-0000-1000-8000-00805f9b34fb",
  "6e400002-b5a3-f393-e0a9-e50e24dcca9e",
];

const runtimeConnection = {
  transport: null, // "ble" | "serial" | null
  deviceName: "",
  bleDevice: null,
  bleCharacteristic: null,
  serialPort: null,
};

function notifyPrinterStateChanged() {
  try {
    window.dispatchEvent(
      new CustomEvent("thermal-printer-changed", {
        detail: getPrinterStatus(),
      }),
    );
  } catch {
    // Ignore non-browser environments
  }
}

export function escapePrintHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function isWebBluetoothSupported() {
  return (
    typeof navigator !== "undefined" &&
    Boolean(navigator.bluetooth && typeof navigator.bluetooth.requestDevice === "function")
  );
}

export function isWebSerialSupported() {
  return (
    typeof navigator !== "undefined" &&
    Boolean(navigator.serial && typeof navigator.serial.requestPort === "function")
  );
}

export function loadPrinterPrefs() {
  try {
    const raw = JSON.parse(localStorage.getItem(PRINTER_PREFS_KEY) || "{}");
    return {
      ...DEFAULT_PRINTER_PREFS,
      ...(raw && typeof raw === "object" ? raw : {}),
      paperWidth: raw?.paperWidth === "58mm" ? "58mm" : "80mm",
      autoPrintReceipt: Boolean(raw?.autoPrintReceipt),
      serialBaudRate: [9600, 19200, 38400, 57600, 115200].includes(Number(raw?.serialBaudRate))
        ? Number(raw.serialBaudRate)
        : 9600,
    };
  } catch {
    return { ...DEFAULT_PRINTER_PREFS };
  }
}

export function savePrinterPrefs(patch = {}) {
  const next = {
    ...loadPrinterPrefs(),
    ...patch,
  };
  next.paperWidth = next.paperWidth === "58mm" ? "58mm" : "80mm";
  next.autoPrintReceipt = Boolean(next.autoPrintReceipt);
  try {
    localStorage.setItem(PRINTER_PREFS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  notifyPrinterStateChanged();
  return next;
}

export function getPrinterStatus() {
  const bleConnected = Boolean(
    runtimeConnection.transport === "ble" &&
      runtimeConnection.bleDevice?.gatt?.connected &&
      runtimeConnection.bleCharacteristic,
  );
  const serialConnected = Boolean(
    runtimeConnection.transport === "serial" && runtimeConnection.serialPort?.writable,
  );
  return {
    connected: bleConnected || serialConnected,
    transport: bleConnected ? "ble" : serialConnected ? "serial" : null,
    deviceName: bleConnected || serialConnected ? runtimeConnection.deviceName : "",
    bleSupported: isWebBluetoothSupported(),
    serialSupported: isWebSerialSupported(),
  };
}

export async function disconnectThermalPrinter() {
  try {
    if (runtimeConnection.bleDevice?.gatt?.connected) {
      runtimeConnection.bleDevice.gatt.disconnect();
    }
  } catch {
    // Ignore disconnect cleanup error
  }
  try {
    if (runtimeConnection.serialPort) {
      await runtimeConnection.serialPort.close();
    }
  } catch {
    // Ignore serial close error
  }
  runtimeConnection.transport = null;
  runtimeConnection.deviceName = "";
  runtimeConnection.bleDevice = null;
  runtimeConnection.bleCharacteristic = null;
  runtimeConnection.serialPort = null;
  notifyPrinterStateChanged();
}

export async function connectBluetoothPrinter() {
  if (!isWebBluetoothSupported()) {
    throw new Error(
      "Web Bluetooth is not supported in this browser. Please use Google Chrome or Edge on desktop or Android.",
    );
  }

  const device = await navigator.bluetooth.requestDevice({
    acceptAllDevices: true,
    optionalServices: THERMAL_BLE_SERVICES,
  });

  if (!device) {
    throw new Error("No Bluetooth device selected.");
  }

  await disconnectThermalPrinter();

  const onDisconnected = () => {
    if (runtimeConnection.bleDevice === device) {
      runtimeConnection.transport = null;
      runtimeConnection.deviceName = "";
      runtimeConnection.bleCharacteristic = null;
      notifyPrinterStateChanged();
    }
  };
  device.addEventListener?.("gattserverdisconnected", onDisconnected);

  const server = await device.gatt.connect();
  const services = await server.getPrimaryServices();

  let matchedChar = null;
  const fallbackChars = [];

  for (const service of services) {
    try {
      const chars = await service.getCharacteristics();
      for (const ch of chars) {
        const canWrite = Boolean(ch.properties?.writeWithoutResponse || ch.properties?.write);
        if (!canWrite) continue;
        const uuid = String(ch.uuid || "").toLowerCase();
        if (PREFERRED_CHAR_UUIDS.includes(uuid)) {
          matchedChar = ch;
          break;
        }
        fallbackChars.push(ch);
      }
      if (matchedChar) break;
    } catch {
      // Skip restricted service
    }
  }

  const writableChar = matchedChar || fallbackChars[0];
  if (!writableChar) {
    device.gatt?.disconnect();
    throw new Error(
      "Connected to Bluetooth device, but no ESC/POS writable printer service was found. Try USB/OS Print or Web Serial mode if your printer uses Classic SPP.",
    );
  }

  runtimeConnection.transport = "ble";
  runtimeConnection.deviceName = device.name || "Bluetooth Thermal Printer";
  runtimeConnection.bleDevice = device;
  runtimeConnection.bleCharacteristic = writableChar;

  savePrinterPrefs({
    lastDeviceName: runtimeConnection.deviceName,
    lastTransport: "ble",
  });
  notifyPrinterStateChanged();

  return getPrinterStatus();
}

export async function connectSerialPrinter(baudRate) {
  if (!isWebSerialSupported()) {
    throw new Error(
      "Web Serial is not supported in this browser. Use Desktop Chrome/Edge or System Print.",
    );
  }

  const prefs = loadPrinterPrefs();
  const safeBaud = Number(baudRate) || prefs.serialBaudRate || 9600;

  const port = await navigator.serial.requestPort();
  await disconnectThermalPrinter();
  await port.open({ baudRate: safeBaud });

  const info = port.getInfo?.() || {};
  const label = info.usbProductId
    ? `USB/Serial Printer (${info.usbProductId.toString(16).toUpperCase()})`
    : `Serial Thermal Printer (${safeBaud} bps)`;

  runtimeConnection.transport = "serial";
  runtimeConnection.deviceName = label;
  runtimeConnection.serialPort = port;

  savePrinterPrefs({
    lastDeviceName: label,
    lastTransport: "serial",
    serialBaudRate: safeBaud,
  });
  notifyPrinterStateChanged();

  return getPrinterStatus();
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function writeBleChunk(ch, chunk) {
  if (ch.properties?.writeWithoutResponse && typeof ch.writeValueWithoutResponse === "function") {
    await ch.writeValueWithoutResponse(chunk);
  } else if (typeof ch.writeValueWithResponse === "function") {
    await ch.writeValueWithResponse(chunk);
  } else {
    await ch.writeValue(chunk);
  }
}

export async function sendEscPosBytes(bytes) {
  const status = getPrinterStatus();
  if (!status.connected) {
    throw new Error("No thermal printer connected. Connect Bluetooth/Serial first.");
  }

  const buffer = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);

  if (status.transport === "serial" && runtimeConnection.serialPort?.writable) {
    const writer = runtimeConnection.serialPort.writable.getWriter();
    try {
      const serialChunk = 512;
      for (let i = 0; i < buffer.length; i += serialChunk) {
        await writer.write(buffer.slice(i, i + serialChunk));
        if (buffer.length > serialChunk) await sleep(8);
      }
    } finally {
      writer.releaseLock();
    }
    return true;
  }

  const ch = runtimeConnection.bleCharacteristic;
  if (!ch || !runtimeConnection.bleDevice?.gatt?.connected) {
    throw new Error("Bluetooth printer disconnected. Please reconnect and try again.");
  }

  // Start with 100-byte BLE packets; automatically step down to 20 bytes if MTU is strict
  let chunkSize = 100;
  let offset = 0;
  while (offset < buffer.length) {
    const slice = buffer.slice(offset, offset + chunkSize);
    try {
      await writeBleChunk(ch, slice);
      offset += slice.length;
      await sleep(16);
    } catch (err) {
      if (chunkSize > 20) {
        chunkSize = 20;
        continue;
      }
      throw err;
    }
  }
  return true;
}

/**
 * Pure monochrome pixel-to-ESC/POS (GS v 0) encoder.
 * Splits tall images into 200-row raster bands so portable BLE printer RAM buffers never overflow.
 */
export function rgbaToEscPosRaster({
  data,
  width,
  height,
  threshold = 170,
  bandHeight = 200,
  feedLines = 4,
  cutPaper = true,
}) {
  const safeW = Math.max(8, Math.floor(width || 0));
  const safeH = Math.max(1, Math.floor(height || 0));
  const bytesPerRow = Math.ceil(safeW / 8);
  const safeBand = Math.max(16, Math.min(255, Math.floor(bandHeight || 200)));

  const parts = [new Uint8Array([0x1b, 0x40])]; // ESC @ initialize

  for (let startY = 0; startY < safeH; startY += safeBand) {
    const rows = Math.min(safeBand, safeH - startY);
    const xL = bytesPerRow & 0xff;
    const xH = (bytesPerRow >> 8) & 0xff;
    const yL = rows & 0xff;
    const yH = (rows >> 8) & 0xff;

    const band = new Uint8Array(8 + bytesPerRow * rows);
    band.set([0x1d, 0x76, 0x30, 0x00, xL, xH, yL, yH], 0);

    for (let ry = 0; ry < rows; ry += 1) {
      const y = startY + ry;
      const rowOffset = 8 + ry * bytesPerRow;
      for (let bx = 0; bx < bytesPerRow; bx += 1) {
        let byteVal = 0;
        for (let bit = 0; bit < 8; bit += 1) {
          const x = bx * 8 + bit;
          if (x < safeW) {
            const idx = (y * safeW + x) * 4;
            const alpha = data[idx + 3] ?? 255;
            if (alpha > 80) {
              const r = data[idx] ?? 255;
              const g = data[idx + 1] ?? 255;
              const b = data[idx + 2] ?? 255;
              const lum = 0.299 * r + 0.587 * g + 0.114 * b;
              if (lum < threshold) {
                byteVal |= 1 << (7 - bit);
              }
            }
          }
        }
        band[rowOffset + bx] = byteVal;
      }
    }

    parts.push(band);
  }

  const trailer = [0x1b, 0x64, Math.max(0, Math.min(10, feedLines))];
  if (cutPaper) {
    trailer.push(0x1d, 0x56, 0x42, 0x00); // GS V B 0 partial cut with feed
  }
  parts.push(new Uint8Array(trailer));

  const totalLen = parts.reduce((sum, arr) => sum + arr.length, 0);
  const out = new Uint8Array(totalLen);
  let cursor = 0;
  for (const part of parts) {
    out.set(part, cursor);
    cursor += part.length;
  }
  return out;
}

function wrapCanvasText(ctx, text, maxWidth) {
  const words = String(text || "").split(/\s+/).filter(Boolean);
  if (!words.length) return [""];
  const lines = [];
  let current = words[0];

  for (let i = 1; i < words.length; i += 1) {
    const next = `${current} ${words[i]}`;
    if (ctx.measureText(next).width <= maxWidth) {
      current = next;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

function createReceiptCanvas(receipt, paperWidth = "80mm") {
  const is58 = paperWidth === "58mm";
  const width = is58 ? 384 : 576;
  const pad = is58 ? 10 : 16;
  const fontFamily = `"Plus Jakarta Sans", "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif`;

  const baseFontSize = is58 ? 20 : 24;
  const smallFontSize = is58 ? 17 : 20;
  const lineHeight = is58 ? 27 : 32;

  const tempCanvas = document.createElement("canvas");
  tempCanvas.width = width;
  const mctx = tempCanvas.getContext("2d");

  const items = Array.isArray(receipt?.items) ? receipt.items : [];
  const totalUsd = Number(receipt?.totalUsd ?? receipt?.total_usd ?? 0);
  const totalKhr =
    receipt?.totalKhr != null
      ? Number(receipt.totalKhr)
      : Math.round((totalUsd * getRuntimeExchangeRate()) / 100) * 100;
  const subtotalUsd = Number(receipt?.subtotalUsd ?? totalUsd);
  const discountUsd = Number(receipt?.discountUsd ?? receipt?.discount_usd ?? 0);
  const deliveryFeeUsd = Number(receipt?.deliveryFeeUsd ?? receipt?.delivery_fee_usd ?? 0);
  const balanceDueUsd = Number(receipt?.balanceDueUsd ?? 0);
  const changeUsd = Number(receipt?.changeUsd ?? 0);
  const changeKhr = Number(receipt?.changeKhr ?? 0);
  const storeName = receipt?.storeName || "SOPHEA MART";
  const storeSub = receipt?.storeSub || "Phnom Penh, Cambodia • +855 61 470 636";
  const footerText = receipt?.footerText || "Thank you! សូមអរគុណសម្រាប់ការគាំទ្រ!";

  // First pass: measure height cleanly
  mctx.font = `600 ${baseFontSize}px ${fontFamily}`;
  let y = pad + (is58 ? 110 : 128);
  const itemRows = items.map((item) => {
    const name = item.name || item.product_name || "Item";
    const qty = Number(item.qty ?? item.quantity ?? 1);
    const unit = item.unit ? String(item.unit).trim() : "";
    const price = Number(item.price || 0);
    const origPrice = Number(item.originalPrice || 0);
    const hasItemDiscount = Number.isFinite(origPrice) && origPrice > price + 0.005;
    const discountPct = hasItemDiscount
      ? Number(item.discountPct || Math.round((1 - price / origPrice) * 100))
      : 0;
    const lineTotal = fmt(Math.round(price * qty * 100) / 100);
    const lines = wrapCanvasText(mctx, name, width - pad * 2);
    y += lines.length * lineHeight + lineHeight + 8;
    return { lines, qty, unit, price, origPrice, hasItemDiscount, discountPct, lineTotal };
  });

  y += 28; // divider
  if (discountUsd > 0) y += lineHeight * 2;
  if (deliveryFeeUsd > 0) y += lineHeight;
  y += lineHeight * 2 + 12; // Total USD + Total KHR
  if (balanceDueUsd > 0.009) y += lineHeight + 4;
  if (changeUsd > 0) y += lineHeight + 6;
  y += smallFontSize * 2 + 54; // payment & thank you

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = Math.max(260, y);
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, canvas.height);
  ctx.fillStyle = "#000000";
  ctx.textBaseline = "top";

  let cy = pad;
  const centerX = width / 2;

  ctx.textAlign = "center";
  ctx.font = `800 ${is58 ? 26 : 32}px ${fontFamily}`;
  ctx.fillText(storeName, centerX, cy, width - pad * 2);
  cy += is58 ? 34 : 42;

  ctx.font = `500 ${smallFontSize}px ${fontFamily}`;
  ctx.fillText(storeSub, centerX, cy, width - pad * 2);
  cy += is58 ? 24 : 28;

  ctx.font = `700 ${smallFontSize}px ${fontFamily}`;
  ctx.fillText(`#${receipt?.id || "POS"} • ${receipt?.date || ""}`, centerX, cy);
  cy += is58 ? 24 : 28;

  if (receipt?.cashier) {
    ctx.font = `500 ${smallFontSize}px ${fontFamily}`;
    ctx.fillText(`Cashier: ${receipt.cashier}`, centerX, cy);
    cy += is58 ? 24 : 28;
  }

  const drawDash = () => {
    cy += 4;
    ctx.save();
    ctx.strokeStyle = "#000000";
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(pad, cy);
    ctx.lineTo(width - pad, cy);
    ctx.stroke();
    ctx.restore();
    cy += 10;
  };

  drawDash();

  itemRows.forEach((row) => {
    ctx.textAlign = "left";
    ctx.font = `700 ${baseFontSize}px ${fontFamily}`;
    row.lines.forEach((line) => {
      ctx.fillText(line, pad, cy);
      cy += lineHeight;
    });

    ctx.font = `500 ${smallFontSize}px ${fontFamily}`;
    const subLabel = row.hasItemDiscount
      ? `${row.qty}${row.unit ? ` ${row.unit}` : ""} x ${fmt(row.price)} (was ${fmt(row.origPrice)} -${row.discountPct}%)`
      : `${row.qty}${row.unit ? ` ${row.unit}` : ""} x ${fmt(row.price)}`;
    ctx.fillText(subLabel, pad + 8, cy, width - pad * 2 - 110);
    ctx.textAlign = "right";
    ctx.font = `700 ${baseFontSize}px ${fontFamily}`;
    ctx.fillText(row.lineTotal, width - pad, cy - 2);
    cy += lineHeight + 4;
  });

  drawDash();

  const drawSummaryLine = (label, value, bold = false, size = baseFontSize) => {
    ctx.font = `${bold ? 800 : 600} ${size}px ${fontFamily}`;
    ctx.textAlign = "left";
    ctx.fillText(label, pad, cy);
    ctx.textAlign = "right";
    ctx.fillText(value, width - pad, cy);
    cy += lineHeight;
  };

  if (discountUsd > 0) {
    drawSummaryLine("Subtotal:", fmt(subtotalUsd), false, smallFontSize);
    drawSummaryLine("Discount:", `-${fmt(discountUsd)}`, false, smallFontSize);
  }
  if (deliveryFeeUsd > 0) {
    drawSummaryLine("Delivery:", fmt(deliveryFeeUsd), false, smallFontSize);
  }

  drawSummaryLine("TOTAL USD:", fmt(totalUsd), true, is58 ? 24 : 28);
  drawSummaryLine("TOTAL KHR:", `${totalKhr.toLocaleString("en-US")} ៛`, true, baseFontSize);

  if (balanceDueUsd > 0.009) {
    drawSummaryLine("BALANCE DUE:", fmt(balanceDueUsd), true, smallFontSize);
  }

  if (changeUsd > 0) {
    drawSummaryLine(
      "CHANGE DUE:",
      `${fmt(changeUsd)} (${changeKhr.toLocaleString("en-US")} ៛)`,
      true,
      smallFontSize,
    );
  }

  if (receipt?.paymentMethod) {
    drawDash();
    const extraLabel = receipt.creditCustomer
      ? ` (${receipt.creditCustomer})`
      : receipt.bankName
        ? ` (${receipt.bankName})`
        : "";
    drawSummaryLine(
      "Payment:",
      String(receipt.paymentMethod).toUpperCase() + extraLabel,
      false,
      smallFontSize,
    );
  }

  cy += 8;
  ctx.textAlign = "center";
  ctx.font = `600 ${smallFontSize}px ${fontFamily}`;
  ctx.fillText(footerText, centerX, cy, width - pad * 2);

  return canvas;
}

export async function printReceiptBluetooth(receipt, paperWidth = "80mm") {
  if (document?.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Proceed cleanly
    }
  }
  const canvas = createReceiptCanvas(receipt, paperWidth);
  const ctx = canvas.getContext("2d");
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const escPos = rgbaToEscPosRaster({
    data: imgData.data,
    width: canvas.width,
    height: canvas.height,
    feedLines: 4,
    cutPaper: true,
  });
  await sendEscPosBytes(escPos);
}

export async function printTestBluetoothReceipt(paperWidth = "80mm") {
  return printReceiptBluetooth(
    {
      id: "TEST-PRINT",
      date: new Date().toLocaleString("en-US", { timeZone: "Asia/Phnom_Penh" }),
      cashier: "Sophea Mart POS",
      paymentMethod: "cash",
      items: [
        { name: "Angkor Beer 330ml / ស្រាបៀរអង្គរ", qty: 2, price: 0.75 },
        { name: "ម្សៅស៊ុប ត្រីក្រហម 145g", qty: 1, price: 0.75 },
      ],
      totalUsd: 2.25,
      totalKhr: 9000,
    },
    paperWidth,
  );
}

export async function printBarcodeLabelsBluetooth(
  labels = [],
  {
    showStoreName = true,
    storeName = "SOPHEA MART",
    showSize = true,
    showKhr = true,
    paperWidth = "58mm",
    bwipjs = null,
  } = {},
) {
  if (!labels.length) return;
  const loader = bwipjs || (await import("bwip-js").then((m) => m?.default || m));
  const width = paperWidth === "80mm" ? 576 : 384;
  const height = paperWidth === "80mm" ? 260 : 210;
  const fontFamily = `"Plus Jakarta Sans", "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif`;

  if (document?.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Ignore
    }
  }

  for (let i = 0; i < labels.length; i += 1) {
    const { product, code, sizeStr } = labels[i];
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = "#000000";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";

    let cy = 8;
    const cx = width / 2;

    if (showStoreName) {
      ctx.font = `800 15px ${fontFamily}`;
      ctx.fillText(storeName || "SOPHEA MART", cx, cy);
      cy += 20;
    }

    ctx.font = `700 20px ${fontFamily}`;
    const nameText = String(product?.name || "Product").slice(0, 32);
    ctx.fillText(nameText, cx, cy);
    cy += 25;

    if (showSize && sizeStr) {
      ctx.font = `600 15px ${fontFamily}`;
      ctx.fillText(sizeStr, cx, cy);
      cy += 19;
    }

    ctx.font = `900 24px ${fontFamily}`;
    const priceLine = showKhr
      ? `${fmt(product?.price)} (${fmtKHR(product?.price)})`
      : fmt(product?.price);
    ctx.fillText(priceLine, cx, cy);
    cy += 28;

    const barcodeCanvas = document.createElement("canvas");
    try {
      loader.toCanvas(barcodeCanvas, {
        bcid: "code128",
        text: String(code || "0001"),
        scale: paperWidth === "80mm" ? 3 : 2,
        height: 11,
        includetext: true,
        textxalign: "center",
        textsize: 10,
        backgroundcolor: "ffffff",
      });
      const maxBw = width - 24;
      const maxBh = Math.max(48, height - cy - 8);
      const scale = Math.min(1, maxBw / barcodeCanvas.width, maxBh / barcodeCanvas.height);
      const dw = Math.round(barcodeCanvas.width * scale);
      const dh = Math.round(barcodeCanvas.height * scale);
      ctx.drawImage(barcodeCanvas, Math.round(cx - dw / 2), cy, dw, dh);
    } catch {
      ctx.font = `700 16px monospace`;
      ctx.fillText(String(code || ""), cx, cy + 16);
    }

    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const bytes = rgbaToEscPosRaster({
      data: imgData.data,
      width: canvas.width,
      height: canvas.height,
      feedLines: 3,
      cutPaper: true,
    });
    await sendEscPosBytes(bytes);
  }
}

export async function shareOrDownloadReceiptImage(receipt, paperWidth = "80mm") {
  if (typeof document === "undefined") return { mode: "unsupported" };
  if (document?.fonts?.ready) {
    try {
      await Promise.race([document.fonts.ready, sleep(500)]);
    } catch {
      // Proceed cleanly
    }
  }
  const canvas = createReceiptCanvas(receipt, paperWidth);
  const blob = await new Promise((resolve) =>
    canvas.toBlob((b) => resolve(b), "image/png"),
  );
  if (!blob) throw new Error("Unable to render receipt PNG image.");

  const safeId = String(receipt?.id || "receipt").replace(/[^a-zA-Z0-9_-]/g, "");
  const fileName = `sophea-mart-${safeId || "receipt"}.png`;

  try {
    if (
      typeof File !== "undefined" &&
      typeof navigator !== "undefined" &&
      typeof navigator.share === "function" &&
      typeof navigator.canShare === "function"
    ) {
      const file = new File([blob], fileName, { type: "image/png" });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: `Sophea Mart #${receipt?.id || "POS"}`,
          files: [file],
        });
        return { mode: "shared", fileName };
      }
    }
  } catch (err) {
    if (err?.name === "AbortError") {
      return { mode: "cancelled", fileName };
    }
    // Fall back to direct image download if Share API fails
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return { mode: "downloaded", fileName };
}

export function isMobilePrintEnvironment() {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return false;
  }
  const ua = navigator.userAgent || "";
  const isMobileUa =
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
  const isIpadDesktopUa =
    navigator.platform === "MacIntel" && Number(navigator.maxTouchPoints || 0) > 1;
  const isStandalone =
    Boolean(window.navigator?.standalone) ||
    Boolean(window.matchMedia?.("(display-mode: standalone)")?.matches);
  return isMobileUa || isIpadDesktopUa || isStandalone;
}

let activeMobilePrintCleanup = null;

function buildStandalonePrintHtmlDocument({ pageCss, bodyCss, html, docTitle = "Sophea / Sokleang Document" }) {
  return `<!DOCTYPE html>
<html lang="km">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapePrintHtml(docTitle)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Battambang:wght@400;700&family=Kantumruy+Pro:wght@400;500;600;700&family=Moul&display=swap" rel="stylesheet" />
  <style>
    ${pageCss}
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    html, body {
      margin: 0; padding: 0; background: #ffffff; color: #0f172a;
      font-family: "Kantumruy Pro", "Noto Sans Khmer", system-ui, -apple-system, sans-serif;
    }
    ${bodyCss}
    .standalone-bar {
      position: sticky; top: 0; z-index: 50; display: flex; justify-content: flex-end; gap: 8px;
      padding: 10px 14px; background: #0f172a; color: #ffffff;
    }
    .standalone-bar button {
      border: 0; border-radius: 8px; padding: 8px 14px; font-weight: 700; font-size: 13px; cursor: pointer;
    }
    @media print { .standalone-bar { display: none !important; } }
  </style>
</head>
<body>
  <div class="standalone-bar">
    <button type="button" style="background:#ffffff;color:#0f172a" onclick="window.print()">បោះពុម្ព / Print</button>
    <button type="button" style="background:#334155;color:#ffffff" onclick="window.close()">បិទ / Close</button>
  </div>
  ${html}
</body>
</html>`;
}

function printHtmlSynchronousTopLevel({ pageCss, bodyCss, html, docTitle = "ឯកសារបោះពុម្ព" }) {
  if (typeof activeMobilePrintCleanup === "function") {
    activeMobilePrintCleanup();
  }

  const isStandalonePwa =
    Boolean(window.navigator?.standalone) ||
    Boolean(window.matchMedia?.("(display-mode: standalone)")?.matches);

  const prevBodyOverflow = document.body.style.overflow;
  document.body.style.overflow = "hidden";

  const styleEl = document.createElement("style");
  styleEl.id = "sophea-mobile-print-style";
  styleEl.textContent = `
    ${pageCss}
    #sophea-mobile-print-root {
      position: fixed;
      inset: 0;
      z-index: 2147483000;
      display: flex;
      flex-direction: column;
      background: #e2e8f0;
      color: #0f172a;
      font-family: "Kantumruy Pro", "Plus Jakarta Sans", "Noto Sans Khmer", system-ui, -apple-system, sans-serif;
    }
    #sophea-mobile-print-root .sophea-preview-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: max(12px, env(safe-area-inset-top)) 12px 12px 12px;
      background: #0f172a;
      color: #ffffff;
      box-shadow: 0 2px 10px rgba(15, 23, 42, 0.25);
      flex-shrink: 0;
    }
    #sophea-mobile-print-root .sophea-preview-title {
      font-size: 13px;
      font-weight: 800;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      min-width: 0;
    }
    #sophea-mobile-print-root .sophea-preview-actions {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
    }
    #sophea-mobile-print-root .sophea-preview-btn {
      border: 0;
      border-radius: 10px;
      padding: 8px 12px;
      font-size: 12px;
      font-weight: 800;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      white-space: nowrap;
      font-family: inherit;
    }
    #sophea-mobile-print-root .sophea-preview-btn.primary {
      background: #ffffff;
      color: #0f172a;
    }
    #sophea-mobile-print-root .sophea-preview-btn.secondary {
      background: #334155;
      color: #ffffff;
    }
    #sophea-mobile-print-root .sophea-preview-btn.close {
      background: #ef4444;
      color: #ffffff;
    }
    #sophea-mobile-print-root .sophea-pwa-tip {
      background: #fef3c7;
      color: #92400e;
      border-bottom: 1px solid #fde68a;
      padding: 8px 12px;
      font-size: 11.5px;
      font-weight: 700;
      text-align: center;
      flex-shrink: 0;
    }
    #sophea-mobile-print-root .sophea-preview-stage {
      flex: 1;
      overflow: auto;
      -webkit-overflow-scrolling: touch;
      padding: 12px 10px max(24px, env(safe-area-inset-bottom)) 10px;
    }
    #sophea-mobile-print-root .sophea-preview-paper {
      background: #ffffff;
      color: #0f172a;
      border-radius: 12px;
      box-shadow: 0 8px 28px rgba(15, 23, 42, 0.16);
      margin: 0 auto;
      max-width: 820px;
      overflow-x: auto;
    }
    #sophea-mobile-print-root .sophea-preview-paper * {
      box-sizing: border-box;
    }
    ${bodyCss}
    @media print {
      html, body {
        margin: 0 !important;
        padding: 0 !important;
        height: auto !important;
        min-height: 0 !important;
        overflow: visible !important;
        background: #ffffff !important;
        color: #000000 !important;
        color-scheme: light !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      body.sophea-printing-isolated > :not(#sophea-mobile-print-root) {
        display: none !important;
      }
      body.sophea-printing-isolated #sophea-mobile-print-root {
        display: block !important;
        visibility: visible !important;
        position: static !important;
        inset: auto !important;
        width: 100% !important;
        margin: 0 !important;
        padding: 0 !important;
        background: #ffffff !important;
        color: #000000 !important;
      }
      body.sophea-printing-isolated #sophea-mobile-print-root .no-print {
        display: none !important;
      }
      body.sophea-printing-isolated #sophea-mobile-print-root .sophea-preview-stage {
        padding: 0 !important;
        overflow: visible !important;
      }
      body.sophea-printing-isolated #sophea-mobile-print-root .sophea-preview-paper {
        box-shadow: none !important;
        border-radius: 0 !important;
        max-width: 100% !important;
        overflow: visible !important;
      }
      body.sophea-printing-isolated #sophea-mobile-print-root * {
        visibility: visible !important;
        box-sizing: border-box;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
    }
  `;

  const container = document.createElement("div");
  container.id = "sophea-mobile-print-root";
  container.setAttribute("role", "dialog");
  container.setAttribute("aria-modal", "true");
  container.innerHTML = `
    <div class="sophea-preview-bar no-print">
      <div class="sophea-preview-title">${escapePrintHtml(docTitle)}</div>
      <div class="sophea-preview-actions">
        <button type="button" class="sophea-preview-btn primary" data-sophea-act="print">បោះពុម្ព</button>
        <button type="button" class="sophea-preview-btn secondary" data-sophea-act="share">ផ្ញើ / PDF</button>
        <button type="button" class="sophea-preview-btn close" data-sophea-act="close">បិទ</button>
      </div>
    </div>
    ${
      isStandalonePwa
        ? `<div class="sophea-pwa-tip no-print">លើ iPhone App (Home Screen)៖ ចុច «ផ្ញើ / PDF» ដើម្បីបោះពុម្ព (AirPrint) ឬរក្សាទុក និងផ្ញើទៅអតិថិជន</div>`
        : ""
    }
    <div class="sophea-preview-stage">
      <div class="sophea-preview-paper">${html}</div>
    </div>
  `;

  document.head.appendChild(styleEl);
  document.body.appendChild(container);
  document.body.classList.add("sophea-printing-isolated");
  void container.offsetHeight;

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    if (activeMobilePrintCleanup === cleanup) activeMobilePrintCleanup = null;
    window.removeEventListener("keydown", onKeyDown);
    try {
      document.body.style.overflow = prevBodyOverflow;
      document.body.classList.remove("sophea-printing-isolated");
      container.remove();
      styleEl.remove();
    } catch {
      // Ignore cleanup errors
    }
  };

  const onKeyDown = (e) => {
    if (e.key === "Escape") cleanup();
  };
  window.addEventListener("keydown", onKeyDown);
  activeMobilePrintCleanup = cleanup;

  const printBtn = container.querySelector('[data-sophea-act="print"]');
  const shareBtn = container.querySelector('[data-sophea-act="share"]');
  const closeBtn = container.querySelector('[data-sophea-act="close"]');

  if (closeBtn) closeBtn.addEventListener("click", cleanup);

  if (printBtn) {
    printBtn.addEventListener("click", () => {
      try {
        window.print();
      } catch {
        // Ignore unsupported standalone print error
      }
    });
  }

  if (shareBtn) {
    shareBtn.addEventListener("click", async () => {
      const fullHtml = buildStandalonePrintHtmlDocument({ pageCss, bodyCss, html, docTitle });
      const blob = new Blob([fullHtml], { type: "text/html;charset=utf-8;" });
      const safeSlug = String(docTitle || "document")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 32) || "document";
      const safeName = `${safeSlug}-${Date.now().toString().slice(-6)}.html`;
      try {
        const file = new File([blob], safeName, { type: "text/html" });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({ title: docTitle, files: [file] });
          return;
        }
      } catch (err) {
        if (err?.name === "AbortError") return;
      }
      const url = URL.createObjectURL(blob);
      const win = window.open(url, "_blank", "noopener,noreferrer");
      if (!win) {
        const a = document.createElement("a");
        a.href = url;
        a.download = safeName;
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    });
  }

  // On regular mobile browsers (Safari/Chrome), immediately open native print sheet too
  if (!isStandalonePwa) {
    try {
      window.print();
    } catch {
      // Preview remains visible so user can still tap Print or Share/PDF
    }
  }
}

/**
 * Prints self-contained HTML with exact @page dimensions.
 * Uses a Full-Screen Mobile Print & Share Preview on smartphones/iOS PWAs
 * (since iOS Home Screen PWAs silently block raw window.print()), and an isolated iframe on desktop.
 */
export function printHtmlIsolated({
  pageCss = "@page { margin: 0; }",
  bodyCss = "",
  html = "",
  docTitle = "ឯកសារបោះពុម្ព",
}) {
  if (typeof document === "undefined") return;

  if (isMobilePrintEnvironment()) {
    printHtmlSynchronousTopLevel({ pageCss, bodyCss, html, docTitle });
    return;
  }

  const existing = document.getElementById("sophea-isolated-print-frame");
  if (existing) existing.remove();

  const iframe = document.createElement("iframe");
  iframe.id = "sophea-isolated-print-frame";
  iframe.setAttribute("aria-hidden", "true");
  // Non-zero real print geometry positioned off-screen (0x0 iframes print blank in Safari & Chrome!)
  iframe.style.position = "fixed";
  iframe.style.left = "-99999px";
  iframe.style.top = "0";
  iframe.style.width = "210mm";
  iframe.style.height = "297mm";
  iframe.style.border = "0";
  iframe.style.visibility = "hidden";
  iframe.style.pointerEvents = "none";
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) return;

  let printed = false;
  let cleanupTimer = null;
  const cleanup = () => {
    if (cleanupTimer) clearTimeout(cleanupTimer);
    try {
      iframe.remove();
    } catch {
      // Ignore cleanup errors
    }
  };

  const triggerPrint = async () => {
    if (printed) return;
    printed = true;
    try {
      if (iframe.contentWindow?.document?.fonts?.ready) {
        await Promise.race([
          iframe.contentWindow.document.fonts.ready,
          sleep(900),
        ]);
      }
      iframe.contentWindow?.addEventListener?.("afterprint", cleanup, { once: true });
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      cleanupTimer = setTimeout(cleanup, 60000);
    } catch {
      cleanup();
    }
  };

  // Register onload BEFORE doc.write/doc.close so synchronous load events are never missed
  iframe.onload = () => setTimeout(triggerPrint, 60);

  doc.open();
  doc.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapePrintHtml(docTitle || "Sophea Mart")}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Battambang:wght@400;700&family=Kantumruy+Pro:wght@400;600;700&family=Moul&family=Plus+Jakarta+Sans:wght@500;700;800&display=swap" />
  <style>
    ${pageCss}
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #000000;
      color-scheme: light;
      font-family: "Plus Jakarta Sans", "Kantumruy Pro", "Noto Sans Khmer", system-ui, sans-serif;
    }
    ${bodyCss}
  </style>
</head>
<body>${html}</body>
</html>`);
  doc.close();

  setTimeout(triggerPrint, 320);
}

export function printReceiptSystem(receipt, paperWidth = "80mm") {
  const is58 = paperWidth === "58mm";
  const pageWidth = is58 ? "58mm" : "80mm";
  const contentWidth = is58 ? "52mm" : "74mm";

  const items = Array.isArray(receipt?.items) ? receipt.items : [];
  const totalUsd = Number(receipt?.totalUsd ?? receipt?.total_usd ?? 0);
  const totalKhr =
    receipt?.totalKhr != null
      ? Number(receipt.totalKhr)
      : Math.round((totalUsd * getRuntimeExchangeRate()) / 100) * 100;
  const subtotalUsd = Number(receipt?.subtotalUsd ?? totalUsd);
  const discountUsd = Number(receipt?.discountUsd ?? receipt?.discount_usd ?? 0);
  const changeUsd = Number(receipt?.changeUsd ?? 0);
  const changeKhr = Number(receipt?.changeKhr ?? 0);

  const itemsHtml = items
    .map((item) => {
      const name = escapePrintHtml(item.name || item.product_name || "Item");
      const qty = Number(item.qty ?? item.quantity ?? 1);
      const price = Number(item.price || 0);
      const origPrice = Number(item.originalPrice || 0);
      const hasItemDiscount = Number.isFinite(origPrice) && origPrice > price + 0.005;
      const discountPct = hasItemDiscount
        ? Number(item.discountPct || Math.round((1 - price / origPrice) * 100))
        : 0;
      const lineTotal = fmt(Math.round(price * qty * 100) / 100);
      return `
        <div class="item">
          <div class="item-name">${name}</div>
          <div class="row item-sub">
            <span>${qty} &times; ${
              hasItemDiscount
                ? `<span style="text-decoration:line-through;opacity:0.65;">${escapePrintHtml(fmt(origPrice))}</span> <strong>${escapePrintHtml(fmt(price))}</strong> (-${discountPct}%)`
                : escapePrintHtml(fmt(price))
            }</span>
            <strong>${escapePrintHtml(lineTotal)}</strong>
          </div>
        </div>
      `;
    })
    .join("");

  const html = `
    <div class="receipt">
      <div class="center">
        <div class="brand">SOPHEA MART</div>
        <div class="muted">Phnom Penh, Cambodia</div>
        <div class="muted">Tel: +855 61 470 636</div>
        <div class="meta">#${escapePrintHtml(receipt?.id || "POS")} &bull; ${escapePrintHtml(receipt?.date || "")}</div>
        ${receipt?.cashier ? `<div class="meta">Cashier: ${escapePrintHtml(receipt.cashier)}</div>` : ""}
        ${
          receipt?.paymentMethod === "credit"
            ? `<div class="credit-tag">CREDIT / UNPAID${
                receipt.creditCustomer ? `: ${escapePrintHtml(receipt.creditCustomer)}` : ""
              }</div>`
            : ""
        }
      </div>

      <div class="dash"></div>
      <div>${itemsHtml}</div>
      <div class="dash"></div>

      ${
        discountUsd > 0
          ? `<div class="row small"><span>Subtotal:</span><span>${escapePrintHtml(fmt(subtotalUsd))}</span></div>
             <div class="row small"><span>Discount:</span><span>-${escapePrintHtml(fmt(discountUsd))}</span></div>`
          : ""
      }
      <div class="row total">
        <span>TOTAL USD:</span>
        <span>${escapePrintHtml(fmt(totalUsd))}</span>
      </div>
      <div class="row khr">
        <span>TOTAL KHR:</span>
        <span>${escapePrintHtml(totalKhr.toLocaleString("en-US"))} &#6107;</span>
      </div>
      ${
        changeUsd > 0
          ? `<div class="row small bold" style="margin-top:4px;">
               <span>CHANGE DUE:</span>
               <span>${escapePrintHtml(fmt(changeUsd))} (${escapePrintHtml(changeKhr.toLocaleString("en-US"))} &#6107;)</span>
             </div>`
          : ""
      }
      ${
        receipt?.paymentMethod
          ? `<div class="dash"></div>
             <div class="row small">
               <span>Payment:</span>
               <span style="text-transform:uppercase;">${escapePrintHtml(receipt.paymentMethod)}${
                 receipt.bankName ? ` (${escapePrintHtml(receipt.bankName)})` : ""
               }</span>
             </div>`
          : ""
      }

      <div class="center thanks">
        Thank you for shopping with us!<br />
        សូមអរគុណ!
      </div>
    </div>
  `;

  printHtmlIsolated({
    docTitle: `Sophea Mart #${receipt?.id || "POS"}`,
    pageCss: `@page { size: ${pageWidth} auto; margin: 0; }`,
    bodyCss: `
      .receipt { width: ${contentWidth}; margin: 0 auto; padding: ${is58 ? "2mm 1mm 6mm" : "3mm 2mm 8mm"}; font-size: ${is58 ? "10.5px" : "12px"}; line-height: 1.38; color: #000; }
      .center { text-align: center; }
      .brand { font-size: ${is58 ? "15px" : "18px"}; font-weight: 800; letter-spacing: 0.03em; }
      .muted, .meta { font-size: ${is58 ? "9.5px" : "10.5px"}; color: #111; }
      .credit-tag { display: inline-block; margin-top: 3px; padding: 1px 6px; border: 1px solid #000; font-weight: 700; font-size: 10px; }
      .dash { border-top: 1px dashed #000; margin: 6px 0; }
      .item { margin-bottom: 5px; page-break-inside: avoid; }
      .item-name { font-weight: 600; word-break: break-word; }
      .row { display: flex; justify-content: space-between; align-items: baseline; gap: 6px; }
      .item-sub { font-size: ${is58 ? "9.5px" : "11px"}; }
      .small { font-size: ${is58 ? "9.5px" : "11px"}; }
      .bold { font-weight: 700; }
      .total { font-size: ${is58 ? "13px" : "15px"}; font-weight: 800; margin-top: 2px; }
      .khr { font-size: ${is58 ? "11px" : "12.5px"}; font-weight: 700; margin-top: 2px; }
      .thanks { margin-top: 10px; font-size: ${is58 ? "11px" : "12px"}; font-weight: 500; line-height: 1.5; }
    `,
    html,
  });
}

export function printBarcodeSheetSystem({
  labels = [],
  labelWidth = "40x30", // "40x30" | "50x30" | "58mm" | "shelf" | "compact"
  showStoreName = true,
  storeName = "SOPHEA MART",
  showSize = true,
  showKhr = true,
  renderedImages = new Map(),
}) {
  if (!labels.length) return;

  let pageCss = "@page { size: A4 portrait; margin: 6mm; }";
  if (labelWidth === "40x30") {
    pageCss = "@page { size: 40mm 30mm; margin: 0; }";
  } else if (labelWidth === "50x30") {
    pageCss = "@page { size: 50mm 30mm; margin: 0; }";
  } else if (labelWidth === "58mm") {
    pageCss = "@page { size: 58mm auto; margin: 0; }";
  }

  const labelCardsHtml = labels
    .map(({ key, product, code, sizeStr }) => {
      const dataUrl = renderedImages.get(code) || "";
      return `
        <div class="label-card">
          ${showStoreName ? `<div class="store">${escapePrintHtml(storeName || "SOPHEA MART")}</div>` : ""}
          <div class="name">${escapePrintHtml(product?.name || "Product")}</div>
          ${showSize && sizeStr ? `<div class="size">${escapePrintHtml(sizeStr)}</div>` : ""}
          <div class="price">
            ${escapePrintHtml(fmt(product?.price))}
            ${
              showKhr
                ? `<span class="khr">(${escapePrintHtml(fmtKHR(product?.price))})</span>`
                : ""
            }
          </div>
          ${
            dataUrl
              ? `<img class="barcode-img" src="${dataUrl}" alt="${escapePrintHtml(code)}" />`
              : `<div class="code-fallback">${escapePrintHtml(code)}</div>`
          }
        </div>
      `;
    })
    .join("");

  const stickerBodyCss =
    labelWidth === "40x30"
      ? `
      .sheet { width: 40mm; }
      .label-card { width: 40mm; height: 29.5mm; padding: 1.5mm 2mm; display: flex; flex-direction: column; justify-content: space-between; align-items: center; text-align: center; page-break-after: always; break-after: page; overflow: hidden; }
      .label-card:last-child { page-break-after: auto; break-after: auto; }
      .store { font-size: 6.5px; font-weight: 800; letter-spacing: 0.05em; }
      .name { font-size: 8.5px; font-weight: 700; line-height: 1.15; max-width: 36mm; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .size { font-size: 7px; color: #222; }
      .price { font-size: 10.5px; font-weight: 800; line-height: 1.1; }
      .khr { font-size: 7.5px; font-weight: 600; margin-left: 2px; }
      .barcode-img { width: auto; max-width: 35mm; height: 11.5mm; object-fit: contain; display: block; }
    `
      : labelWidth === "50x30"
        ? `
      .sheet { width: 50mm; }
      .label-card { width: 50mm; height: 29.5mm; padding: 1.5mm 2.5mm; display: flex; flex-direction: column; justify-content: space-between; align-items: center; text-align: center; page-break-after: always; break-after: page; overflow: hidden; }
      .label-card:last-child { page-break-after: auto; break-after: auto; }
      .store { font-size: 7px; font-weight: 800; letter-spacing: 0.05em; }
      .name { font-size: 9.5px; font-weight: 700; line-height: 1.15; max-width: 45mm; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .size { font-size: 7.5px; color: #222; }
      .price { font-size: 11.5px; font-weight: 800; line-height: 1.1; }
      .khr { font-size: 8px; font-weight: 600; margin-left: 2px; }
      .barcode-img { width: auto; max-width: 44mm; height: 12mm; object-fit: contain; display: block; }
    `
        : labelWidth === "58mm"
          ? `
      .sheet { width: 54mm; margin: 0 auto; }
      .label-card { width: 100%; padding: 2.5mm 1.5mm; border-bottom: 1px dashed #666; text-align: center; page-break-inside: avoid; break-inside: avoid; }
      .store { font-size: 8px; font-weight: 800; letter-spacing: 0.06em; }
      .name { font-size: 11px; font-weight: 700; margin: 2px 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .size { font-size: 8.5px; color: #222; }
      .price { font-size: 14px; font-weight: 800; margin: 2px 0; }
      .khr { font-size: 9.5px; font-weight: 600; margin-left: 3px; }
      .barcode-img { width: auto; max-width: 48mm; height: 14mm; object-fit: contain; margin: 2px auto 0; display: block; }
    `
          : `
      .sheet { display: grid; grid-template-columns: repeat(${labelWidth === "compact" ? 4 : 3}, minmax(0, 1fr)); gap: 3mm; }
      .label-card { border: 1px dashed #94a3b8; border-radius: 4px; padding: 2.5mm; text-align: center; break-inside: avoid; page-break-inside: avoid; background: #fff; }
      .store { font-size: 8px; font-weight: 800; letter-spacing: 0.06em; color: #334155; }
      .name { font-size: 10.5px; font-weight: 700; margin: 2px 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .size { font-size: 8.5px; color: #475569; }
      .price { font-size: 13px; font-weight: 800; margin: 2px 0; }
      .khr { font-size: 9px; font-weight: 600; margin-left: 3px; }
      .barcode-img { width: auto; max-width: 100%; height: ${labelWidth === "compact" ? "11.5mm" : "13mm"}; object-fit: contain; margin: 2px auto 0; display: block; }
    `;

  printHtmlIsolated({
    docTitle: `${storeName || "Sophea Mart"} Labels`,
    pageCss,
    bodyCss: `
      ${stickerBodyCss}
      .code-fallback { font-family: monospace; font-size: 11px; font-weight: 700; margin-top: 4px; }
    `,
    html: `<div class="sheet">${labelCardsHtml}</div>`,
  });
}
