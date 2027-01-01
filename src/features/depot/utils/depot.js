// Pure Business Logic for Cambodian Construction Materials Depot (ដេប៉ូលក់គ្រឿងសំណង់)
import { getRuntimeExchangeRate } from "../../../shared/utils/currency.js";

export function round2(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

export function round4(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 10000) / 10000;
}

const KHMER_DIGITS = "០១២៣៤៥៦៧៨៩";

/**
 * Parses numeric user input cleanly, supporting Khmer numerals (០-៩) and thousand commas.
 */
export function parseDepotNumber(val, fallback = 0) {
  if (typeof val === "number") return Number.isFinite(val) ? val : fallback;
  const raw = String(val ?? "").trim();
  if (!raw) return fallback;
  const normalized = raw
    .replace(/[០-៩]/g, (ch) => String(KHMER_DIGITS.indexOf(ch)))
    .replace(/,/g, "")
    .replace(/\s+/g, "");
  const n = Number(normalized);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Returns the unit price in USD for a material based on customer tier
 * ('retail' | 'contractor' | 'wholesale') and sale unit mode ('base' | 'bulk').
 */
export function getDepotTierUnitPrice(material, priceTier = "retail", unitMode = "base") {
  if (!material) return 0;
  const retail = Math.max(0, Number(material.retail_price_usd || 0));
  const contractor =
    Number(material.contractor_price_usd || 0) > 0
      ? Number(material.contractor_price_usd)
      : retail;
  const wholesale =
    Number(material.wholesale_price_usd || 0) > 0
      ? Number(material.wholesale_price_usd)
      : contractor;

  const baseUnitPrice =
    priceTier === "wholesale"
      ? wholesale
      : priceTier === "contractor"
        ? contractor
        : retail;

  if (unitMode === "bulk" && material.bulk_unit && Number(material.units_per_bulk || 1) > 1) {
    const conv = Number(material.units_per_bulk);
    if (
      priceTier === "wholesale" &&
      material.bulk_price_usd !== null &&
      material.bulk_price_usd !== undefined &&
      Number(material.bulk_price_usd) > 0
    ) {
      return round4(Number(material.bulk_price_usd));
    }
    if (
      priceTier === "retail" &&
      material.bulk_price_usd !== null &&
      material.bulk_price_usd !== undefined &&
      Number(material.bulk_price_usd) > 0
    ) {
      return round4(Number(material.bulk_price_usd));
    }
    return round4(baseUnitPrice * conv);
  }

  return round4(baseUnitPrice);
}

/**
 * Normalizes all selectable selling sections/units for a construction material.
 * Supports custom multi-section pricing (e.g. 1 m³, 2.5m³ small truck, 5m³ dump truck,
 * 1L/5L/18L paint buckets, 1 bar / 1 bundle / 1 ton rebar) AND stays 100% compatible
 * with legacy materials that only define base_unit / bulk_unit.
 */
export function getMaterialSaleOptions(material) {
  if (!material) return [];
  const custom = Array.isArray(material.price_sections)
    ? material.price_sections
        .filter((s) => s && String(s.label || "").trim() && Number(s.factor) > 0)
        .map((s, idx) => ({
          id: String(s.id || `sec-${idx}`),
          label: String(s.label).trim(),
          factor: round4(Number(s.factor)),
          retail_usd: Math.max(0, round4(Number(s.retail_usd ?? 0))),
          contractor_usd:
            Number(s.contractor_usd) > 0
              ? round4(Number(s.contractor_usd))
              : Math.max(0, round4(Number(s.retail_usd ?? 0))),
          wholesale_usd:
            Number(s.wholesale_usd) > 0
              ? round4(Number(s.wholesale_usd))
              : Number(s.contractor_usd) > 0
                ? round4(Number(s.contractor_usd))
                : Math.max(0, round4(Number(s.retail_usd ?? 0))),
          isCustom: true,
        }))
    : [];

  if (custom.length > 0) return custom;

  const baseUnit = material.base_unit || "បាវ";
  const options = [
    {
      id: "base",
      label: baseUnit,
      factor: 1,
      retail_usd: getDepotTierUnitPrice(material, "retail", "base"),
      contractor_usd: getDepotTierUnitPrice(material, "contractor", "base"),
      wholesale_usd: getDepotTierUnitPrice(material, "wholesale", "base"),
      isCustom: false,
    },
  ];

  if (material.bulk_unit && Number(material.units_per_bulk || 1) > 1) {
    options.push({
      id: "bulk",
      label: material.bulk_unit,
      factor: round4(Number(material.units_per_bulk)),
      retail_usd: getDepotTierUnitPrice(material, "retail", "bulk"),
      contractor_usd: getDepotTierUnitPrice(material, "contractor", "bulk"),
      wholesale_usd: getDepotTierUnitPrice(material, "wholesale", "bulk"),
      isCustom: false,
    });
  }

  return options;
}

/**
 * Computes a normalized Depot invoice/quotation line item with base-unit conversion,
 * multi-section pricing support, and automatic cost-floor guard.
 */
export function computeDepotLineItem({
  material,
  unitMode = "base",
  sectionId = null,
  qty = 1,
  priceTier = "retail",
  customUnitPrice = null,
}) {
  const cleanQty = Math.max(0, round2(Number(qty || 0)));
  const baseUnit = material?.base_unit || "បាវ";

  const options = getMaterialSaleOptions(material);
  let matchedSection = null;
  if (sectionId) {
    matchedSection = options.find((o) => o.id === String(sectionId)) || null;
  } else if (unitMode === "bulk") {
    matchedSection = options.find((o) => o.id === "bulk") || null;
  } else if (unitMode === "base" && options.length > 0 && !options[0].isCustom) {
    matchedSection = options[0];
  } else if (options.length > 0 && unitMode !== "base" && unitMode !== "bulk") {
    matchedSection = options.find((o) => o.id === String(unitMode)) || options[0];
  }

  let conversion = 1;
  let saleUnit = baseUnit;
  let tierPrice = 0;
  let resolvedUnitMode = "base";

  if (matchedSection && matchedSection.isCustom) {
    conversion = matchedSection.factor;
    saleUnit = matchedSection.label;
    resolvedUnitMode = matchedSection.id;
    tierPrice =
      priceTier === "wholesale"
        ? matchedSection.wholesale_usd
        : priceTier === "contractor"
          ? matchedSection.contractor_usd
          : matchedSection.retail_usd;
  } else {
    const hasBulk =
      unitMode === "bulk" &&
      Boolean(material?.bulk_unit) &&
      Number(material?.units_per_bulk || 1) > 1;
    conversion = hasBulk ? Number(material.units_per_bulk) : 1;
    saleUnit = hasBulk ? material.bulk_unit : baseUnit;
    resolvedUnitMode = hasBulk ? "bulk" : "base";
    tierPrice = getDepotTierUnitPrice(material, priceTier, resolvedUnitMode);
  }

  const unitPriceUsd =
    customUnitPrice !== null && customUnitPrice !== undefined && customUnitPrice !== ""
      ? Math.max(0, round4(Number(customUnitPrice)))
      : tierPrice;

  const baseCostUsd = Math.max(0, round4(Number(material?.cost_usd || 0)));
  const saleUnitCostUsd = round4(baseCostUsd * conversion);
  const baseQtyOrdered = round2(cleanQty * conversion);
  const lineTotalUsd = round2(cleanQty * unitPriceUsd);
  const lineCostUsd = round2(baseQtyOrdered * baseCostUsd);
  const isBelowCost = baseCostUsd > 0 && unitPriceUsd + 0.0001 < saleUnitCostUsd;

  return {
    material_id: material?.id ?? null,
    name: material?.name || "Material",
    spec: material?.spec || "",
    sale_unit: saleUnit,
    base_unit: baseUnit,
    unit_mode: resolvedUnitMode,
    section_id: matchedSection?.id || resolvedUnitMode,
    conversion,
    qty_ordered: cleanQty,
    qty_delivered: 0,
    base_qty_ordered: baseQtyOrdered,
    base_qty_delivered: 0,
    unit_price_usd: unitPriceUsd,
    base_cost_usd: baseCostUsd,
    sale_unit_cost_usd: saleUnitCostUsd,
    line_total_usd: lineTotalUsd,
    line_cost_usd: lineCostUsd,
    is_below_cost: isBelowCost,
  };
}

/**
 * Computes complete Depot order financials (USD + rounded KHR, deposit, unpaid balance, profit).
 */
export function computeDepotOrderTotals({
  items = [],
  discountUsd = 0,
  deliveryFeeUsd = 0,
  paidUsd = 0,
  exchangeRate = null,
}) {
  const rate =
    Number(exchangeRate) >= 3000 ? Number(exchangeRate) : getRuntimeExchangeRate();

  const subtotalUsd = round2(
    (items || []).reduce((sum, it) => {
      const line =
        it?.line_total_usd != null
          ? Number(it.line_total_usd)
          : Number(it?.qty_ordered || 0) * Number(it?.unit_price_usd || 0);
      return sum + (Number.isFinite(line) ? line : 0);
    }, 0),
  );

  const safeDiscount = Math.min(subtotalUsd, Math.max(0, round2(discountUsd)));
  const safeDelivery = Math.max(0, round2(deliveryFeeUsd));
  const totalUsd = round2(Math.max(0, subtotalUsd - safeDiscount + safeDelivery));
  const totalKhr = Math.round((totalUsd * rate) / 100) * 100;

  const safePaid = Math.min(totalUsd, Math.max(0, round2(paidUsd)));
  const balanceDueUsd = round2(Math.max(0, totalUsd - safePaid));
  const balanceDueKhr = Math.round((balanceDueUsd * rate) / 100) * 100;

  const totalCostUsd = round2(
    (items || []).reduce((sum, it) => {
      const baseQty =
        it?.base_qty_ordered != null
          ? Number(it.base_qty_ordered)
          : Number(it?.qty_ordered || 0) * Math.max(0.001, Number(it?.conversion || 1));
      const baseCost = Math.max(0, Number(it?.base_cost_usd || 0));
      return sum + baseQty * baseCost;
    }, 0),
  );

  const grossProfitUsd = round2(subtotalUsd - safeDiscount - totalCostUsd);

  return {
    subtotalUsd,
    discountUsd: safeDiscount,
    deliveryFeeUsd: safeDelivery,
    totalUsd,
    totalKhr,
    paidUsd: safePaid,
    balanceDueUsd,
    balanceDueKhr,
    totalCostUsd,
    grossProfitUsd,
    exchangeRate: rate,
  };
}

/**
 * Classifies Depot material stock health (supports decimal stock like 12.5 m³ sand).
 */
export function getDepotStockHealth(material) {
  if (!material) return { status: "out", qty: 0 };
  if (material.is_active === false) {
    return { status: "hidden", qty: Number(material.stock_qty || 0) };
  }
  const qty = round2(Number(material.stock_qty || 0));
  const threshold = Math.max(0, Number(material.low_stock_threshold ?? 10));
  if (qty <= 0) return { status: "out", qty: 0 };
  if (qty <= threshold) return { status: "low", qty };
  return { status: "healthy", qty };
}

/**
 * Returns remaining undelivered items for an order (ទំនិញអតិថិជនផ្ញើទុកមិនទាន់ដឹក).
 */
export function computeRemainingDeliveryItems(order) {
  const items = Array.isArray(order?.items) ? order.items : [];
  return items
    .map((item, idx) => {
      const ordered = round2(Number(item.qty_ordered || 0));
      const delivered = round2(Number(item.qty_delivered || 0));
      const remaining = round2(Math.max(0, ordered - delivered));
      const conv = Math.max(0.0001, Number(item.conversion || 1));
      return {
        index: idx,
        material_id: item.material_id,
        name: item.name,
        spec: item.spec || "",
        sale_unit: item.sale_unit || item.base_unit || "",
        base_unit: item.base_unit || item.sale_unit || "",
        conversion: conv,
        qty_ordered: ordered,
        qty_delivered: delivered,
        qty_remaining: remaining,
        base_qty_remaining: round2(remaining * conv),
        unit_price_usd: Number(item.unit_price_usd || 0),
      };
    })
    .filter((row) => row.qty_remaining > 0.001);
}

/**
 * Applies a dispatched delivery trip to order items, capping at remaining quantities,
 * and returns updated order items, trip items, next deliveryStatus, and base-unit stock deductions.
 */
export function applyDeliveryTripToOrderItems(orderItems = [], requestedQtys = {}) {
  const updatedItems = [];
  const tripItems = [];
  const stockDeductions = [];
  let totalRemainingAfter = 0;
  let totalDeliveredAfter = 0;

  (orderItems || []).forEach((item, idx) => {
    const ordered = round2(Number(item.qty_ordered || 0));
    const alreadyDelivered = round2(Number(item.qty_delivered || 0));
    const remainingBefore = round2(Math.max(0, ordered - alreadyDelivered));
    const conv = Math.max(0.0001, Number(item.conversion || 1));

    const reqRaw = Number(requestedQtys[idx] ?? requestedQtys[item.material_id] ?? 0);
    const sendQty = round2(
      Math.min(remainingBefore, Math.max(0, Number.isFinite(reqRaw) ? reqRaw : 0)),
    );
    const nextDelivered = round2(alreadyDelivered + sendQty);
    const nextBaseDelivered = round2(nextDelivered * conv);
    const remainingAfter = round2(Math.max(0, ordered - nextDelivered));

    totalRemainingAfter = round2(totalRemainingAfter + remainingAfter);
    totalDeliveredAfter = round2(totalDeliveredAfter + nextDelivered);

    updatedItems.push({
      ...item,
      qty_delivered: nextDelivered,
      base_qty_delivered: nextBaseDelivered,
    });

    if (sendQty > 0) {
      const baseSent = round2(sendQty * conv);
      tripItems.push({
        material_id: item.material_id,
        name: item.name,
        spec: item.spec || "",
        sale_unit: item.sale_unit || item.base_unit || "",
        base_unit: item.base_unit || item.sale_unit || "",
        qty_ordered: ordered,
        qty_sent: sendQty,
        qty_remaining: remainingAfter,
        base_qty_sent: baseSent,
        unit_price_usd: Number(item.unit_price_usd || 0),
      });
      if (item.material_id) {
        stockDeductions.push({
          material_id: item.material_id,
          delta_base_qty: -baseSent,
        });
      }
    }
  });

  const deliveryStatus =
    totalRemainingAfter <= 0.001
      ? "delivered"
      : totalDeliveredAfter > 0
        ? "partial"
        : "pending";

  return {
    updatedItems,
    tripItems,
    stockDeductions,
    deliveryStatus,
    totalRemainingAfter,
  };
}

/**
 * Computes contractor/customer account debt summary & credit limit health.
 */
export function computeContractorAccountSummary(customer, orders = []) {
  const customerOrders = (orders || []).filter(
    (o) =>
      o.doc_type === "invoice" &&
      o.status !== "voided" &&
      (customer?.id && Number(o.customer_id) === Number(customer.id)),
  );

  let totalBilledUsd = 0;
  let totalPaidUsd = 0;
  let unpaidCount = 0;
  let heldDeliveryCount = 0;
  let oldestUnpaidMs = null;
  let lastOrderAt = null;

  for (const o of customerOrders) {
    const tot = round2(Number(o.total_usd || 0));
    const paid = round2(Number(o.paid_usd || 0));
    const bal = round2(Math.max(0, tot - paid));
    totalBilledUsd = round2(totalBilledUsd + tot);
    totalPaidUsd = round2(totalPaidUsd + paid);
    const createdMs = o.created_at ? Date.parse(o.created_at) : NaN;
    if (Number.isFinite(createdMs)) {
      if (!lastOrderAt || createdMs > Date.parse(lastOrderAt)) {
        lastOrderAt = o.created_at;
      }
      if (bal > 0.009 && (oldestUnpaidMs === null || createdMs < oldestUnpaidMs)) {
        oldestUnpaidMs = createdMs;
      }
    }
    if (bal > 0.009) unpaidCount += 1;
    if (o.delivery_status === "pending" || o.delivery_status === "partial") {
      heldDeliveryCount += 1;
    }
  }

  const balanceDueUsd = round2(Math.max(0, totalBilledUsd - totalPaidUsd));
  const limit = Math.max(0, round2(Number(customer?.credit_limit_usd || 0)));
  const isOverLimit = limit > 0 && balanceDueUsd > limit;
  const limitUsagePct = limit > 0 ? Math.min(100, Math.round((balanceDueUsd / limit) * 100)) : 0;
  const oldestUnpaidDays =
    oldestUnpaidMs !== null && balanceDueUsd > 0.009
      ? Math.max(0, Math.floor((Date.now() - oldestUnpaidMs) / (1000 * 60 * 60 * 24)))
      : 0;

  return {
    ordersCount: customerOrders.length,
    unpaidCount,
    heldDeliveryCount,
    totalBilledUsd,
    totalPaidUsd,
    balanceDueUsd,
    creditLimitUsd: limit,
    isOverLimit,
    limitUsagePct,
    oldestUnpaidDays,
    lastOrderAt,
  };
}

/**
 * Generates clean, collision-resistant Depot document codes.
 */
export function generateDepotDocId(docType = "invoice", customInvoicePrefix = "") {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  const suffix = String(Date.now()).slice(-4) + String(Math.floor(Math.random() * 90 + 10));
  const cleanCustom = String(customInvoicePrefix || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 6);
  const invPrefix = cleanCustom.length >= 2 ? cleanCustom : "DP";
  const prefix =
    docType === "booking"
      ? "BK"
      : docType === "quotation"
        ? "QT"
        : docType === "delivery"
          ? "DL"
          : docType === "receipt"
            ? "IN"
            : invPrefix;
  return `${prefix}-${y}${m}${d}-${suffix.slice(-5)}`;
}

// Default Prey Veng Province Delivery Fee Zones ($ USD — fully customizable in Depot)
export const DEFAULT_PREY_VENG_ZONE_FEES = {
  "1410": { nameKm: "ក្រុងព្រៃវែង", nameEn: "Prey Veng Krong", feeUsd: 5 },
  "1413": { nameKm: "ស្រុកស្វាយអន្ទរ", nameEn: "Svay Antor", feeUsd: 8 },
  "1411": { nameKm: "ស្រុកពោធិ៍រៀង", nameEn: "Pou Rieng", feeUsd: 8 },
  "1401": { nameKm: "ស្រុកបាភ្នំ", nameEn: "Ba Phnum", feeUsd: 10 },
  "1407": { nameKm: "ស្រុកពាមរក៍ (អ្នកលឿង)", nameEn: "Peam Ro (Neak Loeung)", feeUsd: 12 },
  "1408": { nameKm: "ស្រុកពារាំង", nameEn: "Pea Reang", feeUsd: 10 },
  "1405": { nameKm: "ស្រុកមេសាង", nameEn: "Me Sang", feeUsd: 12 },
  "1403": { nameKm: "ស្រុកកំពង់ត្របែក", nameEn: "Kampong Trabaek", feeUsd: 15 },
  "1404": { nameKm: "ស្រុកកញ្ជ្រៀច", nameEn: "Kanhchriech", feeUsd: 12 },
  "1402": { nameKm: "ស្រុកកំចាយមារ", nameEn: "Kamchay Mear", feeUsd: 15 },
  "1409": { nameKm: "ស្រុកព្រះស្តេច", nameEn: "Preah Sdach", feeUsd: 15 },
  "1406": { nameKm: "ស្រុកពាមជរ", nameEn: "Peam Chor", feeUsd: 15 },
  "1412": { nameKm: "ស្រុកស៊ីធរកណ្តាល", nameEn: "Sithor Kandal", feeUsd: 12 },
  other: { nameKm: "ខេត្តផ្សេងៗ / ក្រៅខេត្តព្រៃវែង", nameEn: "Other Provinces", feeUsd: 20 },
};

/**
 * Looks up configured delivery truck fee ($ USD) across custom nearby places (villages,
 * communes, markets, custom zones) AND districts. Most specific custom place match wins first,
 * followed by district code, district name, and "other" fallback.
 */
export function lookupDeliveryZoneFee(zoneFeesMap = {}, { districtCode = "", addressText = "" } = {}) {
  const hasCustomMap = zoneFeesMap && typeof zoneFeesMap === "object" && Object.keys(zoneFeesMap).length > 0;
  const activeZones = hasCustomMap ? zoneFeesMap : DEFAULT_PREY_VENG_ZONE_FEES;
  const entries = Object.entries(activeZones).filter(([k, v]) => k !== "other" && v);

  const cleanAddr = String(addressText || "").toLowerCase();

  // 1. Check custom / specific local place names first (e.g. commune, village, nearby market)
  // Custom keys (non-4-digit district codes) are prioritized over broad district matches!
  if (cleanAddr) {
    const sortedBySpecificity = [...entries].sort(([kA, a], [kB, b]) => {
      const aIsDistrictCode = /^\d{4}$/.test(kA);
      const bIsDistrictCode = /^\d{4}$/.test(kB);
      if (aIsDistrictCode !== bIsDistrictCode) return aIsDistrictCode ? 1 : -1;
      return String(b.nameKm || "").length - String(a.nameKm || "").length;
    });

    for (const [code, entry] of sortedBySpecificity) {
      if (/^\d{4}$/.test(code)) continue; // District codes checked in step 2/3
      const tokens = [entry.nameKm, entry.nameEn, entry.matchText]
        .filter(Boolean)
        .flatMap((t) => String(t).split(/[,/|]+/))
        .map((t) =>
          t
            .replace(/^(ភូមិ|ឃុំ|សង្កាត់|ស្រុក|ក្រុង|ខេត្ត)\s*/g, "")
            .replace(/\s*\(.*\)$/, "")
            .trim()
            .toLowerCase(),
        )
        .filter((t) => t.length >= 2);

      if (tokens.some((tok) => cleanAddr.includes(tok))) {
        return {
          feeUsd: Math.max(0, round2(Number(entry.feeUsd ?? 0))),
          zoneLabel: entry.nameKm || entry.nameEn || code,
          matchedKey: code,
        };
      }
    }
  }

  // 2. Exact district code match (e.g. "1401" Ba Phnum)
  if (districtCode && activeZones[districtCode]) {
    const hit = activeZones[districtCode];
    return {
      feeUsd: Math.max(0, round2(Number(hit.feeUsd ?? 0))),
      zoneLabel: hit.nameKm || hit.nameEn || districtCode,
      matchedKey: districtCode,
    };
  }

  // 3. District name substring match from addressText
  if (cleanAddr) {
    for (const [code, entry] of entries) {
      const kmKey = String(entry.nameKm || "")
        .replace(/^(ភូមិ|ឃុំ|សង្កាត់|ស្រុក|ក្រុង)\s*/g, "")
        .replace(/\s*\(.*\)$/, "")
        .trim()
        .toLowerCase();
      const enKey = String(entry.nameEn || "")
        .replace(/\s*\(.*\)$/, "")
        .trim()
        .toLowerCase();
      if ((kmKey && cleanAddr.includes(kmKey)) || (enKey && cleanAddr.includes(enKey))) {
        return {
          feeUsd: Math.max(0, round2(Number(entry.feeUsd ?? 0))),
          zoneLabel: entry.nameKm || entry.nameEn,
          matchedKey: code,
        };
      }
    }
  }

  const fallback = activeZones.other || DEFAULT_PREY_VENG_ZONE_FEES.other;
  return {
    feeUsd: Math.max(0, round2(Number(fallback?.feeUsd ?? 0))),
    zoneLabel: fallback?.nameKm || "Other",
    matchedKey: "other",
  };
}

/**
 * Computes Moving Weighted Average Cost when receiving a new wholesale truckload.
 */
export function computeWeightedAverageCost({
  currentStock = 0,
  currentCostUsd = 0,
  addedBaseQty = 0,
  newBaseUnitCostUsd = 0,
}) {
  const oldQty = Math.max(0, Number(currentStock || 0));
  const oldCost = Math.max(0, Number(currentCostUsd || 0));
  const addQty = Math.max(0, Number(addedBaseQty || 0));
  const newCost = Math.max(0, Number(newBaseUnitCostUsd || 0));
  if (addQty <= 0) return round4(oldCost);
  if (oldQty <= 0 || oldCost <= 0) return round4(newCost);
  const totalQty = oldQty + addQty;
  return round4((oldQty * oldCost + addQty * newCost) / totalQty);
}

// Depot Daily Operating Expense Categories (សាំងឡាន / កម្មករ / ជួសជុល / ទំនិញខូច)
export const DEPOT_EXPENSE_CATEGORIES = [
  { id: "fuel", km: "សាំងឡាន / ប្រេងម៉ាស៊ូត", en: "Truck Fuel / Diesel" },
  { id: "labor", km: "កម្មករលើកដាក់", en: "Loading / Unloading Labor" },
  { id: "maintenance", km: "ជួសជុលឡាន / ថែទាំ", en: "Truck Repair & Maintenance" },
  { id: "utilities", km: "ភ្លើង / ទឹក / ឈ្នួល", en: "Utilities & Yard Rent" },
  { id: "damaged_writeoff", km: "ទំនិញខូច / បែកបាក់ (Write-Off)", en: "Damaged / Broken Write-Off" },
  { id: "other", km: "ចំណាយផ្សេងៗ", en: "Other Operating Expense" },
];

/**
 * Computes total and today's Depot operating expenses (USD) by dateKey (YYYY-MM-DD).
 */
export function computeDepotExpenseTotals(expenses = [], todayKey = "") {
  let totalExpensesUsd = 0;
  let todayExpensesUsd = 0;
  let todayCount = 0;
  const byCategory = {};

  for (const exp of expenses || []) {
    const amt = Math.max(0, round2(Number(exp?.amount_usd || 0)));
    if (amt <= 0) continue;
    totalExpensesUsd = round2(totalExpensesUsd + amt);
    const cat = String(exp?.category || "ចំណាយផ្សេងៗ");
    byCategory[cat] = round2((byCategory[cat] || 0) + amt);

    const expDate = String(exp?.expense_date || exp?.created_at || "").slice(0, 10);
    if (todayKey && expDate === todayKey) {
      todayExpensesUsd = round2(todayExpensesUsd + amt);
      todayCount += 1;
    }
  }

  return {
    totalExpensesUsd,
    todayExpensesUsd,
    todayCount,
    byCategory,
  };
}

/**
 * Rebuilds draft line items from a previous order for 1-tap Repeat Order,
 * automatically refreshing live prices/costs from the current materials catalog
 * while preserving exact quantities, sections, and custom specs.
 */
export function buildRepeatOrderItems(sourceItems = [], materials = [], priceTier = "retail") {
  const matMap = new Map((materials || []).map((m) => [Number(m.id), m]));
  return (sourceItems || [])
    .filter((it) => it && Number(it.qty_ordered || 0) > 0)
    .map((it) => {
      const mat = it.material_id ? matMap.get(Number(it.material_id)) : null;
      if (mat) {
        const nextLine = computeDepotLineItem({
          material: mat,
          unitMode: it.unit_mode || "base",
          sectionId: it.section_id || it.unit_mode || null,
          qty: Number(it.qty_ordered || 1),
          priceTier,
        });
        return it.spec ? { ...nextLine, spec: it.spec } : nextLine;
      }
      // Fallback if material was deleted: preserve original snapshot with reset delivery qty
      return {
        ...it,
        qty_delivered: 0,
        base_qty_delivered: 0,
        line_total_usd: round2(Number(it.qty_ordered || 0) * Number(it.unit_price_usd || 0)),
      };
    });
}

/**
 * Creates a normalized one-off Custom Item line for Depot POS (material_id = null so
 * stock deduction is skipped cleanly while totals, receipts & invoices work identically).
 */
export function createCustomDepotLineItem({
  name = "",
  unit = "ដុំ",
  qty = 1,
  priceUsd = 0,
} = {}) {
  const cleanName = String(name || "").trim() || "ទំនិញផ្សេងៗ";
  const cleanUnit = String(unit || "").trim() || "ដុំ";
  const parsedQty = parseDepotNumber(qty, 1);
  const cleanQty = Math.max(0.01, round2(parsedQty > 0 ? parsedQty : 1));
  const cleanPrice = Math.max(0, round4(parseDepotNumber(priceUsd, 0)));
  return {
    material_id: null,
    is_custom: true,
    name: cleanName,
    spec: "",
    sale_unit: cleanUnit,
    base_unit: cleanUnit,
    unit_mode: "custom",
    section_id: `custom-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    conversion: 1,
    qty_ordered: cleanQty,
    qty_delivered: 0,
    base_qty_ordered: cleanQty,
    base_qty_delivered: 0,
    unit_price_usd: cleanPrice,
    base_cost_usd: 0,
    sale_unit_cost_usd: 0,
    line_total_usd: round2(cleanQty * cleanPrice),
    line_cost_usd: 0,
    is_below_cost: false,
  };
}

/**
 * Allocates a lump-sum contractor payment across multiple unpaid invoices using FIFO
 * (oldest unpaid invoice settled first), returning exact per-order payment amounts.
 */
export function allocateFifoPayment(unpaidOrders = [], totalPayUsd = 0) {
  let remaining = Math.max(0, round2(Number(totalPayUsd || 0)));
  if (remaining <= 0.009) {
    return { appliedUsd: 0, unappliedUsd: 0, allocations: [] };
  }

  const sorted = [...(unpaidOrders || [])].sort(
    (a, b) => Date.parse(a.created_at || 0) - Date.parse(b.created_at || 0),
  );

  const allocations = [];
  let appliedUsd = 0;
  for (const order of sorted) {
    if (remaining <= 0.009) break;
    const due = round2(Math.max(0, Number(order.total_usd || 0) - Number(order.paid_usd || 0)));
    if (due <= 0.009) continue;
    const applyUsd = round2(Math.min(due, remaining));
    if (applyUsd > 0) {
      const remainingAfterUsd = round2(Math.max(0, due - applyUsd));
      allocations.push({
        order,
        orderId: order.id,
        applyUsd,
        remainingAfterUsd,
        willSettle: remainingAfterUsd <= 0.009,
      });
      appliedUsd = round2(appliedUsd + applyUsd);
      remaining = round2(Math.max(0, remaining - applyUsd));
    }
  }
  return { appliedUsd, unappliedUsd: remaining, allocations };
}

/**
 * Computes comprehensive period-filtered Depot financial analytics (P&L, Cash vs KHQR,
 * daily trend series, Top 5 materials, Top 5 contractors) purely in memory (0 DB queries).
 */
export function computeDepotAnalytics({
  orders = [],
  payments = [],
  expenses = [],
  period = "all", // "today" | "7d" | "month" | "custom_month" | "all"
  selectedMonth = "", // "YYYY-MM"
  todayKey = "",
  toDateKey = (v) => String(v || "").slice(0, 10),
} = {}) {
  const refToday = todayKey || new Date().toISOString().slice(0, 10);
  const currentMonth = refToday.slice(0, 7);
  const targetMonth = selectedMonth || currentMonth;

  const sevenDaysAgo = (() => {
    const d = new Date(`${refToday}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 6);
    return d.toISOString().slice(0, 10);
  })();

  const inRange = (dateStr) => {
    const k = toDateKey(dateStr);
    if (!k) return period === "all";
    if (period === "all") return true;
    if (period === "today") return k === refToday;
    if (period === "7d") return k >= sevenDaysAgo && k <= refToday;
    if (period === "month") return k.slice(0, 7) === currentMonth;
    if (period === "custom_month") return k.slice(0, 7) === targetMonth;
    return true;
  };

  const periodInvoices = (orders || []).filter(
    (o) =>
      o.doc_type === "invoice" &&
      o.status !== "voided" &&
      !isLegacyCreditOrder(o) &&
      inRange(o.created_at),
  );
  const periodPayments = (payments || []).filter((p) => inRange(p.created_at));
  const periodExpenses = (expenses || []).filter((e) =>
    inRange(e.expense_date || e.created_at),
  );

  let salesUsd = 0;
  let costUsd = 0;
  let deliveryFeesUsd = 0;
  let discountsUsd = 0;
  const matMap = new Map();
  const custMap = new Map();
  const dailyMap = new Map();

  const touchDay = (k) => {
    if (!dailyMap.has(k)) {
      dailyMap.set(k, { date: k, sales: 0, profit: 0, expenses: 0 });
    }
    return dailyMap.get(k);
  };

  for (const o of periodInvoices) {
    const tot = round2(Number(o.total_usd || 0));
    const paid = round2(Number(o.paid_usd || 0));
    const bal = round2(Math.max(0, tot - paid));
    const deliv = round2(Number(o.delivery_fee_usd || 0));
    const disc = round2(Number(o.discount_usd || 0));

    const orderCost = round2(
      (o.items || []).reduce((s, it) => {
        const baseQty =
          it?.base_qty_ordered != null
            ? Number(it.base_qty_ordered)
            : Number(it?.qty_ordered || 0) * Math.max(0.001, Number(it?.conversion || 1));
        return s + baseQty * Math.max(0, Number(it?.base_cost_usd || 0));
      }, 0),
    );

    salesUsd = round2(salesUsd + tot);
    costUsd = round2(costUsd + orderCost);
    deliveryFeesUsd = round2(deliveryFeesUsd + deliv);
    discountsUsd = round2(discountsUsd + disc);

    const dk = toDateKey(o.created_at);
    if (dk) {
      const bucket = touchDay(dk);
      bucket.sales = round2(bucket.sales + tot);
      bucket.profit = round2(bucket.profit + (tot - orderCost));
    }

    // Aggregate top materials
    for (const it of o.items || []) {
      const mKey = String(it.material_id || it.name || "other");
      const prev = matMap.get(mKey) || {
        key: mKey,
        name: it.name || "Material",
        baseUnit: it.base_unit || it.sale_unit || "",
        revenueUsd: 0,
        profitUsd: 0,
        baseQty: 0,
        linesCount: 0,
      };
      const lineRev = Number(it.line_total_usd || 0);
      const lineBaseQty =
        it?.base_qty_ordered != null
          ? Number(it.base_qty_ordered)
          : Number(it?.qty_ordered || 0) * Math.max(0.001, Number(it?.conversion || 1));
      const lineCost = lineBaseQty * Math.max(0, Number(it?.base_cost_usd || 0));
      prev.revenueUsd = round2(prev.revenueUsd + lineRev);
      prev.profitUsd = round2(prev.profitUsd + (lineRev - lineCost));
      prev.baseQty = round2(prev.baseQty + lineBaseQty);
      prev.linesCount += 1;
      matMap.set(mKey, prev);
    }

    // Aggregate top customers / contractors
    const cKey = o.customer_id ? `id:${o.customer_id}` : `name:${o.customer_name || "Walk-in"}`;
    const cPrev = custMap.get(cKey) || {
      key: cKey,
      name: o.customer_name || "អតិថិជនទូទៅ",
      phone: o.customer_phone || "",
      ordersCount: 0,
      billedUsd: 0,
      unpaidUsd: 0,
    };
    if (!cPrev.phone && o.customer_phone) cPrev.phone = o.customer_phone;
    cPrev.ordersCount += 1;
    cPrev.billedUsd = round2(cPrev.billedUsd + tot);
    cPrev.unpaidUsd = round2(cPrev.unpaidUsd + bal);
    custMap.set(cKey, cPrev);
  }

  let collectedUsd = 0;
  let cashUsd = 0;
  let bankUsd = 0;
  let interestCollectedUsd = 0;
  for (const p of periodPayments) {
    const amt = getSignedDepotPaymentAmount(p);
    collectedUsd = round2(collectedUsd + amt);
    if (p.payment_method === "bank") bankUsd = round2(bankUsd + amt);
    else cashUsd = round2(cashUsd + amt);
    if (amt > 0 && isDepotInterestPaymentNote(p.reference_note)) {
      interestCollectedUsd = round2(interestCollectedUsd + amt);
    }
  }

  let expensesUsd = 0;
  for (const e of periodExpenses) {
    const amt = round2(Number(e.amount_usd || 0));
    expensesUsd = round2(expensesUsd + amt);
    const dk = toDateKey(e.expense_date || e.created_at);
    if (dk) {
      const bucket = touchDay(dk);
      bucket.expenses = round2(bucket.expenses + amt);
    }
  }

  const grossProfitUsd = round2(salesUsd - costUsd);
  const netProfitUsd = round2(grossProfitUsd - expensesUsd);
  const grossMarginPct = salesUsd > 0 ? Math.round((grossProfitUsd / salesUsd) * 1000) / 10 : 0;

  const dailySeries = [...dailyMap.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-14)
    .map((d) => ({
      ...d,
      label: d.date.slice(5), // MM-DD
      net: round2(d.profit - d.expenses),
    }));

  const topMaterials = [...matMap.values()]
    .sort((a, b) => b.revenueUsd - a.revenueUsd)
    .slice(0, 6);

  const topCustomers = [...custMap.values()]
    .sort((a, b) => b.billedUsd - a.billedUsd)
    .slice(0, 6);

  return {
    invoicesCount: periodInvoices.length,
    salesUsd,
    costUsd,
    deliveryFeesUsd,
    discountsUsd,
    grossProfitUsd,
    grossMarginPct,
    expensesUsd,
    netProfitUsd,
    collectedUsd,
    cashUsd,
    bankUsd,
    interestCollectedUsd,
    dailySeries,
    topMaterials,
    topCustomers,
  };
}

