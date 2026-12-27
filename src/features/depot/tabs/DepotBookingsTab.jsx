import { useState, useMemo, useRef, useEffect, lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import {
  FiPhoneCall,
  FiPhone,
  FiPlus,
  FiSearch,
  FiCalendar,
  FiClock,
  FiPackage,
  FiTruck,
  FiMapPin,
  FiCheckCircle,
  FiCheckSquare,
  FiSquare,
  FiEdit2,
  FiPrinter,
  FiImage,
  FiSend,
  FiCopy,
  FiCheck,
  FiXCircle,
  FiTrash2,
  FiAlertTriangle,
  FiDollarSign,
  FiFileText,
  FiX,
  FiBarChart2,
  FiBell,
  FiCamera,
  FiLoader,
  FiRotateCcw,
} from "react-icons/fi";
import Button from "../../../shared/components/ui/Button";
import Modal from "../../../shared/components/ui/Modal";
import ConfirmModal from "../../../shared/components/ui/ConfirmModal";
import CambodiaLocationPicker from "../components/CambodiaLocationPicker";
import DepotCustomerPicker from "../components/DepotCustomerPicker";
import DriverPickListModal from "../modals/DriverPickListModal";

const DepotPromoteCustomItemModal = lazy(() => import("../modals/DepotPromoteCustomItemModal"));
import { DEPOT_CATEGORIES } from "../data/depotCategories";
import {
  buildContractorPriceMemory,
  buildDepotBookingSummary,
  buildReorderCartLines,
  computeBookingDemandByMaterial,
  computeDepotLineItem,
  computeDepotOrderTotals,
  computeReservedStockByMaterial,
  createCustomDepotLineItem,
  DEPOT_BOOKING_TIME_SLOTS,
  extractDepotBookingMeta,
  extractRecentSavedLocations,
  findCustomerLastReorderableOrder,
  formatDepotDisplayName,
  formatDepotQtyWithUnit,
  formatDepotUnitLabel,
  getDepotBookingExpiryInfo,
  getDepotBookingUrgency,
  getMaterialSaleOptions,
  lookupContractorRememberedPrice,
  lookupDeliveryZoneFee,
  parseDepotNumber,
  resolveCustomerPersonalDeliveryFee,
  round2,
  stripDepotBookingMeta,
} from "../utils/depot";
import {
  formatDepotBookingCustomerText,
  formatDepotBookingDemandPlainText,
  formatDepotBookingDemandTelegram,
  formatDepotBookingDepositText,
  formatDepotBookingReadyNotifyText,
  formatDepotBookingTelegram,
  formatDepotDailyBookingsDigestTelegram,
  printDepotBookingDepositReceipt,
  printDepotBookingSlip,
  shareOrDownloadDepotBookingDepositReceiptImage,
  shareOrDownloadDepotBookingImage,
} from "../utils/printer/bookings";
import {
  printDepotOrderDocument,
  shareOrDownloadDepotOrderImage,
} from "../utils/printer/invoices";
import { sendTelegramDetailed } from "../../../shared/services/telegram";
import { depotApi } from "../services/depotApi";
import { fmt, fmtKHR } from "../../../shared/utils/currency";
import { formatCambodiaDateTime, toCambodiaDateKey } from "../../mart/utils/product";

function addDaysToDateKey(dateKey, offsetDays) {
  const d = new Date(`${dateKey}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return dateKey;
  d.setUTCDate(d.getUTCDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

export default function DepotBookingsTab({
  materials = [],
  customers = [],
  orders = [],
  deliveryZones = {},
  depotSettings = null,
  isAdmin = false,
  actorEmail = "",
  prefillCustomer = null,
  onPrefillConsumed,
  onReload,
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");

  const todayKey = toCambodiaDateKey(new Date());
  const tomorrowKey = addDaysToDateKey(todayKey, 1);
  const dayAfterKey = addDaysToDateKey(todayKey, 2);

  const [filterTab, setFilterTab] = useState("active");
  const [search, setSearch] = useState("");
  const [sendingTgId, setSendingTgId] = useState(null);
  const [sendingDigest, setSendingDigest] = useState(false);
  const [sendingDemandTg, setSendingDemandTg] = useState(false);
  const [sharingPngId, setSharingPngId] = useState(null);
  const [copiedId, setCopiedId] = useState(null);
  const [notifiedId, setNotifiedId] = useState(null);
  const [busyBookingId, setBusyBookingId] = useState(null);
  const [demandModalOpen, setDemandModalOpen] = useState(false);
  const [demandFilter, setDemandFilter] = useState("all"); // "all" | "shortfall"
  const [previewPhoto, setPreviewPhoto] = useState(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [uploadingCardPhotoId, setUploadingCardPhotoId] = useState(null);
  const [promoteTarget, setPromoteTarget] = useState(null); // { idx, line }
  const [depositReceiptBooking, setDepositReceiptBooking] = useState(null);
  const [sharingDepositPng, setSharingDepositPng] = useState(false);
  const [copiedDepositText, setCopiedDepositText] = useState(false);

  // Builder Modal (Create OR Edit existing Phone Booking)
  const [builderOpen, setBuilderOpen] = useState(false);
  const [editingBooking, setEditingBooking] = useState(null);
  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [fulfillment, setFulfillment] = useState("pickup"); // "pickup" | "delivery"
  const [siteLocation, setSiteLocation] = useState("");
  const [matchedZoneBadge, setMatchedZoneBadge] = useState(null);
  const [scheduledDate, setScheduledDate] = useState(todayKey);
  const [timeSlot, setTimeSlot] = useState("afternoon");
  const [scheduledTime, setScheduledTime] = useState("");
  const [driverName, setDriverName] = useState("");
  const [priceTier, setPriceTier] = useState("retail");
  const [matSearch, setMatSearch] = useState("");
  const [builderCatFilter, setBuilderCatFilter] = useState("all");
  const [showCustomItem, setShowCustomItem] = useState(false);
  const [customName, setCustomName] = useState("");
  const [customUnit, setCustomUnit] = useState("បាវ");
  const [customQty, setCustomQty] = useState("1");
  const [customPrice, setCustomPrice] = useState("");
  const [draftLines, setDraftLines] = useState([]);
  const [discountUsd, setDiscountUsd] = useState("0");
  const [deliveryFeeUsd, setDeliveryFeeUsd] = useState("0");
  const [depositUsd, setDepositUsd] = useState("0");
  const [depositMethod, setDepositMethod] = useState("cash");
  const [userNotes, setUserNotes] = useState("");
  const [referencePhotos, setReferencePhotos] = useState([]);
  const [savingBooking, setSavingBooking] = useState(false);
  const draftLinesEndRef = useRef(null);

  // 1-Tap Convert Booking -> Official Sales Invoice Modal
  const [convertTarget, setConvertTarget] = useState(null);
  const [convertPaidUsd, setConvertPaidUsd] = useState("0");
  const [convertPayMethod, setConvertPayMethod] = useState("cash");
  const [convertDeliverNow, setConvertDeliverNow] = useState(true);
  const [converting, setConverting] = useState(false);

  // Cancel confirmation + Driver Pick-List modal after conversion
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelling, setCancelling] = useState(false);
  const [driverSlipOrder, setDriverSlipOrder] = useState(null);

  const summary = useMemo(() => buildDepotBookingSummary(orders, todayKey), [orders, todayKey]);
  const demandReport = useMemo(
    () => computeBookingDemandByMaterial(orders, materials),
    [orders, materials],
  );
  const reservedStockMap = useMemo(() => computeReservedStockByMaterial(orders), [orders]);
  const contractorPriceMemory = useMemo(() => buildContractorPriceMemory(orders), [orders]);
  const materialById = useMemo(() => {
    const map = new Map();
    for (const m of materials) map.set(Number(m.id), m);
    return map;
  }, [materials]);

  const savedDrivers = useMemo(
    () => (Array.isArray(depotSettings?.drivers) ? depotSettings.drivers : []),
    [depotSettings],
  );

  const savedLocations = useMemo(
    () => extractRecentSavedLocations(customers, orders, 8),
    [customers, orders],
  );

  const builderCategories = useMemo(() => {
    const present = new Set(materials.map((m) => m.category).filter(Boolean));
    return DEPOT_CATEGORIES.filter((c) => present.has(c.dbValue));
  }, [materials]);

  const matchingMaterials = useMemo(() => {
    const q = matSearch.trim().toLowerCase();
    return materials
      .filter((m) => {
        if (m.is_active === false) return false;
        if (builderCatFilter !== "all" && m.category !== builderCatFilter) return false;
        if (!q) return true;
        return `${m.name || ""} ${m.sku || ""} ${m.spec || ""} ${m.brand || ""} ${m.category || ""}`
          .toLowerCase()
          .includes(q);
      })
      .slice(0, 20);
  }, [materials, matSearch, builderCatFilter]);

  const builderTotals = useMemo(
    () =>
      computeDepotOrderTotals({
        items: draftLines,
        discountUsd: Number(discountUsd || 0),
        deliveryFeeUsd: fulfillment === "delivery" ? Number(deliveryFeeUsd || 0) : 0,
        paidUsd: Number(depositUsd || 0),
      }),
    [draftLines, discountUsd, deliveryFeeUsd, fulfillment, depositUsd],
  );

  const filteredBookings = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = summary.allBookings.filter((b) => {
      const meta = extractDepotBookingMeta(b);
      const urgency = getDepotBookingUrgency(b, todayKey);
      const isActive = b.doc_type === "quotation" && b.status !== "voided";

      if (filterTab === "active" && !isActive) return false;
      if (filterTab === "today_due" && (!isActive || (urgency !== "today" && urgency !== "overdue"))) {
        return false;
      }
      if (filterTab === "stale" && !getDepotBookingExpiryInfo(b, todayKey).isStaleNoDeposit) {
        return false;
      }
      if (filterTab === "tomorrow" && (!isActive || urgency !== "tomorrow")) return false;
      if (filterTab === "ready" && (!isActive || meta.stage !== "ready")) return false;
      if (filterTab === "pickup" && (!isActive || meta.fulfillment !== "pickup")) return false;
      if (filterTab === "delivery" && (!isActive || meta.fulfillment !== "delivery")) return false;
      if (filterTab === "converted" && b.doc_type !== "invoice") return false;
      if (filterTab === "cancelled" && b.status !== "voided") return false;

      if (!q) return true;
      const itemNames = (b.items || []).map((it) => it.name || "").join(" ");
      return `${b.id} ${b.customer_name || ""} ${b.customer_phone || ""} ${b.site_location || ""} ${itemNames} ${stripDepotBookingMeta(b.notes || "")}`
        .toLowerCase()
        .includes(q);
    });

    // Sort active bookings: overdue first, then today, then earliest scheduledDate, then newest
    return [...list].sort((a, b) => {
      const aActive = a.doc_type === "quotation" && a.status !== "voided";
      const bActive = b.doc_type === "quotation" && b.status !== "voided";
      if (aActive && bActive) {
        const metaA = extractDepotBookingMeta(a);
        const metaB = extractDepotBookingMeta(b);
        const dateA = metaA.scheduledDate || "9999-12-31";
        const dateB = metaB.scheduledDate || "9999-12-31";
        if (dateA !== dateB) return dateA.localeCompare(dateB);
      }
      return (Date.parse(b.created_at || "") || 0) - (Date.parse(a.created_at || "") || 0);
    });
  }, [summary.allBookings, filterTab, search, todayKey]);

  const applyAutoZoneFee = ({ districtCode = "", addressText = "", forceOther = false } = {}) => {
    const res = lookupDeliveryZoneFee(deliveryZones, { districtCode, addressText });
    if (res.matchedKey !== "other" || forceOther || districtCode === "other") {
      setDeliveryFeeUsd(String(res.feeUsd));
      setMatchedZoneBadge(res);
    }
  };

  const openNewBookingModal = () => {
    setEditingBooking(null);
    setSelectedCustomerId("");
    setCustomerName("");
    setCustomerPhone("");
    setFulfillment("pickup");
    setSiteLocation("");
    setMatchedZoneBadge(null);
    setScheduledDate(todayKey);
    setTimeSlot("afternoon");
    setScheduledTime("");
    setDriverName("");
    setPriceTier("retail");
    setMatSearch("");
    setBuilderCatFilter("all");
    setShowCustomItem(false);
    setCustomName("");
    setCustomUnit("បាវ");
    setCustomQty("1");
    setCustomPrice("");
    setDraftLines([]);
    setDiscountUsd("0");
    setDeliveryFeeUsd("0");
    setDepositUsd("0");
    setDepositMethod("cash");
    setUserNotes("");
    setReferencePhotos([]);
    setBuilderOpen(true);
  };

  const openEditBookingModal = (booking) => {
    if (!booking) return;
    const meta = extractDepotBookingMeta(booking);
    setEditingBooking(booking);
    setSelectedCustomerId(booking.customer_id ? String(booking.customer_id) : "");
    setCustomerName(booking.customer_name || "");
    setCustomerPhone(booking.customer_phone || "");
    setFulfillment(meta.fulfillment);
    setSiteLocation(meta.fulfillment === "delivery" ? booking.site_location || "" : "");
    setMatchedZoneBadge(null);
    setScheduledDate(meta.scheduledDate || todayKey);
    setTimeSlot(meta.timeSlot || "anytime");
    setScheduledTime(meta.scheduledTime || "");
    setDriverName(meta.driverName || "");
    setPriceTier(booking.price_tier === "contractor" ? "contractor" : "retail");
    setMatSearch("");
    setBuilderCatFilter("all");
    setShowCustomItem(false);
    setCustomName("");
    setCustomUnit("បាវ");
    setCustomQty("1");
    setCustomPrice("");
    setDraftLines(Array.isArray(booking.items) ? booking.items : []);
    setDiscountUsd(String(booking.discount_usd || 0));
    setDeliveryFeeUsd(String(booking.delivery_fee_usd || 0));
    setDepositUsd(String(meta.depositUsd || 0));
    setDepositMethod(meta.depositMethod || "cash");
    setUserNotes(stripDepotBookingMeta(booking.notes || ""));
    setReferencePhotos(meta.referencePhotos || []);
    setBuilderOpen(true);
  };

  const handleSelectCustomer = (custOrId) => {
    const cust =
      custOrId && typeof custOrId === "object"
        ? custOrId
        : customers.find((c) => String(c.id) === String(custOrId));
    if (!cust) {
      setSelectedCustomerId("");
      setCustomerName("");
      setCustomerPhone("");
      return;
    }
    setSelectedCustomerId(cust.id ? String(cust.id) : "");
    setCustomerName(cust.name || "");
    setCustomerPhone(cust.phone || "");
    const personalFee = resolveCustomerPersonalDeliveryFee({
      customer: cust,
      orders,
      customerId: cust.id,
      name: cust.name,
      phone: cust.phone,
    });
    if (cust.site_location) {
      setSiteLocation(cust.site_location);
    }
    if (fulfillment === "delivery") {
      if (personalFee) {
        setDeliveryFeeUsd(String(personalFee.feeUsd));
        setMatchedZoneBadge({
          zoneLabel: isKm ? "ថ្លៃដឹកផ្ទាល់ខ្លួនរបស់អតិថិជន" : "Customer Personal Fee",
          feeUsd: personalFee.feeUsd,
        });
      } else if (cust.site_location) {
        applyAutoZoneFee({ addressText: cust.site_location });
      }
    }
    const nextTier = cust.customer_type === "contractor" ? "contractor" : "retail";
    setPriceTier(nextTier);
  };

  const lastCustomerOrder = useMemo(
    () =>
      findCustomerLastReorderableOrder(orders, {
        customerId: selectedCustomerId || null,
        name: customerName,
        phone: customerPhone,
        excludeOrderId: editingBooking?.id || "",
      }),
    [orders, selectedCustomerId, customerName, customerPhone, editingBooking?.id],
  );

  const handleReorderLastBookingItems = () => {
    if (!lastCustomerOrder) return;
    const lines = buildReorderCartLines(lastCustomerOrder, materials, {
      priceTier,
      contractorPriceMemory,
      customerId: selectedCustomerId || null,
    });
    if (!lines.length) return;
    setDraftLines(lines);
    triggerToast?.(
      isKm
        ? `បានផ្ទុកទំនិញ ${lines.length} មុខ ពីការទិញ/កក់មុន (#${lastCustomerOrder.id})!`
        : `Loaded ${lines.length} item(s) from last order (#${lastCustomerOrder.id})!`,
      "success",
    );
  };

  // Handle 1-tap "New Phone Booking" launched directly from Customers Directory
  const openNewPrefilledRef = useRef(null);
  openNewPrefilledRef.current = (cust) => {
    openNewBookingModal();
    setSelectedCustomerId(cust.id ? String(cust.id) : "");
    setCustomerName(cust.name || "");
    setCustomerPhone(cust.phone || "");
    setPriceTier(cust.customer_type === "contractor" ? "contractor" : "retail");
    const personalFee = resolveCustomerPersonalDeliveryFee({
      customer: cust,
      orders,
      customerId: cust.id,
      name: cust.name,
      phone: cust.phone,
    });
    if (cust.site_location) {
      setFulfillment("delivery");
      setSiteLocation(cust.site_location);
      if (personalFee) {
        setDeliveryFeeUsd(String(personalFee.feeUsd));
        setMatchedZoneBadge({
          zoneLabel: isKm ? "ថ្លៃដឹកផ្ទាល់ខ្លួនរបស់អតិថិជន" : "Customer Personal Fee",
          feeUsd: personalFee.feeUsd,
        });
      } else {
        applyAutoZoneFee({ addressText: cust.site_location });
      }
    }
  };
  useEffect(() => {
    if (!prefillCustomer?.customer) return;
    openNewPrefilledRef.current?.(prefillCustomer.customer);
    onPrefillConsumed?.();
  }, [prefillCustomer, onPrefillConsumed]);

  const handleTierChange = (nextTier) => {
    setPriceTier(nextTier);
    setDraftLines((prev) =>
      prev.map((line) => {
        if (!line.material_id || line.is_custom) return line;
        const mat = materialById.get(Number(line.material_id));
        if (!mat) return line;
        return computeDepotLineItem({
          material: mat,
          unitMode: line.unit_mode,
          sectionId: line.section_id,
          qty: line.qty_ordered,
          priceTier: nextTier,
        });
      }),
    );
  };

  const addMaterialLine = (mat, sectionId = null) => {
    const options = getMaterialSaleOptions(mat);
    const chosen =
      (sectionId && options.find((o) => o.id === String(sectionId))) || options[0];
    const targetSecId = chosen?.id || "base";
    const targetMode = chosen?.isCustom ? chosen.id : targetSecId;
    const remembered = selectedCustomerId
      ? lookupContractorRememberedPrice(contractorPriceMemory, {
          customerId: selectedCustomerId,
          materialId: mat.id,
          sectionId: targetSecId,
        })
      : null;

    setDraftLines((prev) => {
      const idx = prev.findIndex(
        (l) => l.material_id === mat.id && String(l.section_id || l.unit_mode) === String(targetSecId),
      );
      if (idx >= 0) {
        return prev.map((l, i) =>
          i === idx
            ? computeDepotLineItem({
                material: mat,
                unitMode: targetMode,
                sectionId: targetSecId,
                qty: round2(Number(l.qty_ordered || 0) + 1),
                priceTier,
                customUnitPrice: l.unit_price_usd,
              })
            : l,
        );
      }
      const next = computeDepotLineItem({
        material: mat,
        unitMode: targetMode,
        sectionId: targetSecId,
        qty: 1,
        priceTier,
        customUnitPrice: remembered ? remembered.priceUsd : null,
      });
      if (remembered) next.remembered_rate = remembered.priceUsd;
      return [...prev, next];
    });
  };

  const updateDraftLine = (idx, patch) => {
    setDraftLines((prev) =>
      prev.map((line, i) => {
        if (i !== idx) return line;
        if (!line.material_id || line.is_custom) {
          const rawQty = patch.qty_ordered !== undefined ? patch.qty_ordered : line.qty_ordered;
          const rawPrice =
            patch.unit_price_usd !== undefined ? patch.unit_price_usd : line.unit_price_usd;
          const qNum = Math.max(0, parseDepotNumber(rawQty, 0));
          const pNum = Math.max(0, parseDepotNumber(rawPrice, 0));
          return {
            ...line,
            qty_ordered: rawQty === "" ? "" : round2(qNum),
            base_qty_ordered: round2(qNum),
            unit_price_usd: rawPrice === "" ? "" : pNum,
            line_total_usd: round2(qNum * pNum),
            ...(patch.sale_unit !== undefined
              ? { sale_unit: patch.sale_unit, base_unit: patch.sale_unit }
              : {}),
            ...(patch.spec !== undefined ? { spec: patch.spec } : {}),
          };
        }
        const mat = materialById.get(Number(line.material_id));
        if (!mat) return line;
        const nextSec = patch.section_id ?? line.section_id ?? line.unit_mode;
        const secChanged =
          patch.section_id !== undefined && patch.section_id !== (line.section_id ?? line.unit_mode);
        const nextQty = patch.qty_ordered !== undefined ? patch.qty_ordered : line.qty_ordered;
        const nextPrice =
          patch.unit_price_usd !== undefined
            ? patch.unit_price_usd
            : secChanged
              ? null
              : line.unit_price_usd;
        const next = computeDepotLineItem({
          material: mat,
          unitMode: nextSec,
          sectionId: nextSec,
          qty: nextQty === "" ? 0 : nextQty,
          priceTier,
          customUnitPrice: nextPrice === "" ? 0 : nextPrice,
        });
        return {
          ...next,
          ...(nextQty === "" ? { qty_ordered: "" } : {}),
          ...(nextPrice === "" ? { unit_price_usd: "" } : {}),
          ...(patch.spec !== undefined ? { spec: patch.spec } : {}),
        };
      }),
    );
  };

  const buildPendingCustomItem = () => {
    const cleanName = customName.trim();
    if (!cleanName) return null;
    return createCustomDepotLineItem({
      name: cleanName,
      unit: customUnit.trim() || "បាវ",
      qty: customQty,
      priceUsd: customPrice,
    });
  };

  const handleAddCustomLine = () => {
    const item = buildPendingCustomItem();
    if (!item) {
      triggerToast?.(
        isKm ? "សូមបញ្ចូលឈ្មោះទំនិញក្រៅបញ្ជីជាមុនសិន!" : "Please enter custom item name first!",
        "warning",
      );
      return;
    }
    setDraftLines((prev) => [...prev, item]);
    setCustomName("");
    setCustomQty("1");
    setCustomPrice("");
    setShowCustomItem(false);
    triggerToast?.(
      isKm
        ? `បានបន្ថែម «${item.name}» (${formatDepotQtyWithUnit(item.qty_ordered, item.sale_unit)}) ចូលបញ្ជីកក់!`
        : `Added "${item.name}" (${item.qty_ordered} ${item.sale_unit}) to booking!`,
      "success",
    );
    setTimeout(() => {
      draftLinesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }, 60);
  };

  const handleCustomInputKeyDown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      handleAddCustomLine();
    }
  };

  const handleSaveBooking = async (e) => {
    e.preventDefault();
    if (!customerName.trim()) {
      triggerToast?.(
        isKm ? "សូមបញ្ចូលឈ្មោះអតិថិជនដែលទូរស័ព្ទកក់!" : "Please enter customer name!",
        "error",
      );
      return;
    }
    // Never lose a typed custom item if the admin hits Save directly without clicking "+ បន្ថែម" first!
    const pendingCustom = showCustomItem ? buildPendingCustomItem() : null;
    const mergedRawLines = pendingCustom ? [...draftLines, pendingCustom] : draftLines;
    const normalizedLines = mergedRawLines
      .map((line) => {
        const qty = Math.max(0, round2(parseDepotNumber(line.qty_ordered, 0)));
        const price = Math.max(0, parseDepotNumber(line.unit_price_usd, 0));
        const conv = Math.max(0.0001, Number(line.conversion || 1));
        const baseQty = round2(qty * conv);
        return {
          ...line,
          qty_ordered: qty,
          base_qty_ordered: baseQty,
          unit_price_usd: price,
          line_total_usd: round2(qty * price),
          line_cost_usd: round2(baseQty * Math.max(0, Number(line.base_cost_usd || 0))),
        };
      })
      .filter((l) => l.qty_ordered > 0);

    if (!normalizedLines.length) {
      triggerToast?.(
        isKm ? "សូមជ្រើសទំនិញយ៉ាងហោចណាស់ ១ មុខ!" : "Add at least 1 item to the booking!",
        "error",
      );
      return;
    }

    const finalTotals = computeDepotOrderTotals({
      items: normalizedLines,
      discountUsd: Number(discountUsd || 0),
      deliveryFeeUsd: fulfillment === "delivery" ? Number(deliveryFeeUsd || 0) : 0,
      paidUsd: Number(depositUsd || 0),
    });

    setSavingBooking(true);
    try {
      const payload = {
        customer_id: selectedCustomerId ? Number(selectedCustomerId) : null,
        customer_name: customerName.trim(),
        customer_phone: customerPhone.trim(),
        fulfillment,
        site_location: fulfillment === "delivery" ? siteLocation.trim() : "",
        customer_location: siteLocation.trim(),
        scheduled_date: scheduledDate || todayKey,
        scheduled_time: scheduledTime.trim(),
        time_slot: timeSlot,
        driver_name: driverName.trim(),
        price_tier: priceTier,
        items: normalizedLines,
        subtotal_usd: finalTotals.subtotalUsd,
        discount_usd: finalTotals.discountUsd,
        delivery_fee_usd: fulfillment === "delivery" ? finalTotals.deliveryFeeUsd : 0,
        total_usd: finalTotals.totalUsd,
        deposit_usd: finalTotals.paidUsd,
        deposit_method: depositMethod,
        user_notes: userNotes.trim(),
        reference_photos: referencePhotos,
      };

      const res = editingBooking
        ? await depotApi.updateBooking(editingBooking, payload, actorEmail)
        : await depotApi.createBooking(payload, { actorEmail });

      if (res.error) {
        triggerToast?.(res.error.message || "Failed to save booking", "error");
        return;
      }
      if (pendingCustom) {
        setCustomName("");
        setCustomQty("1");
        setCustomPrice("");
        setShowCustomItem(false);
      }
      setBuilderOpen(false);
      triggerToast?.(
        editingBooking
          ? isKm
            ? `បានកែប្រែការកក់ #${res.data.id} រួចរាល់!`
            : `Updated booking #${res.data.id}!`
          : isKm
            ? `បានកត់ត្រាការកក់ទំនិញ #${res.data.id} រួចរាល់!`
            : `Phone booking #${res.data.id} saved!`,
        "success",
      );
      onReload?.(true);
    } finally {
      setSavingBooking(false);
    }
  };

  // Interactive 1-Tap Item Packing Checkbox on any active booking card!
  const handleToggleItemPacked = async (booking, itemIdx) => {
    if (busyBookingId) return;
    const meta = extractDepotBookingMeta(booking);
    const nextSet = new Set(meta.packedIndexes || []);
    if (nextSet.has(itemIdx)) nextSet.delete(itemIdx);
    else nextSet.add(itemIdx);
    const nextPacked = [...nextSet].sort((a, b) => a - b);
    const totalItems = (booking.items || []).length;
    const nextStage =
      totalItems > 0 && nextPacked.length >= totalItems
        ? "ready"
        : nextPacked.length > 0
          ? "packing"
          : "pending";

    setBusyBookingId(booking.id);
    try {
      const { error } = await depotApi.updateBooking(
        booking,
        { packed_indexes: nextPacked, stage: nextStage },
        actorEmail,
      );
      if (error) {
        triggerToast?.(error.message || "Update failed", "error");
        return;
      }
      onReload?.(true);
    } finally {
      setBusyBookingId(null);
    }
  };

  const handleToggleReadyStage = async (booking) => {
    if (busyBookingId) return;
    const meta = extractDepotBookingMeta(booking);
    const itemsLen = (booking.items || []).length;
    const markReady = meta.stage !== "ready";
    const nextPacked = markReady ? Array.from({ length: itemsLen }, (_, i) => i) : [];
    const nextStage = markReady ? "ready" : "pending";

    setBusyBookingId(booking.id);
    try {
      const { error } = await depotApi.updateBooking(
        booking,
        { stage: nextStage, packed_indexes: nextPacked },
        actorEmail,
      );
      if (error) {
        triggerToast?.(error.message || "Status update failed", "error");
        return;
      }
      triggerToast?.(
        markReady
          ? isKm
            ? `ការកក់ #${booking.id} រៀបចំរួចរាល់!`
            : `Booking #${booking.id} marked Ready!`
          : isKm
            ? `ប្តូរ #${booking.id} ទៅកំពុងរង់ចាំរៀប`
            : `Booking #${booking.id} returned to Pending`,
        "success",
      );
      onReload?.(true);
    } finally {
      setBusyBookingId(null);
    }
  };

  const openConvertModal = (booking) => {
    const meta = extractDepotBookingMeta(booking);
    setConvertTarget(booking);
    // Pre-fill full amount if pickup & no deposit, or deposit if already held
    setConvertPaidUsd(
      meta.depositUsd > 0 ? String(meta.depositUsd) : String(round2(booking.total_usd || 0)),
    );
    setConvertPayMethod(meta.depositMethod || "cash");
    setConvertDeliverNow(meta.fulfillment === "pickup");
  };

  const handleConfirmConvert = async (e) => {
    e.preventDefault();
    if (!convertTarget || converting) return;
    setConverting(true);
    try {
      const { data, error } = await depotApi.convertBookingToInvoice(convertTarget, {
        paidUsd: Number(convertPaidUsd || 0),
        paymentMethod: convertPayMethod,
        deliverImmediately: convertDeliverNow,
        actorEmail,
      });
      if (error) {
        triggerToast?.(error.message || "Conversion failed", "error");
        return;
      }
      setConvertTarget(null);
      triggerToast?.(
        isKm
          ? `បានបង្កើតវិក្កយបត្រលក់ #${data.id} និងកាត់ស្តុករួចរាល់!`
          : `Converted booking #${data.id} to Sales Invoice & deducted stock!`,
        "success",
      );
      if (!convertDeliverNow) {
        setDriverSlipOrder(data);
      }
      onReload?.(true);
    } finally {
      setConverting(false);
    }
  };

  const handleConfirmCancel = async () => {
    if (!cancelTarget || cancelling) return;
    setCancelling(true);
    try {
      const { error } = await depotApi.cancelBooking(cancelTarget, actorEmail);
      if (error) {
        triggerToast?.(error.message || "Cancel failed", "error");
        return;
      }
      triggerToast?.(
        isKm
          ? `បានបោះបង់ការកក់ #${cancelTarget.id}`
          : `Cancelled booking #${cancelTarget.id}`,
        "info",
      );
      setCancelTarget(null);
      onReload?.(true);
    } finally {
      setCancelling(false);
    }
  };

  const handleSendTelegram = async (booking) => {
    if (sendingTgId) return;
    setSendingTgId(booking.id);
    try {
      const res = await sendTelegramDetailed(
        formatDepotBookingTelegram(booking, depotSettings),
        "HTML",
      );
      triggerToast?.(
        res.ok
          ? isKm
            ? `បានផ្ញើបញ្ជីកក់ #${booking.id} ទៅ Telegram!`
            : `Sent booking #${booking.id} to Telegram!`
          : `Telegram failed: ${res.error || "Check config"}`,
        res.ok ? "success" : "error",
      );
    } finally {
      setSendingTgId(null);
    }
  };

  const handleSharePng = async (booking) => {
    if (sharingPngId) return;
    setSharingPngId(booking.id);
    try {
      const res =
        booking.doc_type === "invoice"
          ? await shareOrDownloadDepotOrderImage(booking, { depotSettings })
          : await shareOrDownloadDepotBookingImage(booking, { depotSettings });
      if (res.shared) {
        triggerToast?.(
          isKm ? "បានបើកផ្ទាំងចែករំលែករូបភាព!" : "Opened share sheet!",
          "success",
        );
      } else if (res.downloaded) {
        triggerToast?.(
          isKm ? `បានទាញយករូបភាព #${booking.id}!` : `Downloaded PNG #${booking.id}!`,
          "success",
        );
      }
    } finally {
      setSharingPngId(null);
    }
  };

  const handleCopyText = async (booking) => {
    try {
      const txt = formatDepotBookingCustomerText(booking, depotSettings);
      await navigator.clipboard.writeText(txt);
      setCopiedId(booking.id);
      setTimeout(() => setCopiedId((cur) => (cur === booking.id ? null : cur)), 1800);
      triggerToast?.(
        isKm
          ? `បានចម្លងសារបញ្ជាក់ការកក់ #${booking.id} (បិទភ្ជាប់ផ្ញើអតិថិជនបានភ្លាម)`
          : `Copied Khmer booking message #${booking.id}!`,
        "success",
      );
    } catch {
      triggerToast?.(isKm ? "មិនអាចចម្លងអត្ថបទបានទេ" : "Clipboard unavailable", "error");
    }
  };

  // 1-Tap "Items Ready" Customer Notification (Native Mobile Share or Clipboard Copy)
  const handleNotifyCustomerReady = async (booking) => {
    const txt = formatDepotBookingReadyNotifyText(booking, depotSettings);
    if (!txt) return;
    try {
      if (typeof navigator !== "undefined" && navigator.share) {
        await navigator.share({
          title: `${isKm ? "ទំនិញរៀបរួចរាល់" : "Items Ready"} #${booking.id}`,
          text: txt,
        });
        setNotifiedId(booking.id);
        setTimeout(() => setNotifiedId((cur) => (cur === booking.id ? null : cur)), 2000);
        return;
      }
    } catch (err) {
      if (err?.name === "AbortError") return;
    }
    try {
      await navigator.clipboard.writeText(txt);
      setNotifiedId(booking.id);
      setTimeout(() => setNotifiedId((cur) => (cur === booking.id ? null : cur)), 2000);
      triggerToast?.(
        isKm
          ? `បានចម្លងសារ «ទំនិញរៀបរួច» សម្រាប់ ${booking.customer_name} (បិទភ្ជាប់ក្នុង Messenger / SMS)`
          : `Copied Ready notification for ${booking.customer_name}!`,
        "success",
      );
    } catch {
      triggerToast?.(isKm ? "មិនអាចចម្លងសារបានទេ" : "Clipboard unavailable", "error");
    }
  };

  // 1-Tap Send Today's Morning / Daily Bookings Digest to Telegram
  const handleSendDailyDigest = async () => {
    if (sendingDigest) return;
    setSendingDigest(true);
    try {
      const res = await sendTelegramDetailed(
        formatDepotDailyBookingsDigestTelegram(orders, { todayKey, depotSettings }),
        "HTML",
      );
      triggerToast?.(
        res.ok
          ? isKm
            ? "បានផ្ញើសង្ខេបការកក់ប្រចាំថ្ងៃទៅ Telegram រួចរាល់!"
            : "Sent today's bookings digest to Telegram!"
          : `Telegram failed: ${res.error || "Check config"}`,
        res.ok ? "success" : "error",
      );
    } finally {
      setSendingDigest(false);
    }
  };

  // Send Aggregated Demand / Shortfall Restock List to Telegram or Copy
  const handleSendDemandTelegram = async () => {
    if (sendingDemandTg) return;
    setSendingDemandTg(true);
    try {
      const res = await sendTelegramDetailed(
        formatDepotBookingDemandTelegram(demandReport, depotSettings),
        "HTML",
      );
      triggerToast?.(
        res.ok
          ? isKm
            ? "បានផ្ញើបញ្ជីតម្រូវការស្តុកកក់ទៅ Telegram!"
            : "Sent booking demand report to Telegram!"
          : `Telegram failed: ${res.error || "Check config"}`,
        res.ok ? "success" : "error",
      );
    } finally {
      setSendingDemandTg(false);
    }
  };

  const handleCopyDemandText = async () => {
    try {
      const txt = formatDepotBookingDemandPlainText(demandReport, depotSettings);
      await navigator.clipboard.writeText(txt);
      triggerToast?.(
        isKm
          ? "បានចម្លងបញ្ជីតម្រូវការទំនិញសម្រាប់ទិញចូលឃ្លាំង!"
          : "Copied wholesaler restock list!",
        "success",
      );
    } catch {
      triggerToast?.(isKm ? "មិនអាចចម្លងបានទេ" : "Clipboard unavailable", "error");
    }
  };

  // Upload Customer Handwritten List / Messenger Screenshot Photo inside Builder
  const handleUploadBuilderPhoto = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || uploadingPhoto) return;
    if (referencePhotos.length >= 3) {
      triggerToast?.(isKm ? "ភ្ជាប់រូបភាពបានច្រើនបំផុត ៣ សន្លឹក!" : "Maximum 3 photos per booking", "error");
      return;
    }
    setUploadingPhoto(true);
    try {
      const { url, error } = await depotApi.uploadBookingPhoto(file);
      if (error || !url) {
        triggerToast?.(error?.message || (isKm ? "មិនអាចផ្ទុករូបភាពបានទេ" : "Upload failed"), "error");
        return;
      }
      setReferencePhotos((prev) => [
        ...prev,
        { url, label: file.name || "បញ្ជីអតិថិជន", addedAt: todayKey },
      ]);
      triggerToast?.(isKm ? "បានភ្ជាប់រូបបញ្ជីរួចរាល់!" : "Reference photo attached!", "success");
    } finally {
      setUploadingPhoto(false);
    }
  };

  // Quick 1-tap attach customer list photo directly on an existing active booking card
  const handleQuickAttachCardPhoto = async (booking, file) => {
    if (!file || uploadingCardPhotoId) return;
    const meta = extractDepotBookingMeta(booking);
    if ((meta.referencePhotos || []).length >= 3) {
      triggerToast?.(isKm ? "ភ្ជាប់រូបភាពបានច្រើនបំផុត ៣ សន្លឹក!" : "Maximum 3 photos per booking", "error");
      return;
    }
    setUploadingCardPhotoId(booking.id);
    try {
      const { url, error } = await depotApi.uploadBookingPhoto(file);
      if (error || !url) {
        triggerToast?.(error?.message || (isKm ? "មិនអាចផ្ទុករូបភាពបានទេ" : "Upload failed"), "error");
        return;
      }
      const nextPhotos = [
        ...(meta.referencePhotos || []),
        { url, label: file.name || "បញ្ជីអតិថិជន", addedAt: todayKey },
      ];
      const { error: updErr } = await depotApi.updateBooking(
        booking,
        { reference_photos: nextPhotos },
        actorEmail,
      );
      if (updErr) {
        triggerToast?.(updErr.message || "Failed to save photo", "error");
        return;
      }
      triggerToast?.(isKm ? "បានភ្ជាប់រូបបញ្ជីលើការកក់រួចរាល់!" : "Attached list photo!", "success");
      onReload?.(true);
    } finally {
      setUploadingCardPhotoId(null);
    }
  };

  const bookingBuilderFooter = (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
      <div className="text-xs font-bold text-slate-700 dark:text-slate-200 flex flex-wrap items-center gap-x-3 gap-y-0.5 tabular-nums">
        <span>
          {isKm ? "សរុបប៉ាន់ស្មាន៖" : "Est. Total:"}{" "}
          <strong className="text-sm text-slate-900 dark:text-white">
            {fmt(builderTotals.totalUsd)}
          </strong>{" "}
          <span className="text-slate-400 font-semibold">
            ({fmtKHR(builderTotals.totalUsd)})
          </span>
        </span>
        {builderTotals.paidUsd > 0 && (
          <span className="text-emerald-600 dark:text-emerald-400">
            {isKm ? "កក់មុន៖" : "Deposit:"} {fmt(builderTotals.paidUsd)}
          </span>
        )}
      </div>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="secondary"
          small
          onClick={() => setBuilderOpen(false)}
          disabled={savingBooking}
        >
          {isKm ? "បោះបង់" : "Cancel"}
        </Button>
        <Button
          type="submit"
          form="depot-booking-builder-form"
          small
          loading={savingBooking}
          loadingText={isKm ? "កំពុងរក្សាទុក..." : "Saving..."}
          className="flex-1 sm:flex-initial !bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
        >
          <FiCheckCircle size={14} />{" "}
          {editingBooking
            ? isKm
              ? "រក្សាទុកការកែប្រែ"
              : "Save Changes"
            : isKm
              ? "រក្សាទុកការកក់ទំនិញ"
              : "Save Phone Booking"}
        </Button>
      </div>
    </div>
  );

  const convertFooter = convertTarget ? (
    <div className="flex items-center justify-end gap-2">
      <Button
        type="button"
        variant="secondary"
        small
        onClick={() => setConvertTarget(null)}
        disabled={converting}
      >
        {isKm ? "បិទ" : "Cancel"}
      </Button>
      <Button
        type="submit"
        form="depot-booking-convert-form"
        small
        loading={converting}
        loadingText={isKm ? "កំពុងបង្កើតវិក្កយបត្រ..." : "Creating Invoice..."}
        className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
      >
        <FiFileText size={14} />{" "}
        {isKm ? "បញ្ជាក់បង្កើតវិក្កយបត្រ & កាត់ស្តុក" : "Confirm Invoice & Deduct Stock"}
      </Button>
    </div>
  ) : null;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
            <FiPhoneCall className="text-amber-600 dark:text-amber-400" />
            {isKm ? "ការកក់ទំនិញតាមទូរស័ព្ទ" : "Phone Bookings & Pre-Orders"}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            {isKm
              ? "កត់ត្រាទំនិញដែលអតិថិជនខលកក់ទុក ធីកពិនិត្យពេលរៀបឥវ៉ាន់ និងបម្លែងជាវិក្កយបត្រលក់ដោយចុចតែម្តង"
              : "Log phone pre-orders instead of paper notebooks, check off packed items, and convert to Sales Invoices in 1 tap"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            small
            variant="secondary"
            onClick={() => {
              setDemandFilter(demandReport.totalShortfallCount > 0 ? "shortfall" : "all");
              setDemandModalOpen(true);
            }}
          >
            <FiBarChart2 size={14} />{" "}
            {isKm ? "តម្រូវការស្តុកកក់" : "Pre-Order Demand"}
            {demandReport.totalShortfallCount > 0 && (
              <span className="ml-1 px-1.5 py-0.2 rounded-md bg-rose-600 text-white text-[10px] font-extrabold">
                {demandReport.totalShortfallCount}
              </span>
            )}
          </Button>
          <Button
            small
            variant="secondary"
            loading={sendingDigest}
            loadingText={isKm ? "កំពុងផ្ញើ..." : "Sending..."}
            onClick={handleSendDailyDigest}
          >
            <FiSend size={14} /> {isKm ? "សង្ខេបថ្ងៃនេះ (TG)" : "Daily Digest"}
          </Button>
          <Button
            small
            onClick={openNewBookingModal}
            className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
          >
            <FiPlus size={15} /> {isKm ? "កត់ការកក់ថ្មី (ខលកក់)" : "New Phone Booking"}
          </Button>
        </div>
      </div>

      {/* Stale $0-Deposit Hold Warning Banner (Cambodia Stock-Protection Rule) */}
      {summary.staleNoDepositCount > 0 && (
        <div className="rounded-2xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 p-3.5 flex flex-wrap items-center justify-between gap-2.5 text-xs">
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <FiAlertTriangle size={16} className="text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <div className="text-rose-900 dark:text-rose-200 leading-relaxed">
              <strong>
                {isKm
                  ? `មានការកក់ ${summary.staleNoDepositCount} បញ្ជី ដែលគ្មានប្រាក់កក់ ($0) និងហួសថ្ងៃណាត់លើស ៣ ថ្ងៃ!`
                  : `${summary.staleNoDepositCount} unpaid ($0 deposit) booking(s) are 3+ days past scheduled pickup!`}
              </strong>{" "}
              <span className="text-rose-700 dark:text-rose-300">
                {isKm
                  ? "សូមខលសួរ ឬដោះលែងស្តុកវិញ ដើម្បីកុំឱ្យជាប់ស្តុកទំនិញលក់ជូនអតិថិជនផ្សេង។ (បញ្ជីដែលមានប្រាក់កក់ត្រូវបានការពារសុវត្ថិភាព)"
                  : "Call to confirm or release reserved stock so walk-in buyers aren't blocked. (Paid-deposit bookings are safely protected.)"}
              </span>
            </div>
          </div>
          <Button
            small
            variant="danger"
            onClick={() => setFilterTab("stale")}
          >
            {isKm ? "ពិនិត្យបញ្ជីហួសកំណត់" : "Review Stale Holds"} ({summary.staleNoDepositCount})
          </Button>
        </div>
      )}

      {/* Top 4 KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
        <button
          type="button"
          onClick={() => setFilterTab("active")}
          className={`text-left rounded-2xl p-3.5 bg-white dark:bg-slate-900 border transition cursor-pointer ${
            filterTab === "active"
              ? "border-slate-900 dark:border-white ring-1 ring-slate-900/15 dark:ring-white/20"
              : "border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400">
            <span>{isKm ? "កំពុងកក់សកម្ម" : "Active Bookings"}</span>
            <FiPhoneCall size={14} className="text-slate-400" />
          </div>
          <div className="text-2xl font-black text-slate-900 dark:text-white mt-1 tabular-nums">
            {summary.activeCount}
          </div>
          <div className="text-[11px] font-semibold text-slate-500 tabular-nums mt-0.5">
            {fmt(summary.activeValueUsd)} • {summary.pickupCount} {isKm ? "យក" : "pickup"} /{" "}
            {summary.deliveryCount} {isKm ? "ដឹក" : "deliv"}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setFilterTab("today_due")}
          className={`text-left rounded-2xl p-3.5 bg-white dark:bg-slate-900 border transition cursor-pointer ${
            filterTab === "today_due"
              ? "border-amber-500 ring-1 ring-amber-500/25"
              : "border-slate-200 dark:border-slate-800 hover:border-amber-300 dark:hover:border-amber-600"
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-bold text-amber-700 dark:text-amber-400">
            <span>{isKm ? "ណាត់ថ្ងៃនេះ / ហួសម៉ោង" : "Today / Overdue"}</span>
            <FiClock size={14} />
          </div>
          <div className="text-2xl font-black text-slate-900 dark:text-white mt-1 tabular-nums">
            {summary.todayCount + summary.overdueCount}
          </div>
          <div className="text-[11px] font-semibold mt-0.5 tabular-nums">
            {summary.overdueCount > 0 ? (
              <span className="text-rose-600 dark:text-rose-400 font-bold">
                {summary.overdueCount} {isKm ? "ហួសថ្ងៃណាត់" : "overdue"} • {summary.todayCount}{" "}
                {isKm ? "ថ្ងៃនេះ" : "today"}
              </span>
            ) : (
              <span className="text-slate-500">
                {summary.tomorrowCount} {isKm ? "ណាត់ថ្ងៃស្អែក" : "due tomorrow"}
              </span>
            )}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setFilterTab("ready")}
          className={`text-left rounded-2xl p-3.5 bg-white dark:bg-slate-900 border transition cursor-pointer ${
            filterTab === "ready"
              ? "border-emerald-600 ring-1 ring-emerald-500/25"
              : "border-slate-200 dark:border-slate-800 hover:border-emerald-300 dark:hover:border-emerald-600"
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
            <span>{isKm ? "រៀបឥវ៉ាន់រួចរាល់" : "Ready to Handover"}</span>
            <FiPackage size={14} />
          </div>
          <div className="text-2xl font-black text-slate-900 dark:text-white mt-1 tabular-nums">
            {summary.readyCount}
          </div>
          <div className="text-[11px] font-semibold text-slate-500 mt-0.5 tabular-nums">
            {summary.pendingCount + summary.packingCount}{" "}
            {isKm ? "កំពុងរង់ចាំ / កំពុងរៀប" : "pending / packing"}
          </div>
        </button>

        <div className="rounded-2xl p-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400">
            <span>{isKm ? "ប្រាក់កក់មុនសរុប" : "Deposits Held"}</span>
            <FiDollarSign size={14} className="text-amber-600 dark:text-amber-400" />
          </div>
          <div className="text-2xl font-black text-slate-900 dark:text-white mt-1 tabular-nums">
            {fmt(summary.depositsHeldUsd)}
          </div>
          <div className="text-[11px] font-semibold text-slate-500 mt-0.5 tabular-nums">
            {fmtKHR(summary.depositsHeldUsd)} • {summary.convertedCount}{" "}
            {isKm ? "ចេញវិក្កយបត្ររួច" : "converted"}
          </div>
        </div>
      </div>

      {/* Filter Bar & Search */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: "active", label: isKm ? "កំពុងកក់" : "Active", count: summary.activeCount },
              {
                id: "today_due",
                label: isKm ? "ថ្ងៃនេះ/ហួសម៉ោង" : "Today/Due",
                count: summary.todayCount + summary.overdueCount,
              },
              ...(summary.staleNoDepositCount > 0
                ? [
                    {
                      id: "stale",
                      label: isKm ? "ហួស ៣ថ្ងៃ+ ($0)" : "Stale 3d+ ($0)",
                      count: summary.staleNoDepositCount,
                    },
                  ]
                : []),
              { id: "tomorrow", label: isKm ? "ថ្ងៃស្អែក" : "Tomorrow", count: summary.tomorrowCount },
              { id: "ready", label: isKm ? "រៀបរួច" : "Ready", count: summary.readyCount },
              { id: "pickup", label: isKm ? "មកយកផ្ទាល់" : "Pick-Up", count: summary.pickupCount },
              { id: "delivery", label: isKm ? "ដឹកជញ្ជូន" : "Delivery", count: summary.deliveryCount },
              {
                id: "converted",
                label: isKm ? "ចេញវិក្កយបត្ររួច" : "Converted",
                count: summary.convertedCount,
              },
              {
                id: "cancelled",
                label: isKm ? "បានបោះបង់" : "Cancelled",
                count: summary.cancelledCount,
              },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterTab(tab.id)}
                className={`px-2.5 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer inline-flex items-center gap-1.5 ${
                  filterTab === tab.id
                    ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-sm"
                    : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                }`}
              >
                <span>{tab.label}</span>
                {tab.count > 0 && (
                  <span
                    className={`px-1.5 py-0.2 rounded-md text-[10px] font-extrabold ${
                      filterTab === tab.id
                        ? "bg-white/20 text-current"
                        : "bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200"
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <FiSearch
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                isKm ? "ស្វែងរកឈ្មោះ លេខទូរស័ព្ទ ឬទំនិញ..." : "Search customer, phone, item..."
              }
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-xs outline-none focus:border-slate-900 dark:focus:border-slate-400"
            />
          </div>
        </div>
      </div>

      {/* Bookings List */}
      {filteredBookings.length === 0 ? (
        <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-10 text-center space-y-3 shadow-sm">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
            <FiPhoneCall size={22} />
          </div>
          <div className="space-y-1">
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
              {isKm ? "មិនមានការកក់ទំនិញក្នុងបញ្ជីនេះទេ" : "No phone bookings in this view"}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              {isKm
                ? "ពេលអតិថិជនខលកក់ពូជស្រូវ ជី ថ្នាំស្មៅ ចំណីមាន់ ឬគ្រឿងសំណង់ សូមចុច «កត់ការកក់ថ្មី» ដើម្បីរៀបឥវ៉ាន់ទុកជូនពួកគាត់យ៉ាងរហ័ស!"
                : "When customers call to reserve rice seeds, fertilizer, chicken feed, or construction materials, tap New Phone Booking to log and prepare their items cleanly."}
            </p>
          </div>
          <Button
            small
            onClick={openNewBookingModal}
            className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
          >
            <FiPlus size={14} /> {isKm ? "កត់ការកក់ថ្មី" : "New Phone Booking"}
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredBookings.map((booking) => {
            const meta = extractDepotBookingMeta(booking);
            const urgency = getDepotBookingUrgency(booking, todayKey);
            const expiryInfo = getDepotBookingExpiryInfo(booking, todayKey);
            const userNoteText = stripDepotBookingMeta(booking.notes || "");
            const refPhotos = meta.referencePhotos || [];
            const items = Array.isArray(booking.items) ? booking.items : [];
            const packedSet = new Set(meta.packedIndexes || []);
            const packedCount = items.reduce((c, _, idx) => c + (packedSet.has(idx) ? 1 : 0), 0);
            const isActive = booking.doc_type === "quotation" && booking.status !== "voided";
            const isConverted = booking.doc_type === "invoice";
            const isCancelled = booking.status === "voided";
            const isDelivery = meta.fulfillment === "delivery";
            const totalUsd = round2(Number(booking.total_usd || 0));
            const depositUsd = round2(Number(meta.depositUsd || 0));
            const balanceDueUsd = round2(Math.max(0, totalUsd - depositUsd));
            const slotObj = DEPOT_BOOKING_TIME_SLOTS.find((s) => s.id === meta.timeSlot);
            const isBusy = busyBookingId === booking.id;

            return (
              <div
                key={booking.id}
                className={`rounded-2xl bg-white dark:bg-slate-900 border shadow-sm overflow-hidden transition ${
                  isCancelled
                    ? "border-slate-200 dark:border-slate-800 opacity-65"
                    : urgency === "overdue"
                      ? "border-rose-300 dark:border-rose-500/40"
                      : meta.stage === "ready" && isActive
                        ? "border-emerald-300 dark:border-emerald-500/40"
                        : "border-slate-200 dark:border-slate-800"
                }`}
              >
                {/* Card Header */}
                <div className="p-3.5 sm:p-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-xs font-extrabold text-slate-900 dark:text-white">
                        {booking.id}
                      </span>

                      {/* Urgency Badge */}
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold ${
                          urgency === "overdue"
                            ? "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
                            : urgency === "today"
                              ? "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                              : urgency === "converted"
                                ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                                : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                        }`}
                      >
                        {urgency === "overdue"
                          ? isKm
                            ? "ហួសថ្ងៃណាត់!"
                            : "Overdue"
                          : urgency === "today"
                            ? isKm
                              ? "ណាត់ថ្ងៃនេះ"
                              : "Today"
                            : urgency === "tomorrow"
                              ? isKm
                                ? "ណាត់ថ្ងៃស្អែក"
                                : "Tomorrow"
                              : urgency === "converted"
                                ? isKm
                                  ? "ចេញវិក្កយបត្ររួច"
                                  : "Converted to Invoice"
                                : urgency === "cancelled"
                                  ? isKm
                                    ? "បានបោះបង់"
                                    : "Cancelled"
                                  : meta.scheduledDate || (isKm ? "ថ្ងៃក្រោយ" : "Upcoming")}
                      </span>

                      {/* Fulfillment Pill */}
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                        {isDelivery ? <FiTruck size={10} /> : <FiPackage size={10} />}
                        {isDelivery
                          ? isKm
                            ? "ដេប៉ូដឹកជញ្ជូន"
                            : "Depot Delivery"
                          : isKm
                            ? "អតិថិជនមកយកផ្ទាល់"
                            : "Customer Pick-Up"}
                      </span>

                      {/* Active Prep Stage Badge */}
                      {isActive && (
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold ${
                            meta.stage === "ready"
                              ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                              : meta.stage === "packing"
                                ? "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
                                : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                          }`}
                        >
                          {meta.stage === "ready"
                            ? isKm
                              ? "រៀបរួចរាល់"
                              : "Ready"
                            : meta.stage === "packing"
                              ? isKm
                                ? `កំពុងរៀប (${packedCount}/${items.length})`
                                : `Packing (${packedCount}/${items.length})`
                              : isKm
                                ? "រង់ចាំរៀប"
                                : "Pending"}
                        </span>
                      )}

                      {/* Stale No-Deposit Hold Indicator */}
                      {expiryInfo.isStaleNoDeposit && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300">
                          <FiAlertTriangle size={10} />
                          {isKm
                            ? `គ្មានកក់ • ហួស ${expiryInfo.daysOverdue} ថ្ងៃ`
                            : `No Deposit • ${expiryInfo.daysOverdue}d Late`}
                        </span>
                      )}
                    </div>

                    {/* Customer Name & Direct Call Link */}
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                        {booking.customer_name}
                      </span>
                      {booking.customer_phone && (
                        <a
                          href={`tel:${booking.customer_phone.replace(/\s+/g, "")}`}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 transition"
                        >
                          <FiPhone size={11} className="text-amber-600 dark:text-amber-400" />
                          {booking.customer_phone}
                        </a>
                      )}
                    </div>

                    {/* Schedule & Location Row */}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-300">
                        <FiCalendar size={12} className="text-amber-600 dark:text-amber-400" />
                        {meta.scheduledDate || todayKey} •{" "}
                        {meta.scheduledTime
                          ? `${isKm ? "ម៉ោង" : "at"} ${meta.scheduledTime}`
                          : isKm
                            ? slotObj?.km || "ពេលណាក៏បាន"
                            : slotObj?.en || "Anytime"}
                      </span>
                      {isDelivery && booking.site_location && (
                        <span className="inline-flex items-center gap-1">
                          <FiMapPin size={12} className="shrink-0" />
                          {booking.site_location}
                        </span>
                      )}
                      {meta.driverName && (
                        <span className="inline-flex items-center gap-1">
                          <FiTruck size={12} className="shrink-0" />
                          {meta.driverName}
                        </span>
                      )}
                      <span className="text-[10.5px] text-slate-400">
                        ({isKm ? "កត់នៅ" : "Booked"}:{" "}
                        {formatCambodiaDateTime(booking.created_at, i18n.language)})
                      </span>
                    </div>
                  </div>

                  {/* Financial Summary */}
                  <div className="text-right shrink-0 tabular-nums">
                    <div className="text-base sm:text-lg font-black text-slate-900 dark:text-white">
                      {fmt(totalUsd)}
                    </div>
                    <div className="text-[11px] font-semibold text-slate-400">
                      {fmtKHR(totalUsd)}
                    </div>
                    {depositUsd > 0.009 && (
                      <div className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                        {isKm ? "កក់មុន៖" : "Deposit:"} {fmt(depositUsd)} •{" "}
                        <span className="text-amber-700 dark:text-amber-400">
                          {isKm ? "នៅសល់" : "Bal"}: {fmt(balanceDueUsd)}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Live Interactive Packing Checklist */}
                <div className="p-3.5 sm:p-4 space-y-2">
                  {isActive && items.length > 0 && (
                    <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                      <span>
                        {isKm
                          ? `បញ្ជីទំនិញត្រូវរៀប (ចុចធីកពេលរៀបបាន)៖ ${packedCount} / ${items.length} មុខ`
                          : `Packing Checklist (tap to check off): ${packedCount} / ${items.length} items`}
                      </span>
                      <span className="tabular-nums">
                        {Math.round((packedCount / items.length) * 100)}%
                      </span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {items.map((it, idx) => {
                      const packed = packedSet.has(idx);
                      const liveMat = it.material_id ? materialById.get(Number(it.material_id)) : null;
                      const neededBase = round2(
                        Number(it.base_qty_ordered ?? Number(it.qty_ordered || 0)),
                      );
                      const isShortStock =
                        isActive && liveMat && Number(liveMat.stock_qty || 0) < neededBase;

                      return (
                        <button
                          key={`${booking.id}-it-${idx}`}
                          type="button"
                          disabled={!isActive || isBusy}
                          onClick={() => isActive && handleToggleItemPacked(booking, idx)}
                          className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left transition ${
                            isActive ? "cursor-pointer" : "cursor-default"
                          } ${
                            packed
                              ? "bg-emerald-50/70 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30"
                              : "bg-slate-50 dark:bg-slate-950 border-slate-200/80 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
                          }`}
                        >
                          <div className="flex items-start gap-2 min-w-0">
                            {isActive && (
                              <span
                                className={`mt-0.5 shrink-0 ${
                                  packed
                                    ? "text-emerald-600 dark:text-emerald-400"
                                    : "text-slate-400"
                                }`}
                              >
                                {packed ? <FiCheckSquare size={15} /> : <FiSquare size={15} />}
                              </span>
                            )}
                            <div className="min-w-0">
                              <div
                                className={`text-xs font-bold leading-snug truncate ${
                                  packed
                                    ? "line-through text-slate-500 dark:text-slate-400"
                                    : "text-slate-900 dark:text-white"
                                }`}
                              >
                                {formatDepotDisplayName(it.name, isKm)}
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] text-slate-500">
                                {it.spec && <span>{it.spec}</span>}
                                {isShortStock && (
                                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300 font-bold">
                                    <FiAlertTriangle size={10} />
                                    {isKm
                                      ? `ស្តុកមានតែ ${liveMat.stock_qty}`
                                      : `Only ${liveMat.stock_qty} in stock`}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="text-right shrink-0 tabular-nums">
                            <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                              {formatDepotQtyWithUnit(
                                it.qty_ordered,
                                formatDepotUnitLabel(it.sale_unit || it.base_unit || "", isKm),
                              )}
                            </div>
                            <div className="text-[10.5px] font-semibold text-slate-400">
                              {fmt(it.line_total_usd)}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {userNoteText && (
                    <div className="px-3 py-2 rounded-xl bg-amber-50/70 dark:bg-amber-500/10 border border-amber-200/80 dark:border-amber-500/25 text-xs text-amber-900 dark:text-amber-200">
                      <strong>{isKm ? "កំណត់ចំណាំ៖" : "Note:"}</strong> {userNoteText}
                    </div>
                  )}

                  {/* Customer Handwritten List / Messenger Screenshot Thumbnails */}
                  {(refPhotos.length > 0 || isActive) && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {refPhotos.map((ph, pIdx) => (
                        <button
                          key={`${booking.id}-ph-${pIdx}`}
                          type="button"
                          onClick={() => setPreviewPhoto({ ...ph, bookingId: booking.id, customerName: booking.customer_name })}
                          className="group relative w-14 h-14 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 cursor-pointer shrink-0"
                          title={isKm ? "ចុចមើលរូបបញ្ជីធំ" : "Tap to view full list photo"}
                        >
                          <img
                            src={ph.url}
                            alt={ph.label || "Customer list"}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                          />
                        </button>
                      ))}
                      {isActive && refPhotos.length < 3 && (
                        <label
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-[11px] font-bold text-slate-500 hover:text-slate-900 dark:hover:text-white hover:border-slate-500 transition cursor-pointer ${
                            uploadingCardPhotoId === booking.id ? "opacity-60 pointer-events-none" : ""
                          }`}
                        >
                          {uploadingCardPhotoId === booking.id ? (
                            <FiLoader size={12} className="animate-spin" />
                          ) : (
                            <FiCamera size={12} />
                          )}
                          <span>
                            {refPhotos.length > 0
                              ? isKm
                                ? "+ រូបបន្ថែម"
                                : "+ Photo"
                              : isKm
                                ? "ភ្ជាប់រូបបញ្ជីកត់ដៃ"
                                : "Attach List Photo"}
                          </span>
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(ev) => {
                              const f = ev.target.files?.[0];
                              ev.target.value = "";
                              if (f) handleQuickAttachCardPhoto(booking, f);
                            }}
                          />
                        </label>
                      )}
                    </div>
                  )}
                </div>

                {/* Actions Footer */}
                <div className="px-3.5 sm:px-4 py-2.5 bg-slate-50/80 dark:bg-slate-950/60 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {isActive && (
                      <>
                        <Button
                          small
                          onClick={() => openConvertModal(booking)}
                          className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
                        >
                          <FiCheckCircle size={13} />{" "}
                          {isKm ? "បង្កើតវិក្កយបត្រលក់" : "Create Invoice"}
                        </Button>
                        {meta.stage === "ready" && (
                          <Button
                            small
                            variant="success"
                            onClick={() => handleNotifyCustomerReady(booking)}
                          >
                            {notifiedId === booking.id ? <FiCheck size={13} /> : <FiBell size={13} />}{" "}
                            {notifiedId === booking.id
                              ? isKm
                                ? "បានចម្លងសារ!"
                                : "Notified!"
                              : isKm
                                ? "ប្រាប់អតិថិជន (រៀបរួច)"
                                : "Notify Ready"}
                          </Button>
                        )}
                        <Button
                          small
                          variant="secondary"
                          loading={isBusy}
                          onClick={() => handleToggleReadyStage(booking)}
                        >
                          <FiPackage size={13} />{" "}
                          {meta.stage === "ready"
                            ? isKm
                              ? "រៀបឡើងវិញ"
                              : "Unmark Ready"
                            : isKm
                              ? "រៀបរួចរាល់"
                              : "Mark Ready"}
                        </Button>
                        <Button
                          small
                          variant="secondary"
                          onClick={() => openEditBookingModal(booking)}
                        >
                          <FiEdit2 size={13} /> {isKm ? "កែប្រែ" : "Edit"}
                        </Button>
                        {depositUsd > 0.009 && (
                          <Button
                            small
                            variant="secondary"
                            onClick={() => {
                              setCopiedDepositText(false);
                              setDepositReceiptBooking(booking);
                            }}
                            className="!border-emerald-300 dark:!border-emerald-500/40 !text-emerald-700 dark:!text-emerald-300 hover:!bg-emerald-50 dark:hover:!bg-emerald-500/15"
                          >
                            <FiDollarSign size={13} /> {isKm ? "បង្កាន់ដៃកក់" : "Deposit Receipt"}
                          </Button>
                        )}
                        {expiryInfo.isStaleNoDeposit && (
                          <Button
                            small
                            variant="danger"
                            onClick={() => setCancelTarget(booking)}
                          >
                            <FiXCircle size={13} /> {isKm ? "ដោះលែងស្តុក" : "Release Hold"}
                          </Button>
                        )}
                      </>
                    )}
                    {isConverted && (
                      <Button
                        small
                        variant="secondary"
                        onClick={() => setDriverSlipOrder(booking)}
                      >
                        <FiTruck size={13} /> {isKm ? "ប័ណ្ណអ្នកដឹក" : "Driver Slip"}
                      </Button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      small
                      variant="secondary"
                      loading={sendingTgId === booking.id}
                      onClick={() => handleSendTelegram(booking)}
                    >
                      <FiSend size={13} /> Telegram
                    </Button>
                    <Button
                      small
                      variant="secondary"
                      loading={sharingPngId === booking.id}
                      onClick={() => handleSharePng(booking)}
                    >
                      <FiImage size={13} /> PNG
                    </Button>
                    <Button
                      small
                      variant="secondary"
                      onClick={() =>
                        isConverted
                          ? printDepotOrderDocument(booking, { paper: "A5", depotSettings })
                          : printDepotBookingSlip(booking, { depotSettings })
                      }
                    >
                      <FiPrinter size={13} /> A5
                    </Button>
                    {isActive && (
                      <Button
                        small
                        variant="secondary"
                        onClick={() => handleCopyText(booking)}
                      >
                        {copiedId === booking.id ? <FiCheck size={13} /> : <FiCopy size={13} />}{" "}
                        {isKm ? "ចម្លងសារ" : "Copy"}
                      </Button>
                    )}
                    {isActive && (
                      <button
                        type="button"
                        onClick={() => setCancelTarget(booking)}
                        title={isKm ? "បោះបង់ការកក់" : "Cancel booking"}
                        className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600 hover:border-rose-300 dark:hover:text-rose-400 transition cursor-pointer"
                      >
                        <FiXCircle size={14} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* FAST PHONE BOOKING BUILDER MODAL (CREATE OR EDIT) */}
      <Modal
        open={builderOpen}
        onClose={() => !savingBooking && setBuilderOpen(false)}
        size="xl"
        title={
          editingBooking
            ? isKm
              ? `កែប្រែការកក់ទំនិញ #${editingBooking.id}`
              : `Edit Phone Booking #${editingBooking.id}`
            : isKm
              ? "កត់ត្រាការកក់ទំនិញតាមទូរស័ព្ទ"
              : "New Phone Call Booking"
        }
        subtitle={
          isKm
            ? "ជ្រើសទំនិញ ថ្ងៃម៉ោងណាត់ និងប្រាក់កក់ (មិនទាន់កាត់ស្តុកទេ រហូតដល់ពេលចុចបង្កើតវិក្កយបត្រលក់)"
            : "Pick items, pickup/delivery time & optional deposit (stock is deducted only when converted to Invoice)"
        }
        footer={bookingBuilderFooter}
      >
        <form
          id="depot-booking-builder-form"
          onSubmit={handleSaveBooking}
          className="space-y-4 text-xs sm:text-sm"
        >
          {/* Section 1: Customer Who Called */}
          <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-extrabold text-slate-700 dark:text-slate-200 uppercase tracking-wide">
                  1. {isKm ? "ព័ត៌មានអតិថិជនខលកក់" : "Caller / Customer Info"}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200/80 dark:border-emerald-500/30 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                  {isKm ? "រក្សាទុកអតិថិជនស្វ័យប្រវត្តិ" : "Auto-Save Customer"}
                </span>
              </div>
              <div className="inline-flex rounded-xl bg-slate-200/80 dark:bg-slate-800 p-0.5 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => handleTierChange("retail")}
                  className={`px-2.5 py-1 rounded-lg cursor-pointer transition ${
                    priceTier === "retail"
                      ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                      : "text-slate-600 dark:text-slate-300"
                  }`}
                >
                  {isKm ? "តម្លៃលក់រាយ" : "Retail"}
                </button>
                <button
                  type="button"
                  onClick={() => handleTierChange("contractor")}
                  className={`px-2.5 py-1 rounded-lg cursor-pointer transition ${
                    priceTier === "contractor"
                      ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                      : "text-slate-600 dark:text-slate-300"
                  }`}
                >
                  {isKm ? "តម្លៃមេជាង" : "Contractor"}
                </button>
              </div>
            </div>

            <DepotCustomerPicker
              customers={customers}
              orders={orders}
              selectedCustomerId={selectedCustomerId}
              customerName={customerName}
              customerPhone={customerPhone}
              siteLocation={siteLocation}
              priceTier={priceTier}
              label={
                isKm
                  ? "ជ្រើសពីប្រវត្តិអតិថិជន (បំពេញឈ្មោះ ទូរស័ព្ទ និងទីតាំងស្វ័យប្រវត្តិ)"
                  : "Pick from Saved / History Customers (Auto-fills Name, Phone & Location)"
              }
              onSelectCustomer={(entry) => handleSelectCustomer(entry)}
              onClearCustomer={() => handleSelectCustomer(null)}
              onCustomerSaved={() => onReload?.(true)}
              triggerToast={triggerToast}
            />

            {lastCustomerOrder && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-50/90 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30">
                <div className="text-[11px] text-amber-900 dark:text-amber-200 font-semibold truncate">
                  {isKm ? "ការទិញចុងក្រោយ៖" : "Last order:"}{" "}
                  <strong className="font-mono">#{lastCustomerOrder.id}</strong> •{" "}
                  {lastCustomerOrder.items.length} {isKm ? "មុខ" : "items"} (
                  {fmt(lastCustomerOrder.total_usd)})
                </div>
                <button
                  type="button"
                  onClick={handleReorderLastBookingItems}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 text-white dark:bg-white dark:text-slate-900 text-[11px] font-extrabold cursor-pointer shrink-0"
                >
                  <FiRotateCcw size={11} />{" "}
                  {isKm ? "កក់ដូចលើកមុន" : "Reorder Last"}
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">
                  {isKm ? "ឈ្មោះអតិថិជន *" : "Customer Name *"}
                </label>
                <input
                  type="text"
                  required
                  value={customerName}
                  onChange={(e) => {
                    setCustomerName(e.target.value);
                    if (selectedCustomerId) setSelectedCustomerId("");
                  }}
                  placeholder={isKm ? "ឧ. ពូ សុខ, បង ដារ៉ា..." : "e.g. Mr. Sok, Dara..."}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs font-bold outline-none focus:border-slate-900 dark:focus:border-slate-400"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">
                  {isKm ? "លេខទូរស័ព្ទ" : "Phone Number"}
                </label>
                <input
                  type="tel"
                  inputMode="tel"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="012 345 678"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs font-semibold outline-none focus:border-slate-900 dark:focus:border-slate-400"
                />
              </div>
            </div>
          </div>

          {/* Section 2: Pickup vs Delivery & Scheduled Date/Time */}
          <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
            <span className="block text-xs font-extrabold text-slate-700 dark:text-slate-200 uppercase tracking-wide">
              2. {isKm ? "វិធីទទួលទំនិញ និងថ្ងៃម៉ោងណាត់" : "Fulfillment & Pickup/Delivery Schedule"}
            </span>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setFulfillment("pickup");
                  setDeliveryFeeUsd("0");
                  setMatchedZoneBadge(null);
                }}
                className={`p-2.5 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-2 transition cursor-pointer ${
                  fulfillment === "pickup"
                    ? "bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white"
                    : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                }`}
              >
                <FiPackage size={15} />
                {isKm ? "អតិថិជនមកយកផ្ទាល់" : "Customer Pick-Up"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setFulfillment("delivery");
                  const matchedCust = customers.find((c) => String(c.id) === String(selectedCustomerId));
                  const personalFee = resolveCustomerPersonalDeliveryFee({
                    customer: matchedCust,
                    orders,
                    customerId: selectedCustomerId || null,
                    name: customerName,
                    phone: customerPhone,
                  });
                  if (personalFee) {
                    setDeliveryFeeUsd(String(personalFee.feeUsd));
                    setMatchedZoneBadge({
                      zoneLabel: isKm ? "ថ្លៃដឹកផ្ទាល់ខ្លួនរបស់អតិថិជន" : "Customer Personal Fee",
                      feeUsd: personalFee.feeUsd,
                    });
                  } else if (siteLocation) {
                    applyAutoZoneFee({ addressText: siteLocation });
                  }
                }}
                className={`p-2.5 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-2 transition cursor-pointer ${
                  fulfillment === "delivery"
                    ? "bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white"
                    : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                }`}
              >
                <FiTruck size={15} />
                {isKm ? "ដេប៉ូដឹកជញ្ជូន" : "Depot Delivery"}
              </button>
            </div>

            {/* Quick Date Chips + Date Input + Time Slot */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
              <div className="sm:col-span-5 space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-1">
                  {[
                    { key: todayKey, label: isKm ? "ថ្ងៃនេះ" : "Today" },
                    { key: tomorrowKey, label: isKm ? "ថ្ងៃស្អែក" : "Tomorrow" },
                    { key: dayAfterKey, label: isKm ? "ខានស្អែក" : "+2 Days" },
                  ].map((d) => (
                    <button
                      key={d.key}
                      type="button"
                      onClick={() => setScheduledDate(d.key)}
                      className={`px-2 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition ${
                        scheduledDate === d.key
                          ? "bg-amber-600 text-white"
                          : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                      }`}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
                <input
                  type="date"
                  value={scheduledDate}
                  onChange={(e) => setScheduledDate(e.target.value)}
                  className="w-full min-w-0 max-w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs font-bold outline-none"
                />
              </div>

              <div className="sm:col-span-4 min-w-0">
                <label className="block text-[11px] font-bold text-slate-500 mb-1">
                  {isKm ? "ពេលវេលាណាត់" : "Time Slot"}
                </label>
                <select
                  value={timeSlot}
                  onChange={(e) => setTimeSlot(e.target.value)}
                  className="w-full min-w-0 max-w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs font-bold outline-none"
                >
                  {DEPOT_BOOKING_TIME_SLOTS.map((s) => (
                    <option key={s.id} value={s.id}>
                      {isKm ? s.km : s.en}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-3 min-w-0">
                <label className="block text-[11px] font-bold text-slate-500 mb-1">
                  {isKm ? "ម៉ោងជាក់លាក់ (ស្រេចចិត្ត)" : "Exact Time (Opt)"}
                </label>
                <input
                  type="time"
                  value={scheduledTime}
                  onChange={(e) => setScheduledTime(e.target.value)}
                  className="w-full min-w-0 max-w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs font-bold outline-none"
                />
              </div>
            </div>

            {/* Prey Veng Delivery Address Picker + Saved Locations + Driver Selector (only when Delivery) */}
            {fulfillment === "delivery" && (
              <div className="space-y-2.5 pt-2 border-t border-slate-200/80 dark:border-slate-800">
                {savedLocations.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1">
                      <FiMapPin size={11} className="text-amber-600 dark:text-amber-400" />
                      {isKm
                        ? "ជ្រើសទីតាំងអតិថិជនដែលធ្លាប់រក្សាទុក (១ ចុច)៖"
                        : "Quick Select Saved Customer Locations (1-Tap):"}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {savedLocations.map((loc, idx) => {
                        const isActiveLoc = siteLocation.trim() === loc.address;
                        return (
                          <button
                            key={`${loc.address}-${idx}`}
                            type="button"
                            onClick={() => {
                              setSiteLocation(loc.address);
                              applyAutoZoneFee({ addressText: loc.address });
                              if (!customerName.trim() && loc.customerName) {
                                setCustomerName(loc.customerName);
                              }
                              if (!customerPhone.trim() && loc.customerPhone) {
                                setCustomerPhone(loc.customerPhone);
                              }
                              if (!selectedCustomerId && loc.customerId) {
                                setSelectedCustomerId(String(loc.customerId));
                              }
                            }}
                            className={`px-2.5 py-1 rounded-xl text-[11px] font-bold border transition cursor-pointer max-w-full truncate ${
                              isActiveLoc
                                ? "bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white"
                                : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-amber-500"
                            }`}
                            title={loc.address}
                          >
                            {loc.customerName ? `${loc.customerName}: ` : ""}
                            {loc.address.length > 44 ? `${loc.address.slice(0, 44)}…` : loc.address}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <CambodiaLocationPicker
                  defaultProvinceId="prey_veng"
                  value={siteLocation}
                  onChange={(val) => setSiteLocation(val)}
                  onSelectMeta={({ province, district, formatted }) => {
                    if (!formatted) {
                      setMatchedZoneBadge(null);
                      return;
                    }
                    if (district?.c) {
                      applyAutoZoneFee({
                        districtCode: district.c,
                        addressText: formatted,
                        forceOther: province?.id && province.id !== "prey_veng",
                      });
                    } else if (province?.id && province.id !== "prey_veng") {
                      applyAutoZoneFee({
                        districtCode: "other",
                        addressText: formatted,
                        forceOther: true,
                      });
                    } else {
                      applyAutoZoneFee({ addressText: formatted });
                    }
                  }}
                  label={isKm ? "ជ្រើសទីតាំងដឹកជញ្ជូន (ខេត្ត / ស្រុក / ឃុំ / ភូមិ)" : "Select Delivery Location (Province / District / Commune / Village)"}
                />
                {matchedZoneBadge && (
                  <div className="text-[11px] font-bold text-amber-700 dark:text-amber-400">
                    {isKm ? "ថ្លៃដឹកស្វ័យប្រវត្តិ៖" : "Auto zone fee:"}{" "}
                    {matchedZoneBadge.zoneLabel} ({fmt(matchedZoneBadge.feeUsd)})
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 mb-1">
                      {isKm ? "អ្នកដឹកជញ្ជូន (ស្រេចចិត្ត)" : "Assigned Driver (Opt)"}
                    </label>
                    <input
                      type="text"
                      list="depot-booking-drivers-list"
                      value={driverName}
                      onChange={(e) => setDriverName(e.target.value)}
                      placeholder={isKm ? "ជ្រើស ឬវាយឈ្មោះអ្នកដឹក..." : "Select or type driver..."}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs font-semibold outline-none"
                    />
                    <datalist id="depot-booking-drivers-list">
                      {savedDrivers.map((d) => (
                        <option key={d.id || d.name} value={d.name} />
                      ))}
                    </datalist>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 mb-1">
                      {isKm ? "ថ្លៃដឹកជញ្ជូន ($ USD)" : "Delivery Fee ($ USD)"}
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={deliveryFeeUsd}
                      onChange={(e) => setDeliveryFeeUsd(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs font-bold outline-none"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Section 3: Fast Item Picker (Construction + Agriculture & Feed Categories) */}
          <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-slate-700 dark:text-slate-200 uppercase tracking-wide">
                3. {isKm ? "ជ្រើសទំនិញដែលអតិថិជនកក់" : "Select Booked Items"}
              </span>
              <button
                type="button"
                onClick={() => setShowCustomItem((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:border-slate-400 cursor-pointer"
              >
                <FiPlus size={12} /> {isKm ? "បន្ថែមទំនិញក្រៅបញ្ជី" : "Add Custom Item"}
              </button>
            </div>

            {showCustomItem && (
              <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-500/40 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="text-[11px] font-extrabold text-amber-700 dark:text-amber-400">
                    {isKm
                      ? "បញ្ចូលទំនិញក្រៅបញ្ជី (ចុច «+ បន្ថែម» ឬ Enter)"
                      : "Custom Item (click + Add or press Enter)"}
                  </span>
                  <div className="flex flex-wrap items-center gap-1">
                    {["បាវ", "គីឡូ", "ដុំ", "ម៉ែត្រ", "កេស", "ដប"].map((u) => (
                      <button
                        key={u}
                        type="button"
                        onClick={() => setCustomUnit(u)}
                        className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold border cursor-pointer transition ${
                          customUnit === u
                            ? "bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white"
                            : "bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                        }`}
                      >
                        {u}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-12 gap-2 items-end">
                  <div className="col-span-2 sm:col-span-4">
                    <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                      {isKm ? "ឈ្មោះទំនិញ *" : "Item Name *"}
                    </label>
                    <input
                      type="text"
                      value={customName}
                      onChange={(e) => setCustomName(e.target.value)}
                      onKeyDown={handleCustomInputKeyDown}
                      placeholder={isKm ? "ឧ. ពូជស្រូវពិសេស / ថ្នាំស្មៅ..." : "e.g. Custom rice seed..."}
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-xs font-bold outline-none focus:border-slate-900 dark:focus:border-slate-400"
                    />
                  </div>
                  <div className="col-span-1 sm:col-span-2">
                    <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                      {isKm ? "ឯកតា" : "Unit"}
                    </label>
                    <input
                      type="text"
                      list="depot-booking-custom-units"
                      value={customUnit}
                      onChange={(e) => setCustomUnit(e.target.value)}
                      onKeyDown={handleCustomInputKeyDown}
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-xs font-bold outline-none focus:border-slate-900 dark:focus:border-slate-400"
                    />
                    <datalist id="depot-booking-custom-units">
                      {["បាវ", "គីឡូ", "ដុំ", "ប្រអប់", "ម៉ែត្រ", "ដើម", "កេស", "ដប", "កញ្ចប់", "ឡាន", "m³"].map(
                        (u) => (
                          <option key={u} value={u} />
                        ),
                      )}
                    </datalist>
                  </div>
                  <div className="col-span-1 sm:col-span-2">
                    <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                      {isKm ? "ចំនួន" : "Qty"}
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0.01"
                      value={customQty}
                      onChange={(e) => setCustomQty(e.target.value)}
                      onKeyDown={handleCustomInputKeyDown}
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-xs font-bold outline-none focus:border-slate-900 dark:focus:border-slate-400"
                    />
                  </div>
                  <div className="col-span-1 sm:col-span-2">
                    <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                      {isKm ? "តម្លៃ ($)" : "Price ($)"}
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={customPrice}
                      onChange={(e) => setCustomPrice(e.target.value)}
                      onKeyDown={handleCustomInputKeyDown}
                      placeholder="0.00"
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-xs font-bold outline-none focus:border-slate-900 dark:focus:border-slate-400"
                    />
                  </div>
                  <div className="col-span-1 sm:col-span-2">
                    <Button
                      type="button"
                      small
                      full
                      onClick={handleAddCustomLine}
                      className="!py-2 !bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
                    >
                      <FiPlus size={14} /> {isKm ? "បន្ថែម" : "Add"}
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {/* Search + Category Filter */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <div className="sm:col-span-7 relative">
                <FiSearch
                  size={14}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                />
                <input
                  type="text"
                  value={matSearch}
                  onChange={(e) => setMatSearch(e.target.value)}
                  placeholder={
                    isKm
                      ? "ស្វែងរក ពូជស្រូវ, ជី, ថ្នាំស្មៅ, ចំណីមាន់, ស៊ីម៉ង់ត៍..."
                      : "Search rice seeds, fertilizer, feed, cement..."
                  }
                  className="w-full pl-9 pr-8 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs outline-none focus:border-slate-900 dark:focus:border-slate-400"
                />
                {matSearch && (
                  <button
                    type="button"
                    onClick={() => setMatSearch("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <FiX size={13} />
                  </button>
                )}
              </div>
              <select
                value={builderCatFilter}
                onChange={(e) => setBuilderCatFilter(e.target.value)}
                className="sm:col-span-5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs font-bold outline-none"
              >
                <option value="all">{isKm ? "ប្រភេទទំនិញទាំងអស់" : "All Categories"}</option>
                {builderCategories.map((c) => (
                  <option key={c.dbValue} value={c.dbValue}>
                    {isKm ? c.km : c.en}
                  </option>
                ))}
              </select>
            </div>

            {/* Quick Tap Material Picker Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-48 overflow-y-auto custom-scroll pr-1">
              {matchingMaterials.map((mat) => {
                const reserved = reservedStockMap.get(Number(mat.id)) || 0;
                const avail = round2(Math.max(0, Number(mat.stock_qty || 0) - reserved));
                const price =
                  priceTier === "contractor"
                    ? Number(mat.contractor_price_usd || mat.retail_price_usd || 0)
                    : Number(mat.retail_price_usd || 0);
                return (
                  <button
                    key={mat.id}
                    type="button"
                    onClick={() => addMaterialLine(mat)}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-slate-900 dark:hover:border-slate-400 text-left transition cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {formatDepotDisplayName(mat.name, isKm)}
                      </div>
                      <div className="text-[10.5px] text-slate-500">
                        {isKm ? "ស្តុក" : "Stock"}: <strong>{mat.stock_qty}</strong>{" "}
                        {formatDepotUnitLabel(mat.base_unit, isKm)}
                        {reserved > 0 && (
                          <span className="text-amber-600 dark:text-amber-400 font-bold">
                            {" "}
                            • {isKm ? "កក់ទុក" : "Res"}: {reserved} ({isKm ? "សល់" : "Free"}:{" "}
                            {avail})
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="text-right shrink-0 tabular-nums">
                      <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                        {fmt(price)}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        /{formatDepotUnitLabel(mat.base_unit, isKm)}
                      </div>
                    </div>
                  </button>
                );
              })}
              {matchingMaterials.length === 0 && (
                <div className="sm:col-span-2 py-4 text-center text-xs text-slate-400">
                  {isKm ? "រកមិនឃើញទំនិញទេ — អាចប្រើ «បន្ថែមទំនិញក្រៅបញ្ជី» ខាងលើ" : "No matching materials — use Add Custom Item above"}
                </div>
              )}
            </div>

            {/* Selected Draft Lines */}
            {draftLines.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div className="text-[11px] font-extrabold text-slate-500 uppercase">
                  {isKm
                    ? `ទំនិញបានជ្រើស (${draftLines.length} មុខ)`
                    : `Selected Items (${draftLines.length})`}
                </div>
                {draftLines.map((line, idx) => {
                  const mat = line.material_id ? materialById.get(Number(line.material_id)) : null;
                  const saleOptions = mat ? getMaterialSaleOptions(mat) : [];
                  return (
                    <div
                      key={`${line.material_id || "c"}-${idx}`}
                      className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-xs font-extrabold text-slate-900 dark:text-white flex flex-wrap items-center gap-1.5">
                          <span>
                            {idx + 1}. {formatDepotDisplayName(line.name, isKm)}
                          </span>
                          {(!line.material_id || line.is_custom) && (
                            <>
                              <span className="px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300 text-[9.5px] font-extrabold">
                                {isKm ? "ក្រៅបញ្ជី" : "Custom"}
                              </span>
                              {isAdmin && (
                                <button
                                  type="button"
                                  onClick={() => setPromoteTarget({ idx, line })}
                                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-slate-900 hover:bg-slate-800 text-white dark:bg-white dark:hover:bg-slate-200 dark:text-slate-900 text-[9.5px] font-extrabold cursor-pointer transition"
                                  title={
                                    isKm
                                      ? "រក្សាទំនិញនេះចូលបញ្ជីស្តុកដេប៉ូអចិន្ត្រៃយ៍"
                                      : "Save this custom item permanently to Depot catalog"
                                  }
                                >
                                  <FiPlus size={10} />
                                  {isKm ? "ចូលស្តុកដេប៉ូ" : "Save to Catalog"}
                                </button>
                              )}
                            </>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setDraftLines((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="p-1 rounded-lg text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <FiTrash2 size={13} />
                        </button>
                      </div>

                      <div className="grid grid-cols-12 gap-2 items-center">
                        {saleOptions.length > 1 ? (
                          <select
                            value={line.section_id || line.unit_mode || "base"}
                            onChange={(e) =>
                              updateDraftLine(idx, { section_id: e.target.value })
                            }
                            className="col-span-5 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-xs font-bold outline-none"
                          >
                            {saleOptions.map((opt) => (
                              <option key={opt.id} value={opt.id}>
                                {formatDepotUnitLabel(opt.label, isKm)}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <div className="col-span-4 px-2 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 text-xs font-bold text-slate-600 dark:text-slate-300 truncate">
                            {formatDepotUnitLabel(line.sale_unit || line.base_unit, isKm)}
                          </div>
                        )}

                        <input
                          type="number"
                          step="any"
                          min="0.01"
                          value={line.qty_ordered}
                          onChange={(e) =>
                            updateDraftLine(idx, { qty_ordered: e.target.value })
                          }
                          aria-label="Quantity"
                          className="col-span-3 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-xs font-extrabold text-center outline-none"
                        />

                        <input
                          type="number"
                          step="any"
                          min="0"
                          value={line.unit_price_usd}
                          onChange={(e) =>
                            updateDraftLine(idx, { unit_price_usd: e.target.value })
                          }
                          aria-label="Unit price"
                          className={`${
                            saleOptions.length > 1 ? "col-span-2" : "col-span-3"
                          } px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-xs font-bold text-right outline-none`}
                        />

                        <div className="col-span-2 text-right text-xs font-black text-slate-900 dark:text-white tabular-nums">
                          {fmt(line.line_total_usd)}
                        </div>
                      </div>
                    </div>
                  );
                })}
                <div ref={draftLinesEndRef} />
              </div>
            )}
          </div>

          {/* Section 4: Discount, Optional Deposit & Notes */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {isKm ? "បញ្ចុះតម្លៃ ($ USD)" : "Discount ($ USD)"}
              </label>
              <input
                type="number"
                step="any"
                min="0"
                value={discountUsd}
                onChange={(e) => setDiscountUsd(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-xs font-bold outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {isKm ? "ប្រាក់កក់មុន ($ USD - ស្រេចចិត្ត)" : "Deposit Held ($ USD - Opt)"}
              </label>
              <input
                type="number"
                step="any"
                min="0"
                value={depositUsd}
                onChange={(e) => setDepositUsd(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-xs font-bold outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {isKm ? "វិធីកក់ប្រាក់" : "Deposit Method"}
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {[
                  { id: "cash", label: isKm ? "សាច់ប្រាក់" : "Cash" },
                  { id: "bank", label: "ABA/KHQR" },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setDepositMethod(m.id)}
                    className={`py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                      depositMethod === m.id
                        ? "bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white"
                        : "bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1">
              {isKm ? "កំណត់ចំណាំពិសេសពីអតិថិជន" : "Special Customer Instructions"}
            </label>
            <textarea
              rows={2}
              value={userNotes}
              onChange={(e) => setUserNotes(e.target.value)}
              placeholder={
                isKm
                  ? "ឧ. ដាក់បាវពូជស្រូវនៅកន្លែងស្ងួត • ដល់ក្លោងទ្វារវត្តខលប្រាប់..."
                  : "e.g. Keep rice seeds dry • Call upon arriving at pagoda gate..."
              }
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-xs outline-none focus:border-slate-900 dark:focus:border-slate-400"
            />
          </div>

          {/* Optional Reference Photos (Handwritten Paper List / Messenger Screenshot) */}
          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                {isKm
                  ? `រូបបញ្ជីកត់ដៃ / Messenger អតិថិជន (${referencePhotos.length}/3)`
                  : `Customer List Photos / Screenshots (${referencePhotos.length}/3)`}
              </span>
              {referencePhotos.length < 3 && (
                <label
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:border-slate-400 cursor-pointer ${
                    uploadingPhoto ? "opacity-60 pointer-events-none" : ""
                  }`}
                >
                  {uploadingPhoto ? (
                    <FiLoader size={12} className="animate-spin" />
                  ) : (
                    <FiCamera size={12} />
                  )}
                  <span>{isKm ? "ថត ឬជ្រើសរូបភាព" : "Upload / Snap Photo"}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handleUploadBuilderPhoto}
                  />
                </label>
              )}
            </div>
            {referencePhotos.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {referencePhotos.map((ph, idx) => (
                  <div
                    key={`${ph.url}-${idx}`}
                    className="relative w-16 h-16 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    <img
                      src={ph.url}
                      alt={ph.label || "List"}
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setReferencePhotos((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-slate-900/80 text-white flex items-center justify-center cursor-pointer"
                    >
                      <FiX size={11} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </form>
      </Modal>

      {/* 1-TAP CONVERT BOOKING -> OFFICIAL SALES INVOICE MODAL */}
      <Modal
        open={Boolean(convertTarget)}
        onClose={() => !converting && setConvertTarget(null)}
        size="md"
        title={
          isKm
            ? `បង្កើតវិក្កយបត្រលក់ពីការកក់ #${convertTarget?.id || ""}`
            : `Convert Booking #${convertTarget?.id || ""} to Sales Invoice`
        }
        subtitle={
          isKm
            ? "ប្រព័ន្ធនឹងកាត់ស្តុកទំនិញស្វ័យប្រវត្តិ និងកត់ត្រាការលក់ចូលរបាយការណ៍ដេប៉ូ"
            : "Stock will be deducted once and recorded into official Depot sales & credit reports"
        }
        footer={convertFooter}
      >
        {convertTarget && (
          <form
            id="depot-booking-convert-form"
            onSubmit={handleConfirmConvert}
            className="space-y-4 text-xs sm:text-sm"
          >
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-700 dark:text-slate-200">
                  {convertTarget.customer_name}
                </span>
                <span className="text-base font-black text-slate-900 dark:text-white tabular-nums">
                  {fmt(convertTarget.total_usd)}
                </span>
              </div>
              <div className="flex items-center justify-between text-[11px] text-slate-500">
                <span>
                  {(convertTarget.items || []).length} {isKm ? "មុខទំនិញ" : "item(s)"}
                </span>
                <span>{fmtKHR(convertTarget.total_usd)}</span>
              </div>
            </div>

            {/* Payment Received Amount + Quick Chips */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-slate-600 dark:text-slate-300">
                  {isKm ? "ប្រាក់បានទទួលសរុប ($ USD)" : "Total Payment Received ($ USD)"}
                </label>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      setConvertPaidUsd(String(round2(convertTarget.total_usd || 0)))
                    }
                    className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300 text-[10.5px] font-extrabold cursor-pointer"
                  >
                    {isKm ? "បង់ពេញ 100%" : "Full 100%"}
                  </button>
                  {extractDepotBookingMeta(convertTarget).depositUsd > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setConvertPaidUsd(
                          String(extractDepotBookingMeta(convertTarget).depositUsd),
                        )
                      }
                      className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300 text-[10.5px] font-extrabold cursor-pointer"
                    >
                      {isKm ? "ប្រាក់កក់" : "Deposit"}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setConvertPaidUsd("0")}
                    className="px-2 py-0.5 rounded-md bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300 text-[10.5px] font-extrabold cursor-pointer"
                  >
                    {isKm ? "ជំពាក់ $0" : "Credit $0"}
                  </button>
                </div>
              </div>
              <input
                type="number"
                step="any"
                min="0"
                max={Number(convertTarget.total_usd || 0)}
                value={convertPaidUsd}
                onChange={(e) => setConvertPaidUsd(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base font-black outline-none focus:border-slate-900 dark:focus:border-slate-400 tabular-nums"
              />
              {round2(Number(convertTarget.total_usd || 0) - Number(convertPaidUsd || 0)) >
                0.009 && (
                <div className="text-[11px] font-bold text-rose-600 dark:text-rose-400">
                  {isKm ? "នៅជំពាក់ (ចូលបញ្ជីជំពាក់)៖" : "Remaining Balance (Credit Book):"}{" "}
                  {fmt(
                    Math.max(
                      0,
                      round2(Number(convertTarget.total_usd || 0) - Number(convertPaidUsd || 0)),
                    ),
                  )}
                </div>
              )}
            </div>

            {/* Payment Method */}
            <div className="grid grid-cols-2 gap-2">
              {[
                { id: "cash", label: isKm ? "សាច់ប្រាក់ (Cash)" : "Cash" },
                { id: "bank", label: "ABA / KHQR" },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setConvertPayMethod(m.id)}
                  className={`py-2.5 rounded-xl text-xs font-extrabold border transition cursor-pointer ${
                    convertPayMethod === m.id
                      ? "bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white"
                      : "bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {/* Pickup Now vs Send to Driver */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setConvertDeliverNow(true)}
                className={`p-2.5 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                  convertDeliverNow
                    ? "bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white"
                    : "bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                }`}
              >
                <FiPackage size={14} /> {isKm ? "អតិថិជនមកយកផ្ទាល់" : "Self Pick-Up Now"}
              </button>
              <button
                type="button"
                onClick={() => setConvertDeliverNow(false)}
                className={`p-2.5 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                  !convertDeliverNow
                    ? "bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white"
                    : "bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                }`}
              >
                <FiTruck size={14} /> {isKm ? "ផ្ញើទៅអ្នកដឹក" : "Dispatch to Driver"}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Cancel Booking Confirm Modal */}
      <ConfirmModal
        open={Boolean(cancelTarget)}
        onClose={() => !cancelling && setCancelTarget(null)}
        title={isKm ? "បញ្ជាក់ការបោះបង់ការកក់?" : "Cancel Phone Booking?"}
        subtitle={cancelTarget ? `#${cancelTarget.id} • ${cancelTarget.customer_name}` : ""}
        message={
          isKm
            ? "ការកក់នេះនឹងត្រូវដកចេញពីបញ្ជីកំពុងរង់ចាំ ហើយស្តុកដែលកក់ទុកនឹងត្រូវដោះលែងវិញភ្លាម។"
            : "This booking will be marked cancelled and its reserved stock will be released immediately."
        }
        confirmLabel={isKm ? "បាទ/ចាស បោះបង់ការកក់" : "Yes, Cancel Booking"}
        cancelLabel={isKm ? "រក្សាទុកវិញ" : "Keep Booking"}
        variant="danger"
        loading={cancelling}
        onConfirm={handleConfirmCancel}
      />

      {/* Driver Pick-List Modal (opens automatically when converting a Delivery booking!) */}
      <DriverPickListModal
        open={Boolean(driverSlipOrder)}
        onClose={() => setDriverSlipOrder(null)}
        order={driverSlipOrder}
        depotSettings={depotSettings}
        onOrderUpdated={() => onReload?.(true)}
        triggerToast={triggerToast}
      />

      {/* SEASONAL PRE-ORDER DEMAND & WHOLESALE RESTOCK SHORTFALL MODAL */}
      <Modal
        open={demandModalOpen}
        onClose={() => setDemandModalOpen(false)}
        size="xl"
        title={
          isKm
            ? "តម្រូវការស្តុកតាមទំនិញអតិថិជនកក់ (Pre-Order Demand)"
            : "Aggregated Pre-Order Demand & Restock Check"
        }
        subtitle={
          isKm
            ? "បូកសរុបបរិមាណទំនិញដែលអតិថិជនទាំងអស់បានកក់ ធៀបនឹងស្តុកជាក់ស្តែងក្នុងដេប៉ូ ដើម្បីដឹងចំនួនត្រូវបញ្ជាទិញបន្ថែម"
            : "Sums every active phone booking by material against live yard stock so you know exact quantities to restock"
        }
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-500">
              {isKm
                ? `សរុប ${demandReport.items.length} មុខទំនិញ • តម្លៃប៉ាន់ស្មាន ${fmt(demandReport.totalEstimatedValueUsd)}`
                : `${demandReport.items.length} item(s) • Est. value ${fmt(demandReport.totalEstimatedValueUsd)}`}
            </span>
            <div className="flex items-center gap-2">
              <Button small variant="secondary" onClick={handleCopyDemandText}>
                <FiCopy size={13} /> {isKm ? "ចម្លងបញ្ជីទិញ" : "Copy List"}
              </Button>
              <Button
                small
                loading={sendingDemandTg}
                onClick={handleSendDemandTelegram}
                className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
              >
                <FiSend size={13} /> {isKm ? "ផ្ញើទៅ Telegram" : "Send Telegram"}
              </Button>
            </div>
          </div>
        }
      >
        <div className="space-y-3 text-xs sm:text-sm">
          {/* 3 Mini KPI Tiles */}
          <div className="grid grid-cols-3 gap-2">
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <div className="text-[10.5px] font-bold text-slate-500">
                {isKm ? "មុខទំនិញកំពុងកក់" : "Booked Items"}
              </div>
              <div className="text-lg font-black text-slate-900 dark:text-white tabular-nums">
                {demandReport.items.length}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-rose-50/70 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30">
              <div className="text-[10.5px] font-bold text-rose-700 dark:text-rose-300">
                {isKm ? "ខ្វះស្តុកត្រូវទិញ" : "Shortfall Items"}
              </div>
              <div className="text-lg font-black text-rose-700 dark:text-rose-300 tabular-nums">
                {demandReport.totalShortfallCount}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30">
              <div className="text-[10.5px] font-bold text-emerald-700 dark:text-emerald-300">
                {isKm ? "ស្តុកគ្រប់គ្រាន់" : "Stock Sufficient"}
              </div>
              <div className="text-lg font-black text-emerald-700 dark:text-emerald-300 tabular-nums">
                {Math.max(0, demandReport.items.length - demandReport.totalShortfallCount)}
              </div>
            </div>
          </div>

          {/* Filter Pills */}
          <div className="flex items-center gap-1.5">
            {[
              {
                id: "shortfall",
                label: isKm
                  ? `ខ្វះស្តុកត្រូវបញ្ជាទិញ (${demandReport.totalShortfallCount})`
                  : `Need Restock (${demandReport.totalShortfallCount})`,
              },
              {
                id: "all",
                label: isKm
                  ? `ទំនិញកក់ទាំងអស់ (${demandReport.items.length})`
                  : `All Booked (${demandReport.items.length})`,
              },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setDemandFilter(t.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition ${
                  demandFilter === t.id
                    ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                    : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* Aggregated Demand Rows */}
          <div className="space-y-2">
            {(demandFilter === "shortfall" ? demandReport.shortfallItems : demandReport.items)
              .length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">
                {demandFilter === "shortfall"
                  ? isKm
                    ? "ស្តុកក្នុងដេប៉ូមានគ្រប់គ្រាន់សម្រាប់ការកក់ទាំងអស់!"
                    : "Yard stock is sufficient for all active bookings!"
                  : isKm
                    ? "មិនទាន់មានទំនិញកក់សកម្មទេ។"
                    : "No active booked items yet."}
              </div>
            ) : (
              (demandFilter === "shortfall" ? demandReport.shortfallItems : demandReport.items).map(
                (it) => {
                  const unitLabel = formatDepotUnitLabel(it.baseUnit, isKm);
                  return (
                    <div
                      key={it.key}
                      className={`p-3 rounded-2xl border space-y-1.5 ${
                        it.hasShortfall
                          ? "bg-rose-50/50 dark:bg-rose-500/10 border-rose-200 dark:border-rose-500/30"
                          : "bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800"
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
                            {formatDepotDisplayName(it.name, isKm)}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {it.bookingCount} {isKm ? "បញ្ជីកក់" : "booking(s)"} •{" "}
                            {fmt(it.estimatedValueUsd)}
                            {it.sku ? ` • #${it.sku}` : ""}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-extrabold tabular-nums">
                          <span className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100">
                            {isKm ? "កក់សរុប" : "Booked"}: {it.totalReservedBaseQty} {unitLabel}
                          </span>
                          {it.currentStockQty !== null && (
                            <span className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                              {isKm ? "ស្តុកមាន" : "Yard"}: {it.currentStockQty}
                            </span>
                          )}
                          {it.hasShortfall ? (
                            <span className="px-2 py-1 rounded-lg bg-rose-600 text-white">
                              {isKm ? "ខ្វះត្រូវទិញ" : "Order"} +{it.shortfallQty} {unitLabel}
                            </span>
                          ) : it.netAvailableQty !== null ? (
                            <span className="px-2 py-1 rounded-lg bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                              {isKm ? "សល់" : "Free"} +{it.netAvailableQty}
                            </span>
                          ) : null}
                        </div>
                      </div>

                      {/* Customer Breakdown Chips */}
                      <div className="flex flex-wrap gap-1 pt-1">
                        {it.bookings.slice(0, 6).map((bk, bIdx) => (
                          <span
                            key={`${it.key}-${bk.orderId}-${bIdx}`}
                            className="px-2 py-0.5 rounded-md bg-white/90 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-[10.5px] font-semibold text-slate-600 dark:text-slate-300"
                          >
                            {bk.customerName}:{" "}
                            <strong>
                              {formatDepotQtyWithUnit(
                                bk.qtyOrdered,
                                formatDepotUnitLabel(bk.saleUnit, isKm),
                              )}
                            </strong>
                            {bk.scheduledDate ? ` (${bk.scheduledDate.slice(5)})` : ""}
                          </span>
                        ))}
                        {it.bookings.length > 6 && (
                          <span className="text-[10.5px] text-slate-400 font-bold px-1">
                            +{it.bookings.length - 6}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                },
              )
            )}
          </div>
        </div>
      </Modal>

      {/* REFERENCE LIST PHOTO LIGHTBOX MODAL */}
      <Modal
        open={Boolean(previewPhoto)}
        onClose={() => setPreviewPhoto(null)}
        size="lg"
        title={
          previewPhoto
            ? `${isKm ? "រូបបញ្ជីអតិថិជន" : "Customer List Photo"} — ${previewPhoto.customerName || ""}`
            : ""
        }
        subtitle={previewPhoto?.bookingId ? `#${previewPhoto.bookingId}` : ""}
      >
        {previewPhoto && (
          <div className="space-y-3">
            <div className="rounded-2xl overflow-hidden bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-center max-h-[65dvh]">
              <img
                src={previewPhoto.url}
                alt={previewPhoto.label || "Customer handwritten list"}
                className="max-w-full max-h-[65dvh] object-contain"
              />
            </div>
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>{previewPhoto.label || ""}</span>
              <a
                href={previewPhoto.url}
                target="_blank"
                rel="noopener noreferrer"
                className="font-bold text-slate-900 dark:text-white underline"
              >
                {isKm ? "បើករូបភាពពេញអេក្រង់" : "Open full size"}
              </a>
            </div>
          </div>
        )}
      </Modal>

      {/* OFFICIAL PHONE BOOKING DEPOSIT RECEIPT MODAL (PNG+KHQR, 80mm, A5, Copy) */}
      <Modal
        open={Boolean(depositReceiptBooking)}
        onClose={() => !sharingDepositPng && setDepositReceiptBooking(null)}
        size="sm"
        title={isKm ? "បង្កាន់ដៃទទួលប្រាក់កក់ (Deposit Receipt)" : "Booking Deposit Receipt"}
        subtitle={
          depositReceiptBooking
            ? `#${depositReceiptBooking.id} • ${depositReceiptBooking.customer_name || ""}`
            : ""
        }
      >
        {depositReceiptBooking && (() => {
          const dMeta = extractDepotBookingMeta(depositReceiptBooking);
          const dTotal = round2(Number(depositReceiptBooking.total_usd || 0));
          const dPaid = round2(Number(dMeta.depositUsd || 0));
          const dBal = round2(Math.max(0, dTotal - dPaid));
          const methodKm = dMeta.depositMethod === "bank" ? "ABA / KHQR" : isKm ? "សាច់ប្រាក់" : "Cash";
          return (
            <div className="space-y-4 text-xs sm:text-sm">
              <div className="p-4 rounded-2xl bg-emerald-50/80 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 text-center space-y-1 tabular-nums">
                <div className="text-[11px] font-extrabold text-emerald-700 dark:text-emerald-300">
                  {isKm ? `ប្រាក់កក់បានទទួល (${methodKm})` : `Deposit Received (${methodKm})`}
                </div>
                <div className="text-3xl font-black text-emerald-700 dark:text-emerald-300">
                  {fmt(dPaid)}
                </div>
                <div className="text-xs font-bold text-emerald-600/80 dark:text-emerald-400">
                  {fmtKHR(dPaid)}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5 text-xs tabular-nums">
                <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                  <span>{isKm ? "សរុបប៉ាន់ស្មាន" : "Estimated Total"}</span>
                  <span className="font-bold text-slate-900 dark:text-white">{fmt(dTotal)}</span>
                </div>
                <div className="flex items-center justify-between text-emerald-700 dark:text-emerald-400">
                  <span>{isKm ? "ប្រាក់កក់បានទទួល" : "Deposit Paid"}</span>
                  <span className="font-bold">-{fmt(dPaid)}</span>
                </div>
                <div className="flex items-center justify-between pt-1.5 border-t border-slate-200 dark:border-slate-800 font-extrabold">
                  <span className="text-amber-700 dark:text-amber-400">
                    {isKm ? "នៅត្រូវទូទាត់ពេលទទួល" : "Remaining Balance"}
                  </span>
                  <span className="text-amber-700 dark:text-amber-400">
                    {fmt(dBal)} ({fmtKHR(dBal)})
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <Button
                  small
                  full
                  loading={sharingDepositPng}
                  loadingText={isKm ? "កំពុងបង្កើត..." : "Generating..."}
                  onClick={async () => {
                    if (sharingDepositPng) return;
                    setSharingDepositPng(true);
                    try {
                      const res = await shareOrDownloadDepotBookingDepositReceiptImage(
                        depositReceiptBooking,
                        { depotSettings },
                      );
                      if (res.shared) {
                        triggerToast?.(
                          isKm ? "បានបើកផ្ទាំងចែករំលែកបង្កាន់ដៃកក់!" : "Opened deposit receipt share sheet!",
                          "success",
                        );
                      } else if (res.downloaded) {
                        triggerToast?.(
                          isKm ? "បានទាញយករូបបង្កាន់ដៃកក់ (PNG)!" : "Downloaded deposit receipt PNG!",
                          "success",
                        );
                      }
                    } finally {
                      setSharingDepositPng(false);
                    }
                  }}
                  className="col-span-2 !bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
                >
                  <FiImage size={14} />{" "}
                  {isKm ? "ផ្ញើរូបបង្កាន់ដៃកក់ (PNG + KHQR)" : "Share Deposit Receipt (PNG + KHQR)"}
                </Button>

                <Button
                  small
                  full
                  variant="secondary"
                  onClick={() =>
                    printDepotBookingDepositReceipt(depositReceiptBooking, {
                      depotSettings,
                      paper: "80mm",
                    })
                  }
                >
                  <FiPrinter size={13} /> {isKm ? "ព្រីន 80mm" : "Print 80mm"}
                </Button>

                <Button
                  small
                  full
                  variant="secondary"
                  onClick={() =>
                    printDepotBookingDepositReceipt(depositReceiptBooking, {
                      depotSettings,
                      paper: "A5",
                    })
                  }
                >
                  <FiPrinter size={13} /> {isKm ? "ព្រីន A5" : "Print A5"}
                </Button>

                <Button
                  small
                  full
                  variant="secondary"
                  className="col-span-2"
                  onClick={async () => {
                    try {
                      const txt = formatDepotBookingDepositText(
                        depositReceiptBooking,
                        depotSettings,
                      );
                      await navigator.clipboard.writeText(txt);
                      setCopiedDepositText(true);
                      setTimeout(() => setCopiedDepositText(false), 1800);
                      triggerToast?.(
                        isKm
                          ? "បានចម្លងសារបញ្ជាក់ទទួលប្រាក់កក់ (Messenger / Telegram)!"
                          : "Copied Khmer deposit confirmation text!",
                        "success",
                      );
                    } catch {
                      triggerToast?.(isKm ? "មិនអាចចម្លងបានទេ" : "Clipboard unavailable", "error");
                    }
                  }}
                >
                  {copiedDepositText ? (
                    <FiCheck size={13} className="text-emerald-600" />
                  ) : (
                    <FiCopy size={13} />
                  )}{" "}
                  {copiedDepositText
                    ? isKm
                      ? "បានចម្លងសារបញ្ជាក់កក់!"
                      : "Copied Deposit Text!"
                    : isKm
                      ? "ចម្លងសារបញ្ជាក់ប្រាក់កក់ (Messenger / SMS)"
                      : "Copy Deposit Confirmation Text"}
                </Button>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* Lazy-Loaded 1-Tap Promote Custom Item -> Permanent Depot Catalog */}
      {promoteTarget && (
        <Suspense fallback={null}>
          <DepotPromoteCustomItemModal
            open={Boolean(promoteTarget)}
            onClose={() => setPromoteTarget(null)}
            customItem={promoteTarget?.line || null}
            actorEmail={actorEmail}
            onPromoted={(createdMat) => {
              const targetIdx = promoteTarget?.idx;
              setDraftLines((prev) =>
                prev.map((l, i) =>
                  i === targetIdx
                    ? computeDepotLineItem({
                        material: createdMat,
                        unitMode: "base",
                        sectionId: "base",
                        qty: Math.max(0.01, parseDepotNumber(l.qty_ordered, 1)),
                        priceTier,
                        customUnitPrice: parseDepotNumber(l.unit_price_usd, createdMat.retail_price_usd),
                      })
                    : l,
                ),
              );
              onReload?.(true);
            }}
            triggerToast={triggerToast}
          />
        </Suspense>
      )}
    </div>
  );
}
