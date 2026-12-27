import { useState, useMemo, lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import {
  FiPlus,
  FiSearch,
  FiPrinter,
  FiSend,
  FiTrash2,
  FiCheckCircle,
  FiTruck,
  FiDollarSign,
  FiAlertTriangle,
  FiFileText,
  FiRotateCcw,
  FiMapPin,
  FiSmartphone,
  FiImage,
  FiCopy,
  FiCalendar,
  FiDownload,
  FiX,
  FiCornerUpLeft,
  FiChevronDown,
  FiChevronUp,
  FiList,
  FiGrid,
  FiSliders,
  FiLayers,
  FiMessageSquare,
  FiCheck,
  FiPhoneCall,
} from "react-icons/fi";
import Button from "../../../shared/components/ui/Button";
import Modal from "../../../shared/components/ui/Modal";
import ConfirmModal from "../../../shared/components/ui/ConfirmModal";
import CambodiaLocationPicker from "../components/CambodiaLocationPicker";
import DepotCustomerPicker from "../components/DepotCustomerPicker";
import DepotFontSizePicker from "../components/DepotFontSizePicker";
import DepotZoneFeesModal from "../modals/DepotZoneFeesModal";
import DepotKhqrModal from "../modals/DepotKhqrModal";
import DriverPickListModal from "../modals/DriverPickListModal";

const DepotReturnModal = lazy(() => import("../modals/DepotReturnModal"));
const DepotDriverCodModal = lazy(() => import("../modals/DepotDriverCodModal"));
const DepotBundlesModal = lazy(() => import("../modals/DepotBundlesModal"));
const DepotPromoteCustomItemModal = lazy(() => import("../modals/DepotPromoteCustomItemModal"));
import { DEPOT_CATEGORIES } from "../data/depotCategories";
import {
  buildContractorPriceMemory,
  buildRepeatOrderItems,
  computeDepotLineItem,
  computeDepotOrderTotals,
  createCustomDepotLineItem,
  formatDepotDisplayName,
  formatDepotQtyWithUnit,
  formatDepotUnitLabel,
  getMaterialSaleOptions,
  isActiveDepotBooking,
  isDepotBookingOrder,
  isLegacyCreditOrder,
  lookupContractorRememberedPrice,
  lookupDeliveryZoneFee,
  parseDepotNumber,
  resolveCustomerPersonalDeliveryFee,
  round2,
} from "../utils/depot";
import { normalizeDepotSettings } from "../utils/depotSettings";
import {
  printDepotOrderDocument,
  formatDepotOrderPlainText,
  formatDepotOrderTelegram,
  shareOrDownloadDepotOrderImage,
} from "../utils/printer/invoices";
import { sendTelegramDetailed } from "../../../shared/services/telegram";
import { depotApi } from "../services/depotApi";
import { fmt, fmtKHR } from "../../../shared/utils/currency";
import { formatCambodiaDateTime, toCambodiaDateKey } from "../../mart/utils/product";
import { sanitizeCsvCell } from "../../../shared/utils/security";

export default function DepotInvoicesTab({
  materials = [],
  customers = [],
  orders = [],
  deliveries = [],
  payments = [],
  deliveryZones = {},
  depotSettings = null,
  activeBookingsCount = 0,
  onOpenBookings,
  onZonesUpdated,
  onSettingsUpdated,
  isAdmin = false,
  actorEmail = "",
  onReload,
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");

  const [filterTab, setFilterTab] = useState("all");
  const [dateMode, setDateMode] = useState("all"); // "all" | "today" | "7d" | "this_month" | "month" | "date"
  const [selectedMonth, setSelectedMonth] = useState("");
  const [selectedDate, setSelectedDate] = useState("");
  const [customerFilter, setCustomerFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState("newest"); // "newest" | "oldest" | "amount_desc" | "unpaid_first"
  const [viewMode, setViewMode] = useState("compact"); // "compact" | "cards"
  const [expandedOrderId, setExpandedOrderId] = useState(null);
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 15;
  const [sendingTgId, setSendingTgId] = useState(null);
  const [copiedTextId, setCopiedTextId] = useState(null);
  const [sharingPngId, setSharingPngId] = useState(null);
  const [codOpen, setCodOpen] = useState(false);

  // Builder modal state
  const [builderOpen, setBuilderOpen] = useState(false);
  const [docType, setDocType] = useState("invoice");
  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [siteLocation, setSiteLocation] = useState("");
  const [priceTier, setPriceTier] = useState("retail");
  const [matSearch, setMatSearch] = useState("");
  const [builderCatFilter, setBuilderCatFilter] = useState("all");
  const [showBuilderCustom, setShowBuilderCustom] = useState(false);
  const [customLineName, setCustomLineName] = useState("");
  const [customLineUnit, setCustomLineUnit] = useState("ដុំ");
  const [customLineQty, setCustomLineQty] = useState("1");
  const [customLinePrice, setCustomLinePrice] = useState("");
  const [promoteTarget, setPromoteTarget] = useState(null); // { idx, line }
  const [draftLines, setDraftLines] = useState([]);
  const [discountUsd, setDiscountUsd] = useState("0");
  const [deliveryFeeUsd, setDeliveryFeeUsd] = useState("0");
  const [paidUsd, setPaidUsd] = useState("0");
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [deliverImmediately, setDeliverImmediately] = useState(false);
  const [orderNotes, setOrderNotes] = useState("");
  const [savingOrder, setSavingOrder] = useState(false);
  // Quick Roofing / Floor / Volume Dimension Calculator per line
  const [calcLineIdx, setCalcLineIdx] = useState(null);
  const [calcA, setCalcA] = useState("");
  const [calcB, setCalcB] = useState("");
  const [calcC, setCalcC] = useState("");

  // Record payment modal
  const [payModalOrder, setPayModalOrder] = useState(null);
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState("cash");
  const [payNote, setPayNote] = useState("");
  const [payBusy, setPayBusy] = useState(false);

  // Convert quotation modal
  const [convertQuote, setConvertQuote] = useState(null);
  const [convertDeposit, setConvertDeposit] = useState("0");
  const [convertMethod, setConvertMethod] = useState("cash");
  const [convertPickup, setConvertPickup] = useState(false);
  const [convertBusy, setConvertBusy] = useState(false);

  // Confirm void/delete
  const [confirmState, setConfirmState] = useState(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  // Prey Veng zone fees modal + auto-fill badge + live KHQR modal + Driver Pick-List modal
  const [zonesModalOpen, setZonesModalOpen] = useState(false);
  const [matchedZoneBadge, setMatchedZoneBadge] = useState(null);
  const [khqrModal, setKhqrModal] = useState(null);
  const [driverSlipOrder, setDriverSlipOrder] = useState(null);
  const [returnOrder, setReturnOrder] = useState(null);
  const [markingDeliveredId, setMarkingDeliveredId] = useState(null);
  const [bundlesOpen, setBundlesOpen] = useState(false);

  const contractorPriceMemory = useMemo(() => buildContractorPriceMemory(orders), [orders]);

  const applyAutoZoneFee = ({ districtCode = "", addressText = "", forceOther = false } = {}) => {
    const res = lookupDeliveryZoneFee(deliveryZones, { districtCode, addressText });
    if (res.matchedKey !== "other" || forceOther || districtCode === "other") {
      setDeliveryFeeUsd(String(res.feeUsd));
      setMatchedZoneBadge(res);
    }
  };

  const openNewBuilder = (initialDocType = "invoice") => {
    setDocType(initialDocType);
    setSelectedCustomerId("");
    setCustomerName("");
    setCustomerPhone("");
    setSiteLocation("");
    setMatchedZoneBadge(null);
    setPriceTier("retail");
    setMatSearch("");
    setShowBuilderCustom(false);
    setCustomLineName("");
    setCustomLineUnit("ដុំ");
    setCustomLineQty("1");
    setCustomLinePrice("");
    setDraftLines([]);
    setDiscountUsd("0");
    setDeliveryFeeUsd("0");
    setPaidUsd("0");
    setPaymentMethod("cash");
    setDeliverImmediately(false);
    setOrderNotes("");
    setBuilderOpen(true);
  };

  // 1-Tap Quick Repeat-Order for returning contractors / regular customers
  const openDuplicateBuilder = (sourceOrder) => {
    if (!sourceOrder) return;
    const nextTier = sourceOrder.price_tier === "contractor" ? "contractor" : "retail";
    const rebuiltLines = buildRepeatOrderItems(sourceOrder.items || [], materials, nextTier);
    setDocType(sourceOrder.doc_type === "quotation" ? "quotation" : "invoice");
    setSelectedCustomerId(sourceOrder.customer_id ? String(sourceOrder.customer_id) : "");
    setCustomerName(sourceOrder.customer_name || "");
    setCustomerPhone(sourceOrder.customer_phone || "");
    setSiteLocation(sourceOrder.site_location || "");
    setMatchedZoneBadge(null);
    setPriceTier(nextTier);
    setMatSearch("");
    setShowBuilderCustom(false);
    setCustomLineName("");
    setCustomLineUnit("ដុំ");
    setCustomLineQty("1");
    setCustomLinePrice("");
    setDraftLines(rebuiltLines);
    setDiscountUsd(String(sourceOrder.discount_usd || 0));
    setDeliveryFeeUsd(String(sourceOrder.delivery_fee_usd || 0));
    setPaidUsd("0");
    setPaymentMethod(sourceOrder.payment_method === "bank" ? "bank" : "cash");
    setDeliverImmediately(sourceOrder.delivery_status === "pickup");
    setOrderNotes("");
    setBuilderOpen(true);
    triggerToast?.(
      isKm
        ? `បានចម្លងបញ្ជីពី #${sourceOrder.id} ដោយប្រើតម្លៃបច្ចុប្បន្ន!`
        : `Duplicated items from #${sourceOrder.id} with live prices!`,
      "info",
    );
  };

  const handleShareOrderPng = async (order) => {
    if (sharingPngId) return;
    setSharingPngId(order.id);
    try {
      const res = await shareOrDownloadDepotOrderImage(order, { depotSettings });
      if (res.shared) {
        triggerToast?.(
          isKm ? "បានបើកផ្ទាំងចែករំលែករូបវិក្កយបត្រ!" : "Opened share sheet for invoice PNG!",
          "success",
        );
      } else if (res.downloaded) {
        triggerToast?.(
          isKm ? `បានទាញយករូបភាពវិក្កយបត្រ #${order.id}!` : `Downloaded invoice PNG #${order.id}!`,
          "success",
        );
      }
    } finally {
      setSharingPngId(null);
    }
  };

  const handleSelectCustomer = (custOrId) => {
    const cust =
      custOrId && typeof custOrId === "object"
        ? custOrId
        : customers.find((c) => String(c.id) === String(custOrId));
    if (cust) {
      setSelectedCustomerId(cust.id ? String(cust.id) : "");
      setCustomerName(cust.name || "");
      setCustomerPhone(cust.phone || "");
      setSiteLocation(cust.site_location || "");
      const personalFee = resolveCustomerPersonalDeliveryFee({
        customer: cust,
        orders,
        customerId: cust.id,
        name: cust.name,
        phone: cust.phone,
      });
      if (personalFee) {
        setDeliveryFeeUsd(String(personalFee.feeUsd));
        setMatchedZoneBadge({
          zoneLabel: isKm ? "ថ្លៃដឹកផ្ទាល់ខ្លួនរបស់អតិថិជន" : "Customer Personal Fee",
          feeUsd: personalFee.feeUsd,
        });
      } else if (cust.site_location) {
        applyAutoZoneFee({ addressText: cust.site_location });
      }
      const nextTier = cust.customer_type === "contractor" ? "contractor" : "retail";
      setPriceTier(nextTier);
      // Re-price existing lines using contractor's last remembered rate first, then tier
      setDraftLines((prev) =>
        prev.map((line) => {
          const mat = materials.find((m) => m.id === line.material_id);
          if (!mat) return line;
          const remembered = cust.id
            ? lookupContractorRememberedPrice(contractorPriceMemory, {
                customerId: cust.id,
                materialId: mat.id,
                sectionId: line.section_id || line.unit_mode || "base",
              })
            : null;
          const next = computeDepotLineItem({
            material: mat,
            unitMode: line.unit_mode,
            sectionId: line.section_id,
            qty: line.qty_ordered,
            priceTier: nextTier,
            customUnitPrice: remembered ? remembered.priceUsd : null,
          });
          if (remembered) next.remembered_rate = remembered.priceUsd;
          return next;
        }),
      );
    } else {
      setSelectedCustomerId("");
      setCustomerName("");
      setCustomerPhone("");
      setSiteLocation("");
    }
  };

  const handleTierChange = (nextTier) => {
    setPriceTier(nextTier);
    setDraftLines((prev) =>
      prev.map((line) => {
        const mat = materials.find((m) => m.id === line.material_id);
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
    const targetSectionId = chosen?.id || "base";
    const targetUnitMode = chosen?.isCustom ? chosen.id : targetSectionId;
    const remembered = selectedCustomerId
      ? lookupContractorRememberedPrice(contractorPriceMemory, {
          customerId: selectedCustomerId,
          materialId: mat.id,
          sectionId: targetSectionId,
        })
      : null;

    setDraftLines((prev) => {
      const existingIdx = prev.findIndex(
        (l) => l.material_id === mat.id && (l.section_id || l.unit_mode) === targetSectionId,
      );
      if (existingIdx >= 0) {
        return prev.map((l, idx) =>
          idx === existingIdx
            ? computeDepotLineItem({
                material: mat,
                unitMode: targetUnitMode,
                sectionId: targetSectionId,
                qty: round2(Number(l.qty_ordered || 0) + 1),
                priceTier,
                customUnitPrice: l.unit_price_usd,
              })
            : l,
        );
      }
      const nextLine = computeDepotLineItem({
        material: mat,
        unitMode: targetUnitMode,
        sectionId: targetSectionId,
        qty: 1,
        priceTier,
        customUnitPrice: remembered ? remembered.priceUsd : null,
      });
      if (remembered) nextLine.remembered_rate = remembered.priceUsd;
      return [...prev, nextLine];
    });
  };

  const handleApplyBundleLines = (lines = []) => {
    if (!lines.length) return;
    setDraftLines((prev) => {
      const next = [...prev];
      for (const line of lines) {
        const idx = next.findIndex(
          (l) =>
            l.material_id === line.material_id &&
            String(l.section_id || l.unit_mode) === String(line.section_id || line.unit_mode),
        );
        if (idx >= 0) {
          const mat = materials.find((m) => m.id === line.material_id);
          if (mat) {
            next[idx] = computeDepotLineItem({
              material: mat,
              unitMode: line.unit_mode,
              sectionId: line.section_id,
              qty: round2(Number(next[idx].qty_ordered || 0) + Number(line.qty_ordered || 1)),
              priceTier,
              customUnitPrice: next[idx].unit_price_usd,
            });
          }
        } else {
          next.push(line);
        }
      }
      return next;
    });
  };

  const updateLine = (idx, patch) => {
    setDraftLines((prev) =>
      prev.map((line, i) => {
        if (i !== idx) return line;
        if (!line.material_id || line.is_custom) {
          const rawQty = patch.qty_ordered !== undefined ? patch.qty_ordered : line.qty_ordered;
          const rawPrice =
            patch.unit_price_usd !== undefined ? patch.unit_price_usd : line.unit_price_usd;
          const nextQty = Math.max(0, parseDepotNumber(rawQty, 0));
          const nextPrice = Math.max(0, parseDepotNumber(rawPrice, 0));
          return {
            ...line,
            qty_ordered: rawQty === "" ? "" : round2(nextQty),
            base_qty_ordered: round2(nextQty),
            unit_price_usd: rawPrice === "" ? "" : nextPrice,
            line_total_usd: round2(nextQty * nextPrice),
            ...(patch.spec !== undefined ? { spec: patch.spec } : {}),
          };
        }
        const mat = materials.find((m) => m.id === line.material_id);
        if (!mat) return line;
        const nextSectionId = patch.section_id ?? line.section_id ?? line.unit_mode;
        const sectionChanged =
          patch.section_id !== undefined &&
          patch.section_id !== (line.section_id ?? line.unit_mode);
        const nextQty = patch.qty_ordered !== undefined ? patch.qty_ordered : line.qty_ordered;
        const nextCustomPrice =
          patch.unit_price_usd !== undefined
            ? patch.unit_price_usd
            : sectionChanged
              ? null
              : line.unit_price_usd;
        const nextLine = computeDepotLineItem({
          material: mat,
          unitMode: nextSectionId,
          sectionId: nextSectionId,
          qty: nextQty,
          priceTier,
          customUnitPrice: nextCustomPrice,
        });
        return patch.spec !== undefined ? { ...nextLine, spec: patch.spec } : nextLine;
      }),
    );
  };

  const builderTotals = useMemo(
    () =>
      computeDepotOrderTotals({
        items: draftLines,
        discountUsd: Number(discountUsd || 0),
        deliveryFeeUsd: Number(deliveryFeeUsd || 0),
        paidUsd: docType === "quotation" ? 0 : Number(paidUsd || 0),
      }),
    [draftLines, discountUsd, deliveryFeeUsd, paidUsd, docType],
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
        return `${m.name} ${m.sku || ""} ${m.spec || ""} ${m.brand || ""}`
          .toLowerCase()
          .includes(q);
      })
      .slice(0, 18);
  }, [materials, matSearch, builderCatFilter]);

  const buildPendingBuilderCustomLine = () => {
    const cleanName = customLineName.trim();
    if (!cleanName) return null;
    return createCustomDepotLineItem({
      name: cleanName,
      unit: customLineUnit.trim() || "ដុំ",
      qty: customLineQty,
      priceUsd: customLinePrice,
    });
  };

  const handleAddBuilderCustomLine = () => {
    const item = buildPendingBuilderCustomLine();
    if (!item) {
      triggerToast?.(
        isKm ? "សូមបញ្ចូលឈ្មោះទំនិញផ្សេងជាមុនសិន!" : "Please enter custom item name first!",
        "warning",
      );
      return;
    }
    setDraftLines((prev) => [...prev, item]);
    setCustomLineName("");
    setCustomLineQty("1");
    setCustomLinePrice("");
    setShowBuilderCustom(false);
    triggerToast?.(
      isKm
        ? `បានបន្ថែម «${item.name}» ចូលបញ្ជីទំនិញ!`
        : `Added "${item.name}" to line items!`,
      "success",
    );
  };

  const handleCustomLineKeyDown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      handleAddBuilderCustomLine();
    }
  };

  const handleSaveOrder = async (e) => {
    e.preventDefault();
    const pendingCustom = showBuilderCustom ? buildPendingBuilderCustomLine() : null;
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
        isKm ? "សូមជ្រើសរើសសម្ភារៈយ៉ាងហោចណាស់ ១ មុខ!" : "Add at least 1 material item!",
        "error",
      );
      return;
    }

    const finalTotals = computeDepotOrderTotals({
      items: normalizedLines,
      discountUsd: Number(discountUsd || 0),
      deliveryFeeUsd: Number(deliveryFeeUsd || 0),
      paidUsd: docType === "quotation" ? 0 : Number(paidUsd || 0),
    });

    setSavingOrder(true);
    try {
      const { data, error } = await depotApi.createOrder(
        {
          doc_type: docType,
          customer_id: selectedCustomerId ? Number(selectedCustomerId) : null,
          customer_name: customerName.trim() || "អតិថិជនទូទៅ",
          customer_phone: customerPhone.trim(),
          site_location: siteLocation.trim(),
          price_tier: priceTier,
          items: normalizedLines,
          subtotal_usd: finalTotals.subtotalUsd,
          discount_usd: finalTotals.discountUsd,
          delivery_fee_usd: finalTotals.deliveryFeeUsd,
          total_usd: finalTotals.totalUsd,
          paid_usd: docType === "quotation" ? 0 : finalTotals.paidUsd,
          payment_method:
            finalTotals.balanceDueUsd > 0 && finalTotals.paidUsd === 0
              ? "credit"
              : paymentMethod,
          notes: orderNotes.trim(),
        },
        {
          deliverImmediately: docType === "invoice" && deliverImmediately,
          actorEmail,
        },
      );
      if (error) {
        triggerToast?.(error.message || "Failed to save document", "error");
        return;
      }
      if (pendingCustom) {
        setCustomLineName("");
        setCustomLineQty("1");
        setCustomLinePrice("");
        setShowBuilderCustom(false);
      }
      setBuilderOpen(false);
      triggerToast?.(
        docType === "quotation"
          ? isKm
            ? `បានបង្កើតសម្រង់តម្លៃ ${data.id}!`
            : `Quotation ${data.id} created!`
          : isKm
            ? `បានបង្កើតវិក្កយបត្រ ${data.id}!`
            : `Invoice ${data.id} created!`,
        "success",
      );
      // Immediately open Driver Pick-List modal if this invoice needs driver delivery!
      if (docType === "invoice" && !deliverImmediately) {
        setDriverSlipOrder(data);
      }
      onReload?.(true);
    } finally {
      setSavingOrder(false);
    }
  };

  const todayKey = toCambodiaDateKey(new Date());
  const thisMonthKey = todayKey.slice(0, 7);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    const d7 = new Date(`${todayKey}T00:00:00`);
    d7.setDate(d7.getDate() - 6);
    const cutoff7Key = toCambodiaDateKey(d7);

    const matched = orders.filter((o) => {
      // Manual / 1–5yr Credit Book entries (CR-...) belong exclusively in Credit Book,
      // and active unconverted Phone Bookings (BK-...) live in the Phone Bookings tab!
      if (isLegacyCreditOrder(o)) return false;
      if (isActiveDepotBooking(o)) return false;
      const bal = round2(Math.max(0, Number(o.total_usd || 0) - Number(o.paid_usd || 0)));
      if (filterTab === "invoices" && o.doc_type !== "invoice") return false;
      if (filterTab === "quotations" && o.doc_type !== "quotation") return false;
      if (filterTab === "unpaid" && (o.doc_type !== "invoice" || o.status === "voided" || bal <= 0.009)) {
        return false;
      }
      if (
        filterTab === "to_deliver" &&
        (o.doc_type !== "invoice" ||
          o.status === "voided" ||
          (o.delivery_status !== "pending" && o.delivery_status !== "partial"))
      ) {
        return false;
      }

      // Date / Month filter (Cambodia ICT timezone)
      const orderDay = toCambodiaDateKey(o.created_at);
      if (dateMode === "today" && orderDay !== todayKey) return false;
      if (dateMode === "7d" && (!orderDay || orderDay < cutoff7Key)) return false;
      if (dateMode === "this_month" && !orderDay.startsWith(thisMonthKey)) return false;
      if (dateMode === "month" && selectedMonth && !orderDay.startsWith(selectedMonth)) return false;
      if (dateMode === "date" && selectedDate && orderDay !== selectedDate) return false;

      // Customer filter
      if (customerFilter === "walkin" && o.customer_id) return false;
      if (customerFilter.startsWith("id:")) {
        const cid = Number(customerFilter.slice(3));
        if (Number(o.customer_id) !== cid) return false;
      }

      if (!q) return true;
      const itemNames = (o.items || []).map((it) => it.name || "").join(" ");
      return `${o.id} ${o.customer_name || ""} ${o.customer_phone || ""} ${o.site_location || ""} ${itemNames}`
        .toLowerCase()
        .includes(q);
    });

    if (sortBy === "oldest") {
      return [...matched].sort((a, b) => Date.parse(a.created_at || 0) - Date.parse(b.created_at || 0));
    }
    if (sortBy === "amount_desc") {
      return [...matched].sort((a, b) => Number(b.total_usd || 0) - Number(a.total_usd || 0));
    }
    if (sortBy === "unpaid_first") {
      return [...matched].sort((a, b) => {
        const balA = Math.max(0, Number(a.total_usd || 0) - Number(a.paid_usd || 0));
        const balB = Math.max(0, Number(b.total_usd || 0) - Number(b.paid_usd || 0));
        if (balB !== balA) return balB - balA;
        return Date.parse(b.created_at || 0) - Date.parse(a.created_at || 0);
      });
    }
    return [...matched].sort((a, b) => Date.parse(b.created_at || 0) - Date.parse(a.created_at || 0));
  }, [orders, filterTab, dateMode, selectedMonth, selectedDate, customerFilter, search, sortBy, todayKey, thisMonthKey]);

  const totalPages = Math.max(1, Math.ceil(filteredOrders.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedOrders = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredOrders.slice(start, start + PAGE_SIZE);
  }, [filteredOrders, safePage]);

  const filteredSummary = useMemo(() => {
    let salesCount = 0;
    let totalUsd = 0;
    let paidUsd = 0;
    let dueUsd = 0;
    for (const o of filteredOrders) {
      if (o.status === "voided" || o.doc_type === "quotation") continue;
      salesCount += 1;
      const t = Number(o.total_usd || 0);
      const p = Number(o.paid_usd || 0);
      totalUsd += t;
      paidUsd += p;
      dueUsd += Math.max(0, t - p);
    }
    return {
      totalDocs: filteredOrders.length,
      salesCount,
      totalUsd: round2(totalUsd),
      paidUsd: round2(paidUsd),
      dueUsd: round2(dueUsd),
    };
  }, [filteredOrders]);

  const hasActiveFilters =
    filterTab !== "all" ||
    dateMode !== "all" ||
    customerFilter !== "all" ||
    search.trim().length > 0;

  const clearAllFilters = () => {
    setFilterTab("all");
    setDateMode("all");
    setSelectedMonth("");
    setSelectedDate("");
    setCustomerFilter("all");
    setSearch("");
  };

  const handleExportFilteredCsv = () => {
    if (!filteredOrders.length) {
      triggerToast?.(isKm ? "គ្មានទិន្នន័យសម្រាប់នាំចេញទេ!" : "No rows to export!", "warning");
      return;
    }
    const headers = [
      "Order ID",
      "Date (ICT)",
      "Type",
      "Status",
      "Customer",
      "Phone",
      "Site Location",
      "Items",
      "Total USD",
      "Paid USD",
      "Balance USD",
      "Payment Method",
      "Delivery Status",
    ];
    const rows = filteredOrders.map((o) => {
      const t = round2(Number(o.total_usd || 0));
      const p = round2(Number(o.paid_usd || 0));
      const bal = round2(Math.max(0, t - p));
      const itemsText = (o.items || [])
        .map((it) => `${it.name} (${it.qty_ordered} ${it.sale_unit || ""})`)
        .join("; ");
      return [
        o.id,
        toCambodiaDateKey(o.created_at),
        o.doc_type || "invoice",
        o.status || "active",
        o.customer_name || "",
        o.customer_phone || "",
        o.site_location || "",
        itemsText,
        t.toFixed(2),
        p.toFixed(2),
        bal.toFixed(2),
        o.payment_method || "",
        o.delivery_status || "",
      ]
        .map(sanitizeCsvCell)
        .join(",");
    });
    const csv = `\uFEFF${headers.map(sanitizeCsvCell).join(",")}\n${rows.join("\n")}`;
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sokleang-depot-orders-${selectedDate || selectedMonth || todayKey}.csv`;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    triggerToast?.(
      isKm
        ? `បានទាញយក CSV (${filteredOrders.length} វិក្កយបត្រ)!`
        : `Exported CSV (${filteredOrders.length} records)!`,
      "success",
    );
  };

  const handleCopyOrderText = async (order) => {
    try {
      const text = formatDepotOrderPlainText(order, { depotSettings });
      await navigator.clipboard.writeText(text);
      setCopiedTextId(order.id);
      setTimeout(() => setCopiedTextId((cur) => (cur === order.id ? null : cur)), 1800);
      triggerToast?.(
        isKm
          ? `បានចម្លងសង្ខេបវិក្កយបត្រ #${order.id} (អាចបិទភ្ជាប់ក្នុង Messenger / Telegram)`
          : `Copied Khmer invoice text for #${order.id}!`,
        "success",
      );
    } catch {
      triggerToast?.(isKm ? "មិនអាចចម្លងអត្ថបទបានទេ" : "Clipboard unavailable", "error");
    }
  };

  const handleSendOrderTelegram = async (order) => {
    if (sendingTgId) return;
    setSendingTgId(order.id);
    try {
      const res = await sendTelegramDetailed(
        formatDepotOrderTelegram(order, depotSettings),
        "HTML",
      );
      triggerToast?.(
        res.ok
          ? isKm
            ? `បានផ្ញើ ${order.id} ទៅ Telegram!`
            : `Sent ${order.id} to Telegram!`
          : `Telegram failed: ${res.error || "Check config"}`,
        res.ok ? "success" : "error",
      );
    } finally {
      setSendingTgId(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
            <FiFileText className="text-slate-700 dark:text-slate-300" />
            {isKm ? "សម្រង់តម្លៃ & វិក្កយបត្រលក់" : "Quotations & Sales Invoices"}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            {isKm
              ? "បង្កើតសម្រង់តម្លៃ វិក្កយបត្រលក់ បោះពុម្ព A4/A5 និងផ្ញើប័ណ្ណរៀបទំនិញផ្ទាល់ទៅអ្នកដឹក"
              : "Create quotations, sales invoices, print A4/A5 sheets, and send 1-tap Pick-Lists directly to drivers"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenBookings && (
            <Button small variant="secondary" onClick={onOpenBookings}>
              <FiPhoneCall size={14} className="text-amber-600 dark:text-amber-400" />{" "}
              {isKm ? "ការកក់ទំនិញ" : "Phone Bookings"}
              {activeBookingsCount > 0 && (
                <span className="ml-1 px-1.5 py-0.2 rounded-md bg-amber-500 text-white text-[10px] font-extrabold">
                  {activeBookingsCount}
                </span>
              )}
            </Button>
          )}
          <DepotFontSizePicker
            compact
            value={depotSettings?.print_font_scale}
            onChange={async (nextScale) => {
              const merged = normalizeDepotSettings({
                ...(depotSettings || {}),
                print_font_scale: nextScale,
              });
              const res = await depotApi.saveDepotSettings(merged, actorEmail);
              onSettingsUpdated?.(res.settings);
              triggerToast?.(
                isKm
                  ? `បានប្តូរទំហំអក្សរវិក្កយបត្របោះពុម្ពជា ${Math.round(nextScale * 100)}%`
                  : `Print invoice font size set to ${Math.round(nextScale * 100)}%`,
                "success",
              );
            }}
          />
          <Button small variant="secondary" onClick={() => setCodOpen(true)}>
            <FiTruck size={14} /> {isKm ? "បូកសរុបអ្នកដឹក (COD)" : "Driver COD"}
          </Button>
          <Button small variant="secondary" onClick={() => setZonesModalOpen(true)}>
            <FiMapPin size={14} /> {isKm ? "តារាងថ្លៃដឹក" : "Zone Fees"}
          </Button>
          <Button small variant="secondary" onClick={() => openNewBuilder("quotation")}>
            <FiFileText size={14} /> {isKm ? "+ សម្រង់តម្លៃ" : "+ New Quotation"}
          </Button>
          <Button
            small
            onClick={() => openNewBuilder("invoice")}
            className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
          >
            <FiPlus size={15} /> {isKm ? "លក់ / វិក្កយបត្រថ្មី" : "New Sales Invoice"}
          </Button>
        </div>
      </div>

      {/* Filters, Date/Month Picker & Search */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 sm:p-4 space-y-3 shadow-sm">
        {/* Row 1: Status Tabs + Search + CSV */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: "all", label: isKm ? "ទាំងអស់" : "All" },
              { id: "invoices", label: isKm ? "វិក្កយបត្រលក់" : "Invoices" },
              { id: "quotations", label: isKm ? "សម្រង់តម្លៃ" : "Quotations" },
              { id: "unpaid", label: isKm ? "នៅជំពាក់" : "Unpaid" },
              { id: "to_deliver", label: isKm ? "ត្រូវដឹកជញ្ជូន" : "To Deliver" },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterTab(tab.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                  filterTab === tab.id
                    ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-sm"
                    : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto sm:flex-1 sm:min-w-56 sm:max-w-md justify-end">
            <div className="relative flex-1 min-w-0">
              <FiSearch
                size={15}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  isKm
                    ? "ស្វែងរកលេខកូដ មេជាង ទំនិញ ឬការដ្ឋាន..."
                    : "Search ID, customer, material, site..."
                }
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-xs outline-none focus:border-slate-900 dark:focus:border-slate-400"
              />
            </div>
            <Button
              small
              variant="secondary"
              onClick={handleExportFilteredCsv}
              title={isKm ? "ទាញយក Excel / CSV" : "Export filtered list to CSV"}
              className="shrink-0"
            >
              <FiDownload size={13} /> CSV
            </Button>
          </div>
        </div>

        {/* Row 2: Quick Date Range + Month Picker + Exact Day + Customer Filter (100% Mobile-Safe) */}
        <div className="flex flex-col lg:flex-row lg:items-center gap-2.5 pt-2.5 border-t border-slate-100 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <span className="text-[11px] font-bold text-slate-400 mr-0.5 flex items-center gap-1">
              <FiCalendar size={12} />
            </span>
            {[
              { id: "all", label: isKm ? "គ្រប់ពេល" : "All Time" },
              { id: "today", label: isKm ? "ថ្ងៃនេះ" : "Today" },
              { id: "7d", label: isKm ? "៧ ថ្ងៃ" : "7 Days" },
              { id: "this_month", label: isKm ? "ខែនេះ" : "This Month" },
            ].map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setDateMode(p.id);
                  setSelectedMonth("");
                  setSelectedDate("");
                }}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                  dateMode === p.id
                    ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                    : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 lg:flex lg:flex-wrap lg:items-center gap-2 w-full lg:w-auto lg:flex-1 min-w-0">
            <div className="min-w-0 w-full lg:w-auto">
              <label className="block sm:hidden text-[10px] font-bold text-slate-400 mb-0.5 px-0.5">
                {isKm ? "តាមខែ" : "By Month"}
              </label>
              <input
                type="month"
                aria-label={isKm ? "ជ្រើសខែ" : "Filter by month"}
                value={selectedMonth}
                onChange={(e) => {
                  const v = e.target.value;
                  setSelectedMonth(v);
                  setSelectedDate("");
                  setDateMode(v ? "month" : "all");
                }}
                className={`w-full min-w-0 max-w-full lg:w-40 px-2.5 py-2 sm:py-1.5 rounded-xl border text-base sm:text-xs font-semibold outline-none ${
                  dateMode === "month"
                    ? "border-slate-900 dark:border-white bg-slate-900/5 dark:bg-white/10 text-slate-900 dark:text-white"
                    : "border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300"
                }`}
              />
            </div>

            <div className="min-w-0 w-full lg:w-auto">
              <label className="block sm:hidden text-[10px] font-bold text-slate-400 mb-0.5 px-0.5">
                {isKm ? "តាមថ្ងៃ" : "By Date"}
              </label>
              <input
                type="date"
                aria-label={isKm ? "ជ្រើសថ្ងៃ" : "Filter by exact date"}
                value={selectedDate}
                onChange={(e) => {
                  const v = e.target.value;
                  setSelectedDate(v);
                  setSelectedMonth("");
                  setDateMode(v ? "date" : "all");
                }}
                className={`w-full min-w-0 max-w-full lg:w-36 px-2.5 py-2 sm:py-1.5 rounded-xl border text-base sm:text-xs font-semibold outline-none ${
                  dateMode === "date"
                    ? "border-slate-900 dark:border-white bg-slate-900/5 dark:bg-white/10 text-slate-900 dark:text-white"
                    : "border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300"
                }`}
              />
            </div>

            <div className="min-w-0 w-full lg:w-auto lg:max-w-52">
              <label className="block sm:hidden text-[10px] font-bold text-slate-400 mb-0.5 px-0.5">
                {isKm ? "អតិថិជន" : "Customer"}
              </label>
              <select
                aria-label={isKm ? "ជ្រើសអតិថិជន" : "Filter by customer"}
                value={customerFilter}
                onChange={(e) => setCustomerFilter(e.target.value)}
                className="w-full min-w-0 max-w-full px-2.5 py-2 sm:py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-xs font-semibold text-slate-700 dark:text-slate-200 outline-none"
              >
                <option value="all">{isKm ? "អតិថិជនទាំងអស់" : "All Customers"}</option>
                <option value="walkin">{isKm ? "អតិថិជនទូទៅ (Walk-in)" : "Walk-in Customers"}</option>
                {customers.map((c) => (
                  <option key={c.id} value={`id:${c.id}`}>
                    {c.name} {c.phone ? `(${c.phone})` : ""}
                  </option>
                ))}
              </select>
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="inline-flex items-center justify-center gap-1 px-2.5 py-2 sm:py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300 text-xs sm:text-[11px] font-bold cursor-pointer w-full sm:w-auto"
              >
                <FiX size={12} /> {isKm ? "សម្អាត" : "Clear"}
              </button>
            )}
          </div>
        </div>

        {/* Row 3: Live Filtered Period Summary + Sort + Compact/Cards Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 text-[11.5px]">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-bold text-slate-600 dark:text-slate-300">
              {isKm
                ? `បង្ហាញ ${filteredSummary.totalDocs} ឯកសារ`
                : `${filteredSummary.totalDocs} docs`}
            </span>
            <div className="flex flex-wrap items-center gap-2.5 font-extrabold tabular-nums">
              <span className="text-slate-900 dark:text-white">
                {isKm ? "លក់សរុប" : "Total"}: {fmt(filteredSummary.totalUsd)}
              </span>
              <span className="text-emerald-600 dark:text-emerald-400">
                {isKm ? "បានបង់" : "Paid"}: {fmt(filteredSummary.paidUsd)}
              </span>
              <span className={filteredSummary.dueUsd > 0 ? "text-rose-600 dark:text-rose-400" : "text-slate-400"}>
                {isKm ? "នៅខ្វះ" : "Due"}: {fmt(filteredSummary.dueUsd)}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 ml-auto">
            <select
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value);
                setPage(1);
              }}
              className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-[11px] font-bold text-slate-700 dark:text-slate-200 outline-none"
            >
              <option value="newest">{isKm ? "ថ្មីបំផុត" : "Newest"}</option>
              <option value="oldest">{isKm ? "ចាស់បំផុត" : "Oldest"}</option>
              <option value="amount_desc">{isKm ? "ទឹកប្រាក់ខ្ពស់" : "Highest $"}</option>
              <option value="unpaid_first">{isKm ? "នៅជំពាក់មុនគេ" : "Unpaid First"}</option>
            </select>
            <div className="inline-flex rounded-lg bg-slate-200/70 dark:bg-slate-800 p-0.5">
              <button
                type="button"
                onClick={() => setViewMode("compact")}
                title={isKm ? "បញ្ជីខ្លី (ងាយរក)" : "Compact List"}
                className={`p-1.5 rounded-md cursor-pointer transition ${
                  viewMode === "compact"
                    ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                    : "text-slate-500"
                }`}
              >
                <FiList size={13} />
              </button>
              <button
                type="button"
                onClick={() => setViewMode("cards")}
                title={isKm ? "កាតលម្អិត" : "Detailed Cards"}
                className={`p-1.5 rounded-md cursor-pointer transition ${
                  viewMode === "cards"
                    ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                    : "text-slate-500"
                }`}
              >
                <FiGrid size={13} />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Orders List (Compact Scannable List or Detailed Cards + Pagination) */}
      <div className="space-y-2.5">
        {paginatedOrders.length === 0 ? (
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-10 text-center text-xs sm:text-sm text-slate-400">
            {isKm
              ? "មិនទាន់មានសម្រង់តម្លៃ ឬវិក្កយបត្រនៅឡើយទេ។"
              : "No quotations or invoices match your filter."}
          </div>
        ) : (
          paginatedOrders.map((order) => {
            const isQuote = order.doc_type === "quotation";
            const isVoid = order.status === "voided";
            const totalUsd = round2(Number(order.total_usd || 0));
            const paidUsd = round2(Number(order.paid_usd || 0));
            const balUsd = round2(Math.max(0, totalUsd - paidUsd));
            const needsDelivery =
              !isQuote &&
              !isVoid &&
              (order.delivery_status === "pending" || order.delivery_status === "partial");
            const isExpanded = viewMode === "cards" || expandedOrderId === order.id;

            return (
              <div
                key={order.id}
                className={`rounded-2xl bg-white dark:bg-slate-900 border shadow-sm transition ${
                  isVoid
                    ? "border-slate-200 dark:border-slate-800 opacity-60"
                    : isExpanded && viewMode === "compact"
                      ? "border-slate-400 dark:border-slate-600"
                      : "border-slate-200 dark:border-slate-800"
                }`}
              >
                {/* Clickable Compact Header Row */}
                <div
                  role={viewMode === "compact" ? "button" : undefined}
                  tabIndex={viewMode === "compact" ? 0 : undefined}
                  onClick={() => {
                    if (viewMode === "compact") {
                      setExpandedOrderId((prev) => (prev === order.id ? null : order.id));
                    }
                  }}
                  onKeyDown={(e) => {
                    if (viewMode === "compact" && (e.key === "Enter" || e.key === " ")) {
                      e.preventDefault();
                      setExpandedOrderId((prev) => (prev === order.id ? null : order.id));
                    }
                  }}
                  className={`flex flex-wrap items-center justify-between gap-2.5 p-3.5 sm:px-4 ${
                    viewMode === "compact"
                      ? "cursor-pointer hover:bg-slate-50/70 dark:hover:bg-slate-800/30 rounded-2xl"
                      : ""
                  }`}
                >
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                      <span className="font-mono text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
                        {order.id}
                      </span>
                      {!isQuote && isDepotBookingOrder(order) && (
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
                          {isKm ? "ពីការកក់" : "From Booking"}
                        </span>
                      )}
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold ${
                          isVoid
                            ? "bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                            : isQuote
                              ? "bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300"
                              : balUsd <= 0.009
                                ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                                : "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                        }`}
                      >
                        {isVoid
                          ? isKm
                            ? "បានបោះបង់"
                            : "Voided"
                          : isQuote
                            ? isKm
                              ? "សម្រង់តម្លៃ"
                              : "Quotation"
                            : balUsd <= 0.009
                              ? isKm
                                ? "ទូទាត់រួច"
                                : "Paid Full"
                              : isKm
                                ? `នៅខ្វះ ${fmt(balUsd)}`
                                : `Due ${fmt(balUsd)}`}
                      </span>
                      {!isQuote && !isVoid && (
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                            order.delivery_status === "delivered" ||
                            order.delivery_status === "pickup"
                              ? "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                              : order.delivery_status === "partial"
                                ? "bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300"
                                : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200"
                          }`}
                        >
                          {order.delivery_status === "pickup"
                            ? isKm
                              ? "យកនៅដេប៉ូ"
                              : "Pickup"
                            : order.delivery_status === "delivered"
                              ? isKm
                                ? "ដឹកដល់ហើយ"
                                : "Delivered"
                              : order.delivery_status === "partial"
                                ? isKm
                                  ? "បានផ្ញើអ្នកដឹក"
                                  : "Sent to Driver"
                                : isKm
                                  ? "រង់ចាំដឹក"
                                  : "To Deliver"}
                        </span>
                      )}
                    </div>

                    <div className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200 flex flex-wrap items-center gap-x-2">
                      <span>{order.customer_name}</span>
                      {order.customer_phone && (
                        <span className="font-normal text-slate-500 text-xs">
                          • {order.customer_phone}
                        </span>
                      )}
                      <span className="font-normal text-[11px] text-slate-400">
                        • {formatCambodiaDateTime(order.created_at, i18n.language)} •{" "}
                        {(order.items || []).length} {isKm ? "មុខ" : "items"}
                      </span>
                    </div>
                    {isExpanded && order.site_location && (
                      <div className="text-[11px] text-slate-500 inline-flex items-center gap-1">
                        <FiMapPin size={11} className="shrink-0" />
                        <span>{order.site_location}</span>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0 ml-auto">
                    <div className="text-right tabular-nums">
                      <div className="text-sm sm:text-base font-black text-slate-900 dark:text-white">
                        {fmt(totalUsd)}
                      </div>
                      <div className="text-[10.5px] font-semibold text-slate-400">
                        {!isQuote && balUsd > 0.009
                          ? `${isKm ? "បានបង់" : "Paid"}: ${fmt(paidUsd)}`
                          : fmtKHR(totalUsd)}
                      </div>
                    </div>

                    {viewMode === "compact" && (
                      <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() =>
                            printDepotOrderDocument(order, { paper: "A4", depotSettings })
                          }
                          title="Print A4"
                          className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-300 cursor-pointer"
                        >
                          <FiPrinter size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedOrderId((prev) => (prev === order.id ? null : order.id))
                          }
                          className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
                        >
                          {isExpanded ? <FiChevronUp size={14} /> : <FiChevronDown size={14} />}
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Expanded Items + Complete Action Bar */}
                {isExpanded && (
                  <div className="px-3.5 sm:px-4 pb-3.5 sm:pb-4 space-y-3">
                    <div className="flex flex-wrap gap-1.5 text-[11px]">
                      {(order.items || []).slice(0, 8).map((it, i) => (
                        <span
                          key={i}
                          className="px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 font-semibold"
                        >
                          {formatDepotDisplayName(it.name, isKm)}:{" "}
                          <strong>
                            {formatDepotQtyWithUnit(
                              it.qty_ordered,
                              formatDepotUnitLabel(it.sale_unit, isKm),
                            )}
                          </strong>
                        </span>
                      ))}
                      {(order.items || []).length > 8 && (
                        <span className="px-2 py-1 text-slate-400 font-bold">
                          +{order.items.length - 8} {isKm ? "ទៀត" : "more"}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                      {isQuote && !isVoid && (
                        <Button
                          small
                          variant="success"
                          onClick={() => {
                            setConvertQuote(order);
                            setConvertDeposit(String(totalUsd));
                            setConvertMethod("cash");
                            setConvertPickup(false);
                          }}
                        >
                          <FiCheckCircle size={13} />{" "}
                          {isKm ? "បម្លែងជាវិក្កយបត្រលក់" : "Convert to Invoice"}
                        </Button>
                      )}

                      {!isQuote && !isVoid && balUsd > 0.009 && (
                        <Button
                          small
                          variant="success"
                          onClick={() => {
                            setPayModalOrder(order);
                            setPayAmount(String(balUsd));
                            setPayMethod("cash");
                            setPayNote("");
                          }}
                        >
                          <FiDollarSign size={13} /> {isKm ? "ទទួលប្រាក់បន្ថែម" : "Record Payment"}
                        </Button>
                      )}

                      {!isQuote && !isVoid && (
                        <Button
                          small
                          variant="secondary"
                          onClick={() => setDriverSlipOrder(order)}
                          className={
                            needsDelivery
                              ? "!bg-slate-900 hover:!bg-slate-800 !text-white !border-slate-900 dark:!bg-white dark:!text-slate-900 dark:!border-white"
                              : ""
                          }
                        >
                          <FiTruck size={13} />{" "}
                          {isKm ? "ប័ណ្ណផ្ញើអ្នកដឹក" : "Driver Slip"}
                        </Button>
                      )}

                      {needsDelivery && (
                        <Button
                          small
                          variant="secondary"
                          loading={markingDeliveredId === order.id}
                          loadingText={isKm ? "កំពុងរក្សាទុក..." : "Saving..."}
                          onClick={async () => {
                            setMarkingDeliveredId(order.id);
                            const { error } = await depotApi.updateOrderDeliveryStatus(
                              order,
                              "delivered",
                            );
                            setMarkingDeliveredId(null);
                            if (error) {
                              triggerToast?.(error.message || "Update failed", "error");
                              return;
                            }
                            triggerToast?.(
                              isKm ? `បានសម្គាល់ #${order.id} ដឹកដល់ហើយ!` : `Marked #${order.id} delivered!`,
                              "success",
                            );
                            onReload?.(true);
                          }}
                        >
                          <FiCheckCircle size={13} /> {isKm ? "ដឹកដល់ហើយ" : "Delivered"}
                        </Button>
                      )}

                      <Button
                        small
                        variant="secondary"
                        loading={sharingPngId === order.id}
                        loadingText={isKm ? "កំពុងបង្កើត..." : "PNG..."}
                        onClick={() => handleShareOrderPng(order)}
                      >
                        <FiImage size={13} /> {isKm ? "រូបភាព" : "PNG"}
                      </Button>
                      <Button
                        small
                        variant="secondary"
                        onClick={() => handleCopyOrderText(order)}
                        title={
                          isKm
                            ? "ចម្លងសង្ខេបវិក្កយបត្រខ្មែរសម្រាប់ផ្ញើ Messenger / Telegram"
                            : "Copy Khmer invoice text for Messenger / Telegram"
                        }
                      >
                        {copiedTextId === order.id ? (
                          <FiCheck size={13} className="text-emerald-600" />
                        ) : (
                          <FiMessageSquare size={13} />
                        )}{" "}
                        {copiedTextId === order.id
                          ? isKm
                            ? "បានចម្លង"
                            : "Copied"
                          : isKm
                            ? "ចម្លងអត្ថបទ"
                            : "Copy Text"}
                      </Button>
                      <Button
                        small
                        variant="secondary"
                        onClick={() =>
                          printDepotOrderDocument(order, { paper: "A4", depotSettings })
                        }
                      >
                        <FiPrinter size={13} /> A4
                      </Button>
                      <Button
                        small
                        variant="secondary"
                        onClick={() =>
                          printDepotOrderDocument(order, { paper: "A5", depotSettings })
                        }
                      >
                        <FiPrinter size={13} /> A5
                      </Button>
                      <Button
                        small
                        variant="secondary"
                        loading={sendingTgId === order.id}
                        loadingText={isKm ? "កំពុងផ្ញើ..." : "Sending..."}
                        onClick={() => handleSendOrderTelegram(order)}
                      >
                        <FiSend size={13} /> Telegram
                      </Button>
                      <button
                        type="button"
                        onClick={() => openDuplicateBuilder(order)}
                        title={isKm ? "កម្ម៉ង់ម្តងទៀត (ចម្លងវិក្កយបត្រ)" : "Repeat / Duplicate Order"}
                        className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300 cursor-pointer"
                      >
                        <FiCopy size={14} />
                      </button>

                      {!isVoid && !isQuote && (
                        <>
                          <Button
                            small
                            variant="secondary"
                            onClick={() => setReturnOrder(order)}
                            title={isKm ? "សងទំនិញសល់ចូលឃ្លាំង & កាត់បំណុល" : "Return leftover items & restock"}
                          >
                            <FiCornerUpLeft size={13} /> {isKm ? "សងទំនិញ" : "Return"}
                          </Button>
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmState({
                                type: "void",
                                order,
                                title: isKm ? "បោះបង់វិក្កយបត្រ & បង្វិលស្តុក" : "Void & Restock Order",
                                message: isKm
                                  ? `តើអ្នកចង់បោះបង់វិក្កយបត្រ ${order.id} ហើយបង្វិលទំនិញដែលបានដឹកចូលស្តុកវិញមែនទេ?`
                                  : `Void ${order.id} and return any delivered quantities back to Depot stock?`,
                              })
                            }
                            title={isKm ? "បោះបង់ & បង្វិលស្តុក" : "Void & Restock"}
                            className="p-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300 cursor-pointer"
                          >
                            <FiRotateCcw size={14} />
                          </button>
                        </>
                      )}
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmState({
                              type: "delete",
                              order,
                              title: isKm ? "លុបឯកសារជារៀងរហូត" : "Delete Permanently",
                              message: isKm
                                ? `តើអ្នកចង់លុប ${order.id} ចេញពីប្រព័ន្ធមែនទេ?`
                                : `Permanently delete ${order.id}?`,
                            })
                          }
                          className="p-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 dark:bg-rose-500/15 dark:text-rose-400 cursor-pointer"
                        >
                          <FiTrash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}

        {/* Smart Pagination Controls */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between gap-2 pt-2 px-1 text-xs">
            <span className="font-semibold text-slate-500">
              {isKm
                ? `ទំព័រ ${safePage} / ${totalPages} (សរុប ${filteredOrders.length} ឯកសារ)`
                : `Page ${safePage} of ${totalPages} (${filteredOrders.length} docs)`}
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                small
                variant="secondary"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                {isKm ? "« មុន" : "« Prev"}
              </Button>
              <Button
                small
                variant="secondary"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                {isKm ? "បន្ទាប់ »" : "Next »"}
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* NEW QUOTATION / INVOICE BUILDER MODAL */}
      <Modal
        open={builderOpen}
        onClose={() => !savingOrder && setBuilderOpen(false)}
        title={
          docType === "quotation"
            ? isKm
              ? "បង្កើតសម្រង់តម្លៃ — ដេប៉ូ សុខលាង"
              : "New Price Quotation — Sokleang Depot"
            : isKm
              ? "បង្កើតវិក្កយបត្រលក់ — ដេប៉ូ សុខលាង"
              : "New Sales Invoice — Sokleang Depot"
        }
        size="xl"
      >
        <form onSubmit={handleSaveOrder} className="space-y-4 text-xs sm:text-sm">
          {/* Doc Type + Price Tier Row */}
          <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="inline-flex rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700">
              <button
                type="button"
                onClick={() => setDocType("invoice")}
                className={`px-3 py-1.5 text-xs font-bold cursor-pointer ${
                  docType === "invoice"
                    ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                    : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300"
                }`}
              >
                {isKm ? "វិក្កយបត្រលក់" : "Sales Invoice"}
              </button>
              <button
                type="button"
                onClick={() => setDocType("quotation")}
                className={`px-3 py-1.5 text-xs font-bold cursor-pointer ${
                  docType === "quotation"
                    ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                    : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300"
                }`}
              >
                {isKm ? "សម្រង់តម្លៃ" : "Quotation"}
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-bold text-slate-500">
                {isKm ? "កម្រិតតម្លៃ៖" : "Price Tier:"}
              </span>
              {[
                { id: "retail", km: "លក់រាយ", en: "Retail" },
                { id: "contractor", km: "មេជាង", en: "Contractor" },
              ].map((tier) => (
                <button
                  key={tier.id}
                  type="button"
                  onClick={() => handleTierChange(tier.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                    priceTier === tier.id
                      ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                      : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                  }`}
                >
                  {isKm ? tier.km : tier.en}
                </button>
              ))}
            </div>
          </div>

          {/* Smart Saved & History Customer Picker + Contact Info */}
          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5">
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
                  ? "ជ្រើសអតិថិជនចាស់ / ប្រវត្តិ (បំពេញឈ្មោះ លេខទូរស័ព្ទ និងទីតាំងស្វ័យប្រវត្តិ)"
                  : "Saved & History Customer (Auto-fills Name, Phone & Location)"
              }
              onSelectCustomer={(entry) => handleSelectCustomer(entry)}
              onClearCustomer={() => handleSelectCustomer(null)}
              onCustomerSaved={() => onReload?.(true)}
              triggerToast={triggerToast}
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
                  {isKm ? "ឈ្មោះអតិថិជន / មេជាង" : "Customer Name"}
                </label>
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => {
                    setCustomerName(e.target.value);
                    if (selectedCustomerId) setSelectedCustomerId("");
                  }}
                  placeholder={isKm ? "អតិថិជនទូទៅ" : "Walk-in Customer"}
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold outline-none"
                />
              </div>
              <div>
                <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
                  {isKm ? "លេខទូរស័ព្ទ" : "Phone"}
                </label>
                <input
                  type="tel"
                  inputMode="tel"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="012 / 096..."
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 outline-none"
                />
              </div>
            </div>
          </div>

          <CambodiaLocationPicker
            value={siteLocation}
            onChange={setSiteLocation}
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
            defaultProvinceId="prey_veng"
            label={
              isKm
                ? "ទីតាំងដឹកជញ្ជូន / ការដ្ឋាន (ខេត្តព្រៃវែង / ស្រុក / ឃុំ / ភូមិ)"
                : "Delivery / Site Location (Prey Veng / District / Commune / Village)"
            }
          />

          {/* Step 2: Clean Monochrome Material Picker with Category Filter & Custom Item */}
          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="relative flex-1 min-w-44">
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
                      ? "ស្វែងរកសម្ភារៈដើម្បីបន្ថែមចូលវិក្កយបត្រ..."
                      : "Search materials to add..."
                  }
                  className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs outline-none focus:border-slate-900 dark:focus:border-slate-400"
                />
              </div>
              <button
                type="button"
                onClick={() => setBundlesOpen(true)}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white hover:bg-slate-100 dark:bg-slate-900 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer shrink-0 inline-flex items-center gap-1"
              >
                <FiLayers size={13} /> {isKm ? "ឈុតសម្ភារៈ" : "Add Kit"}
              </button>
              <button
                type="button"
                onClick={() => setShowBuilderCustom((v) => !v)}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white hover:bg-slate-100 dark:bg-slate-900 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer shrink-0"
              >
                + {isKm ? "ទំនិញផ្សេង" : "Custom Item"}
              </button>
            </div>

            {showBuilderCustom && (
              <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-500/40 grid grid-cols-2 sm:grid-cols-12 gap-2 items-end text-xs">
                <div className="col-span-2 sm:col-span-4">
                  <label className="block text-[10px] font-bold text-slate-400 mb-0.5">
                    {isKm ? "ឈ្មោះទំនិញ *" : "Item Name *"}
                  </label>
                  <input
                    type="text"
                    value={customLineName}
                    onChange={(e) => setCustomLineName(e.target.value)}
                    onKeyDown={handleCustomLineKeyDown}
                    placeholder={isKm ? "ឧ. ខ្សែភ្លើង / សោ..." : "Item name..."}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-xs font-semibold outline-none"
                  />
                </div>
                <div className="col-span-1 sm:col-span-2">
                  <label className="block text-[10px] font-bold text-slate-400 mb-0.5">
                    {isKm ? "ឯកតា" : "Unit"}
                  </label>
                  <input
                    type="text"
                    list="depot-invoice-custom-units"
                    value={customLineUnit}
                    onChange={(e) => setCustomLineUnit(e.target.value)}
                    onKeyDown={handleCustomLineKeyDown}
                    className="w-full px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-xs font-bold outline-none"
                  />
                  <datalist id="depot-invoice-custom-units">
                    {["ដុំ", "បាវ", "គីឡូ", "ម៉ែត្រ", "ដើម", "កេស", "ប្រអប់", "ដប", "ឡាន", "m³"].map(
                      (u) => (
                        <option key={u} value={u} />
                      ),
                    )}
                  </datalist>
                </div>
                <div className="col-span-1 sm:col-span-2">
                  <label className="block text-[10px] font-bold text-slate-400 mb-0.5">
                    {isKm ? "ចំនួន" : "Qty"}
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0.01"
                    value={customLineQty}
                    onChange={(e) => setCustomLineQty(e.target.value)}
                    onKeyDown={handleCustomLineKeyDown}
                    className="w-full px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-xs font-bold outline-none"
                  />
                </div>
                <div className="col-span-1 sm:col-span-2">
                  <label className="block text-[10px] font-bold text-slate-400 mb-0.5">
                    {isKm ? "តម្លៃ ($)" : "Price ($)"}
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={customLinePrice}
                    onChange={(e) => setCustomLinePrice(e.target.value)}
                    onKeyDown={handleCustomLineKeyDown}
                    placeholder="0.00"
                    className="w-full px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-xs font-bold outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleAddBuilderCustomLine}
                  className="col-span-1 sm:col-span-2 py-2 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-900 font-extrabold text-xs cursor-pointer transition"
                >
                  + {isKm ? "បន្ថែម" : "Add"}
                </button>
              </div>
            )}

            {builderCategories.length > 1 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 custom-scroll">
                <button
                  type="button"
                  onClick={() => setBuilderCatFilter("all")}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap cursor-pointer ${
                    builderCatFilter === "all"
                      ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                      : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                  }`}
                >
                  {isKm ? "ទាំងអស់" : "All"}
                </button>
                {builderCategories.map((c) => (
                  <button
                    key={c.dbValue}
                    type="button"
                    onClick={() => setBuilderCatFilter(c.dbValue)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap cursor-pointer ${
                      builderCatFilter === c.dbValue
                        ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                        : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                    }`}
                  >
                    {isKm ? c.km : c.en}
                  </button>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-48 overflow-y-auto custom-scroll">
              {matchingMaterials.map((m) => {
                const saleOptions = getMaterialSaleOptions(m);
                const cleanName = formatDepotDisplayName(m.name, isKm);
                const cleanBase = formatDepotUnitLabel(m.base_unit, isKm);
                return (
                  <div
                    key={m.id}
                    className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                        {cleanName}
                      </div>
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 whitespace-nowrap shrink-0">
                        {m.stock_qty} {cleanBase}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {saleOptions.slice(0, 4).map((opt) => {
                        const remembered = selectedCustomerId
                          ? lookupContractorRememberedPrice(contractorPriceMemory, {
                              customerId: selectedCustomerId,
                              materialId: m.id,
                              sectionId: opt.id,
                            })
                          : null;
                        const optPrice = remembered
                          ? remembered.priceUsd
                          : priceTier === "contractor"
                            ? opt.contractor_usd
                            : opt.retail_usd;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => addMaterialLine(m, opt.id)}
                            title={
                              remembered
                                ? isKm
                                  ? `តម្លៃមេជាងធ្លាប់ទិញមុន (${remembered.dateKey})`
                                  : `Remembered contractor rate (${remembered.dateKey})`
                                : undefined
                            }
                            className={`px-2 py-1 rounded-lg text-[10.5px] font-bold transition cursor-pointer ${
                              remembered
                                ? "bg-amber-100 hover:bg-amber-200 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200"
                                : "bg-slate-100 hover:bg-slate-900 hover:text-white dark:bg-slate-800 dark:hover:bg-white dark:hover:text-slate-900 text-slate-700 dark:text-slate-200"
                            }`}
                          >
                            +{formatDepotUnitLabel(opt.label, isKm)} • {fmt(optPrice)}
                            {remembered ? (isKm ? " (មុន)" : " (Last)") : ""}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Draft Line Items */}
          {draftLines.length > 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[10.5px] uppercase text-slate-500">
                    <th className="p-2.5">{isKm ? "សម្ភារៈ" : "Material"}</th>
                    <th className="p-2.5">{isKm ? "ឯកតា" : "Unit"}</th>
                    <th className="p-2.5 w-24">{isKm ? "ចំនួន" : "Qty"}</th>
                    <th className="p-2.5 w-28">{isKm ? "តម្លៃ ($)" : "Unit $"}</th>
                    <th className="p-2.5 text-right">{isKm ? "សរុប" : "Total"}</th>
                    <th className="p-2.5 w-8"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {draftLines.map((line, idx) => {
                    const mat = materials.find((m) => m.id === line.material_id);
                    const saleOptions = getMaterialSaleOptions(mat);
                    const activeSectionId = line.section_id || line.unit_mode || "base";
                    const isCalcOpen = calcLineIdx === idx;
                    return (
                      <tr key={`${line.material_id}-${activeSectionId}-${idx}`}>
                        <td className="p-2.5">
                          <div className="font-bold text-slate-900 dark:text-white flex flex-wrap items-center gap-1.5">
                            <span>{formatDepotDisplayName(line.name, isKm)}</span>
                            {(!line.material_id || line.is_custom) && (
                              <>
                                <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300 text-[9.5px] font-extrabold">
                                  {isKm ? "ក្រៅបញ្ជី" : "Custom"}
                                </span>
                                {isAdmin && (
                                  <button
                                    type="button"
                                    onClick={() => setPromoteTarget({ idx, line })}
                                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-slate-900 hover:bg-slate-800 text-white dark:bg-white dark:hover:bg-slate-200 dark:text-slate-900 text-[9.5px] font-extrabold cursor-pointer transition"
                                    title={
                                      isKm
                                        ? "រក្សាទំនិញនេះចូលបញ្ជីស្តុកដេប៉ូអចិន្ត្រៃយ៍"
                                        : "Save this custom item to Depot catalog"
                                    }
                                  >
                                    <FiPlus size={10} />
                                    {isKm ? "ចូលស្តុកដេប៉ូ" : "Save to Catalog"}
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                          {line.spec && (
                            <div className="text-[10px] text-slate-500">{line.spec}</div>
                          )}
                          {line.conversion !== 1 && (
                            <div className="text-[10px] text-amber-600 dark:text-amber-400">
                              = {line.base_qty_ordered} {formatDepotUnitLabel(line.base_unit, isKm)}
                            </div>
                          )}
                          {line.is_below_cost && (
                            <div className="text-[10px] font-bold text-rose-600 flex items-center gap-1 mt-0.5">
                              <FiAlertTriangle size={11} />{" "}
                              {isKm
                                ? `ទាបជាងថ្លៃដើម (${fmt(line.sale_unit_cost_usd)})!`
                                : `Below cost (${fmt(line.sale_unit_cost_usd)})!`}
                            </div>
                          )}
                          {/* Quick Dimension / Area / Cut-Length Calculator */}
                          <button
                            type="button"
                            onClick={() => {
                              if (isCalcOpen) {
                                setCalcLineIdx(null);
                              } else {
                                setCalcLineIdx(idx);
                                setCalcA("");
                                setCalcB("");
                                setCalcC("");
                              }
                            }}
                            className="mt-1 text-[10px] font-bold text-slate-600 dark:text-slate-300 hover:underline cursor-pointer inline-flex items-center gap-1"
                          >
                            <FiSliders size={10} />
                            {isKm ? "គណនាខ្នាត (ទទឹង×បណ្តោយ / សន្លឹក×ម៉ែត្រ)" : "Measure Calc (W×L / Sheets×m)"}
                          </button>
                          {isCalcOpen && (
                            <div className="mt-1.5 p-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center gap-1.5 text-[11px]">
                              <input
                                type="number"
                                step="any"
                                value={calcA}
                                onChange={(e) => setCalcA(e.target.value)}
                                placeholder={isKm ? "សន្លឹក/ទទឹង" : "Qty / W"}
                                className="w-20 px-1.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                              />
                              <span>×</span>
                              <input
                                type="number"
                                step="any"
                                value={calcB}
                                onChange={(e) => setCalcB(e.target.value)}
                                placeholder={isKm ? "ប្រវែង/បណ្តោយ" : "Len / L"}
                                className="w-20 px-1.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                              />
                              <span>×</span>
                              <input
                                type="number"
                                step="any"
                                value={calcC}
                                onChange={(e) => setCalcC(e.target.value)}
                                placeholder={isKm ? "កម្ពស់ (m³)" : "H (opt)"}
                                className="w-18 px-1.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const a = Number(calcA || 0);
                                  const b = Number(calcB || 0);
                                  const c = calcC !== "" ? Number(calcC) : 1;
                                  if (a > 0 && b > 0 && c > 0) {
                                    const computed = round2(a * b * c);
                                    const noteSpec =
                                      calcC !== ""
                                        ? `${a}×${b}×${c} = ${computed}`
                                        : `${a} × ${b} = ${computed}`;
                                    updateLine(idx, {
                                      qty_ordered: computed,
                                      spec: noteSpec,
                                    });
                                    setCalcLineIdx(null);
                                  }
                                }}
                                className="px-2 py-1 rounded bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-bold cursor-pointer"
                              >
                                {isKm ? "ប្រើ" : "Apply"}
                              </button>
                            </div>
                          )}
                        </td>
                        <td className="p-2.5">
                          {saleOptions.length > 1 ? (
                            <select
                              value={activeSectionId}
                              onChange={(e) => updateLine(idx, { section_id: e.target.value })}
                              className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-bold max-w-40"
                            >
                              {saleOptions.map((opt) => (
                                <option key={opt.id} value={opt.id}>
                                  {formatDepotUnitLabel(opt.label, isKm)}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="font-semibold">
                              {formatDepotUnitLabel(line.sale_unit, isKm)}
                            </span>
                          )}
                        </td>
                        <td className="p-2.5">
                          <input
                            type="number"
                            step="any"
                            min="0.01"
                            value={line.qty_ordered}
                            onChange={(e) =>
                              updateLine(idx, { qty_ordered: e.target.value })
                            }
                            className="w-20 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-bold text-center"
                          />
                        </td>
                        <td className="p-2.5">
                          <input
                            type="number"
                            step="any"
                            min="0"
                            value={line.unit_price_usd}
                            onChange={(e) =>
                              updateLine(idx, { unit_price_usd: e.target.value })
                            }
                            className={`w-24 px-2 py-1 rounded-lg border bg-white dark:bg-slate-950 font-bold ${
                              line.is_below_cost
                                ? "border-rose-400 text-rose-600"
                                : "border-slate-200 dark:border-slate-700"
                            }`}
                          />
                        </td>
                        <td className="p-2.5 text-right font-extrabold">
                          {fmt(line.line_total_usd)}
                        </td>
                        <td className="p-2.5 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setDraftLines((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="text-rose-500 hover:text-rose-700 cursor-pointer"
                          >
                            <FiTrash2 size={14} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Totals, Delivery Fee, Deposit & Delivery Mode */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <label className="text-[10.5px] font-bold text-slate-500">
                      {isKm ? "ថ្លៃដឹកជញ្ជូន ($)" : "Delivery Fee ($)"}
                    </label>
                    {matchedZoneBadge && (
                      <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400 truncate max-w-32">
                        Auto: {matchedZoneBadge.zoneLabel}
                      </span>
                    )}
                  </div>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={deliveryFeeUsd}
                    onChange={(e) => {
                      setDeliveryFeeUsd(e.target.value);
                      setMatchedZoneBadge(null);
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
                    {isKm ? "បញ្ចុះតម្លៃ ($)" : "Discount ($)"}
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={discountUsd}
                    onChange={(e) => setDiscountUsd(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-bold"
                  />
                </div>
              </div>

              {docType === "invoice" && (
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="text-[11px] font-extrabold text-slate-700 dark:text-slate-200">
                    {isKm ? "វិធីប្រគល់ទំនិញ" : "Delivery / Pickup"}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setDeliverImmediately(false)}
                      className={`p-2 rounded-xl border text-left text-[11px] font-bold cursor-pointer inline-flex items-center gap-1.5 ${
                        !deliverImmediately
                          ? "bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white"
                          : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                      }`}
                    >
                      <FiTruck size={13} className="shrink-0" />
                      {isKm ? "អ្នកដឹកយកទៅជូន" : "Driver Delivery"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeliverImmediately(true)}
                      className={`p-2 rounded-xl border text-left text-[11px] font-bold cursor-pointer inline-flex items-center gap-1.5 ${
                        deliverImmediately
                          ? "bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white"
                          : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                      }`}
                    >
                      <FiCheckCircle size={13} className="shrink-0" />
                      {isKm ? "យកនៅដេប៉ូផ្ទាល់" : "Depot Pickup"}
                    </button>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
                  {isKm ? "កំណត់ចំណាំវិក្កយបត្រ" : "Notes"}
                </label>
                <input
                  type="text"
                  value={orderNotes}
                  onChange={(e) => setOrderNotes(e.target.value)}
                  placeholder={isKm ? "ឧ. ដឹកជើងទី១ ស្អែកម៉ោង ៨ ព្រឹក..." : "e.g. Trip #1 tomorrow 8 AM..."}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 outline-none"
                />
              </div>
            </div>

            {/* Summary & Deposit Box */}
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex justify-between text-xs">
                <span className="text-slate-500">{isKm ? "សរុបទំនិញ" : "Subtotal"}</span>
                <span className="font-bold">{fmt(builderTotals.subtotalUsd)}</span>
              </div>
              <div className="flex justify-between items-baseline border-t border-slate-200 dark:border-slate-800 pt-2">
                <span className="font-extrabold text-slate-900 dark:text-white">
                  {isKm ? "សរុបរួម" : "Grand Total"}
                </span>
                <div className="text-right">
                  <div className="text-xl font-black text-amber-600 dark:text-amber-400">
                    {fmt(builderTotals.totalUsd)}
                  </div>
                  <div className="text-[11px] font-bold text-slate-400">
                    {fmtKHR(builderTotals.totalUsd)}
                  </div>
                </div>
              </div>

              {docType === "invoice" && (
                <>
                  <div className="space-y-1.5 pt-1 border-t border-slate-200 dark:border-slate-800">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                        {isKm ? "ប្រាក់កក់ / បង់ឥឡូវ ($)" : "Deposit / Paid Now ($)"}
                      </label>
                      <div className="flex gap-1">
                        {[
                          { label: "0%", v: 0 },
                          { label: "50%", v: round2(builderTotals.totalUsd * 0.5) },
                          { label: "100%", v: builderTotals.totalUsd },
                        ].map((q) => (
                          <button
                            key={q.label}
                            type="button"
                            onClick={() => setPaidUsd(String(q.v))}
                            className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] font-bold cursor-pointer"
                          >
                            {q.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={paidUsd}
                        onChange={(e) => setPaidUsd(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-extrabold text-emerald-600"
                      />
                      <select
                        value={paymentMethod}
                        onChange={(e) => setPaymentMethod(e.target.value)}
                        className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold"
                      >
                        <option value="cash">{isKm ? "សាច់ប្រាក់" : "Cash"}</option>
                        <option value="bank">{isKm ? "ABA KHQR / ធនាគារ" : "ABA KHQR / Bank"}</option>
                      </select>
                    </div>
                    {paymentMethod === "bank" && Number(paidUsd || 0) > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setKhqrModal({
                            amountUsd: Number(paidUsd || 0),
                            billNumber: `DP-${Date.now().toString().slice(-6)}`,
                            customerName: customerName.trim() || "Walk-in",
                            onConfirmPaid: () => {
                              triggerToast?.(
                                isKm
                                  ? "បានបញ្ជាក់ KHQR! សូមចុច «រក្សាទុកវិក្កយបត្រ» ដើម្បីបញ្ចប់។"
                                  : "KHQR confirmed! Click Save Sales Invoice to finish.",
                                "success",
                              );
                            },
                          })
                        }
                        className="w-full mt-1.5 py-2 px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-sm cursor-pointer transition"
                      >
                        <FiSmartphone size={14} />{" "}
                        {isKm
                          ? `បង្ហាញ KHQR ស្កេនបង់ (${fmt(Number(paidUsd || 0))})`
                          : `Show Live KHQR (${fmt(Number(paidUsd || 0))})`}
                      </button>
                    )}
                  </div>

                  <div className="flex justify-between text-xs font-extrabold pt-1 text-rose-600 dark:text-rose-400">
                    <span>{isKm ? "នៅខ្វះ (ជំពាក់)" : "Balance Due"}</span>
                    <span>
                      {fmt(builderTotals.balanceDueUsd)} ({fmtKHR(builderTotals.balanceDueUsd)})
                    </span>
                  </div>
                </>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setBuilderOpen(false)}
                  disabled={savingOrder}
                >
                  {isKm ? "បោះបង់" : "Cancel"}
                </Button>
                <Button
                  type="submit"
                  loading={savingOrder}
                  className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
                >
                  {docType === "quotation"
                    ? isKm
                      ? "រក្សាទុកសម្រង់តម្លៃ"
                      : "Save Quotation"
                    : isKm
                      ? "រក្សាទុកវិក្កយបត្រ"
                      : "Save Sales Invoice"}
                </Button>
              </div>
            </div>
          </div>
        </form>
      </Modal>

      {/* RECORD PARTIAL / FULL PAYMENT MODAL */}
      <Modal
        open={Boolean(payModalOrder)}
        onClose={() => !payBusy && setPayModalOrder(null)}
        title={isKm ? "កត់ត្រាការទូទាត់ប្រាក់" : "Record Invoice Payment"}
        subtitle={payModalOrder ? `${payModalOrder.id} • ${payModalOrder.customer_name}` : ""}
        size="sm"
      >
        {payModalOrder && (
          <div className="space-y-3 text-xs sm:text-sm">
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 flex justify-between font-bold text-rose-700 dark:text-rose-300">
              <span>{isKm ? "ប្រាក់នៅខ្វះ" : "Remaining Balance"}</span>
              <span>
                {fmt(
                  Math.max(
                    0,
                    Number(payModalOrder.total_usd || 0) - Number(payModalOrder.paid_usd || 0),
                  ),
                )}
              </span>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {isKm ? "ចំនួនទឹកប្រាក់ទទួល ($ USD)" : "Amount Received ($ USD)"}
              </label>
              <input
                type="number"
                step="any"
                min="0.01"
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-extrabold"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {isKm ? "វិធីទូទាត់" : "Payment Method"}
              </label>
              <select
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-bold"
              >
                <option value="cash">{isKm ? "សាច់ប្រាក់ (Cash)" : "Cash"}</option>
                <option value="bank">{isKm ? "ABA KHQR / ធនាគារ" : "ABA KHQR / Bank"}</option>
              </select>
            </div>
            {payMethod === "bank" && Number(payAmount || 0) > 0 && (
              <button
                type="button"
                onClick={() =>
                  setKhqrModal({
                    amountUsd: Number(payAmount || 0),
                    billNumber: payModalOrder.id,
                    customerName: payModalOrder.customer_name || "",
                    onConfirmPaid: async () => {
                      setPayBusy(true);
                      const { error } = await depotApi.recordPayment({
                        order: payModalOrder,
                        amountUsd: Number(payAmount || 0),
                        paymentMethod: "bank",
                        referenceNote: payNote || "ABA / Bakong KHQR",
                        actorEmail,
                      });
                      setPayBusy(false);
                      if (error) {
                        triggerToast?.(error.message || "Payment failed", "error");
                        return;
                      }
                      setPayModalOrder(null);
                      triggerToast?.(
                        isKm ? "បានកត់ត្រាការបង់ប្រាក់តាម KHQR រួចរាល់!" : "KHQR payment recorded!",
                        "success",
                      );
                      onReload?.(true);
                    },
                  })
                }
                className="w-full py-2 px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-sm cursor-pointer transition"
              >
                <FiSmartphone size={14} />{" "}
                {isKm
                  ? `បង្ហាញ KHQR ស្កេនបង់ (${fmt(Number(payAmount || 0))})`
                  : `Show Live KHQR (${fmt(Number(payAmount || 0))})`}
              </button>
            )}
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {isKm ? "កំណត់ចំណាំ (ជម្រើស)" : "Reference Note"}
              </label>
              <input
                type="text"
                value={payNote}
                onChange={(e) => setPayNote(e.target.value)}
                placeholder={isKm ? "ឧ. វេរ ABA លើកទី ២" : "e.g. ABA transfer #2"}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setPayModalOrder(null)} disabled={payBusy}>
                {isKm ? "បោះបង់" : "Cancel"}
              </Button>
              <Button
                variant="success"
                loading={payBusy}
                loadingText={isKm ? "កំពុងរក្សាទុក..." : "Recording..."}
                onClick={async () => {
                  setPayBusy(true);
                  const { error } = await depotApi.recordPayment({
                    order: payModalOrder,
                    amountUsd: Number(payAmount || 0),
                    paymentMethod: payMethod,
                    referenceNote: payNote,
                    actorEmail,
                  });
                  setPayBusy(false);
                  if (error) {
                    triggerToast?.(error.message || "Payment failed", "error");
                    return;
                  }
                  setPayModalOrder(null);
                  triggerToast?.(
                    isKm ? "បានកត់ត្រាការបង់ប្រាក់រួចរាល់!" : "Payment recorded!",
                    "success",
                  );
                  onReload?.(true);
                }}
              >
                {isKm ? "បញ្ជាក់ការបង់ប្រាក់" : "Confirm Payment"}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* CONVERT QUOTATION TO INVOICE MODAL */}
      <Modal
        open={Boolean(convertQuote)}
        onClose={() => !convertBusy && setConvertQuote(null)}
        title={isKm ? "បម្លែងសម្រង់តម្លៃទៅជាវិក្កយបត្រលក់" : "Convert Quotation to Invoice"}
        subtitle={convertQuote ? `${convertQuote.id} • ${fmt(convertQuote.total_usd)}` : ""}
        size="sm"
      >
        {convertQuote && (
          <div className="space-y-3 text-xs sm:text-sm">
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {isKm ? "ប្រាក់កក់ / បង់ឥឡូវ ($)" : "Deposit / Paid Now ($)"}
              </label>
              <input
                type="number"
                step="any"
                min="0"
                value={convertDeposit}
                onChange={(e) => setConvertDeposit(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-extrabold"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {isKm ? "វិធីទូទាត់" : "Payment Method"}
              </label>
              <select
                value={convertMethod}
                onChange={(e) => setConvertMethod(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-bold"
              >
                <option value="cash">{isKm ? "សាច់ប្រាក់" : "Cash"}</option>
                <option value="bank">{isKm ? "ABA KHQR / ធនាគារ" : "ABA KHQR / Bank"}</option>
              </select>
            </div>
            {convertMethod === "bank" && Number(convertDeposit || 0) > 0 && (
              <button
                type="button"
                onClick={() =>
                  setKhqrModal({
                    amountUsd: Number(convertDeposit || 0),
                    billNumber: convertQuote.id,
                    customerName: convertQuote.customer_name || "",
                    onConfirmPaid: async () => {
                      setConvertBusy(true);
                      const { error } = await depotApi.convertQuotationToInvoice(convertQuote, {
                        paidUsd: Number(convertDeposit || 0),
                        paymentMethod: "bank",
                        deliverImmediately: convertPickup,
                        actorEmail,
                      });
                      setConvertBusy(false);
                      if (error) {
                        triggerToast?.(error.message || "Conversion failed", "error");
                        return;
                      }
                      setConvertQuote(null);
                      triggerToast?.(
                        isKm ? "បានបម្លែងជាវិក្កយបត្រ & ទទួលប្រាក់ KHQR!" : "Converted with KHQR!",
                        "success",
                      );
                      onReload?.(true);
                    },
                  })
                }
                className="w-full py-2 px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-sm cursor-pointer transition"
              >
                <FiSmartphone size={14} />{" "}
                {isKm
                  ? `បង្ហាញ KHQR កក់ប្រាក់ (${fmt(Number(convertDeposit || 0))})`
                  : `Show Live KHQR (${fmt(Number(convertDeposit || 0))})`}
              </button>
            )}
            <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
              <input
                type="checkbox"
                checked={convertPickup}
                onChange={(e) => setConvertPickup(e.target.checked)}
                className="accent-amber-600"
              />
              {isKm
                ? "អតិថិជនយកទំនិញឥឡូវនេះ (កាត់ស្តុកភ្លាមៗ)"
                : "Customer picks up all items immediately (deduct stock now)"}
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setConvertQuote(null)} disabled={convertBusy}>
                {isKm ? "បោះបង់" : "Cancel"}
              </Button>
              <Button
                variant="success"
                loading={convertBusy}
                loadingText={isKm ? "កំពុងបម្លែង..." : "Converting..."}
                onClick={async () => {
                  setConvertBusy(true);
                  const { error } = await depotApi.convertQuotationToInvoice(convertQuote, {
                    paidUsd: Number(convertDeposit || 0),
                    paymentMethod: convertMethod,
                    deliverImmediately: convertPickup,
                    actorEmail,
                  });
                  setConvertBusy(false);
                  if (error) {
                    triggerToast?.(error.message || "Conversion failed", "error");
                    return;
                  }
                  setConvertQuote(null);
                  triggerToast?.(
                    isKm ? "បានបម្លែងជាវិក្កយបត្រលក់រួចរាល់!" : "Converted to sales invoice!",
                    "success",
                  );
                  onReload?.(true);
                }}
              >
                {isKm ? "បញ្ជាក់ការលក់" : "Confirm Sale"}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Confirm Void / Delete */}
      <ConfirmModal
        open={Boolean(confirmState)}
        onClose={() => !confirmBusy && setConfirmState(null)}
        title={confirmState?.title || ""}
        subtitle={confirmState?.order?.id || ""}
        message={confirmState?.message || ""}
        confirmLabel={isKm ? "បញ្ជាក់" : "Confirm"}
        cancelLabel={isKm ? "បោះបង់" : "Cancel"}
        loading={confirmBusy}
        onConfirm={async () => {
          if (!confirmState?.order) return;
          setConfirmBusy(true);
          const { error } =
            confirmState.type === "void"
              ? await depotApi.voidOrder(confirmState.order, actorEmail)
              : await depotApi.deleteOrder(confirmState.order.id);
          setConfirmBusy(false);
          if (error) {
            triggerToast?.(error.message || "Action failed", "error");
            return;
          }
          setConfirmState(null);
          triggerToast?.(
            confirmState.type === "void"
              ? isKm
                ? "បានបោះបង់វិក្កយបត្រ និងបង្វិលស្តុកវិញ!"
                : "Order voided & stock returned!"
              : isKm
                ? "បានលុបឯកសាររួចរាល់!"
                : "Document deleted!",
            "success",
          );
          onReload?.(true);
        }}
      />

      {/* Prey Veng District Delivery Zone Fees Modal */}
      <DepotZoneFeesModal
        open={zonesModalOpen}
        onClose={() => setZonesModalOpen(false)}
        deliveryZones={deliveryZones}
        actorEmail={actorEmail}
        onSaved={onZonesUpdated}
        triggerToast={triggerToast}
      />

      {/* Live ABA / Bakong KHQR Payment Modal */}
      <DepotKhqrModal
        open={Boolean(khqrModal)}
        onClose={() => setKhqrModal(null)}
        amountUsd={khqrModal?.amountUsd || 0}
        billNumber={khqrModal?.billNumber || ""}
        customerName={khqrModal?.customerName || ""}
        depotSettings={depotSettings}
        onConfirmPaid={khqrModal?.onConfirmPaid}
        triggerToast={triggerToast}
      />

      {/* 1-Tap Driver Pick-List Receipt Modal */}
      <DriverPickListModal
        open={Boolean(driverSlipOrder)}
        onClose={() => setDriverSlipOrder(null)}
        order={driverSlipOrder}
        depotSettings={depotSettings}
        onOrderUpdated={() => onReload?.(true)}
        triggerToast={triggerToast}
      />

      {/* Lazy-Loaded Material Return / Credit Note Modal */}
      {returnOrder && (
        <Suspense fallback={null}>
          <DepotReturnModal
            open={Boolean(returnOrder)}
            onClose={() => setReturnOrder(null)}
            order={returnOrder}
            depotSettings={depotSettings}
            actorEmail={actorEmail}
            onSuccess={() => onReload?.(true)}
            triggerToast={triggerToast}
          />
        </Suspense>
      )}

      {/* Lazy-Loaded Driver COD Reconciliation Modal */}
      {codOpen && (
        <Suspense fallback={null}>
          <DepotDriverCodModal
            open={codOpen}
            onClose={() => setCodOpen(false)}
            deliveries={deliveries}
            orders={orders}
            payments={payments}
            depotSettings={depotSettings}
            actorEmail={actorEmail}
            onReload={onReload}
            triggerToast={triggerToast}
          />
        </Suspense>
      )}

      {/* Lazy-Loaded Material Bundles / Project Kits Modal */}
      {bundlesOpen && (
        <Suspense fallback={null}>
          <DepotBundlesModal
            open={bundlesOpen}
            onClose={() => setBundlesOpen(false)}
            materials={materials}
            priceTier={priceTier}
            contractorId={selectedCustomerId || null}
            contractorPriceMemory={contractorPriceMemory}
            isAdmin={isAdmin}
            actorEmail={actorEmail}
            onApplyLines={handleApplyBundleLines}
            triggerToast={triggerToast}
          />
        </Suspense>
      )}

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