/**
 * Identifies refund rows stored in depot_payments with positive amount_usd (compatible with
 * Supabase CHECK (amount_usd > 0)) tagged with "[REFUND]", or legacy negative amounts.
 */
export function isDepotRefundPayment(payment) {
  if (!payment) return false;
  if (Number(payment.amount_usd || 0) < 0) return true;
  const note = String(payment.reference_note || "").trim();
  return note.startsWith("[REFUND]") || note.startsWith("[សងប្រាក់វិញ]");
}

export function getSignedDepotPaymentAmount(payment) {
  const absAmt = round2(Math.abs(Number(payment?.amount_usd || 0)));
  return isDepotRefundPayment(payment) ? -absAmt : absAmt;
}

/**
 * Computes a Cambodian Construction Depot Material Return / Credit Note plan.
 * Supports multiple sequential partial & fractional returns (e.g. leftover cement bags, rebar, tiles):
 *  - qty_ordered always represents current net remaining qty on the invoice, so subsequent
 *    returns clamp cleanly to [0, qty_ordered] without double-subtracting previous returns.
 *  - Converts exact sale-unit return qty into base_qty to restore into depot stock.
 *  - Automatically applies credit against unpaid invoice balance FIRST, then calculates cash/bank
 *    refund for any excess credit so paid_usd never exceeds the new order total.
 */
