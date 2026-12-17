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

  for (const o of customerOrders) {
    const tot = round2(Number(o.total_usd || 0));
    const paid = round2(Number(o.paid_usd || 0));
    const bal = round2(Math.max(0, tot - paid));
    totalBilledUsd = round2(totalBilledUsd + tot);
    totalPaidUsd = round2(totalPaidUsd + paid);
    if (bal > 0.009) unpaidCount += 1;
    if (o.delivery_status === "pending" || o.delivery_status === "partial") {
      heldDeliveryCount += 1;
    }
  }

  const balanceDueUsd = round2(Math.max(0, totalBilledUsd - totalPaidUsd));
  const limit = Math.max(0, round2(Number(customer?.credit_limit_usd || 0)));
  const isOverLimit = limit > 0 && balanceDueUsd > limit;
  const limitUsagePct = limit > 0 ? Math.min(100, Math.round((balanceDueUsd / limit) * 100)) : 0;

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
 * Looks up configured delivery truck fee ($ USD) by district code or matched Khmer/English district name.
 */
export function lookupDeliveryZoneFee(zoneFeesMap = {}, { districtCode = "", addressText = "" } = {}) {
  const merged = { ...DEFAULT_PREY_VENG_ZONE_FEES, ...(zoneFeesMap || {}) };
  if (districtCode && merged[districtCode]) {
    return {
      feeUsd: Math.max(0, round2(Number(merged[districtCode].feeUsd ?? 0))),
      zoneLabel: merged[districtCode].nameKm || merged[districtCode].nameEn || districtCode,
      matchedKey: districtCode,
    };
  }
  const cleanAddr = String(addressText || "").toLowerCase();
  if (cleanAddr) {
    for (const [code, entry] of Object.entries(merged)) {
      if (code === "other" || !entry) continue;
      const kmKey = String(entry.nameKm || "")
        .replace(/^(ស្រុក|ក្រុង)\s*/g, "")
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
  return {
    feeUsd: Math.max(0, round2(Number(merged.other?.feeUsd ?? 0))),
    zoneLabel: merged.other?.nameKm || "Other",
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
