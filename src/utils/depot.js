// Pure Business Logic for Cambodian Construction Materials Depot (ដេប៉ូលក់គ្រឿងសំណង់)
import { getRuntimeExchangeRate } from "./currency.js";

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
export function generateDepotDocId(docType = "invoice") {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  const suffix = String(Date.now()).slice(-4) + String(Math.floor(Math.random() * 90 + 10));
  const prefix =
    docType === "quotation"
      ? "QT"
      : docType === "delivery"
        ? "DL"
        : docType === "receipt"
          ? "IN"
          : "DP";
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

// Depot Daily Operating Expense Categories (សាំងឡាន / កម្មករ / ជួសជុល)
export const DEPOT_EXPENSE_CATEGORIES = [
  { id: "fuel", km: "សាំងឡាន / ប្រេងម៉ាស៊ូត", en: "Truck Fuel / Diesel" },
  { id: "labor", km: "កម្មករលើកដាក់", en: "Loading / Unloading Labor" },
  { id: "maintenance", km: "ជួសជុលឡាន / ថែទាំ", en: "Truck Repair & Maintenance" },
  { id: "utilities", km: "ភ្លើង / ទឹក / ឈ្នួល", en: "Utilities & Yard Rent" },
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
  const cleanQty = Math.max(0.01, round2(Number(qty || 1)));
  const cleanPrice = Math.max(0, round4(Number(priceUsd || 0)));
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
  for (const p of periodPayments) {
    const amt = getSignedDepotPaymentAmount(p);
    collectedUsd = round2(collectedUsd + amt);
    if (p.payment_method === "bank") bankUsd = round2(bankUsd + amt);
    else cashUsd = round2(cashUsd + amt);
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
  return {
    isLegacyBook: isLegacyCreditOrder(order),
    dueDate: String(meta.dueDate || "").trim(),
    guarantorName: String(meta.guarantorName || "").trim(),
    guarantorPhone: String(meta.guarantorPhone || "").trim(),
    interestRateMonthly: Math.max(0, Number(meta.interestRateMonthly || 0)),
    repaymentNote: String(meta.repaymentNote || "").trim(),
    proofPhotos,
  };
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
 * Optional agreed simple monthly interest (0% default = standard interest-free Cambodian depot credit).
 */
export function computeAccruedCreditInterest({
  principalUsd = 0,
  daysElapsed = 0,
  monthlyRatePct = 0,
} = {}) {
  const p = Math.max(0, Number(principalUsd || 0));
  const rate = Math.max(0, Number(monthlyRatePct || 0));
  const d = Math.max(0, Number(daysElapsed || 0));
  if (p <= 0 || rate <= 0 || d <= 0) return 0;
  return round2(p * (rate / 100) * (d / 30));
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
  const accountsMap = new Map();

  const ensureAccount = (order) => {
    const hasCid = order.customer_id && custById.has(Number(order.customer_id));
    const cust = hasCid ? custById.get(Number(order.customer_id)) : null;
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

  // Include all non-voided credit-relevant invoices (any order that is credit, legacy book, or has/had unpaid balance)
  for (const o of orders || []) {
    if (o.doc_type !== "invoice" || o.status === "voided") continue;
    const tot = round2(Number(o.total_usd || 0));
    const paid = round2(Number(o.paid_usd || 0));
    const bal = round2(Math.max(0, tot - paid));
    const isCreditDoc =
      o.payment_method === "credit" || isLegacyCreditOrder(o) || bal > 0.009;
    if (!isCreditDoc) continue;
    const acc = ensureAccount(o);
    acc.allOrders.push(o);
    acc.orderIdSet.add(o.id);
    if (bal > 0.009) {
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
    let oldestUnpaidMs = null;
    let oldestUnpaidDate = "";
    let nextDueDate = "";
    let guarantorName = "";
    let guarantorPhone = "";
    let repaymentNote = "";
    let hasLegacyDebt = false;
    const proofPhotos = [];
    const seenPhotoUrls = new Set();

    for (const o of acc.allOrders) {
      const tot = round2(Number(o.total_usd || 0));
      const paid = round2(Number(o.paid_usd || 0));
      const bal = round2(Math.max(0, tot - paid));
      totalDebitUsd = round2(totalDebitUsd + tot);
      totalCreditPaidUsd = round2(totalCreditPaidUsd + paid);
      balanceDueUsd = round2(balanceDueUsd + bal);

      const meta = extractDepotCreditMeta(o);
      if (meta.isLegacyBook) hasLegacyDebt = true;
      if (meta.guarantorName && !guarantorName) guarantorName = meta.guarantorName;
      if (meta.guarantorPhone && !guarantorPhone) guarantorPhone = meta.guarantorPhone;
      if (meta.repaymentNote && !repaymentNote) repaymentNote = meta.repaymentNote;
      for (const ph of meta.proofPhotos || []) {
        if (!seenPhotoUrls.has(ph.url)) {
          seenPhotoUrls.add(ph.url);
          proofPhotos.push({ ...ph, orderId: o.id });
        }
      }

      const createdMs = Date.parse(o.created_at || "");
      const yearStr = Number.isFinite(createdMs) ? new Date(createdMs).getUTCFullYear().toString() : "";
      if (yearStr) yearSet.add(yearStr);

      if (bal > 0.009) {
        if (Number.isFinite(createdMs) && (oldestUnpaidMs === null || createdMs < oldestUnpaidMs)) {
          oldestUnpaidMs = createdMs;
          oldestUnpaidDate = String(o.created_at || "").slice(0, 10);
        }
        if (meta.dueDate && (!nextDueDate || meta.dueDate < nextDueDate)) {
          nextDueDate = meta.dueDate;
        }
        if (meta.interestRateMonthly > 0 && Number.isFinite(createdMs)) {
          const daysElapsed = Math.max(0, Math.floor((nowMs - createdMs) / 86400000));
          accruedInterestUsd = round2(
            accruedInterestUsd +
              computeAccruedCreditInterest({
                principalUsd: bal,
                daysElapsed,
                monthlyRatePct: meta.interestRateMonthly,
              }),
          );
        }
      }
    }

    const oldestUnpaidDays =
      oldestUnpaidMs !== null && balanceDueUsd > 0.009
        ? Math.max(0, Math.floor((nowMs - oldestUnpaidMs) / 86400000))
        : 0;
    const oldestUnpaidYear = oldestUnpaidDate ? oldestUnpaidDate.slice(0, 4) : "";
    const agingBucket = getCreditAgingBucket(oldestUnpaidDays);
    const isPromiseOverdue = Boolean(
      balanceDueUsd > 0.009 && nextDueDate && nextDueDate < refToday,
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
      rawEvents.push({
        id: `cr-${p.id || p.created_at}`,
        at: p.created_at || "",
        ms: (Date.parse(p.created_at || 0) || 0) + 1, // payments appear right after invoice at same timestamp
        type: signed < 0 ? "refund" : "credit",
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
      running = round2(Math.max(0, running + ev.debitUsd - ev.creditUsd));
      return { ...ev, runningBalanceUsd: running };
    });

    if (balanceDueUsd > 0.009) {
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
      balanceDueUsd,
      accruedInterestUsd,
      totalPayableWithInterestUsd: round2(balanceDueUsd + accruedInterestUsd),
      oldestUnpaidDate,
      oldestUnpaidYear,
      oldestUnpaidDays,
      agingBucket,
      nextDueDate,
      isPromiseOverdue,
      guarantorName,
      guarantorPhone,
      repaymentNote,
      hasLegacyDebt,
      proofPhotos,
      accountPayments,
      ledgerEntries,
      isOverLimit: acc.creditLimitUsd > 0 && balanceDueUsd > acc.creditLimitUsd,
    });
  }

  accounts.sort((a, b) => {
    if (b.balanceDueUsd !== a.balanceDueUsd) return b.balanceDueUsd - a.balanceDueUsd;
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
 * Aggregates credit installment collections within a target YYYY-MM month across Credit Book orders.
 */
export function computeCreditBookMonthlyCollections({
  accounts = [],
  payments = [],
  monthKey = "",
} = {}) {
  const targetMonth = String(monthKey || new Date().toISOString().slice(0, 7)).slice(0, 7);
  const creditOrderIds = new Set();
  for (const acc of accounts || []) {
    for (const o of acc.allOrders || []) {
      if (o?.id) creditOrderIds.add(o.id);
    }
  }

  let totalUsd = 0;
  let cashUsd = 0;
  let bankUsd = 0;
  let count = 0;

  for (const p of payments || []) {
    if (!p?.order_id || !creditOrderIds.has(p.order_id)) continue;
    const pDay = String(p.created_at || "").slice(0, 7);
    if (pDay !== targetMonth) continue;
    const signed = getSignedDepotPaymentAmount(p);
    if (signed <= 0) continue;
    totalUsd = round2(totalUsd + signed);
    if (p.payment_method === "bank") bankUsd = round2(bankUsd + signed);
    else cashUsd = round2(cashUsd + signed);
    count += 1;
  }

  return {
    monthKey: targetMonth,
    totalUsd,
    cashUsd,
    bankUsd,
    count,
  };
}