export function computeDepotReturnPlan(order, returnQtyMap = {}) {
  const items = Array.isArray(order?.items) ? order.items : [];
  const updatedItems = [];
  const returnedLines = [];
  const stockRestorations = [];
  let totalCreditUsd = 0;
  let totalRemainingOrderQty = 0;

  items.forEach((it, idx) => {
    const netRemaining = round2(Math.max(0, Number(it.qty_ordered || 0)));
    const prevReturned = round2(Math.max(0, Number(it.qty_returned || 0)));
    const maxReturnable = netRemaining;
    const rawReq = Number(returnQtyMap[idx] ?? 0);
    const qtyReturn = round2(
      Math.min(maxReturnable, Math.max(0, Number.isFinite(rawReq) ? rawReq : 0)),
    );
    const conv = Math.max(0.0001, Number(it.conversion || 1));
    const unitPrice = Math.max(0, Number(it.unit_price_usd || 0));
    const creditUsd = round2(qtyReturn * unitPrice);
    const baseReturn = round2(qtyReturn * conv);

    const nextReturned = round2(prevReturned + qtyReturn);
    const nextNetQty = round2(Math.max(0, netRemaining - qtyReturn));
    const nextBaseNetQty = round2(nextNetQty * conv);
    const nextLineTotal = round2(nextNetQty * unitPrice);
    const nextBaseReturned = round2(Number(it.base_qty_returned || 0) + baseReturn);

    totalRemainingOrderQty = round2(totalRemainingOrderQty + nextNetQty);

    updatedItems.push({
      ...it,
      qty_ordered: nextNetQty,
      base_qty_ordered: nextBaseNetQty,
      qty_delivered: Math.min(round2(Number(it.qty_delivered || 0)), nextNetQty),
      base_qty_delivered: Math.min(round2(Number(it.base_qty_delivered || 0)), nextBaseNetQty),
      qty_returned: nextReturned,
      base_qty_returned: nextBaseReturned,
      line_total_usd: nextLineTotal,
      line_cost_usd: round2(nextBaseNetQty * Math.max(0, Number(it.base_cost_usd || 0))),
    });

    if (qtyReturn > 0.0001) {
      totalCreditUsd = round2(totalCreditUsd + creditUsd);
      returnedLines.push({
        index: idx,
        material_id: it.material_id || null,
        name: it.name || "Material",
        spec: it.spec || "",
        sale_unit: it.sale_unit || it.base_unit || "",
        base_unit: it.base_unit || it.sale_unit || "",
        qty_returned: qtyReturn,
        base_qty_returned: baseReturn,
        unit_price_usd: unitPrice,
        credit_usd: creditUsd,
      });
      if (it.material_id && baseReturn > 0) {
        stockRestorations.push({
          material_id: it.material_id,
          delta_base_qty: baseReturn,
        });
      }
    }
  });

  const oldTotalUsd = round2(Number(order?.total_usd || 0));
  const oldSubtotalUsd = round2(Number(order?.subtotal_usd ?? oldTotalUsd));
  const oldPaidUsd = round2(Number(order?.paid_usd || 0));
  const oldBalanceUsd = round2(Math.max(0, oldTotalUsd - oldPaidUsd));

  // Cap total credit so order total never goes below $0
  const effectiveCreditUsd = round2(Math.min(oldTotalUsd, totalCreditUsd));
  const nextSubtotalUsd = round2(Math.max(0, oldSubtotalUsd - effectiveCreditUsd));
  const nextTotalUsd = round2(Math.max(0, oldTotalUsd - effectiveCreditUsd));

  // Credit reduces unpaid balance first; any remainder becomes cash/bank refund to customer
  const debtReducedUsd = round2(Math.min(oldBalanceUsd, effectiveCreditUsd));
  const cashRefundUsd = round2(Math.max(0, effectiveCreditUsd - debtReducedUsd));
  const nextPaidUsd = round2(Math.max(0, oldPaidUsd - cashRefundUsd));
  const nextBalanceDueUsd = round2(Math.max(0, nextTotalUsd - nextPaidUsd));

  return {
    updatedItems,
    returnedLines,
    stockRestorations,
    totalCreditUsd: effectiveCreditUsd,
    nextSubtotalUsd,
    nextTotalUsd,
    nextPaidUsd,
    nextBalanceDueUsd,
    debtReducedUsd,
    cashRefundUsd,
    isFullReturn: totalRemainingOrderQty <= 0.0001 && returnedLines.length > 0,
  };
}

// ============================================================================
// CAMBODIAN MULTI-YEAR DEPOT CREDIT & DEBT BOOK LOGIC (1 TO 5+ YEARS)
// ============================================================================

export function isLegacyCreditOrder(order) {
  if (!order) return false;
  const firstItem = Array.isArray(order.items) ? order.items[0] : null;
  return Boolean(firstItem?.is_legacy_credit) || String(order.id || "").startsWith("CR-");
}

export function isDepotInterestPaymentNote(note = "") {
  const n = String(note || "").toLowerCase();
  return n.includes("ការប្រាក់") || n.includes("interest");
}

export function extractDepotCreditMeta(order) {
  const firstItem = Array.isArray(order?.items) ? order.items[0] : null;
  const meta = firstItem?.credit_meta || {};
  const proofPhotos = Array.isArray(meta.proofPhotos)
    ? meta.proofPhotos
        .filter((p) => p && typeof p.url === "string" && p.url.trim())
        .map((p) => ({
          url: p.url.trim(),
          label: String(p.label || "").trim(),
          addedAt: String(p.addedAt || "").trim(),
        }))
    : [];
  const rawMode = String(meta.interestMode || "percent").trim();
  const interestMode =
    rawMode === "fixed_monthly" || rawMode === "custom_usd" ? rawMode : "percent";
  const rawStart = String(meta.interestStartDate || "").trim().slice(0, 10);
  return {
    isLegacyBook: isLegacyCreditOrder(order),
    dueDate: String(meta.dueDate || "").trim(),
    guarantorName: String(meta.guarantorName || "").trim(),
    guarantorPhone: String(meta.guarantorPhone || "").trim(),
    nationalId: String(meta.nationalId || "").trim().slice(0, 40),
    gracePeriodDays: Math.max(0, Math.min(365, Math.floor(Number(meta.gracePeriodDays || 0)))),
    creditTermLabel: String(meta.creditTermLabel || "").trim().slice(0, 60),
    interestMode,
    interestRateMonthly: Math.max(0, Number(meta.interestRateMonthly || 0)),
    interestFixedUsd: Math.max(0, round2(Number(meta.interestFixedUsd || 0))),
    interestStartDate: /^\d{4}-\d{2}-\d{2}$/.test(rawStart) ? rawStart : "",
    carriedInterestUsd: Math.max(0, round2(Number(meta.carriedInterestUsd || 0))),
    interestPaidTotalUsd: Math.max(0, round2(Number(meta.interestPaidTotalUsd || 0))),
    interestAccountingV2: Boolean(meta.interestAccountingV2),
    repaymentNote: String(meta.repaymentNote || "").trim(),
    proofPhotos,
  };
}

/**
 * Single source of truth for Cambodian multi-year credit repayment split:
 *  - "interest_first" (Default Cambodian Standard): pays accrued interest first, excess reduces principal FIFO
 *  - "principal_first": freezes accrued interest to today, pays principal FIFO so future monthly interest drops
 *  - "interest_only": pays toward accrued interest only, leaving principal untouched
 */
export function computeCreditRepaymentPlan({
  unpaidOrders = [],
  amountUsd = 0,
  agreedInterestUsd = 0,
  allocationMode = "interest_first", // "interest_first" | "principal_first" | "interest_only"
} = {}) {
  const cleanPay = round2(Math.max(0, Number(amountUsd || 0)));
  const cleanInterest = round2(Math.max(0, Number(agreedInterestUsd || 0)));
  const mode =
    allocationMode === "principal_first" || allocationMode === "interest_only"
      ? allocationMode
      : "interest_first";

  const principalDueUsd = round2(
    (unpaidOrders || []).reduce(
      (sum, o) => sum + Math.max(0, Number(o?.total_usd || 0) - Number(o?.paid_usd || 0)),
      0,
    ),
  );
  const totalDueUsd = round2(principalDueUsd + cleanInterest);

  let interestPaidUsd = 0;
  let principalBudgetUsd = 0;

  if (mode === "interest_only") {
    interestPaidUsd = round2(Math.min(cleanPay, cleanInterest));
    principalBudgetUsd = 0;
  } else if (mode === "principal_first") {
    principalBudgetUsd = round2(Math.min(cleanPay, principalDueUsd));
    const excessAfterPrincipal = round2(Math.max(0, cleanPay - principalBudgetUsd));
    interestPaidUsd = round2(Math.min(excessAfterPrincipal, cleanInterest));
  } else {
    // Standard Cambodian order: Interest First -> Remaining pays Principal FIFO
    interestPaidUsd = round2(Math.min(cleanPay, cleanInterest));
    const remAfterInt = round2(Math.max(0, cleanPay - interestPaidUsd));
    principalBudgetUsd = round2(Math.min(remAfterInt, principalDueUsd));
  }

  const fifoPlan =
    principalBudgetUsd > 0.009
      ? allocateFifoPayment(unpaidOrders, principalBudgetUsd)
      : { allocations: [], appliedUsd: 0, remainingCashUsd: 0 };

  const principalPaidUsd = round2(fifoPlan.appliedUsd || 0);
  const totalAppliedUsd = round2(interestPaidUsd + principalPaidUsd);
  const nextCarriedInterestUsd = round2(Math.max(0, cleanInterest - interestPaidUsd));
  const remainingPrincipalAfterUsd = round2(Math.max(0, principalDueUsd - principalPaidUsd));
  const remainingTotalAfterUsd = round2(remainingPrincipalAfterUsd + nextCarriedInterestUsd);
  const overpayChangeUsd = round2(Math.max(0, cleanPay - totalAppliedUsd));

  return {
    allocationMode: mode,
    principalDueUsd,
    agreedInterestUsd: cleanInterest,
    totalDueUsd,
    interestPaidUsd,
    principalPaidUsd,
    totalAppliedUsd,
    nextCarriedInterestUsd,
    remainingPrincipalAfterUsd,
    remainingTotalAfterUsd,
    overpayChangeUsd,
    willFullySettle: remainingTotalAfterUsd <= 0.009 && totalAppliedUsd > 0.009,
    fifoAllocations: fifoPlan.allocations || [],
  };
}

export const CAMBODIA_CREDIT_PERIOD_PRESETS = [
  { id: "30d", days: 30, km: "៣០ ថ្ងៃ", en: "30 Days" },
  { id: "3m", days: 90, km: "៣ ខែ", en: "3 Months" },
  { id: "6m", days: 180, km: "៦ ខែ (រដូវស្រូវ)", en: "6 Months" },
  { id: "1y", days: 365, km: "១ ឆ្នាំ", en: "1 Year" },
  { id: "2y", days: 730, km: "២ ឆ្នាំ", en: "2 Years" },
  { id: "3y", days: 1095, km: "៣ ឆ្នាំ", en: "3 Years" },
  { id: "5y", days: 1825, km: "៥ ឆ្នាំ", en: "5 Years" },
];

export const CAMBODIA_GRACE_PERIOD_OPTIONS = [
  { days: 0, km: "គ្មានថ្ងៃអនុគ្រោះ (គិតភ្លាម)", en: "0d (Immediate)" },
  { days: 30, km: "៣០ ថ្ងៃ (១ ខែដំបូងគ្មានការប្រាក់)", en: "30d Free Grace" },
  { days: 60, km: "៦០ ថ្ងៃ (២ ខែដំបូងគ្មានការប្រាក់)", en: "60d Free Grace" },
  { days: 90, km: "៩០ ថ្ងៃ (៣ ខែដំបូងគ្មានការប្រាក់)", en: "90d Free Grace" },
];

export function computeDueDateFromCreditPeriod(startDateKey = "", days = 30) {
  const cleanStart = /^\d{4}-\d{2}-\d{2}$/.test(String(startDateKey || "").trim())
    ? String(startDateKey).trim()
    : new Date().toISOString().slice(0, 10);
  const d = new Date(`${cleanStart}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return cleanStart;
  d.setUTCDate(d.getUTCDate() + Math.max(1, Math.floor(Number(days || 30))));
  return d.toISOString().slice(0, 10);
}

export const CREDIT_AGING_BUCKETS = [
  { id: "0_30", km: "0–30 ថ្ងៃ", en: "0–30 Days", tone: "slate" },
  { id: "31_90", km: "1–3 ខែ", en: "1–3 Months", tone: "amber" },
  { id: "3_12m", km: "3–12 ខែ", en: "3–12 Months", tone: "amber" },
  { id: "1_2y", km: "1–2 ឆ្នាំ", en: "1–2 Years", tone: "rose" },
  { id: "2_5y", km: "2–5 ឆ្នាំ+", en: "2–5+ Years", tone: "rose" },
];

export function getCreditAgingBucket(days = 0) {
  const d = Math.max(0, Number(days || 0));
  if (d <= 30) return CREDIT_AGING_BUCKETS[0];
  if (d <= 90) return CREDIT_AGING_BUCKETS[1];
  if (d <= 365) return CREDIT_AGING_BUCKETS[2];
  if (d <= 730) return CREDIT_AGING_BUCKETS[3];
  return CREDIT_AGING_BUCKETS[4];
}

export function formatDebtAgeHuman(days = 0, isKm = true) {
  const d = Math.max(0, Math.floor(Number(days || 0)));
  if (d === 0) return isKm ? "ថ្ងៃនេះ" : "Today";
  if (d < 30) return isKm ? `${d} ថ្ងៃ` : `${d}d`;
  const years = Math.floor(d / 365);
  const remDaysAfterYears = d % 365;
  const months = Math.floor(remDaysAfterYears / 30);
  if (years > 0) {
    if (months > 0) {
      return isKm ? `${years} ឆ្នាំ ${months} ខែ` : `${years}y ${months}m`;
    }
    return isKm ? `${years} ឆ្នាំ` : `${years}y`;
  }
  return isKm ? `${months} ខែ` : `${months}mo`;
}

/**
 * Optional agreed interest calculator (0% default = standard interest-free Cambodian depot credit).
 * Supports per-customer modes:
 *  - "percent": simple monthly % on principal (e.g. 1.5%/month)
 *  - "fixed_monthly": fixed $ USD per month (e.g. $15/month flat)
 *  - "custom_usd": fixed agreed lump-sum interest in $ USD (e.g. $50 total)
 */
export function computeAccruedCreditInterest({
  principalUsd = 0,
  daysElapsed = 0,
  monthlyRatePct = 0,
  interestMode = "percent",
  interestFixedUsd = 0,
  gracePeriodDays = 0,
} = {}) {
  const p = Math.max(0, Number(principalUsd || 0));
  if (p <= 0) return 0;
  if (interestMode === "custom_usd") {
    return round2(Math.max(0, Number(interestFixedUsd || 0)));
  }
  const grace = Math.max(0, Math.floor(Number(gracePeriodDays || 0)));
  const d = Math.max(0, Number(daysElapsed || 0) - grace);
  if (d <= 0) return 0;
  if (interestMode === "fixed_monthly") {
    const fixedMonthly = Math.max(0, Number(interestFixedUsd || 0));
    if (fixedMonthly <= 0) return 0;
    return round2(fixedMonthly * (d / 30));
  }
  const rate = Math.max(0, Number(monthlyRatePct || 0));
  if (rate <= 0) return 0;
  return round2(p * (rate / 100) * (d / 30));
}

/**
 * Single-language material display formatter so switching EN <-> KM shows ONLY one clean sentence
 * (no duplicated "វីសបាញ់ស័ង្កសី 5–7 ហ៊ុន (Roofing Screws)" mixed text).
 */
const HAS_KHMER_RE = /[\u1780-\u17FF]/;
const HAS_LATIN_RE = /[A-Za-z]/;

const KM_TO_EN_UNITS = {
  "គីឡូ": "Kg",
  "គីឡូក្រាម": "Kg",
  "ដើម": "Bar",
  "ម៉ែត្រគូប": "m³",
  "ម៉ែត្រការ៉េ": "m²",
  "បាវ": "Bag",
  "កេស": "Case",
  "ដុំ": "Pcs",
  "ដុំ/ឈុត": "Set",
  "ម៉ែត្រ": "m",
  "ធុង": "Bucket",
  "លីត្រ": "L",
  "សន្លឹក": "Sheet",
  "ប្រអប់": "Box",
  "ឡាន": "Truck",
  "កំប៉ុង": "Can",
  "ដប": "Bottle",
  "ឈុត": "Set",
  "រមួល": "Roll",
  "រមូរ": "Roll",
  "តោន": "Ton",
  "កញ្ចប់": "Pack",
  "បំណុល": "Credit",
};

const EN_TO_KM_UNITS = {
  kg: "គីឡូ",
  kilogram: "គីឡូ",
  bar: "ដើម",
  pipe: "ដើម",
  "m³": "ម៉ែត្រគូប",
  m3: "ម៉ែត្រគូប",
  "m²": "ម៉ែត្រការ៉េ",
  m2: "ម៉ែត្រការ៉េ",
  bag: "បាវ",
  case: "កេស",
  box: "កេស",
  pc: "ដុំ",
  pcs: "ដុំ",
  piece: "ដុំ",
  pieces: "ដុំ",
  set: "ឈុត",
  sets: "ឈុត",
  m: "ម៉ែត្រ",
  meter: "ម៉ែត្រ",
  bucket: "ធុង",
  l: "លីត្រ",
  liter: "លីត្រ",
  sheet: "សន្លឹក",
  truck: "ឡាន",
  can: "កំប៉ុង",
  bottle: "ដប",
  roll: "រមូរ",
  ton: "តោន",
  pack: "កញ្ចប់",
  credit: "បំណុល",
};

export function formatDepotDisplayName(rawName, isKm = true) {
  const str = String(rawName || "").trim();
  if (!str) return "";
  // Pattern: "Khmer Name (English Name)"
  const parenMatch = str.match(/^(.+?)\s*\(([^()]+)\)\s*$/);
  if (parenMatch) {
    const left = parenMatch[1].trim();
    const inside = parenMatch[2].trim();
    const leftHasKm = HAS_KHMER_RE.test(left);
    const insideHasLatin = HAS_LATIN_RE.test(inside) && !HAS_KHMER_RE.test(inside);
    if (leftHasKm && insideHasLatin) {
      return isKm ? left : inside;
    }
    const leftHasLatinOnly = HAS_LATIN_RE.test(left) && !HAS_KHMER_RE.test(left);
    const insideHasKm = HAS_KHMER_RE.test(inside);
    if (leftHasLatinOnly && insideHasKm) {
      return isKm ? inside : left;
    }
  }
  return str;
}

export function formatDepotUnitLabel(rawLabel, isKm = true) {
  const str = String(rawLabel || "").trim();
  if (!str) return "";
  // Exact base unit dictionary (KM <-> EN bidirectional)
  if (!isKm && KM_TO_EN_UNITS[str]) {
    return KM_TO_EN_UNITS[str];
  }
  if (isKm) {
    const lower = str.toLowerCase();
    if (EN_TO_KM_UNITS[lower]) return EN_TO_KM_UNITS[lower];
    if (str === "ដុំ/ឈុត") return "ឈុត";
  }
  // Bilingual section label like "១ ខាំ (100g)", "កន្លះគីឡូ (0.5 Kg)", "១ ឡានតូច (2.5 m³)"
  const parenMatch = str.match(/^(.+?)\s*\(([^()]+)\)\s*$/);
  if (parenMatch) {
    const left = parenMatch[1].trim();
    const inside = parenMatch[2].trim();
    const leftHasKm = HAS_KHMER_RE.test(left);
    const insideNoKm = !HAS_KHMER_RE.test(inside);
    if (leftHasKm && insideNoKm) {
      return isKm ? left : inside;
    }
  }
  return str;
}

/**
 * Builds complete Cambodian Multi-Year Credit & Debit Accounts (supports both saved customers
 * AND walk-in / 1-to-5-year legacy paper-book debtors) with chronological Running Balance Ledger.
 */
export function buildDepotCreditBook({
  customers = [],
  orders = [],
  payments = [],
  nowMs = Date.now(),
  todayKey = "",
} = {}) {
  const refToday = todayKey || new Date(nowMs).toISOString().slice(0, 10);
  const custById = new Map((customers || []).map((c) => [Number(c.id), c]));
  const normPhone = (p) => String(p || "").replace(/\D/g, "");
  const custByPhone = new Map();
  const custByName = new Map();
  for (const c of customers || []) {
    const dp = normPhone(c.phone);
    if (dp.length >= 7) custByPhone.set(dp, c);
    const dn = String(c.name || "").trim().toLowerCase();
    if (dn && !custByName.has(dn)) custByName.set(dn, c);
  }
  const accountsMap = new Map();

  const ensureAccount = (order) => {
    let cust =
      order.customer_id && custById.has(Number(order.customer_id))
        ? custById.get(Number(order.customer_id))
        : null;
    if (!cust) {
      const ordPhone = normPhone(order.customer_phone);
      if (ordPhone.length >= 7 && custByPhone.has(ordPhone)) {
        cust = custByPhone.get(ordPhone);
      } else {
        const ordNameKey = String(order.customer_name || "").trim().toLowerCase();
        const candidate = ordNameKey ? custByName.get(ordNameKey) : null;
        if (candidate) {
          const candPhone = normPhone(candidate.phone);
          if (!ordPhone || !candPhone || ordPhone === candPhone) {
            cust = candidate;
          }
        }
      }
    }
    const cleanName = String(cust?.name || order.customer_name || "អតិថិជនជំពាក់").trim();
    const key = cust ? `id:${cust.id}` : `name:${cleanName.toLowerCase()}`;
    if (!accountsMap.has(key)) {
      accountsMap.set(key, {
        accountKey: key,
        customerId: cust?.id || null,
        customer: cust,
        name: cleanName,
        phone: cust?.phone || order.customer_phone || "",
        siteLocation: cust?.site_location || order.site_location || "",
        customerType: cust?.customer_type || "retail",
        creditLimitUsd: Math.max(0, round2(Number(cust?.credit_limit_usd || 0))),
        allOrders: [],
        unpaidOrders: [],
        orderIdSet: new Set(),
      });
    }
    const acc = accountsMap.get(key);
    if (!acc.phone && order.customer_phone) acc.phone = order.customer_phone;
    if (!acc.siteLocation && order.site_location) acc.siteLocation = order.site_location;
    return acc;
  };

  // Include all non-voided credit-relevant invoices (any order that is credit, legacy book, or has/had unpaid principal or carried interest)
  for (const o of orders || []) {
    if (o.doc_type !== "invoice" || o.status === "voided") continue;
    const tot = round2(Number(o.total_usd || 0));
    const paid = round2(Number(o.paid_usd || 0));
    const bal = round2(Math.max(0, tot - paid));
    const metaCheck = extractDepotCreditMeta(o);
    const hasCarriedInt = metaCheck.carriedInterestUsd > 0.009;
    const isCreditDoc =
      o.payment_method === "credit" || isLegacyCreditOrder(o) || bal > 0.009 || hasCarriedInt;
    if (!isCreditDoc) continue;
    const acc = ensureAccount(o);
    acc.allOrders.push(o);
    acc.orderIdSet.add(o.id);
    if (bal > 0.009 || hasCarriedInt) {
      acc.unpaidOrders.push(o);
    }
  }

  const bucketStats = {};
  for (const b of CREDIT_AGING_BUCKETS) {
    bucketStats[b.id] = { ...b, count: 0, totalUsd: 0 };
  }
  const yearSet = new Set();

  let totalReceivablesUsd = 0;
  let totalInterestUsd = 0;
  let overduePromiseCount = 0;
  let longTerm1YrPlusUsd = 0;
  let longTerm1YrPlusCount = 0;
  let unpaidAccountsCount = 0;

  const accounts = [];

  for (const acc of accountsMap.values()) {
    acc.allOrders.sort((a, b) => Date.parse(a.created_at || 0) - Date.parse(b.created_at || 0));
    acc.unpaidOrders.sort((a, b) => Date.parse(a.created_at || 0) - Date.parse(b.created_at || 0));

    let totalDebitUsd = 0;
    let totalCreditPaidUsd = 0;
    let balanceDueUsd = 0;
    let accruedInterestUsd = 0;
    let totalCarriedInterestUsd = 0;
    let totalInterestPaidMetaUsd = 0;
    let hasInterestAccountingV2 = false;
    let oldestCheckpointDate = "";
    let oldestUnpaidMs = null;
    let oldestUnpaidDate = "";
    let nextDueDate = "";
    let guarantorName = "";
    let guarantorPhone = "";
    let nationalId = "";
    let gracePeriodDays = 0;
    let creditTermLabel = "";
    let repaymentNote = "";
    let hasLegacyDebt = false;
    let interestMode = "percent";
    let interestRateMonthly = 0;
    let interestFixedUsd = 0;
    let hasAccountFixedInterest = false;
    const proofPhotos = [];
    const seenPhotoUrls = new Set();
    const orderById = new Map();
    const refTodayMs = Date.parse(`${refToday}T00:00:00Z`);

    for (const o of acc.allOrders) {
      orderById.set(o.id, o);
      const tot = round2(Number(o.total_usd || 0));
      const paid = round2(Number(o.paid_usd || 0));
      const bal = round2(Math.max(0, tot - paid));
      totalDebitUsd = round2(totalDebitUsd + tot);
      totalCreditPaidUsd = round2(totalCreditPaidUsd + paid);
      balanceDueUsd = round2(balanceDueUsd + bal);

      const meta = extractDepotCreditMeta(o);
      if (meta.isLegacyBook) hasLegacyDebt = true;
      if (meta.interestAccountingV2) hasInterestAccountingV2 = true;
      totalCarriedInterestUsd = round2(totalCarriedInterestUsd + meta.carriedInterestUsd);
      totalInterestPaidMetaUsd = round2(totalInterestPaidMetaUsd + meta.interestPaidTotalUsd);
      if (meta.interestStartDate && (!oldestCheckpointDate || meta.interestStartDate < oldestCheckpointDate)) {
        oldestCheckpointDate = meta.interestStartDate;
      }
      if (meta.guarantorName && !guarantorName) guarantorName = meta.guarantorName;
      if (meta.guarantorPhone && !guarantorPhone) guarantorPhone = meta.guarantorPhone;
      if (meta.nationalId && !nationalId) nationalId = meta.nationalId;
      if (meta.gracePeriodDays > 0 && gracePeriodDays === 0) {
        gracePeriodDays = meta.gracePeriodDays;
      }
      if (meta.creditTermLabel && !creditTermLabel) creditTermLabel = meta.creditTermLabel;
      if (meta.repaymentNote && !repaymentNote) repaymentNote = meta.repaymentNote;
      const isOrderStillOpen = bal > 0.009 || meta.carriedInterestUsd > 0.009;
      if (isOrderStillOpen) {
        if (meta.interestMode !== "percent" && meta.interestFixedUsd > 0) {
          interestMode = meta.interestMode;
          interestFixedUsd = meta.interestFixedUsd;
          hasAccountFixedInterest = true;
        } else if (meta.interestRateMonthly > 0 && !hasAccountFixedInterest) {
          interestMode = "percent";
          interestRateMonthly = meta.interestRateMonthly;
        }
      }
      for (const ph of meta.proofPhotos || []) {
        if (!seenPhotoUrls.has(ph.url)) {
          seenPhotoUrls.add(ph.url);
          proofPhotos.push({ ...ph, orderId: o.id });
        }
      }

      const createdMs = Date.parse(o.created_at || "");
      const yearStr = Number.isFinite(createdMs) ? new Date(createdMs).getUTCFullYear().toString() : "";
      if (yearStr) yearSet.add(yearStr);

      if (isOrderStillOpen) {
        if (Number.isFinite(createdMs) && (oldestUnpaidMs === null || createdMs < oldestUnpaidMs)) {
          oldestUnpaidMs = createdMs;
          oldestUnpaidDate = String(o.created_at || "").slice(0, 10);
        }
        if (meta.dueDate && (!nextDueDate || meta.dueDate < nextDueDate)) {
          nextDueDate = meta.dueDate;
        }
        // Always include unpaid carried interest from previous repayment checkpoints
        if (meta.carriedInterestUsd > 0.009) {
          accruedInterestUsd = round2(accruedInterestUsd + meta.carriedInterestUsd);
        }
        // Accrue new monthly % interest on current remaining principal from checkpoint date (or original created_at)
        if (bal > 0.009 && meta.interestMode === "percent" && meta.interestRateMonthly > 0) {
          let daysElapsed = 0;
          let effectiveGrace = meta.gracePeriodDays;
          if (meta.interestStartDate) {
            const cpMs = Date.parse(`${meta.interestStartDate}T00:00:00Z`);
            daysElapsed =
              Number.isFinite(refTodayMs) && Number.isFinite(cpMs)
                ? Math.max(0, Math.round((refTodayMs - cpMs) / 86400000))
                : 0;
            effectiveGrace = 0; // Checkpoint date already passed initial grace period
          } else if (Number.isFinite(createdMs)) {
            daysElapsed = Math.max(0, Math.floor((nowMs - createdMs) / 86400000));
          }
          accruedInterestUsd = round2(
            accruedInterestUsd +
              computeAccruedCreditInterest({
                principalUsd: bal,
                daysElapsed,
                monthlyRatePct: meta.interestRateMonthly,
                interestMode: "percent",
                gracePeriodDays: effectiveGrace,
              }),
          );
        }
      }
    }

    const oldestUnpaidDays =
      oldestUnpaidMs !== null && (balanceDueUsd > 0.009 || accruedInterestUsd > 0.009)
        ? Math.max(0, Math.floor((nowMs - oldestUnpaidMs) / 86400000))
        : 0;

    // Account-level fixed_monthly or custom_usd interest applies once across the debtor's active balance
    if ((balanceDueUsd > 0.009 || totalCarriedInterestUsd > 0.009) && hasAccountFixedInterest) {
      if (interestMode === "custom_usd") {
        accruedInterestUsd = hasInterestAccountingV2
          ? round2(totalCarriedInterestUsd)
          : computeAccruedCreditInterest({
              principalUsd: balanceDueUsd,
              daysElapsed: oldestUnpaidDays,
              interestMode,
              interestFixedUsd,
              gracePeriodDays,
            });
      } else if (interestMode === "fixed_monthly") {
        const daysSinceCp =
          oldestCheckpointDate && Number.isFinite(refTodayMs)
            ? Math.max(0, Math.round((refTodayMs - Date.parse(`${oldestCheckpointDate}T00:00:00Z`)) / 86400000))
            : oldestUnpaidDays;
        const freshFixed =
          balanceDueUsd > 0.009 && interestFixedUsd > 0
            ? computeAccruedCreditInterest({
                principalUsd: balanceDueUsd,
                daysElapsed: daysSinceCp,
                interestMode: "fixed_monthly",
                interestFixedUsd,
                gracePeriodDays: oldestCheckpointDate ? 0 : gracePeriodDays,
              })
            : 0;
        accruedInterestUsd = round2(totalCarriedInterestUsd + freshFixed);
      }
    }
    const oldestUnpaidYear = oldestUnpaidDate ? oldestUnpaidDate.slice(0, 4) : "";
    const agingBucket = getCreditAgingBucket(oldestUnpaidDays);
    const isPromiseOverdue = Boolean(
      (balanceDueUsd > 0.009 || accruedInterestUsd > 0.009) && nextDueDate && nextDueDate < refToday,
    );

    // Match payments linked to these credit orders
    const accountPayments = (payments || [])
      .filter((p) => p.order_id && acc.orderIdSet.has(p.order_id))
      .sort((a, b) => Date.parse(a.created_at || 0) - Date.parse(b.created_at || 0));

    // Build chronological Debit / Credit Running Balance Statement
    const rawEvents = [];
    for (const o of acc.allOrders) {
      const meta = extractDepotCreditMeta(o);
      const itemSummary = (o.items || [])
        .slice(0, 3)
        .map((it) => `${it.name}${it.qty_ordered > 1 ? ` ×${it.qty_ordered}` : ""}`)
        .join(", ");
      rawEvents.push({
        id: `dr-${o.id}`,
        at: o.created_at || "",
        ms: Date.parse(o.created_at || 0) || 0,
        type: "debit",
        refCode: o.id,
        isLegacy: meta.isLegacyBook,
        order: o,
        description: meta.isLegacyBook
          ? `[សៀវភៅចាស់] ${itemSummary || o.notes || "បំណុលចាស់"}`
          : itemSummary || "វិក្កយបត្រទិញជំពាក់",
        debitUsd: round2(Number(o.total_usd || 0)),
        creditUsd: 0,
        method: o.payment_method || "credit",
      });
    }
    for (const p of accountPayments) {
      const signed = getSignedDepotPaymentAmount(p);
      const linkedOrder = orderById.get(p.order_id);
      const isV2IntPay =
        signed > 0 &&
        isDepotInterestPaymentNote(p.reference_note) &&
        Boolean(linkedOrder?.items?.[0]?.credit_meta?.interestAccountingV2);
      rawEvents.push({
        id: `cr-${p.id || p.created_at}`,
        at: p.created_at || "",
        ms: (Date.parse(p.created_at || 0) || 0) + 1, // payments appear right after invoice at same timestamp
        type: signed < 0 ? "refund" : "credit",
        isInterestPayment: isV2IntPay,
        refCode: p.order_id || "",
        payment: p,
        description: p.reference_note || (p.payment_method === "bank" ? "បង់តាម ABA/KHQR" : "បង់សាច់ប្រាក់"),
        debitUsd: signed < 0 ? Math.abs(signed) : 0,
        creditUsd: signed > 0 ? signed : 0,
        method: p.payment_method || "cash",
      });
    }
    rawEvents.sort((a, b) => a.ms - b.ms);
    let running = 0;
    const ledgerEntries = rawEvents.map((ev) => {
      // V2 interest payments settle accrued interest without mutating principal running balance
      if (!ev.isInterestPayment) {
        running = round2(Math.max(0, running + ev.debitUsd - ev.creditUsd));
      }
      return { ...ev, runningBalanceUsd: running };
    });

    const totalInterestPaidUsd = hasInterestAccountingV2
      ? totalInterestPaidMetaUsd
      : round2(
          accountPayments.reduce((sum, p) => {
            const amt = getSignedDepotPaymentAmount(p);
            return amt > 0 && isDepotInterestPaymentNote(p.reference_note) ? sum + amt : sum;
          }, 0),
        );
    const totalAllPaidUsd = hasInterestAccountingV2
      ? round2(totalCreditPaidUsd + totalInterestPaidUsd)
      : totalCreditPaidUsd;
    const totalPayableWithInterestUsd = round2(balanceDueUsd + accruedInterestUsd);
    const hasOpenDebt = totalPayableWithInterestUsd > 0.009;

    if (hasOpenDebt) {
      unpaidAccountsCount += 1;
      totalReceivablesUsd = round2(totalReceivablesUsd + balanceDueUsd);
      totalInterestUsd = round2(totalInterestUsd + accruedInterestUsd);
      bucketStats[agingBucket.id].count += 1;
      bucketStats[agingBucket.id].totalUsd = round2(
        bucketStats[agingBucket.id].totalUsd + balanceDueUsd,
      );
      if (isPromiseOverdue) overduePromiseCount += 1;
      if (oldestUnpaidDays > 365) {
        longTerm1YrPlusCount += 1;
        longTerm1YrPlusUsd = round2(longTerm1YrPlusUsd + balanceDueUsd);
      }
    }

    accounts.push({
      ...acc,
      totalDebitUsd,
      totalCreditPaidUsd,
      totalInterestPaidUsd,
      totalAllPaidUsd,
      hasInterestAccountingV2,
      balanceDueUsd,
      interestMode,
      interestRateMonthly,
      interestFixedUsd,
      accruedInterestUsd,
      carriedInterestUsd: totalCarriedInterestUsd,
      interestStartDate: oldestCheckpointDate,
      totalPayableWithInterestUsd,
      oldestUnpaidDate,
      oldestUnpaidYear,
      oldestUnpaidDays,
      agingBucket,
      nextDueDate,
      isPromiseOverdue,
      guarantorName,
      guarantorPhone,
      nationalId,
      gracePeriodDays,
      creditTermLabel,
      repaymentNote,
      hasLegacyDebt,
      proofPhotos,
      accountPayments,
      ledgerEntries,
      isOverLimit: acc.creditLimitUsd > 0 && balanceDueUsd > acc.creditLimitUsd,
    });
  }

  accounts.sort((a, b) => {
    const bDue = Number(b.totalPayableWithInterestUsd ?? b.balanceDueUsd ?? 0);
    const aDue = Number(a.totalPayableWithInterestUsd ?? a.balanceDueUsd ?? 0);
    if (bDue !== aDue) return bDue - aDue;
    return b.oldestUnpaidDays - a.oldestUnpaidDays;
  });

  const years = [...yearSet].sort((a, b) => b.localeCompare(a));

  return {
    accounts,
    summary: {
      totalAccounts: accounts.length,
      unpaidAccountsCount,
      totalReceivablesUsd,
      totalInterestUsd,
      overduePromiseCount,
      longTerm1YrPlusUsd,
      longTerm1YrPlusCount,
      buckets: bucketStats,
      years,
    },
  };
}

/**
 * Aggregates credit installment collections within a target YYYY-MM month (Cambodia UTC+7)
 * across Credit Book orders, separating principal vs interest collections cleanly.
 */
export function computeCreditBookMonthlyCollections({
  accounts = [],
  payments = [],
  monthKey = "",
} = {}) {
  const toKhMonth = (val) => {
    if (!val) return "";
    const raw = String(val);
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return raw.slice(0, 7);
    try {
      return d.toLocaleDateString("en-CA", { timeZone: "Asia/Phnom_Penh" }).slice(0, 7);
    } catch {
      return raw.slice(0, 7);
    }
  };
  const targetMonth = String(monthKey || toKhMonth(new Date())).slice(0, 7);
  const creditOrderIds = new Set();
  for (const acc of accounts || []) {
    for (const o of acc.allOrders || []) {
      if (o?.id) creditOrderIds.add(o.id);
    }
  }

  let totalUsd = 0;
  let cashUsd = 0;
  let bankUsd = 0;
  let interestUsd = 0;
  let principalUsd = 0;
  let count = 0;

  for (const p of payments || []) {
    if (!p?.order_id || !creditOrderIds.has(p.order_id)) continue;
    const pMonth = toKhMonth(p.created_at);
    if (pMonth !== targetMonth) continue;
    const signed = getSignedDepotPaymentAmount(p);
    if (signed <= 0) continue;
    totalUsd = round2(totalUsd + signed);
    if (p.payment_method === "bank") bankUsd = round2(bankUsd + signed);
    else cashUsd = round2(cashUsd + signed);
    if (isDepotInterestPaymentNote(p.reference_note)) {
      interestUsd = round2(interestUsd + signed);
    } else {
      principalUsd = round2(principalUsd + signed);
    }
    count += 1;
  }

  return {
    monthKey: targetMonth,
    totalUsd,
    cashUsd,
    bankUsd,
    interestUsd,
    principalUsd,
    count,
  };
}

// ============================================================================
// DEPOT MANAGEMENT UPGRADES: BULK PRICING, SUPPLIER PAYABLES & DRIVER COD
// ============================================================================

export function roundPriceStep(val, step = 0.01) {
  const n = Math.max(0, Number(val || 0));
  const s = Number(step || 0.01);
  if (!Number.isFinite(s) || s <= 0.01) return round2(n);
  return round2(Math.round(n / s) * s);
}

/**
 * Computes safe bulk price updates by category (percent or fixed $ per base unit),
 * scaling Bulk Pack prices and custom Measurement Sections (e.g. 1 Kham / 0.5kg / 1kg) accurately.
 */
export function computeBulkMaterialPriceUpdates(
  materials = [],
  {
    category = "all",
    search = "",
    mode = "percent", // "percent" | "amount_usd"
    value = 0,
    updateRetail = true,
    updateContractor = true,
    updateBulk = true,
    updateSections = true,
    updateCost = false,
    roundingStep = 0.01,
  } = {},
) {
  const numVal = Number(value || 0);
  if (!Number.isFinite(numVal) || numVal === 0) {
    return { updates: [], affectedCount: 0, belowCostCount: 0 };
  }

  const q = String(search || "").trim().toLowerCase();
  const applyDelta = (basePrice, factor = 1) => {
    const cur = Math.max(0, Number(basePrice || 0));
    const nextRaw =
      mode === "amount_usd"
        ? cur + numVal * Math.max(0.0001, Number(factor || 1))
        : cur * (1 + numVal / 100);
    return roundPriceStep(Math.max(0, nextRaw), roundingStep);
  };

  const updates = [];
  let belowCostCount = 0;

  for (const m of materials || []) {
    if (!m?.id) continue;
    if (category !== "all" && m.category !== category) continue;
    if (q) {
      const hay = `${m.name || ""} ${m.sku || ""} ${m.brand || ""} ${m.supplier || ""} ${m.spec || ""}`
        .toLowerCase();
      if (!hay.includes(q)) continue;
    }

    const oldCost = round2(Number(m.cost_usd || 0));
    const oldRetail = round2(Number(m.retail_price_usd || 0));
    const oldContractor = round2(Number(m.contractor_price_usd || 0));
    const oldWholesale = round2(Number(m.wholesale_price_usd || 0));
    const hasBulkPrice = m.bulk_price_usd !== null && m.bulk_price_usd !== undefined && Number(m.bulk_price_usd) > 0;
    const oldBulk = hasBulkPrice ? round2(Number(m.bulk_price_usd)) : null;
    const unitsPerBulk = Math.max(1, Number(m.units_per_bulk || 1));

    const nextCost = updateCost ? applyDelta(oldCost, 1) : oldCost;
    const nextRetail = updateRetail ? applyDelta(oldRetail, 1) : oldRetail;
    const nextContractor = updateContractor
      ? applyDelta(oldContractor || oldRetail, 1)
      : oldContractor;
    const nextWholesale = updateContractor && oldWholesale > 0
      ? applyDelta(oldWholesale, 1)
      : oldWholesale;
    const nextBulk =
      updateBulk && hasBulkPrice ? applyDelta(oldBulk, unitsPerBulk) : oldBulk;

    const rawSections = Array.isArray(m.price_sections) ? m.price_sections : [];
    const nextPriceSections =
      updateSections && rawSections.length > 0
        ? rawSections.map((sec) => {
            const factor = Math.max(0.001, Number(sec.factor || 1));
            const sRetail = Number(sec.retail_usd || 0);
            const sContractor = Number(sec.contractor_usd ?? sec.retail_usd ?? 0);
            return {
              ...sec,
              retail_usd: updateRetail ? applyDelta(sRetail, factor) : round2(sRetail),
              contractor_usd: updateContractor
                ? applyDelta(sContractor, factor)
                : round2(sContractor),
            };
          })
        : rawSections;

    const isBelowCost =
      nextCost > 0 && (nextRetail < nextCost - 0.001 || (nextContractor > 0 && nextContractor < nextCost - 0.001));
    if (isBelowCost) belowCostCount += 1;

    updates.push({
      id: m.id,
      material: m,
      oldCostUsd: oldCost,
      nextCostUsd: nextCost,
      oldRetailUsd: oldRetail,
      nextRetailUsd: nextRetail,
      retailDeltaUsd: round2(nextRetail - oldRetail),
      oldContractorUsd: oldContractor,
      nextContractorUsd: nextContractor,
      contractorDeltaUsd: round2(nextContractor - oldContractor),
      nextWholesaleUsd: nextWholesale,
      oldBulkUsd: oldBulk,
      nextBulkUsd: nextBulk,
      nextPriceSections,
      sectionsCount: nextPriceSections.length,
      isBelowCost,
    });
  }

  return {
    updates,
    affectedCount: updates.length,
    belowCostCount,
  };
}

/**
 * Groups wholesale truckload stock-in receipts & supplier factory bills into a structured
 * Supplier Payables Book (SCG, Chip Mong, Steel Mills, Sand Barges) with due-date aging.
 */
export function buildSupplierPayablesBook(stockReceipts = [], todayKey = "") {
  const refToday = todayKey || new Date().toISOString().slice(0, 10);
  const todayMs = Date.parse(`${refToday}T00:00:00Z`) || Date.now();
  const map = new Map();

  for (const r of stockReceipts || []) {
    const rawName = String(r.supplier_name || "អ្នកផ្គត់ផ្គង់ទូទៅ").trim();
    const key = rawName.toLowerCase();
    if (!map.has(key)) {
      map.set(key, {
        supplierKey: key,
        supplierName: rawName,
        receipts: [],
        unpaidReceipts: [],
        totalPurchasedUsd: 0,
        totalPaidUsd: 0,
        balancePayableUsd: 0,
        nextDueDate: "",
        overdueCount: 0,
        overdueUsd: 0,
        lastPurchaseDate: "",
      });
    }
    const sup = map.get(key);
    const total = round2(Math.max(0, Number(r.total_cost_usd || 0)));
    const paid = round2(Math.min(total, Math.max(0, Number(r.paid_usd || 0))));
    const rem = round2(Math.max(0, total - paid));
    const createdDay = String(r.created_at || "").slice(0, 10);
    const due = String(r.due_date || "").slice(0, 10);
    const isRowOverdue = Boolean(rem > 0.009 && due && due < refToday);

    sup.receipts.push({
      ...r,
      totalCostUsd: total,
      paidUsd: paid,
      remainingUsd: rem,
      isOverdue: isRowOverdue,
    });
    sup.totalPurchasedUsd = round2(sup.totalPurchasedUsd + total);
    sup.totalPaidUsd = round2(sup.totalPaidUsd + paid);
    sup.balancePayableUsd = round2(sup.balancePayableUsd + rem);
    if (createdDay && (!sup.lastPurchaseDate || createdDay > sup.lastPurchaseDate)) {
      sup.lastPurchaseDate = createdDay;
    }
    if (rem > 0.009) {
      sup.unpaidReceipts.push({
        ...r,
        totalCostUsd: total,
        paidUsd: paid,
        remainingUsd: rem,
        isOverdue: isRowOverdue,
      });
      if (due && (!sup.nextDueDate || due < sup.nextDueDate)) {
        sup.nextDueDate = due;
      }
      if (isRowOverdue) {
        sup.overdueCount += 1;
        sup.overdueUsd = round2(sup.overdueUsd + rem);
      }
    }
  }

  let totalPayableUsd = 0;
  let overduePayableUsd = 0;
  let overdueSuppliersCount = 0;
  let dueSoonCount = 0;
  let unpaidSuppliersCount = 0;

  const suppliers = [];
  for (const sup of map.values()) {
    sup.receipts.sort((a, b) => Date.parse(b.created_at || 0) - Date.parse(a.created_at || 0));
    sup.unpaidReceipts.sort((a, b) => Date.parse(a.created_at || 0) - Date.parse(b.created_at || 0));
    const isOverdue = sup.overdueCount > 0;
    let isDueSoon = false;
    if (!isOverdue && sup.balancePayableUsd > 0.009 && sup.nextDueDate) {
      const dueMs = Date.parse(`${sup.nextDueDate}T00:00:00Z`);
      if (Number.isFinite(dueMs)) {
        const diffDays = Math.ceil((dueMs - todayMs) / 86400000);
        if (diffDays >= 0 && diffDays <= 7) isDueSoon = true;
      }
    }

    if (sup.balancePayableUsd > 0.009) {
      unpaidSuppliersCount += 1;
      totalPayableUsd = round2(totalPayableUsd + sup.balancePayableUsd);
      if (isOverdue) {
        overdueSuppliersCount += 1;
        overduePayableUsd = round2(overduePayableUsd + sup.overdueUsd);
      } else if (isDueSoon) {
        dueSoonCount += 1;
      }
    }

    suppliers.push({
      ...sup,
      isOverdue,
      isDueSoon,
    });
  }

  suppliers.sort((a, b) => {
    if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
    if (b.balancePayableUsd !== a.balancePayableUsd) {
      return b.balancePayableUsd - a.balancePayableUsd;
    }
    return b.totalPurchasedUsd - a.totalPurchasedUsd;
  });

  return {
    suppliers,
    summary: {
      totalSuppliersCount: suppliers.length,
      unpaidSuppliersCount,
      totalPayableUsd,
      overduePayableUsd,
      overdueSuppliersCount,
      dueSoonCount,
    },
  };
}

/**
 * Allocates a supplier lump-sum / partial payment oldest-receipt-first (FIFO).
 */
export function allocateSupplierFifoPayment(unpaidReceipts = [], amountUsd = 0) {
  let remaining = round2(Math.max(0, Number(amountUsd || 0)));
  const sorted = [...(unpaidReceipts || [])].sort(
    (a, b) => Date.parse(a.created_at || 0) - Date.parse(b.created_at || 0),
  );
  const allocations = [];
  let appliedUsd = 0;

  for (const r of sorted) {
    if (remaining <= 0.009) break;
    const due = round2(Math.max(0, Number(r.total_cost_usd || 0) - Number(r.paid_usd || 0)));
    if (due <= 0.009) continue;
    const apply = round2(Math.min(remaining, due));
    remaining = round2(Math.max(0, remaining - apply));
    appliedUsd = round2(appliedUsd + apply);
    allocations.push({
      receipt: r,
      receiptId: r.id,
      receiptCode: r.receipt_code || `#${r.id}`,
      dueBeforeUsd: due,
      applyUsd: apply,
      remainingAfterUsd: round2(Math.max(0, due - apply)),
      willSettle: due - apply <= 0.009,
    });
  }

  return {
    allocations,
    appliedUsd,
    unappliedUsd: remaining,
    settledCount: allocations.filter((a) => a.willSettle).length,
  };
}

/**
 * Reconciles Driver Cash-on-Delivery (COD) trips for a chosen date (or all active pending trips).
 * Merges explicit depot_deliveries rows + any legacy "Sent to Driver" orders seamlessly.
 */
export function buildDriverCodSummary({
  deliveries = [],
  orders = [],
  payments = [],
  dateKey = "", // "YYYY-MM-DD" or "all_pending"
  toDateKey = (v) => String(v || "").slice(0, 10),
} = {}) {
  const modeAllPending = dateKey === "all_pending";
  const targetDay = modeAllPending ? "" : dateKey || toDateKey(new Date());
  const orderMap = new Map((orders || []).map((o) => [o.id, o]));

  // Map COD payments tagged with [Driver COD] or received on targetDay per order
  const paymentsByOrder = new Map();
  for (const p of payments || []) {
    if (!p?.order_id) continue;
    const signed = getSignedDepotPaymentAmount(p);
    if (signed <= 0) continue;
    if (!paymentsByOrder.has(p.order_id)) paymentsByOrder.set(p.order_id, []);
    paymentsByOrder.get(p.order_id).push({ ...p, signed });
  }

  const allTrips = [];
  const coveredOrderIds = new Set();

  for (const d of deliveries || []) {
    if (d.status === "cancelled") continue;
    const tripDay = toDateKey(d.created_at);
    const ord = orderMap.get(d.order_id) || null;
    if (ord?.status === "voided") continue;

    const isDelivered = d.status === "delivered" || ord?.delivery_status === "delivered";
    if (modeAllPending) {
      if (isDelivered) continue;
    } else if (tripDay !== targetDay) {
      continue;
    }

    if (d.order_id) coveredOrderIds.add(d.order_id);
    const ordTotal = round2(Number(ord?.total_usd || 0));
    const ordPaid = round2(Number(ord?.paid_usd || 0));
    const ordRemaining = round2(Math.max(0, ordTotal - ordPaid));
    const expectedCodUsd = round2(Math.max(0, Number(d.cod_amount_usd || 0)));

    // Cash collected by driver (either payments tagged with [COD] / delivery_code OR payments recorded after dispatch)
    const dispatchMs = Date.parse(d.created_at || 0) || 0;
    const ordPays = paymentsByOrder.get(d.order_id) || [];
    const collectedCodUsd = round2(
      Math.min(
        expectedCodUsd,
        ordPays
          .filter(
            (p) =>
              String(p.reference_note || "").includes("[COD]") ||
              (Date.parse(p.created_at || 0) || 0) >= dispatchMs - 60000,
          )
          .reduce((s, p) => s + p.signed, 0),
      ),
    );
    const pendingCodUsd = isDelivered
      ? 0
      : round2(Math.min(expectedCodUsd, ordRemaining));

    allTrips.push({
      tripKey: `del-${d.id}`,
      delivery: d,
      order: ord,
      orderId: d.order_id,
      deliveryCode: d.delivery_code || `DL-${d.id}`,
      driverName: String(d.driver_name || "អ្នកដឹកទូទៅ").trim(),
      vehicleInfo: String(d.vehicle_info || "").trim(),
      customerName: ord?.customer_name || "អតិថិជនទូទៅ",
      customerPhone: ord?.customer_phone || "",
      siteLocation: d.site_location || ord?.site_location || "",
      deliveryFeeUsd: round2(Number(d.delivery_fee_usd || ord?.delivery_fee_usd || 0)),
      expectedCodUsd,
      collectedCodUsd,
      pendingCodUsd,
      orderRemainingDueUsd: ordRemaining,
      isDelivered,
      createdAt: d.created_at || "",
      notes: d.notes || "",
    });
  }

  // Fallback for orders marked "Sent to Driver" (delivery_status='partial') without a depot_deliveries row
  for (const ord of orders || []) {
    if (
      ord.doc_type !== "invoice" ||
      ord.status === "voided" ||
      isLegacyCreditOrder(ord) ||
      coveredOrderIds.has(ord.id)
    ) {
      continue;
    }
    if (ord.delivery_status !== "partial") continue;
    const ordDay = toDateKey(ord.updated_at || ord.created_at);
    if (!modeAllPending && ordDay !== targetDay) continue;

    const noteDriverMatch = String(ord.notes || "").match(/អ្នកដឹក៖\s*([^|]+)/);
    const extractedDriver = noteDriverMatch ? noteDriverMatch[1].trim() : "អ្នកដឹកទូទៅ";
    const ordTotal = round2(Number(ord.total_usd || 0));
    const ordPaid = round2(Number(ord.paid_usd || 0));
    const ordRemaining = round2(Math.max(0, ordTotal - ordPaid));

    allTrips.push({
      tripKey: `ord-${ord.id}`,
      delivery: null,
      order: ord,
      orderId: ord.id,
      deliveryCode: ord.id,
      driverName: extractedDriver,
      vehicleInfo: "",
      customerName: ord.customer_name || "អតិថិជនទូទៅ",
      customerPhone: ord.customer_phone || "",
      siteLocation: ord.site_location || "",
      deliveryFeeUsd: round2(Number(ord.delivery_fee_usd || 0)),
      expectedCodUsd: ordRemaining,
      collectedCodUsd: 0,
      pendingCodUsd: ordRemaining,
      orderRemainingDueUsd: ordRemaining,
      isDelivered: false,
      createdAt: ord.updated_at || ord.created_at || "",
      notes: ord.notes || "",
    });
  }

  allTrips.sort((a, b) => {
    if (a.isDelivered !== b.isDelivered) return a.isDelivered ? 1 : -1;
    return Date.parse(b.createdAt || 0) - Date.parse(a.createdAt || 0);
  });

  const driverMap = new Map();
  let totalExpectedCodUsd = 0;
  let totalCollectedCodUsd = 0;
  let totalPendingCodUsd = 0;
  let totalDeliveryFeesUsd = 0;
  let pendingTrips = 0;
  let deliveredTrips = 0;

  for (const t of allTrips) {
    const dk = t.driverName.toLowerCase();
    if (!driverMap.has(dk)) {
      driverMap.set(dk, {
        driverKey: dk,
        driverName: t.driverName,
        vehicleInfo: t.vehicleInfo,
        tripsCount: 0,
        pendingCount: 0,
        deliveredCount: 0,
        expectedCodUsd: 0,
        collectedCodUsd: 0,
        pendingCodUsd: 0,
        deliveryFeesUsd: 0,
        trips: [],
      });
    }
    const drv = driverMap.get(dk);
    if (!drv.vehicleInfo && t.vehicleInfo) drv.vehicleInfo = t.vehicleInfo;
    drv.tripsCount += 1;
    if (t.isDelivered) {
      drv.deliveredCount += 1;
      deliveredTrips += 1;
    } else {
      drv.pendingCount += 1;
      pendingTrips += 1;
    }
    drv.expectedCodUsd = round2(drv.expectedCodUsd + t.expectedCodUsd);
    drv.collectedCodUsd = round2(drv.collectedCodUsd + t.collectedCodUsd);
    drv.pendingCodUsd = round2(drv.pendingCodUsd + t.pendingCodUsd);
    drv.deliveryFeesUsd = round2(drv.deliveryFeesUsd + t.deliveryFeeUsd);
    drv.trips.push(t);

    totalExpectedCodUsd = round2(totalExpectedCodUsd + t.expectedCodUsd);
    totalCollectedCodUsd = round2(totalCollectedCodUsd + t.collectedCodUsd);
    totalPendingCodUsd = round2(totalPendingCodUsd + t.pendingCodUsd);
    totalDeliveryFeesUsd = round2(totalDeliveryFeesUsd + t.deliveryFeeUsd);
  }

  const drivers = [...driverMap.values()].sort((a, b) => {
    if (b.pendingCodUsd !== a.pendingCodUsd) return b.pendingCodUsd - a.pendingCodUsd;
    return b.tripsCount - a.tripsCount;
  });

  return {
    drivers,
    allTrips,
    summary: {
      totalTrips: allTrips.length,
      pendingTrips,
      deliveredTrips,
      totalExpectedCodUsd,
      totalCollectedCodUsd,
      totalPendingCodUsd,
      totalDeliveryFeesUsd,
    },
  };
}

/**
 * Computes Sokleang Depot Cashier Shift & Physical Cash-Drawer Reconciliation.
 * Supports Cambodia mixed USD + KHR cash counting and optional cash expense deduction.
 */
export function computeDepotShiftDrawerSummary({
  shift = null,
  orders = [],
  payments = [],
  expenses = [],
  includeExpensesInDrawer = true,
  countedUsd = 0,
  countedKhr = 0,
  exchangeRate = 4000,
  toDateKey = (v) => String(v || "").slice(0, 10),
} = {}) {
  const openingFloatUsd = round2(Math.max(0, Number(shift?.opening_float_usd || 0)));
  const openedMs = Date.parse(shift?.opened_at || "") || 0;
  const openDayKey = shift?.opened_at ? toDateKey(shift.opened_at) : toDateKey(new Date());

  let ordersCount = 0;
  let salesUsd = 0;
  let creditIssuedUsd = 0;

  for (const o of orders || []) {
    if (o.doc_type !== "invoice" || o.status === "voided" || isLegacyCreditOrder(o)) continue;
    const ms = Date.parse(o.created_at || "") || 0;
    if (openedMs > 0 && ms < openedMs - 5000) continue;
    ordersCount += 1;
    const tot = round2(Number(o.total_usd || 0));
    const paid = round2(Number(o.paid_usd || 0));
    salesUsd = round2(salesUsd + tot);
    if (tot - paid > 0.009) {
      creditIssuedUsd = round2(creditIssuedUsd + (tot - paid));
    }
  }

  let cashCollectedUsd = 0;
  let bankCollectedUsd = 0;
  let refundsUsd = 0;
  let paymentsCount = 0;

  for (const p of payments || []) {
    const ms = Date.parse(p.created_at || "") || 0;
    if (openedMs > 0 && ms < openedMs - 5000) continue;
    const signed = getSignedDepotPaymentAmount(p);
    paymentsCount += 1;
    if (signed < 0) refundsUsd = round2(refundsUsd + Math.abs(signed));
    if (p.payment_method === "bank") bankCollectedUsd = round2(bankCollectedUsd + signed);
    else cashCollectedUsd = round2(cashCollectedUsd + signed);
  }

  let expensesUsd = 0;
  for (const exp of expenses || []) {
    const expMs = Date.parse(exp.created_at || "") || 0;
    const expDay = exp.expense_date || (exp.created_at ? toDateKey(exp.created_at) : "");
    const inShift = openedMs > 0 ? expMs >= openedMs - 5000 : expDay === openDayKey;
    if (!inShift) continue;
    expensesUsd = round2(expensesUsd + Math.max(0, Number(exp.amount_usd || 0)));
  }

  const deductedExpensesUsd = includeExpensesInDrawer ? expensesUsd : 0;
  const expectedCashInDrawerUsd = round2(
    openingFloatUsd + cashCollectedUsd - deductedExpensesUsd,
  );
  const safeRate = Math.max(1000, Number(exchangeRate || 4000));
  const countedTotalUsd = round2(
    Math.max(0, Number(countedUsd || 0)) + Math.max(0, Number(countedKhr || 0)) / safeRate,
  );
  const varianceUsd = round2(countedTotalUsd - expectedCashInDrawerUsd);

  return {
    openingFloatUsd,
    ordersCount,
    salesUsd,
    creditIssuedUsd,
    paymentsCount,
    cashCollectedUsd,
    bankCollectedUsd,
    totalCollectedUsd: round2(cashCollectedUsd + bankCollectedUsd),
    refundsUsd,
    expensesUsd,
    deductedExpensesUsd,
    expectedCashInDrawerUsd,
    countedTotalUsd,
    varianceUsd,
  };
}

/**
 * Computes Owner Combined Executive Summary across Sophea Mart + Sokleang Depot.
 */
export function computeCombinedOwnerSummary({
  martOrders = [],
  martProducts = [],
  martCredits = [],
  depotOrders = [],
  depotPayments = [],
  depotExpenses = [],
  depotMaterials = [],
  depotStockReceipts = [],
  period = "month", // "today" | "month"
  todayKey = "",
  toDateKey = (v) => String(v || "").slice(0, 10),
} = {}) {
  const refToday = todayKey || toDateKey(new Date());
  const refMonth = refToday.slice(0, 7);
  const inPeriod = (dateVal) => {
    const d = toDateKey(dateVal);
    if (!d) return false;
    return period === "today" ? d === refToday : d.slice(0, 7) === refMonth;
  };

  // 1. Sophea Mart metrics
  let martRevenueUsd = 0;
  let martCashUsd = 0;
  let martBankUsd = 0;
  let martOrdersCount = 0;
  for (const o of martOrders || []) {
    if (o.status !== "completed" || !inPeriod(o.created_at)) continue;
    const amt = round2(Number(o.total_usd || 0));
    martRevenueUsd = round2(martRevenueUsd + amt);
    martOrdersCount += 1;
    if (String(o.payment_method || "cash").toLowerCase() === "bank") {
      martBankUsd = round2(martBankUsd + amt);
    } else {
      martCashUsd = round2(martCashUsd + amt);
    }
  }
  const martStockCostUsd = round2(
    (martProducts || []).reduce(
      (s, p) => s + Math.max(0, Number(p.stock || 0)) * Math.max(0, Number(p.cost_price || p.price || 0)),
      0,
    ),
  );
  const martReceivablesUsd = round2(
    (martCredits || [])
      .filter((c) => String(c.status || "").toLowerCase() === "unpaid")
      .reduce((s, c) => s + Math.max(0, Number(c.total_usd || 0)), 0),
  );

  // 2. Sokleang Depot metrics (reusing computeDepotAnalytics)
  const depotPnl = computeDepotAnalytics({
    orders: depotOrders,
    payments: depotPayments,
    expenses: depotExpenses,
    period: period === "today" ? "today" : "month",
    todayKey: refToday,
    toDateKey,
  });

  let depotReceivablesUsd = 0;
  for (const o of depotOrders || []) {
    if (o.doc_type !== "invoice" || o.status === "voided") continue;
    const rem = round2(Math.max(0, Number(o.total_usd || 0) - Number(o.paid_usd || 0)));
    depotReceivablesUsd = round2(depotReceivablesUsd + rem);
  }
  const depotStockCostUsd = round2(
    (depotMaterials || []).reduce(
      (s, m) => s + Math.max(0, Number(m.stock_qty || 0)) * Math.max(0, Number(m.cost_usd || 0)),
      0,
    ),
  );
  const depotSupplierPayableUsd = round2(
    (depotStockReceipts || []).reduce(
      (s, r) => s + Math.max(0, Number(r.total_cost_usd || 0) - Number(r.paid_usd || 0)),
      0,
    ),
  );

  // 3. Combined Totals
  const combinedSalesUsd = round2(martRevenueUsd + depotPnl.salesUsd);
  const combinedCashInUsd = round2(martRevenueUsd + depotPnl.collectedUsd);
  const combinedCashUsd = round2(martCashUsd + depotPnl.cashUsd);
  const combinedBankUsd = round2(martBankUsd + depotPnl.bankUsd);
  const combinedReceivablesUsd = round2(martReceivablesUsd + depotReceivablesUsd);
  const combinedInventoryUsd = round2(martStockCostUsd + depotStockCostUsd);
  const martSharePct =
    combinedCashInUsd > 0.01 ? Math.round((martRevenueUsd / combinedCashInUsd) * 100) : 50;

  return {
    period,
    dateRef: period === "today" ? refToday : refMonth,
    mart: {
      revenueUsd: martRevenueUsd,
      cashUsd: martCashUsd,
      bankUsd: martBankUsd,
      ordersCount: martOrdersCount,
      receivablesUsd: martReceivablesUsd,
      stockValueUsd: martStockCostUsd,
    },
    depot: {
      salesUsd: depotPnl.salesUsd,
      collectedUsd: depotPnl.collectedUsd,
      cashUsd: depotPnl.cashUsd,
      bankUsd: depotPnl.bankUsd,
      expensesUsd: depotPnl.expensesUsd,
      grossProfitUsd: depotPnl.grossProfitUsd,
      netProfitUsd: depotPnl.netProfitUsd,
      invoicesCount: depotPnl.invoicesCount,
      receivablesUsd: depotReceivablesUsd,
      supplierPayableUsd: depotSupplierPayableUsd,
      stockValueUsd: depotStockCostUsd,
    },
    combined: {
      salesUsd: combinedSalesUsd,
      cashInUsd: combinedCashInUsd,
      cashUsd: combinedCashUsd,
      bankUsd: combinedBankUsd,
      receivablesUsd: combinedReceivablesUsd,
      supplierPayableUsd: depotSupplierPayableUsd,
      inventoryUsd: combinedInventoryUsd,
      martSharePct,
      depotSharePct: 100 - martSharePct,
    },
  };
}

// ============================================================================
// DEPOT BUNDLES / PROJECT KITS, DAMAGE WRITE-OFF & CONTRACTOR SPECIAL RATE MEMORY
// ============================================================================

export const DEPOT_DAMAGE_REASONS = [
  { id: "broken_unload", km: "បែកបាក់ពេលលើកដាក់ / ដឹកជញ្ជូន", en: "Broken during loading / delivery" },
  { id: "hardened_wet", km: "រឹង / ទទឹកភ្លៀង (ស៊ីម៉ង់ត៍ / ម្នាងសិលា)", en: "Hardened / Rain moisture damage" },
  { id: "rusted_expired", km: "ច្រែះ / ហួសគុណភាព", en: "Rusted / Deteriorated" },
  { id: "defect", km: "ខូចគុណភាពពីរោងចក្រ", en: "Factory defect" },
  { id: "other", km: "មូលហេតុផ្សេងៗ", en: "Other shrinkage / loss" },
];

export const DEFAULT_DEPOT_BUNDLES = [
  {
    id: "kit-roofing",
    name: "ឈុតប្រក់ដំបូលស័ង្កសី (Roofing Kit)",
    description: "ស័ង្កសី 0.35mm + ព្រំដំបូល + វីសបាញ់ស័ង្កសី + ស៊ីលីកូន",
    items: [
      { sku: "RF-035", fallbackName: "ស័ង្កសី", sectionId: "base", qty: 24 },
      { sku: "RF-CAP", fallbackName: "ព្រំដំបូល", sectionId: "base", qty: 4 },
      { sku: "SC-ROOF", fallbackName: "វីសបាញ់ស័ង្កសី", sectionId: "kg1", qty: 2 },
      { sku: "PN-SIL", fallbackName: "ស៊ីលីកូន", sectionId: "base", qty: 2 },
    ],
  },
  {
    id: "kit-plumbing",
    name: "ឈុតតបំពង់ទឹកបន្ទប់ទឹក (Bathroom Plumbing Kit)",
    description: "ទុយោ PVC Ø27 + កែង + តេ + វ៉ាន + រ៉ូប៊ីណេ + កាវទុយោ",
    items: [
      { sku: "PVC-27", fallbackName: "PVC Ø27", sectionId: "base", qty: 4 },
      { sku: "PVC-EL27", fallbackName: "កែងទុយោ", sectionId: "base", qty: 8 },
      { sku: "PVC-TEE27", fallbackName: "តេទុយោ", sectionId: "base", qty: 4 },
      { sku: "PL-VALVE27", fallbackName: "វ៉ាន", sectionId: "base", qty: 2 },
      { sku: "PL-TAP", fallbackName: "រ៉ូប៊ីណេ", sectionId: "base", qty: 2 },
      { sku: "PVC-GLUE", fallbackName: "កាវបិទទុយោ", sectionId: "base", qty: 1 },
    ],
  },
  {
    id: "kit-masonry",
    name: "ឈុតរៀបឥដ្ឋ & បូកជញ្ជាំង (Masonry & Plaster Kit)",
    description: "ស៊ីម៉ង់ត៍ 20 បាវ (1 តោន) + ឥដ្ឋ 1,000 ដុំ + ខ្សាច់បូក 2 m³",
    items: [
      { sku: "CM-CAMEL-50", fallbackName: "ស៊ីម៉ង់ត៍", sectionId: "base", qty: 20 },
      { sku: "BR-4H", fallbackName: "ឥដ្ឋប្រហោង", sectionId: "base", qty: 1000 },
      { sku: "SD-PLAST", fallbackName: "ខ្សាច់", sectionId: "base", qty: 2 },
    ],
  },
  {
    id: "kit-painting",
    name: "ឈុតលាបថ្នាំជញ្ជាំង (Wall Painting Kit)",
    description: "ម្សៅបៀក + ទ្រនាប់ + ថ្នាំលាបជញ្ជាំង + រ៉ូឡូ + ជក់",
    items: [
      { sku: "PT-40KG", fallbackName: "ម្សៅបៀក", sectionId: "base", qty: 2 },
      { sku: "PN-PRIMER", fallbackName: "ទ្រនាប់", sectionId: "l18", qty: 1 },
      { sku: "PN-JOTUN", fallbackName: "ថ្នាំលាប", sectionId: "l18", qty: 1 },
      { sku: "TL-ROLLER9", fallbackName: "រ៉ូឡូ", sectionId: "base", qty: 2 },
      { sku: "TL-BRUSH3", fallbackName: "ជក់លាបថ្នាំ", sectionId: "base", qty: 2 },
    ],
  },
];

/**
 * Builds an in-memory map of each contractor's last negotiated unit price
 * from their most recent active (non-voided, non-legacy) Depot invoices.
 * Key format: `${customerId}::${materialId}::${sectionKey}` -> { priceUsd, orderId, dateKey }
 */
export function buildContractorPriceMemory(orders = []) {
  const memory = new Map();
  const sorted = [...(orders || [])]
    .filter(
      (o) =>
        o &&
        o.doc_type === "invoice" &&
        o.status !== "voided" &&
        !isLegacyCreditOrder(o) &&
        o.customer_id,
    )
    .sort((a, b) => (Date.parse(b.created_at || "") || 0) - (Date.parse(a.created_at || "") || 0));

  for (const ord of sorted) {
    const custKey = String(ord.customer_id);
    const items = Array.isArray(ord.items) ? ord.items : [];
    for (const it of items) {
      if (!it?.material_id) continue;
      const price = round2(Number(it.unit_price_usd || 0));
      if (price <= 0) continue;
      const secKey = String(it.section_id || it.unit_mode || "base");
      const fullKey = `${custKey}::${it.material_id}::${secKey}`;
      if (!memory.has(fullKey)) {
        memory.set(fullKey, {
          priceUsd: price,
          orderId: ord.id,
          dateKey: String(ord.created_at || "").slice(0, 10),
          saleUnit: it.sale_unit || it.base_unit || "",
        });
      }
    }
  }
  return memory;
}

export function lookupContractorRememberedPrice(
  memoryMap,
  { customerId, materialId, sectionId = "base" } = {},
) {
  if (!memoryMap || !customerId || !materialId) return null;
  const secKey = String(sectionId || "base");
  return (
    memoryMap.get(`${customerId}::${materialId}::${secKey}`) ||
    (secKey === "base" ? null : memoryMap.get(`${customerId}::${materialId}::base`)) ||
    null
  );
}

/**
 * Resolves a Depot Material Bundle / Kit against live yard catalog items,
 * automatically respecting Retail/Contractor tier & contractor rate memory!
 */
export function resolveDepotBundleItems({
  bundle,
  materials = [],
  priceTier = "retail",
  contractorId = null,
  contractorPriceMemory = null,
} = {}) {
  const resolvedLines = [];
  const missingItems = [];
  const matList = (materials || []).filter((m) => m && m.is_active !== false);

  for (const item of bundle?.items || []) {
    let mat = null;
    if (item.material_id) {
      mat = matList.find((m) => String(m.id) === String(item.material_id));
    }
    if (!mat && item.sku) {
      const targetSku = String(item.sku).trim().toLowerCase();
      mat = matList.find((m) => String(m.sku || "").trim().toLowerCase() === targetSku);
    }
    if (!mat && item.fallbackName) {
      const kw = String(item.fallbackName).trim().toLowerCase();
      mat = matList.find((m) => String(m.name || "").toLowerCase().includes(kw));
    }

    if (!mat) {
      missingItems.push({
        sku: item.sku || "",
        label: item.fallbackName || item.name || item.sku || "Material",
        qty: Number(item.qty || 1),
      });
      continue;
    }

    const options = getMaterialSaleOptions(mat);
    const chosen =
      (item.sectionId && options.find((o) => o.id === String(item.sectionId))) || options[0];
    const targetSecId = chosen?.id || "base";
    const remembered = contractorId
      ? lookupContractorRememberedPrice(contractorPriceMemory, {
          customerId: contractorId,
          materialId: mat.id,
          sectionId: targetSecId,
        })
      : null;

    const line = computeDepotLineItem({
      material: mat,
      unitMode: chosen?.isCustom ? chosen.id : targetSecId,
      sectionId: targetSecId,
      qty: Math.max(0.01, Number(item.qty || 1)),
      priceTier,
      customUnitPrice: remembered ? remembered.priceUsd : null,
    });
    if (remembered) {
      line.remembered_rate = remembered.priceUsd;
    }
    resolvedLines.push(line);
  }

  const estimatedTotalUsd = round2(
    resolvedLines.reduce((sum, l) => sum + Number(l.line_total_usd || 0), 0),
  );

  return {
    resolvedLines,
    missingItems,
    estimatedTotalUsd,
  };
}

/**
 * Computes yard stock deduction & cost-loss expense entry for Damaged / Broken stock write-off.
 */
export function computeDepotWriteOffPlan({
  material,
  qtyDamaged = 0,
  reason = "",
  notes = "",
  expenseDate = "",
} = {}) {
  const currentStock = Math.max(0, round2(Number(material?.stock_qty || 0)));
  const cleanQty = Math.min(currentStock, Math.max(0, round2(Number(qtyDamaged || 0))));
  const unitCostUsd = Math.max(0, Number(material?.cost_usd || 0));
  const costLossUsd = round2(cleanQty * unitCostUsd);
  const nextStockQty = Math.max(0, round2(currentStock - cleanQty));
  const reasonLabel = String(reason || DEPOT_DAMAGE_REASONS[0].km).trim();
  const detailParts = [
    `[Write-Off] ${material?.name || "Material"} (-${cleanQty} ${material?.base_unit || ""})`,
    reasonLabel,
    String(notes || "").trim(),
  ].filter(Boolean);

  return {
    valid: Boolean(material?.id) && cleanQty > 0,
    currentStock,
    deductedBaseQty: cleanQty,
    nextStockQty,
    unitCostUsd,
    costLossUsd,
    expensePayload: {
      category: "ទំនិញខូច / បែកបាក់ (Write-Off)",
      amount_usd: costLossUsd,
      description: detailParts.join(" • "),
      expense_date: expenseDate || new Date().toISOString().slice(0, 10),
    },
  };
}

// ============================================================================
// PHONE CALL / ADVANCE BOOKING SYSTEM (ការកក់ទំនិញតាមទូរស័ព្ទ — ZERO NEW SQL)
// Stored inside existing depot_orders table using BK-... prefix + compact [BOOKING:{...}] tag.
// Active bookings keep doc_type='quotation' & paid_usd=0 so Sales Revenue & Credit Book stay
// 100% accurate until the booking is 1-tap converted into an official Sales Invoice!
// ============================================================================

function findBookingMetaSpan(notes = "") {
  const str = String(notes || "");
  const marker = "[BOOKING:";
  const start = str.indexOf(marker);
  if (start === -1) return null;
  const jsonStart = start + marker.length;
  if (str[jsonStart] !== "{") return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = jsonStart; i < str.length; i += 1) {
    const ch = str[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        if (str[i + 1] !== "]") return null;
        const removeStart = start > 0 && str[start - 1] === "\n" ? start - 1 : start;
        return {
          removeStart,
          end: i + 2,
          jsonText: str.slice(jsonStart, i + 1),
        };
      }
    }
  }
  return null;
}

export const DEFAULT_BOOKING_UNPAID_HOLD_DAYS = 3;

export const DEPOT_BOOKING_TIME_SLOTS = [
  { id: "morning", km: "ពេលព្រឹក (07:00–11:30)", en: "Morning (07:00–11:30)" },
  { id: "afternoon", km: "ពេលរសៀល (13:00–17:00)", en: "Afternoon (13:00–17:00)" },
  { id: "evening", km: "ពេលល្ងាច (17:00–19:30)", en: "Evening (17:00–19:30)" },
  { id: "anytime", km: "ពេលណាក៏បាន / ទាក់ទងមុន", en: "Anytime / Call first" },
];

export function isDepotBookingOrder(order) {
  if (!order) return false;
  return (
    String(order.id || "").startsWith("BK-") ||
    Boolean(findBookingMetaSpan(order.notes || ""))
  );
}

export function isActiveDepotBooking(order) {
  if (!isDepotBookingOrder(order)) return false;
  return order.doc_type === "quotation" && order.status !== "voided";
}

export function stripDepotBookingMeta(notes = "") {
  const str = String(notes || "");
  const span = findBookingMetaSpan(str);
  if (!span) return str.trim();
  return `${str.slice(0, span.removeStart)}${str.slice(span.end)}`.trim();
}

/**
 * Safely appends human notes (e.g. driver note, return credit tag, follow-up note) while
 * keeping any embedded [BOOKING:{...}] metadata 100% intact (never sliced/corrupted).
 */
export function appendDepotOrderNote(existingNotes = "", addition = "", sep = " • ", maxUserChars = 400) {
  const addClean = String(addition || "").trim();
  const str = String(existingNotes || "");
  if (!addClean) return str;
  const span = findBookingMetaSpan(str);
  const humanPart = stripDepotBookingMeta(str);
  const mergedHuman = [humanPart, addClean].filter(Boolean).join(sep).slice(0, maxUserChars);
  if (!span) return mergedHuman;
  const bookingTag = `[BOOKING:${span.jsonText}]`;
  return mergedHuman ? `${mergedHuman}\n${bookingTag}` : bookingTag;
}

/**
 * Prevents visual ambiguity like "1 ១ ខាំ" (which looks like "11 ខាំ") when a unit label
 * already begins with a Khmer or Arabic numeral ("១ ខាំ", "៥ គីឡូ", "10m").
 */
export function formatDepotQtyWithUnit(qty, unitLabel = "") {
  const q = qty ?? 0;
  const u = String(unitLabel || "").trim();
  if (!u) return String(q);
  return /^[០-៩0-9]/.test(u) ? `${q} × ${u}` : `${q} ${u}`;
}

/**
 * Reconciles a booking's packed item checklist indexes and preparation stage whenever
 * items are added or removed during editing (prevents stale out-of-range indexes or
 * falsely keeping "ready" after a new unpacked item is added).
 */
export function reconcileBookingPackingState(items = [], packedIndexes = [], prevStage = "pending") {
  const count = Array.isArray(items) ? items.length : 0;
  const validPacked = [
    ...new Set(
      (Array.isArray(packedIndexes) ? packedIndexes : [])
        .map((n) => Number(n))
        .filter((n) => Number.isInteger(n) && n >= 0 && n < count),
    ),
  ].sort((a, b) => a - b);

  if (prevStage === "converted" || prevStage === "cancelled") {
    return { packedIndexes: validPacked, stage: prevStage };
  }
  const stage =
    count > 0 && validPacked.length >= count
      ? "ready"
      : validPacked.length > 0
        ? "packing"
        : "pending";
  return { packedIndexes: validPacked, stage };
}

export function extractDepotBookingMeta(order) {
  const fallbackFulfillment = order?.delivery_status === "pickup" ? "pickup" : "delivery";
  const base = {
    stage:
      order?.status === "voided"
        ? "cancelled"
        : order?.doc_type === "invoice"
          ? "converted"
          : "pending",
    fulfillment: fallbackFulfillment,
    scheduledDate: "",
    scheduledTime: "",
    timeSlot: "anytime",
    depositUsd: 0,
    depositMethod: "cash",
    packedIndexes: [],
    driverName: "",
    bookedVia: "phone",
    referencePhotos: [],
  };
  const span = findBookingMetaSpan(order?.notes || "");
  if (!span) return base;
  try {
    const parsed = JSON.parse(span.jsonText);
    const rawStage = String(parsed.stage || base.stage);
    const stage =
      order?.status === "voided"
        ? "cancelled"
        : order?.doc_type === "invoice"
          ? "converted"
          : ["pending", "packing", "ready"].includes(rawStage)
            ? rawStage
            : "pending";
    const fulfillment = parsed.fulfillment === "delivery" ? "delivery" : "pickup";
    const packedIndexes = Array.isArray(parsed.packedIndexes)
      ? [...new Set(parsed.packedIndexes.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n >= 0))]
      : [];
    const referencePhotos = Array.isArray(parsed.referencePhotos)
      ? parsed.referencePhotos
          .filter((p) => p && typeof p.url === "string" && p.url.trim())
          .slice(0, 3)
          .map((p) => ({
            url: p.url.trim(),
            label: String(p.label || "").trim(),
            addedAt: String(p.addedAt || "").trim(),
          }))
      : [];
    return {
      stage,
      fulfillment,
      scheduledDate: String(parsed.scheduledDate || "").slice(0, 10),
      scheduledTime: String(parsed.scheduledTime || "").slice(0, 5),
      timeSlot: DEPOT_BOOKING_TIME_SLOTS.some((s) => s.id === parsed.timeSlot)
        ? parsed.timeSlot
        : "anytime",
      depositUsd: Math.max(0, round2(Number(parsed.depositUsd || 0))),
      depositMethod: parsed.depositMethod === "bank" ? "bank" : "cash",
      packedIndexes,
      driverName: String(parsed.driverName || "").trim(),
      bookedVia: String(parsed.bookedVia || "phone").trim() || "phone",
      referencePhotos,
    };
  } catch {
    return base;
  }
}

export function composeDepotBookingNotes(userNotes = "", meta = {}) {
  const cleanUser = stripDepotBookingMeta(userNotes);
  const cleanPhotos = Array.isArray(meta.referencePhotos)
    ? meta.referencePhotos
        .filter((p) => p && typeof p.url === "string" && p.url.trim())
        .slice(0, 3)
        .map((p) => ({
          url: p.url.trim(),
          label: String(p.label || "").trim(),
          addedAt: String(p.addedAt || "").trim(),
        }))
    : [];
  const compact = {
    stage: ["pending", "packing", "ready", "converted", "cancelled"].includes(meta.stage)
      ? meta.stage
      : "pending",
    fulfillment: meta.fulfillment === "delivery" ? "delivery" : "pickup",
    scheduledDate: String(meta.scheduledDate || "").slice(0, 10),
    scheduledTime: String(meta.scheduledTime || "").slice(0, 5),
    timeSlot: DEPOT_BOOKING_TIME_SLOTS.some((s) => s.id === meta.timeSlot)
      ? meta.timeSlot
      : "anytime",
    depositUsd: Math.max(0, round2(Number(meta.depositUsd || 0))),
    depositMethod: meta.depositMethod === "bank" ? "bank" : "cash",
    packedIndexes: Array.isArray(meta.packedIndexes)
      ? [...new Set(meta.packedIndexes.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n >= 0))]
      : [],
    driverName: String(meta.driverName || "").trim(),
    bookedVia: String(meta.bookedVia || "phone").trim() || "phone",
    ...(cleanPhotos.length > 0 ? { referencePhotos: cleanPhotos } : {}),
  };
  const tag = `[BOOKING:${JSON.stringify(compact)}]`;
  return cleanUser ? `${cleanUser}\n${tag}` : tag;
}

/**
 * Computes total reserved base-unit stock per material_id across all active (unconverted) bookings.
 * Helps admin avoid overselling rice seeds, fertilizer, cement, or rebar already promised by phone!
 */
export function computeReservedStockByMaterial(orders = []) {
  const reserved = new Map();
  for (const o of orders || []) {
    if (!isActiveDepotBooking(o)) continue;
    for (const it of o.items || []) {
      if (!it?.material_id) continue;
      const baseQty = round2(
        Number(
          it.base_qty_ordered ??
            Number(it.qty_ordered || 0) * Math.max(0.0001, Number(it.conversion || 1)),
        ),
      );
      if (baseQty <= 0) continue;
      const key = Number(it.material_id);
      reserved.set(key, round2((reserved.get(key) || 0) + baseQty));
    }
  }
  return reserved;
}

function addDaysToIsoKey(isoDateKey, days) {
  const d = new Date(`${isoDateKey}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDateKey;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function getDepotBookingUrgency(order, todayKey = "") {
  if (!order) return "upcoming";
  if (order.status === "voided") return "cancelled";
  if (order.doc_type === "invoice") return "converted";
  const refToday = todayKey || new Date().toISOString().slice(0, 10);
  const tomorrowKey = addDaysToIsoKey(refToday, 1);
  const meta = extractDepotBookingMeta(order);
  const sched = meta.scheduledDate;
  if (!sched) return "today";
  if (sched < refToday) return "overdue";
  if (sched === refToday) return "today";
  if (sched === tomorrowKey) return "tomorrow";
  return "upcoming";
}

export function getDepotBookingExpiryInfo(
  order,
  todayKey = "",
  maxUnpaidHoldDays = DEFAULT_BOOKING_UNPAID_HOLD_DAYS,
) {
  const isActive = isActiveDepotBooking(order);
  const meta = extractDepotBookingMeta(order);
  const hasDeposit = meta.depositUsd > 0.009;
  if (!isActive || !meta.scheduledDate) {
    return {
      isActive,
      hasDeposit,
      daysOverdue: 0,
      isStaleNoDeposit: false,
    };
  }
  const refToday = todayKey || new Date().toISOString().slice(0, 10);
  const schedMs = Date.parse(`${meta.scheduledDate}T00:00:00Z`);
  const todayMs = Date.parse(`${refToday}T00:00:00Z`);
  const daysOverdue =
    Number.isFinite(schedMs) && Number.isFinite(todayMs) && todayMs > schedMs
      ? Math.floor((todayMs - schedMs) / 86400000)
      : 0;
  // Cambodian depot rule: ONLY $0-deposit bookings overdue >= maxUnpaidHoldDays are flagged
  // for stock release; paid-deposit bookings are NEVER flagged for auto-release!
  const isStaleNoDeposit = !hasDeposit && daysOverdue >= Math.max(1, Number(maxUnpaidHoldDays || 3));
  return {
    isActive,
    hasDeposit,
    daysOverdue,
    isStaleNoDeposit,
  };
}

export function buildDepotBookingSummary(
  orders = [],
  todayKey = "",
  maxUnpaidHoldDays = DEFAULT_BOOKING_UNPAID_HOLD_DAYS,
) {
  const refToday = todayKey || new Date().toISOString().slice(0, 10);
  const allBookings = (orders || []).filter((o) => isDepotBookingOrder(o));

  let activeCount = 0;
  let todayCount = 0;
  let tomorrowCount = 0;
  let overdueCount = 0;
  let staleNoDepositCount = 0;
  let pendingCount = 0;
  let packingCount = 0;
  let readyCount = 0;
  let convertedCount = 0;
  let cancelledCount = 0;
  let pickupCount = 0;
  let deliveryCount = 0;
  let activeValueUsd = 0;
  let depositsHeldUsd = 0;

  for (const b of allBookings) {
    const meta = extractDepotBookingMeta(b);
    const urgency = getDepotBookingUrgency(b, refToday);
    if (b.status === "voided") {
      cancelledCount += 1;
      continue;
    }
    if (b.doc_type === "invoice") {
      convertedCount += 1;
      continue;
    }
    activeCount += 1;
    activeValueUsd = round2(activeValueUsd + Number(b.total_usd || 0));
    depositsHeldUsd = round2(depositsHeldUsd + Number(meta.depositUsd || 0));
    if (meta.fulfillment === "delivery") deliveryCount += 1;
    else pickupCount += 1;
    if (meta.stage === "ready") readyCount += 1;
    else if (meta.stage === "packing") packingCount += 1;
    else pendingCount += 1;
    if (urgency === "overdue") overdueCount += 1;
    else if (urgency === "today") todayCount += 1;
    else if (urgency === "tomorrow") tomorrowCount += 1;
    if (getDepotBookingExpiryInfo(b, refToday, maxUnpaidHoldDays).isStaleNoDeposit) {
      staleNoDepositCount += 1;
    }
  }

  return {
    allBookings,
    activeCount,
    todayCount,
    tomorrowCount,
    overdueCount,
    staleNoDepositCount,
    pendingCount,
    packingCount,
    readyCount,
    convertedCount,
    cancelledCount,
    pickupCount,
    deliveryCount,
    activeValueUsd,
    depositsHeldUsd,
  };
}

/**
 * Aggregates total seasonal/pre-order demand across all active phone bookings per material
 * and compares directly against live yard stock to pinpoint exact wholesale restock shortfalls!
 * Essential for rice planting/harvest rushes (seeds, Urea/DAP, herbicides, feed) and building surges.
 */
export function computeBookingDemandByMaterial(orders = [], materials = []) {
  const matMap = new Map((materials || []).map((m) => [Number(m.id), m]));
  const bucketMap = new Map();
  let totalBookedLines = 0;
  let totalEstimatedValueUsd = 0;

  for (const ord of orders || []) {
    if (!isActiveDepotBooking(ord)) continue;
    const meta = extractDepotBookingMeta(ord);
    for (const it of ord.items || []) {
      const qtyOrdered = round2(Number(it?.qty_ordered || 0));
      if (qtyOrdered <= 0) continue;
      totalBookedLines += 1;
      const lineTotal = round2(Number(it?.line_total_usd || 0));
      totalEstimatedValueUsd = round2(totalEstimatedValueUsd + lineTotal);

      const matId = it?.material_id ? Number(it.material_id) : null;
      const liveMat = matId ? matMap.get(matId) || null : null;
      const key = matId ? `mat:${matId}` : `custom:${String(it?.name || "").trim().toLowerCase()}`;
      const baseQty = round2(
        Number(
          it?.base_qty_ordered ??
            qtyOrdered * Math.max(0.0001, Number(it?.conversion || 1)),
        ),
      );

      if (!bucketMap.has(key)) {
        bucketMap.set(key, {
          key,
          materialId: matId,
          isCustom: !matId,
          name: liveMat?.name || it?.name || "Material",
          sku: liveMat?.sku || "",
          category: liveMat?.category || "",
          baseUnit: liveMat?.base_unit || it?.base_unit || it?.sale_unit || "បាវ",
          currentStockQty: liveMat ? round2(Number(liveMat.stock_qty || 0)) : null,
          totalReservedBaseQty: 0,
          estimatedValueUsd: 0,
          bookingIds: new Set(),
          bookings: [],
        });
      }
      const entry = bucketMap.get(key);
      entry.totalReservedBaseQty = round2(entry.totalReservedBaseQty + baseQty);
      entry.estimatedValueUsd = round2(entry.estimatedValueUsd + lineTotal);
      entry.bookingIds.add(ord.id);
      entry.bookings.push({
        orderId: ord.id,
        customerName: ord.customer_name || "",
        scheduledDate: meta.scheduledDate || "",
        qtyOrdered,
        saleUnit: it?.sale_unit || it?.base_unit || entry.baseUnit,
        baseQty,
      });
    }
  }

  const items = [...bucketMap.values()]
    .map((entry) => {
      const hasStock = entry.currentStockQty !== null;
      const netAvailableQty = hasStock
        ? round2(entry.currentStockQty - entry.totalReservedBaseQty)
        : null;
      const shortfallQty = hasStock
        ? round2(Math.max(0, entry.totalReservedBaseQty - entry.currentStockQty))
        : 0;
      return {
        key: entry.key,
        materialId: entry.materialId,
        isCustom: entry.isCustom,
        name: entry.name,
        sku: entry.sku,
        category: entry.category,
        baseUnit: entry.baseUnit,
        currentStockQty: entry.currentStockQty,
        totalReservedBaseQty: entry.totalReservedBaseQty,
        netAvailableQty,
        shortfallQty,
        hasShortfall: shortfallQty > 0.001,
        bookingCount: entry.bookingIds.size,
        estimatedValueUsd: entry.estimatedValueUsd,
        bookings: entry.bookings,
      };
    })
    .sort((a, b) => {
      if (b.shortfallQty !== a.shortfallQty) return b.shortfallQty - a.shortfallQty;
      return b.totalReservedBaseQty - a.totalReservedBaseQty;
    });

  const shortfallItems = items.filter((it) => it.hasShortfall);
  return {
    items,
    shortfallItems,
    totalShortfallCount: shortfallItems.length,
    totalBookedLines,
    totalEstimatedValueUsd,
  };
}

/**
 * Infers the best-matching Sokleang Depot category (across all 17 Construction + Agriculture
 * & Livestock categories) from Khmer or English item keywords for 1-tap catalog promotion.
 */
export function guessDepotCategoryFromName(rawName = "", fallbackCategory = "Cement & Mortar") {
  const s = String(rawName || "").toLowerCase();
  if (/ពូជ|ស្រូវ|គ្រាប់|seed|rice|corn|vegetable/.test(s)) return "Rice Seeds & Crop Seeds";
  if (/ជី|អ៊ុយរ៉េ|dap|npk|urea|fertiliz/.test(s)) return "Fertilizers & Soil";
  if (/ថ្នាំស្មៅ|ថ្នាំសត្វ|សត្វល្អិត|herbicide|insecticide|pesticide|fungicide/.test(s)) {
    return "Herbicides & Insecticides";
  }
  if (/ចំណី|កន្ទក់|មាន់|ជ្រូក|ចំណីទា|ចំណីគោ|ចំណីត្រី|feed|pellet/.test(s)) {
    return "Animal & Poultry Feed";
  }
  if (/ធុងបាញ់|កន្ត្រៃ|ចប|កាំបិត|បំពង់បាញ់|sprayer|sickle|hoe|farm/.test(s)) {
    return "Farming Tools & Sprayers";
  }
  if (/វីស|សោ|ដែកគោល|ប៊ូឡុង|ហ៊ីង|nail|screw|lock|bolt|hinge/.test(s)) {
    return "Hardware, Nails & Locks";
  }
  if (/ស៊ីម៉ង់ត៍|កំបោរ|cement|mortar|grout/.test(s)) return "Cement & Mortar";
  if (/ដែក|ទីប|rebar|steel|bar/.test(s)) return "Steel & Rebar";
  if (/ខ្សាច់|ថ្ម|sand|gravel|stone/.test(s)) return "Sand & Gravel";
  if (/ឥដ្ឋ|ក្បឿង|brick|block/.test(s)) return "Bricks & Blocks";
  if (/ស័ង្កសី|ដំបូល|roof|zinc|purlin/.test(s)) return "Roofing & Sheets";
  if (/ទុយោ|ទឹក|រ៉ូប៊ីណេ|ក្បាលទុយោ|pvc|plumb|valve|pipe/.test(s)) return "Plumbing & PVC Pipes";
  if (/ខ្សែភ្លើង|អំពូល|ឌីសុងទ័រ|កុងតាក់|wire|cable|led|breaker|electr/.test(s)) {
    return "Electrical & Lighting";
  }
  if (/ថ្នាំលាប|ជក់|រ៉ូឡូ|កាវ|ស៊ីលីកូន|paint|primer|silicone|glue/.test(s)) {
    return "Paint & Chemicals";
  }
  if (/ការ៉ូ|ថ្មម៉ាប|tile|ceramic|marble/.test(s)) return "Tiles & Flooring";
  if (/ឈើ|ក្ដារ|បន្ទះ|wood|plywood|gypsum/.test(s)) return "Wood & Plywood";
  return fallbackCategory;
}

// ============================================================================
// DEPOT AUTO-SAVE CUSTOMER PROFILES & SAVED DELIVERY LOCATION PICKER HELPERS
// ============================================================================

const GENERIC_WALKIN_NAMES = new Set([
  "អតិថិជនទូទៅ",
  "អតិថិជនកក់តាមទូរស័ព្ទ",
  "អតិថិជនជំពាក់",
  "walk-in",
  "walk in",
  "walk-in customer",
  "general customer",
  "customer",
  "guest",
  "cash",
  "pos",
]);

export function isGenericWalkInCustomerName(name = "") {
  const clean = String(name || "").trim().toLowerCase();
  if (!clean || clean.length < 2) return true;
  return GENERIC_WALKIN_NAMES.has(clean);
}

/**
 * Deduplicates Depot customers cleanly by ID, normalized phone (>=7 digits), or exact name
 * so bookings, POS sales, invoices & credit entries auto-save customers without duplicates.
 */
export function findMatchingDepotCustomer(
  customers = [],
  { customerId = null, name = "", phone = "" } = {},
) {
  const list = Array.isArray(customers) ? customers : [];
  if (customerId) {
    const byId = list.find((c) => Number(c?.id) === Number(customerId));
    if (byId) return byId;
  }

  const normPhone = (p) => String(p || "").replace(/\D/g, "");
  const targetPhone = normPhone(phone);
  if (targetPhone.length >= 7) {
    const byPhone = list.find((c) => {
      const cp = normPhone(c?.phone);
      return cp.length >= 7 && cp === targetPhone;
    });
    if (byPhone) return byPhone;
  }

  const targetName = String(name || "").trim().toLowerCase();
  if (targetName && !isGenericWalkInCustomerName(targetName)) {
    const byName = list.find((c) => {
      if (String(c?.name || "").trim().toLowerCase() !== targetName) return false;
      const cp = normPhone(c?.phone);
      // Only treat as different person if BOTH have distinct 7+ digit phone numbers
      if (targetPhone.length >= 7 && cp.length >= 7 && cp !== targetPhone) {
        return false;
      }
      return true;
    });
    if (byName) return byName;
  }

  return null;
}

/**
 * Extracts a deduplicated list of saved customer & recent delivery addresses for 1-tap selection
 * inside Phone Bookings and Sales Invoices (filters out generic self-pickup strings).
 */
export function extractRecentSavedLocations(customers = [], orders = [], limit = 8) {
  const seenAddr = new Set();
  const results = [];
  const isRealAddr = (loc) => {
    const s = String(loc || "").trim();
    if (!s || s.length < 3) return false;
    if (s === "មកយកនៅដេប៉ូផ្ទាល់" || /^self.?pick/i.test(s)) return false;
    return true;
  };

  for (const c of customers || []) {
    if (!isRealAddr(c?.site_location)) continue;
    const addr = String(c.site_location).trim();
    const key = addr.toLowerCase();
    if (seenAddr.has(key)) continue;
    seenAddr.add(key);
    results.push({
      address: addr,
      customerId: c.id || null,
      customerName: String(c.name || "").trim(),
      customerPhone: String(c.phone || "").trim(),
      source: "customer",
    });
    if (results.length >= limit) return results;
  }

  for (const o of orders || []) {
    if (!isRealAddr(o?.site_location)) continue;
    const addr = String(o.site_location).trim();
    const key = addr.toLowerCase();
    if (seenAddr.has(key)) continue;
    seenAddr.add(key);
    results.push({
      address: addr,
      customerId: o.customer_id || null,
      customerName: String(o.customer_name || "").trim(),
      customerPhone: String(o.customer_phone || "").trim(),
      source: "recent",
    });
    if (results.length >= limit) return results;
  }

  return results;
}

/**
 * Builds a unified, deduplicated directory of ALL Depot customers by merging:
 *  1) Saved profiles in `depot_customers`
 *  2) Historical named customers from past invoices, quotations, phone bookings & credit book entries
 * Sorted by most recent activity first so repeat buyers are always 1 tap away!
 */
export function buildUnifiedDepotCustomers(customers = [], orders = []) {
  const normPhone = (p) => String(p || "").replace(/\D/g, "");
  const isRealAddr = (loc) => {
    const s = String(loc || "").trim();
    if (!s || s.length < 3) return false;
    if (s === "មកយកនៅដេប៉ូផ្ទាល់" || /^self.?pick/i.test(s)) return false;
    return true;
  };

  const entries = [];
  const byId = new Map();

  for (const c of customers || []) {
    const name = String(c?.name || "").trim();
    if (!name || isGenericWalkInCustomerName(name)) continue;
    const savedPersonalFee = extractCustomerPersonalDeliveryFee(c?.notes);
    const item = {
      key: `saved:${c.id}`,
      id: c.id,
      isSaved: true,
      name,
      phone: String(c.phone || "").trim(),
      site_location: isRealAddr(c.site_location) ? String(c.site_location).trim() : "",
      customer_type: c.customer_type || "retail",
      credit_limit_usd: Number(c.credit_limit_usd || 0),
      notes: String(c.notes || ""),
      personalDeliveryFeeUsd: savedPersonalFee,
      personalDeliveryFeeSource: savedPersonalFee !== null ? "saved" : null,
      ordersCount: 0,
      lastOrderAt: c.updated_at || c.created_at || "",
      unpaidUsd: 0,
    };
    entries.push(item);
    byId.set(Number(c.id), item);
  }

  const sortedOrders = [...(orders || [])].sort(
    (a, b) => new Date(b?.created_at || 0) - new Date(a?.created_at || 0),
  );

  for (const o of sortedOrders) {
    const name = String(o?.customer_name || "").trim();
    if (!name || isGenericWalkInCustomerName(name)) continue;
    const oPhone = String(o.customer_phone || "").trim();
    const oPhoneNorm = normPhone(oPhone);
    const oLoc = isRealAddr(o.site_location) ? String(o.site_location).trim() : "";
    const isVoid = o.status === "voided";

    let target =
      (o.customer_id && byId.get(Number(o.customer_id))) ||
      findMatchingDepotCustomer(entries, {
        customerId: o.customer_id,
        name,
        phone: oPhone,
      });

    if (!target) {
      target = {
        key: `hist:${oPhoneNorm.length >= 7 ? oPhoneNorm : name.toLowerCase()}`,
        id: null,
        isSaved: false,
        name,
        phone: oPhone,
        site_location: oLoc,
        customer_type: o.price_tier === "contractor" ? "contractor" : "retail",
        credit_limit_usd: 0,
        notes: "",
        personalDeliveryFeeUsd: null,
        personalDeliveryFeeSource: null,
        ordersCount: 0,
        lastOrderAt: o.created_at || "",
        unpaidUsd: 0,
      };
      entries.push(target);
    } else {
      // Enrich missing phone or village/district address from order history
      if (!target.phone && oPhone) target.phone = oPhone;
      if (!target.site_location && oLoc) target.site_location = oLoc;
      if (o.created_at && (!target.lastOrderAt || o.created_at > target.lastOrderAt)) {
        target.lastOrderAt = o.created_at;
      }
    }

    if (!isVoid) {
      target.ordersCount += 1;
      const oDelivFee = round2(Number(o.delivery_fee_usd || 0));
      if (target.personalDeliveryFeeUsd === null && oDelivFee > 0) {
        target.personalDeliveryFeeUsd = oDelivFee;
        target.personalDeliveryFeeSource = "history";
      }
      if (o.doc_type === "invoice") {
        const rem = round2(Math.max(0, Number(o.total_usd || 0) - Number(o.paid_usd || 0)));
        target.unpaidUsd = round2(target.unpaidUsd + rem);
      }
    }
  }

  entries.sort((a, b) => {
    // Most recently active customers with orders first, then saved profiles alphabetically
    const aHasOrd = a.ordersCount > 0 ? 1 : 0;
    const bHasOrd = b.ordersCount > 0 ? 1 : 0;
    if (bHasOrd !== aHasOrd) return bHasOrd - aHasOrd;
    const tDiff = new Date(b.lastOrderAt || 0).getTime() - new Date(a.lastOrderAt || 0).getTime();
    if (tDiff !== 0) return tDiff;
    if (b.ordersCount !== a.ordersCount) return b.ordersCount - a.ordersCount;
    return String(a.name || "").localeCompare(String(b.name || ""));
  });

  return entries;
}

export function findUnsavedHistoryCustomers(customers = [], orders = []) {
  return buildUnifiedDepotCustomers(customers, orders).filter((c) => !c.isSaved);
}

// ============================================================================
// PERSONAL DELIVERY FEE MEMORY & 1-TAP "REORDER LAST ORDER" HELPERS
// ============================================================================

const PERSONAL_DELIV_FEE_RE = /\[DELIV_FEE:([0-9]+(?:\.[0-9]+)?)\]/i;

export function extractCustomerPersonalDeliveryFee(notes = "") {
  const m = String(notes || "").match(PERSONAL_DELIV_FEE_RE);
  if (!m) return null;
  const val = Number(m[1]);
  return Number.isFinite(val) && val >= 0 ? round2(val) : null;
}

export function stripCustomerPersonalDeliveryFeeTag(notes = "") {
  return String(notes || "")
    .replace(PERSONAL_DELIV_FEE_RE, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function embedCustomerPersonalDeliveryFeeTag(notes = "", feeUsd = null) {
  const clean = stripCustomerPersonalDeliveryFeeTag(notes);
  if (feeUsd === null || feeUsd === undefined || String(feeUsd).trim() === "") {
    return clean;
  }
  const num = Number(feeUsd);
  if (!Number.isFinite(num) || num < 0) return clean;
  const tag = `[DELIV_FEE:${round2(num)}]`;
  return clean ? `${clean} ${tag}` : tag;
}

function doesOrderMatchDepotCustomer(order, { customerId = null, name = "", phone = "" } = {}) {
  if (!order) return false;
  if (customerId && order.customer_id && String(order.customer_id) === String(customerId)) {
    return true;
  }
  const normPhone = (p) => String(p || "").replace(/\D/g, "");
  const targetPhone = normPhone(phone);
  const oPhone = normPhone(order.customer_phone);
  if (targetPhone.length >= 7 && oPhone.length >= 7 && targetPhone === oPhone) {
    return true;
  }
  const targetName = String(name || "").trim().toLowerCase();
  const oName = String(order.customer_name || "").trim().toLowerCase();
  if (targetName && !isGenericWalkInCustomerName(targetName) && oName === targetName) {
    if (targetPhone.length >= 7 && oPhone.length >= 7 && targetPhone !== oPhone) {
      return false;
    }
    return true;
  }
  return false;
}

/**
 * Resolves a customer's personal delivery fee memory:
 *  1) Explicit saved fee on customer profile (`[DELIV_FEE:X]` in `notes`)
 *  2) Automatic memory from their most recent non-voided delivery order (`delivery_fee_usd > 0`)
 */
export function resolveCustomerPersonalDeliveryFee({
  customer = null,
  orders = [],
  customerId = null,
  name = "",
  phone = "",
} = {}) {
  const savedFromNotes = extractCustomerPersonalDeliveryFee(customer?.notes);
  if (savedFromNotes !== null) {
    return { feeUsd: savedFromNotes, source: "saved" };
  }
  if (
    customer &&
    customer.personalDeliveryFeeUsd !== null &&
    customer.personalDeliveryFeeUsd !== undefined &&
    Number.isFinite(Number(customer.personalDeliveryFeeUsd))
  ) {
    return {
      feeUsd: round2(Number(customer.personalDeliveryFeeUsd)),
      source: customer.personalDeliveryFeeSource || "saved",
    };
  }
  const cid = customerId ?? customer?.id ?? null;
  const cname = name || customer?.name || "";
  const cphone = phone || customer?.phone || "";
  if (!cid && (!cname || isGenericWalkInCustomerName(cname)) && String(cphone).replace(/\D/g, "").length < 7) {
    return null;
  }
  const sorted = [...(orders || [])].sort(
    (a, b) => new Date(b?.created_at || 0) - new Date(a?.created_at || 0),
  );
  for (const o of sorted) {
    if (o.status === "voided" || isLegacyCreditOrder(o)) continue;
    const fee = round2(Number(o.delivery_fee_usd || 0));
    if (fee <= 0) continue;
    if (doesOrderMatchDepotCustomer(o, { customerId: cid, name: cname, phone: cphone })) {
      return { feeUsd: fee, source: "history", orderId: o.id };
    }
  }
  return null;
}

/**
 * Finds the most recent non-voided order/booking with real items for a repeat customer
 * to power 1-tap "Reorder Last Order" inside Depot POS & Phone Bookings.
 */
export function findCustomerLastReorderableOrder(
  orders = [],
  { customerId = null, name = "", phone = "", excludeOrderId = "" } = {},
) {
  const cleanName = String(name || "").trim();
  const cleanPhone = String(phone || "").replace(/\D/g, "");
  if (!customerId && (!cleanName || isGenericWalkInCustomerName(cleanName)) && cleanPhone.length < 7) {
    return null;
  }
  const sorted = [...(orders || [])].sort(
    (a, b) => new Date(b?.created_at || 0) - new Date(a?.created_at || 0),
  );
  for (const o of sorted) {
    if (!o || o.status === "voided" || isLegacyCreditOrder(o)) continue;
    if (excludeOrderId && o.id === excludeOrderId) continue;
    const items = Array.isArray(o.items) ? o.items : [];
    if (items.length === 0 || items.every((it) => it?.is_legacy_credit)) continue;
    if (doesOrderMatchDepotCustomer(o, { customerId, name: cleanName, phone })) {
      return o;
    }
  }
  return null;
}

/**
 * Converts a customer's previous order items into fresh cart lines using current catalog prices
 * (plus any contractor remembered rate) while preserving custom/one-off items seamlessly.
 */
export function buildReorderCartLines(
  lastOrder,
  materials = [],
  { priceTier = "retail", contractorPriceMemory = null, customerId = null } = {},
) {
  const rawItems = Array.isArray(lastOrder?.items) ? lastOrder.items : [];
  const matMap = new Map((materials || []).map((m) => [m.id, m]));
  const result = [];

  for (const line of rawItems) {
    if (!line || line.is_legacy_credit) continue;
    const qty = Math.max(0.01, round2(parseDepotNumber(line.qty_ordered, 1)));
    const mat = line.material_id ? matMap.get(line.material_id) : null;
    if (mat && mat.is_active !== false && !line.is_custom) {
      const secId = line.section_id || line.unit_mode || "base";
      const remembered =
        customerId && contractorPriceMemory
          ? lookupContractorRememberedPrice(contractorPriceMemory, {
              customerId,
              materialId: mat.id,
              sectionId: secId,
            })
          : null;
      const fresh = computeDepotLineItem({
        material: mat,
        unitMode: line.unit_mode || secId,
        sectionId: secId,
        qty,
        priceTier,
        customUnitPrice: remembered ? remembered.priceUsd : null,
      });
      if (remembered) fresh.remembered_rate = remembered.priceUsd;
      result.push(fresh);
    } else if (String(line.name || "").trim()) {
      result.push(
        createCustomDepotLineItem({
          name: line.name,
          unit: line.sale_unit || line.base_unit || "ដុំ",
          qty,
          priceUsd: Number(line.unit_price_usd || 0),
        }),
      );
    }
  }
  return result;
}
