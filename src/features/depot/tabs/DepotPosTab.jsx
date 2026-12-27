import { useState, useMemo, useEffect, useRef, lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import {
  FiSearch,
  FiShoppingCart,
  FiTrash2,
  FiPlus,
  FiMinus,
  FiCheckCircle,
  FiPrinter,
  FiImage,
  FiTruck,
  FiSmartphone,
  FiLayers,
  FiX,
  FiPause,
  FiPlay,
  FiBluetooth,
  FiEdit3,
  FiCamera,
  FiWifiOff,
  FiRefreshCw,
  FiPackage,
  FiDollarSign,
  FiFileText,
  FiClock,
  FiCopy,
  FiCheck,
  FiRotateCcw,
} from "react-icons/fi";
import Button from "../../../shared/components/ui/Button";
import Modal from "../../../shared/components/ui/Modal";
import CambodiaLocationPicker from "../components/CambodiaLocationPicker";
import DepotCustomerPicker from "../components/DepotCustomerPicker";
import DepotKhqrModal from "../modals/DepotKhqrModal";
import DriverPickListModal from "../modals/DriverPickListModal";

const BarcodeScanner = lazy(() => import("../../../shared/components/scanner/BarcodeScanner"));
const DepotShiftDrawerModal = lazy(() => import("../modals/DepotShiftDrawerModal"));
const DepotBundlesModal = lazy(() => import("../modals/DepotBundlesModal"));
const DepotMaterialInspectorModal = lazy(() => import("../modals/DepotMaterialInspectorModal"));
import {
  buildContractorPriceMemory,
  buildReorderCartLines,
  computeDepotLineItem,
  computeDepotOrderTotals,
  createCustomDepotLineItem,
  findCustomerLastReorderableOrder,
  formatDepotDisplayName,
  formatDepotUnitLabel,
  getDepotStockHealth,
  getMaterialSaleOptions,
  lookupContractorRememberedPrice,
  lookupDeliveryZoneFee,
  parseDepotNumber,
  resolveCustomerPersonalDeliveryFee,
  round2,
} from "../utils/depot";
import {
  DEPOT_CATEGORIES,
  getDepotCategorySearchString,
} from "../data/depotCategories";
import {
  formatDepotOrderPlainText,
  printDepotOrderDocument,
  shareOrDownloadDepotOrderImage,
} from "../utils/printer/invoices";
import {
  printDepotPosReceipt,
  printDepotPosReceiptBluetooth,
} from "../utils/printer/posReceipts";
import {
  connectBluetoothPrinter,
  getPrinterStatus,
  isWebBluetoothSupported,
} from "../../../shared/utils/thermalPrinter";
import {
  computeBillTotals,
  fmt,
  fmtKHR,
  getRuntimeExchangeRate,
} from "../../../shared/utils/currency";
import { normalizeImageUrl } from "../../mart/utils/product";
import {
  depotApi,
  loadDepotOfflinePosQueue,
  loadLocalDepotShift,
} from "../services/depotApi";

const HELD_CARTS_KEY = "sokleang_depot_held_carts_v1";

function loadHeldCarts() {
  try {
    const raw = JSON.parse(localStorage.getItem(HELD_CARTS_KEY) || "[]");
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function saveHeldCarts(list) {
  try {
    localStorage.setItem(HELD_CARTS_KEY, JSON.stringify((list || []).slice(0, 8)));
  } catch {
    // Ignore storage error
  }
}

/**
 * Fast Mobile-First Counter POS for Sokleang Construction & Hardware Depot.
 * Features:
 * - 1-tap fractional weight/unit buttons (1 Kham 100g / 0.5 Kg / 1 Kg / Buckets / Rolls)
 * - Quick Custom Item (+ ទំនិញផ្សេង) for one-off items not yet in catalog
 * - Hold / Park Cart (ផ្អាកកន្ត្រក) so walk-in customers don't interrupt big contractor orders
 * - Wireless Bluetooth ESC/POS thermal receipt printing + 80mm system print + PNG + KHQR
 * - Native smartphone Catalog / Cart tab toggle + floating Checkout bar
 */
export default function DepotPosTab({
  materials = [],
  customers = [],
  orders = [],
  payments = [],
  expenses = [],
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

  // Mobile pane toggle ("catalog" | "cart") — on desktop (lg+) both panes show side-by-side!
  const [mobileView, setMobileView] = useState("catalog");

  const [search, setSearch] = useState("");
  const [catFilter, setCatFilter] = useState("all");
  const [priceTier, setPriceTier] = useState("retail");

  // Cart & checkout state
  const [cart, setCart] = useState([]);
  const [heldCarts, setHeldCarts] = useState(() => loadHeldCarts());
  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [needsDelivery, setNeedsDelivery] = useState(false);
  const [siteLocation, setSiteLocation] = useState("");
  const [deliveryFeeUsd, setDeliveryFeeUsd] = useState("0");
  const [personalFeeBadge, setPersonalFeeBadge] = useState(null);
  const [discountUsd, setDiscountUsd] = useState("0");
  const [paymentMethod, setPaymentMethod] = useState("cash"); // "cash" | "bank" | "credit"
  const [tenderedUsd, setTenderedUsd] = useState("");
  const [tenderedKhr, setTenderedKhr] = useState("");
  const [creditDepositUsd, setCreditDepositUsd] = useState("0");
  const [notes, setNotes] = useState("");
  const [checkingOut, setCheckingOut] = useState(false);

  // Quick Custom Item modal
  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [customName, setCustomName] = useState("");
  const [customUnit, setCustomUnit] = useState("ដុំ");
  const [customQty, setCustomQty] = useState("1");
  const [customPrice, setCustomPrice] = useState("");

  // Wireless Bluetooth Thermal Printer state
  const [btStatus, setBtStatus] = useState(() => getPrinterStatus());
  const [btBusy, setBtBusy] = useState(false);
  const btSupported = isWebBluetoothSupported();

  // Post-sale & payment modals (stable KHQR session prevents billNumber redrawing mid-scan!)
  const [khqrSession, setKhqrSession] = useState(null); // { billNumber, amountUsd, mode: "bank" | "credit_deposit" }
  const [completedSale, setCompletedSale] = useState(null);
  const [driverSlipOrder, setDriverSlipOrder] = useState(null);
  const [sharingPng, setSharingPng] = useState(false);
  const [copiedSaleText, setCopiedSaleText] = useState(false);
  const [inspectingMatId, setInspectingMatId] = useState(null);

  const inspectingMat = useMemo(
    () => materials.find((m) => m.id === inspectingMatId) || null,
    [materials, inspectingMatId],
  );
  const [shiftModalOpen, setShiftModalOpen] = useState(false);
  const [bundlesOpen, setBundlesOpen] = useState(false);
  const [hasOpenShift, setHasOpenShift] = useState(() => Boolean(loadLocalDepotShift()));

  const contractorPriceMemory = useMemo(() => buildContractorPriceMemory(orders), [orders]);

  useEffect(() => {
    const syncShift = () => setHasOpenShift(Boolean(loadLocalDepotShift()));
    window.addEventListener("depot-shift-changed", syncShift);
    return () => window.removeEventListener("depot-shift-changed", syncShift);
  }, []);

  // Fast Smartphone Camera Barcode Scanner (lazy-loaded!)
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scanNotice, setScanNotice] = useState("");
  const scanNoticeTimerRef = useRef(null);

  // Offline Sales Queue + Auto-Sync when network returns
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === "undefined" ? true : navigator.onLine !== false,
  );
  const [offlineQueue, setOfflineQueue] = useState(() => loadDepotOfflinePosQueue());
  const [syncingOffline, setSyncingOffline] = useState(false);
  const syncingOfflineRef = useRef(false);
  const checkoutLockRef = useRef(false);

  const handleSyncOfflineQueue = async (silent = false) => {
    if (syncingOfflineRef.current) return;
    const current = loadDepotOfflinePosQueue();
    if (!current.length) {
      setOfflineQueue([]);
      return;
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      if (!silent) {
        triggerToast?.(
          isKm
            ? "មិនទាន់មានអ៊ីនធឺណិតទេ — វិក្កយបត្រត្រូវបានរក្សាទុកសុវត្ថិភាពក្នុងម៉ាស៊ីន!"
            : "Still offline — queued sales remain safely stored on this device.",
          "warning",
        );
      }
      return;
    }
    syncingOfflineRef.current = true;
    setSyncingOffline(true);
    try {
      const res = await depotApi.flushOfflinePosQueue(actorEmail);
      setOfflineQueue(loadDepotOfflinePosQueue());
      if (res.synced > 0) {
        triggerToast?.(
          isKm
            ? `បាន Sync វិក្កយបត្រ Offline ចំនួន ${res.synced} ចូលប្រព័ន្ធរួចរាល់!`
            : `Synced ${res.synced} offline sale(s) to Supabase!`,
          "success",
        );
        onReload?.(true);
      } else if (!silent && res.remaining > 0) {
        triggerToast?.(
          isKm
            ? `នៅសល់វិក្កយបត្រ ${res.remaining} មិនទាន់ Sync បាន — សូមពិនិត្យអ៊ីនធឺណិតម្តងទៀត`
            : `${res.remaining} sale(s) still waiting for connection`,
          "warning",
        );
      }
    } finally {
      syncingOfflineRef.current = false;
      setSyncingOffline(false);
    }
  };

  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      const q = loadDepotOfflinePosQueue();
      setOfflineQueue(q);
      if (q.length > 0) {
        handleSyncOfflineQueue(true);
      }
    };
    const onOffline = () => setIsOnline(false);
    const onQueueChange = () => setOfflineQueue(loadDepotOfflinePosQueue());

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener("depot-offline-queue-changed", onQueueChange);

    if (
      typeof navigator !== "undefined" &&
      navigator.onLine !== false &&
      loadDepotOfflinePosQueue().length > 0
    ) {
      handleSyncOfflineQueue(true);
    }

    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("depot-offline-queue-changed", onQueueChange);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actorEmail]);

  useEffect(() => {
    return () => {
      if (scanNoticeTimerRef.current) clearTimeout(scanNoticeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const onStatus = (ev) => {
      setBtStatus(ev?.detail || getPrinterStatus());
    };
    window.addEventListener("thermal-printer-changed", onStatus);
    return () => window.removeEventListener("thermal-printer-changed", onStatus);
  }, []);

  const inCartQtyByMat = useMemo(() => {
    const map = new Map();
    for (const l of cart) {
      if (!l.material_id) continue;
      map.set(l.material_id, round2((map.get(l.material_id) || 0) + Number(l.qty_ordered || 0)));
    }
    return map;
  }, [cart]);

  const activeCategories = useMemo(() => {
    const present = new Set(materials.map((m) => m.category).filter(Boolean));
    return DEPOT_CATEGORIES.filter((c) => present.has(c.dbValue));
  }, [materials]);

  const filteredMaterials = useMemo(() => {
    const q = search.trim().toLowerCase();
    return materials.filter((m) => {
      if (m.is_active === false) return false;
      if (catFilter !== "all" && m.category !== catFilter) return false;
      if (!q) return true;
      const hay = [
        m.name,
        m.sku,
        m.spec,
        m.brand,
        m.base_unit,
        getDepotCategorySearchString(m.category),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [materials, search, catFilter]);

  const addToCart = (mat, sectionId = null) => {
    if (!mat) return;
    const options = getMaterialSaleOptions(mat);
    const chosen =
      (sectionId && options.find((o) => String(o.id) === String(sectionId))) || options[0];
    const targetSecId = chosen?.id || "base";
    const targetMode = chosen?.isCustom ? chosen.id : targetSecId;
    const remembered = selectedCustomerId
      ? lookupContractorRememberedPrice(contractorPriceMemory, {
          customerId: selectedCustomerId,
          materialId: mat.id,
          sectionId: targetSecId,
        })
      : null;

    setCart((prev) => {
      const idx = prev.findIndex(
        (l) =>
          l.material_id === mat.id &&
          String(l.section_id || l.unit_mode) === String(targetSecId),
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
      const nextLine = computeDepotLineItem({
        material: mat,
        unitMode: targetMode,
        sectionId: targetSecId,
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
    setCart((prev) => {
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
    setMobileView("cart");
  };

  const openCustomItemModal = (prefillName = "") => {
    setCustomName(prefillName);
    setCustomUnit("ដុំ");
    setCustomQty("1");
    setCustomPrice("");
    setCustomModalOpen(true);
  };

  const handleAddCustomItem = (e) => {
    e.preventDefault();
    if (!customName.trim()) {
      triggerToast?.(isKm ? "សូមបញ្ចូលឈ្មោះទំនិញ!" : "Item name is required!", "warning");
      return;
    }
    const line = createCustomDepotLineItem({
      name: customName,
      unit: customUnit,
      qty: Number(customQty || 1),
      priceUsd: Number(customPrice || 0),
    });
    setCart((prev) => [...prev, line]);
    setCustomModalOpen(false);
    triggerToast?.(
      isKm ? `បានបន្ថែម "${line.name}" ចូលកន្ត្រក!` : `Added "${line.name}" to cart!`,
      "success",
    );
  };

  const handleBarcodeScanned = (rawCode) => {
    const clean = String(rawCode || "").trim();
    if (!clean) return;
    const lower = clean.toLowerCase();

    const exactSku = materials.find(
      (m) => m.is_active !== false && m.sku && String(m.sku).trim().toLowerCase() === lower,
    );
    const partialMatch =
      exactSku ||
      materials.find(
        (m) =>
          m.is_active !== false &&
          ((m.sku && String(m.sku).toLowerCase().includes(lower)) ||
            String(m.name || "").toLowerCase() === lower),
      );

    if (partialMatch) {
      addToCart(partialMatch);
      const unitP =
        priceTier === "contractor"
          ? Number(partialMatch.contractor_price_usd || partialMatch.retail_price_usd || 0)
          : Number(partialMatch.retail_price_usd || 0);
      const msg = `✓ +1 ${partialMatch.name} (${fmt(unitP)})`;
      setScanNotice(msg);
      if (scanNoticeTimerRef.current) clearTimeout(scanNoticeTimerRef.current);
      scanNoticeTimerRef.current = setTimeout(() => setScanNotice(""), 2200);
      triggerToast?.(msg, "success");
      return;
    }

    // Not found in catalog: close scanner, prefill search so user can 1-tap "+ Custom Item"
    setScannerOpen(false);
    setScanNotice("");
    setSearch(clean);
    setCatFilter("all");
    setMobileView("catalog");
    triggerToast?.(
      isKm
        ? `រកមិនឃើញកូដ "${clean}" ក្នុងបញ្ជីស្តុកទេ — អាចចុច «+ ទំនិញផ្សេង» ដើម្បីលក់ភ្លាមៗ!`
        : `Barcode "${clean}" not in catalog — tap "+ Custom Item" to sell immediately.`,
      "warning",
    );
  };

  const handleSearchKeyDown = (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const q = search.trim().toLowerCase();
    if (!q) return;
    const exactSku = materials.find(
      (m) => m.sku && String(m.sku).trim().toLowerCase() === q,
    );
    if (exactSku) {
      addToCart(exactSku);
      setSearch("");
      return;
    }
    if (filteredMaterials.length === 1) {
      addToCart(filteredMaterials[0]);
      setSearch("");
    }
  };

  const handleTierSwitch = (nextTier) => {
    setPriceTier(nextTier);
    setCart((prev) =>
      prev.map((line) => {
        if (!line.material_id || line.is_custom) return line;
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

  const handleSelectCustomer = (custOrId) => {
    const cust =
      custOrId && typeof custOrId === "object"
        ? custOrId
        : customers.find((c) => String(c.id) === String(custOrId));
    if (cust) {
      const nextId = cust.id ? String(cust.id) : "";
      setSelectedCustomerId(nextId);
      setCustomerName(cust.name || "");
      setCustomerPhone(cust.phone || "");
      setSiteLocation(cust.site_location || "");
      const nextTier = cust.customer_type === "contractor" ? "contractor" : "retail";
      setPriceTier(nextTier);
      setCart((prev) =>
        prev.map((line) => {
          if (!line.material_id || line.is_custom) return line;
          const mat = materials.find((m) => m.id === line.material_id);
          if (!mat) return line;
          const remembered = cust.id
            ? lookupContractorRememberedPrice(contractorPriceMemory, {
                customerId: cust.id,
                materialId: mat.id,
                sectionId: line.section_id || line.unit_mode || "base",
              })
            : null;
          const updated = computeDepotLineItem({
            material: mat,
            unitMode: line.unit_mode,
            sectionId: line.section_id,
            qty: line.qty_ordered,
            priceTier: nextTier,
            customUnitPrice: remembered ? remembered.priceUsd : null,
          });
          if (remembered) updated.remembered_rate = remembered.priceUsd;
          return updated;
        }),
      );
      const personalFee = resolveCustomerPersonalDeliveryFee({
        customer: cust,
        orders,
        customerId: cust.id,
        name: cust.name,
        phone: cust.phone,
      });
      if (personalFee) {
        setDeliveryFeeUsd(String(personalFee.feeUsd));
        setPersonalFeeBadge(personalFee);
      } else {
        setPersonalFeeBadge(null);
        if (cust.site_location) {
          const z = lookupDeliveryZoneFee(deliveryZones, { addressText: cust.site_location });
          if (z.matchedKey !== "other") setDeliveryFeeUsd(String(z.feeUsd));
        }
      }
    } else {
      setSelectedCustomerId("");
      setCustomerName("");
      setCustomerPhone("");
      setSiteLocation("");
      setPersonalFeeBadge(null);
    }
  };

  const lastCustomerOrder = useMemo(
    () =>
      findCustomerLastReorderableOrder(orders, {
        customerId: selectedCustomerId || null,
        name: customerName,
        phone: customerPhone,
      }),
    [orders, selectedCustomerId, customerName, customerPhone],
  );

  const handleReorderLastOrder = () => {
    if (!lastCustomerOrder) return;
    const lines = buildReorderCartLines(lastCustomerOrder, materials, {
      priceTier,
      contractorPriceMemory,
      customerId: selectedCustomerId || null,
    });
    if (!lines.length) {
      triggerToast?.(
        isKm ? "មិនមានមុខទំនិញក្នុងវិក្កយបត្រមុនទេ!" : "No reorderable items in last order!",
        "warning",
      );
      return;
    }
    setCart(lines);
    setMobileView("cart");
    triggerToast?.(
      isKm
        ? `បានផ្ទុកទំនិញ ${lines.length} មុខ ពីវិក្កយបត្រមុន (#${lastCustomerOrder.id}) — អាចកែចំនួន ឬគិតលុយភ្លាម!`
        : `Loaded ${lines.length} item(s) from last order (#${lastCustomerOrder.id}) — adjust qty or checkout!`,
      "success",
    );
  };

  // Handle 1-tap "Quick POS" launched directly from Customers Directory
  const selectCustRef = useRef(handleSelectCustomer);
  selectCustRef.current = handleSelectCustomer;
  useEffect(() => {
    if (!prefillCustomer?.customer) return;
    selectCustRef.current?.(prefillCustomer.customer);
    if (prefillCustomer.customer.site_location) {
      setNeedsDelivery(true);
    }
    onPrefillConsumed?.();
  }, [prefillCustomer, onPrefillConsumed]);

  const updateCartLine = (idx, patch, { removeIfZero = false } = {}) => {
    setCart((prev) =>
      prev
        .map((line, i) => {
          if (i !== idx) return line;
          const rawQty =
            patch.qty_ordered !== undefined ? patch.qty_ordered : line.qty_ordered;
          const nextQty = rawQty === "" ? 0 : Math.max(0, parseDepotNumber(rawQty, 0));
          if (removeIfZero && nextQty <= 0) return null;

          // Custom one-off item (not linked to catalog material)
          if (!line.material_id || line.is_custom) {
            const rawPrice =
              patch.unit_price_usd !== undefined ? patch.unit_price_usd : line.unit_price_usd;
            const nextPrice = rawPrice === "" ? 0 : Math.max(0, parseDepotNumber(rawPrice, 0));
            return {
              ...line,
              qty_ordered: rawQty === "" ? "" : round2(nextQty),
              base_qty_ordered: round2(nextQty),
              unit_price_usd: rawPrice === "" ? "" : nextPrice,
              line_total_usd: round2(nextQty * nextPrice),
            };
          }

          const mat = materials.find((m) => m.id === line.material_id);
          if (!mat) return line;
          const nextSecId = patch.section_id ?? line.section_id ?? line.unit_mode;
          const secChanged =
            patch.section_id !== undefined &&
            String(patch.section_id) !== String(line.section_id ?? line.unit_mode);
          const rawPrice =
            patch.unit_price_usd !== undefined
              ? patch.unit_price_usd
              : secChanged
                ? null
                : line.unit_price_usd;
          const computed = computeDepotLineItem({
            material: mat,
            unitMode: nextSecId,
            sectionId: nextSecId,
            qty: nextQty,
            priceTier,
            customUnitPrice: rawPrice === "" ? 0 : rawPrice,
          });
          return {
            ...computed,
            ...(rawQty === "" ? { qty_ordered: "" } : {}),
            ...(rawPrice === "" ? { unit_price_usd: "" } : {}),
          };
        })
        .filter(Boolean),
    );
  };

  const exchangeRate = getRuntimeExchangeRate();

  const orderTotals = useMemo(() => {
    const rawTotals = computeDepotOrderTotals({
      items: cart,
      discountUsd: Number(discountUsd || 0),
      deliveryFeeUsd: needsDelivery ? Number(deliveryFeeUsd || 0) : 0,
      paidUsd: 0,
      exchangeRate,
    });
    const effectivePaid =
      paymentMethod === "credit"
        ? Math.min(rawTotals.totalUsd, Math.max(0, round2(Number(creditDepositUsd || 0))))
        : rawTotals.totalUsd;
    return {
      ...rawTotals,
      paidUsd: effectivePaid,
      balanceDueUsd: round2(Math.max(0, rawTotals.totalUsd - effectivePaid)),
    };
  }, [cart, discountUsd, needsDelivery, deliveryFeeUsd, paymentMethod, creditDepositUsd, exchangeRate]);

  const cashCalc = useMemo(() => {
    return computeBillTotals({
      items: [{ price: orderTotals.totalUsd, qty: 1 }],
      exchangeRate,
      tenderedUsd: Number(tenderedUsd || 0),
      tenderedKhr: Number(tenderedKhr || 0),
      paymentMethod: paymentMethod === "cash" ? "cash" : "bank",
    });
  }, [orderTotals.totalUsd, exchangeRate, tenderedUsd, tenderedKhr, paymentMethod]);

  const resetCart = () => {
    setCart([]);
    setSelectedCustomerId("");
    setCustomerName("");
    setCustomerPhone("");
    setNeedsDelivery(false);
    setSiteLocation("");
    setDeliveryFeeUsd("0");
    setDiscountUsd("0");
    setPaymentMethod("cash");
    setTenderedUsd("");
    setTenderedKhr("");
    setCreditDepositUsd("0");
    setNotes("");
    setMobileView("catalog");
  };

  // Hold / Park current cart so walk-in customers can be checked out immediately
  const handleParkCart = () => {
    if (!cart.length) return;
    const entry = {
      id: `hold-${Date.now()}`,
      savedAt: new Date().toISOString(),
      label: customerName.trim() || (isKm ? "អតិថិជនផ្អាក" : "Walk-in Hold"),
      itemCount: cart.length,
      totalUsd: orderTotals.totalUsd,
      cart,
      selectedCustomerId,
      customerName,
      customerPhone,
      priceTier,
      needsDelivery,
      siteLocation,
      deliveryFeeUsd,
      discountUsd,
      notes,
    };
    const next = [entry, ...heldCarts].slice(0, 8);
    setHeldCarts(next);
    saveHeldCarts(next);
    resetCart();
    triggerToast?.(
      isKm
        ? `បានផ្អាកកន្ត្រក "${entry.label}" (${fmt(entry.totalUsd)}) — អាចគិតលុយអតិថិជនផ្សេងបាន!`
        : `Parked cart "${entry.label}" (${fmt(entry.totalUsd)})`,
      "info",
    );
  };

  const handleResumeHeldCart = (held) => {
    if (!held) return;
    let remaining = heldCarts.filter((h) => h.id !== held.id);
    // Auto-park current active cart if non-empty so nothing is ever lost
    if (cart.length > 0) {
      const autoParked = {
        id: `hold-${Date.now()}`,
        savedAt: new Date().toISOString(),
        label: customerName.trim() || (isKm ? "កន្ត្រកមុន" : "Previous Cart"),
        itemCount: cart.length,
        totalUsd: orderTotals.totalUsd,
        cart,
        selectedCustomerId,
        customerName,
        customerPhone,
        priceTier,
        needsDelivery,
        siteLocation,
        deliveryFeeUsd,
        discountUsd,
        notes,
      };
      remaining = [autoParked, ...remaining].slice(0, 8);
    }
    setHeldCarts(remaining);
    saveHeldCarts(remaining);

    setCart(held.cart || []);
    setSelectedCustomerId(held.selectedCustomerId || "");
    setCustomerName(held.customerName || "");
    setCustomerPhone(held.customerPhone || "");
    setPriceTier(held.priceTier || "retail");
    setNeedsDelivery(Boolean(held.needsDelivery));
    setSiteLocation(held.siteLocation || "");
    setDeliveryFeeUsd(String(held.deliveryFeeUsd || "0"));
    setDiscountUsd(String(held.discountUsd || "0"));
    setNotes(held.notes || "");
    setTenderedUsd("");
    setTenderedKhr("");
    setMobileView("cart");
    triggerToast?.(
      isKm ? `បន្តគិតលុយ "${held.label}"` : `Resumed "${held.label}"`,
      "success",
    );
  };

  const handleDeleteHeldCart = (id) => {
    const next = heldCarts.filter((h) => h.id !== id);
    setHeldCarts(next);
    saveHeldCarts(next);
  };

  // Connect or print via Wireless Bluetooth ESC/POS Thermal Printer
  const handleConnectBluetooth = async () => {
    if (btBusy) return;
    if (!btSupported) {
      triggerToast?.(
        isKm
          ? "Browser នេះមិនគាំទ្រ Web Bluetooth (ប្រើ Chrome លើ Android/PC ឬចុច «បង្កាន់ដៃ 80mm / ផ្ញើរូប PNG» លើ iPhone)"
          : "Web Bluetooth requires Chrome (Android/Desktop). On iPhone, use Thermal 80mm Print or Share PNG.",
        "info",
      );
      return;
    }
    setBtBusy(true);
    try {
      const res = await connectBluetoothPrinter();
      setBtStatus(getPrinterStatus());
      triggerToast?.(
        isKm
          ? `បានភ្ជាប់ម៉ាស៊ីនព្រីន Bluetooth: ${res.deviceName}`
          : `Connected Bluetooth Printer: ${res.deviceName}`,
        "success",
      );
    } catch (err) {
      if (err?.name !== "NotFoundError") {
        triggerToast?.(err?.message || "Bluetooth connection failed", "error");
      }
    } finally {
      setBtBusy(false);
    }
  };

  const handlePrintBluetoothSale = async (sale) => {
    if (!sale?.order || btBusy) return;
    if (!btSupported) {
      printDepotPosReceipt(sale.order, {
        depotSettings,
        changeUsd: sale.changeUsd,
        changeKhr: sale.changeKhr,
      });
      return;
    }
    setBtBusy(true);
    try {
      if (!getPrinterStatus().connected) {
        await connectBluetoothPrinter();
        setBtStatus(getPrinterStatus());
      }
      await printDepotPosReceiptBluetooth(sale.order, {
        depotSettings,
        changeUsd: sale.changeUsd,
        changeKhr: sale.changeKhr,
      });
      triggerToast?.(
        isKm ? "បានបោះពុម្ពតាម Bluetooth រួចរាល់!" : "Printed via Bluetooth!",
        "success",
      );
    } catch (err) {
      if (err?.name !== "NotFoundError") {
        triggerToast?.(
          err?.message || "Bluetooth print failed — try Thermal 80mm print",
          "error",
        );
      }
    } finally {
      setBtBusy(false);
    }
  };

  const openPosKhqrModal = (mode = "bank") => {
    if (!cart.length || checkingOut) return;
    if (mode === "credit_deposit") {
      if (!selectedCustomerId && !customerName.trim()) {
        triggerToast?.(
          isKm
            ? "សូមជ្រើសមេជាង ឬវាយឈ្មោះអតិថិជនសម្រាប់ការកត់ជំពាក់!"
            : "Select a contractor or enter customer name for credit!",
          "warning",
        );
        return;
      }
      if (orderTotals.paidUsd <= 0.009) {
        triggerToast?.(
          isKm ? "សូមបញ្ចូលចំនួនប្រាក់កក់មុនលើសពី $0!" : "Enter a deposit amount above $0!",
          "warning",
        );
        return;
      }
    }
    const prefix = depotSettings?.invoice_prefix || "DP";
    setKhqrSession({
      billNumber: `${prefix}-${Date.now().toString().slice(-6)}`,
      amountUsd: mode === "credit_deposit" ? orderTotals.paidUsd : orderTotals.totalUsd,
      mode,
    });
  };

  const executeCheckout = async (methodOverride = null, { depositMethod = "cash" } = {}) => {
    if (!cart.length || checkingOut || checkoutLockRef.current) return;
    const finalMethod = methodOverride || paymentMethod;

    if (finalMethod === "cash" && !cashCalc.isEnoughCash) {
      triggerToast?.(
        isKm ? "ប្រាក់ទទួលពីអតិថិជនមិនទាន់គ្រប់ចំនួនទេ!" : "Tendered cash is less than total!",
        "warning",
      );
      return;
    }

    if (finalMethod === "credit" && !selectedCustomerId && !customerName.trim()) {
      triggerToast?.(
        isKm
          ? "សូមជ្រើសមេជាង ឬវាយឈ្មោះអតិថិជនសម្រាប់ការកត់ជំពាក់!"
          : "Select a contractor or enter customer name for credit!",
        "warning",
      );
      return;
    }

    const normalizedCart = cart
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

    if (!normalizedCart.length) {
      triggerToast?.(
        isKm ? "សូមបញ្ចូលចំនួនទំនិញលើសពី ០!" : "Please enter quantity greater than 0!",
        "warning",
      );
      return;
    }

    const paidNow =
      finalMethod === "credit"
        ? Math.min(orderTotals.totalUsd, Math.max(0, round2(Number(creditDepositUsd || 0))))
        : orderTotals.totalUsd;

    const orderPayload = {
      doc_type: "invoice",
      customer_id: selectedCustomerId ? Number(selectedCustomerId) : null,
      customer_name: customerName.trim() || "អតិថិជនទូទៅ",
      customer_phone: customerPhone.trim(),
      site_location: needsDelivery ? siteLocation.trim() : "",
      price_tier: priceTier,
      items: normalizedCart,
      subtotal_usd: orderTotals.subtotalUsd,
      discount_usd: orderTotals.discountUsd,
      delivery_fee_usd: orderTotals.deliveryFeeUsd,
      total_usd: orderTotals.totalUsd,
      paid_usd: paidNow,
      payment_method: finalMethod,
      deposit_method: finalMethod === "credit" ? depositMethod : finalMethod,
      notes: notes.trim(),
    };
    const orderOptions = {
      deliverImmediately: !needsDelivery,
      actorEmail,
    };

    const queueSaleOffline = () => {
      const queued = depotApi.queueOfflinePosOrder(orderPayload, orderOptions);
      setOfflineQueue(loadDepotOfflinePosQueue());
      const offlineOrder = {
        ...orderPayload,
        id: `OFF-${String(queued.queueId).slice(-8).toUpperCase()}`,
        created_at: queued.queuedAt,
        status: "confirmed",
        delivery_status: needsDelivery ? "pending" : "pickup",
        is_offline_queued: true,
      };
      setCompletedSale({
        order: offlineOrder,
        changeUsd: finalMethod === "cash" ? cashCalc.changeUsd : 0,
        changeKhr: finalMethod === "cash" ? cashCalc.changeKhr : 0,
        needsDelivery,
        offlineQueued: true,
      });
      resetCart();
      triggerToast?.(
        isKm
          ? `គ្មានអ៊ីនធឺណិត — បានរក្សាទុកវិក្កយបត្រ #${offlineOrder.id} ក្នុងម៉ាស៊ីន! នឹង Sync ស្វ័យប្រវត្តិពេលមានអ៊ីនធឺណិតវិញ។`
          : `Offline — saved #${offlineOrder.id} locally! Auto-syncs when back online.`,
        "warning",
      );
    };

    checkoutLockRef.current = true;
    setCheckingOut(true);
    try {
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        queueSaleOffline();
        return;
      }

      const { data, error } = await depotApi.createOrder(orderPayload, orderOptions);

      if (error) {
        const errText = String(error?.message || error || "");
        const isNetErr =
          (typeof navigator !== "undefined" && navigator.onLine === false) ||
          /failed to fetch|networkerror|load failed|network request failed|fetch failed|timeout|err_internet/i.test(
            errText,
          );
        if (isNetErr) {
          queueSaleOffline();
          return;
        }
        triggerToast?.(error.message || "Checkout failed", "error");
        return;
      }

      setCompletedSale({
        order: data,
        changeUsd: finalMethod === "cash" ? cashCalc.changeUsd : 0,
        changeKhr: finalMethod === "cash" ? cashCalc.changeKhr : 0,
        needsDelivery,
        offlineQueued: false,
      });
      resetCart();
      triggerToast?.(
        isKm
          ? `គិតលុយជោគជ័យ #${data.id} (${fmt(data.total_usd)})!`
          : `Sale completed #${data.id} (${fmt(data.total_usd)})!`,
        "success",
      );
      onReload?.(true);
    } finally {
      checkoutLockRef.current = false;
      setCheckingOut(false);
    }
  };

  return (
    <div
      className={`space-y-3.5 ${
        mobileView === "catalog" && cart.length > 0 ? "pb-28 lg:pb-0" : "pb-6 lg:pb-0"
      }`}
    >
      {/* Header + Quick Custom Item + Bluetooth Thermal Printer Pill */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
            <FiShoppingCart className="text-slate-700 dark:text-slate-300" />
            {isKm ? "គិតលុយដេប៉ូ សុខលាង" : "Sokleang Depot Counter POS"}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            {isKm
              ? "លក់រហ័សតាមខ្នាត • ស្កេនបាកូដ • ផ្អាកកន្ត្រក • បង្កាន់ដៃ និង KHQR"
              : "Fast unit pricing • Barcode scan • Hold cart • Thermal receipts & KHQR"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            small
            variant="secondary"
            onClick={() => setShiftModalOpen(true)}
            className={
              hasOpenShift
                ? "!bg-emerald-50 !text-emerald-700 !border-emerald-200 dark:!bg-emerald-500/15 dark:!text-emerald-300 dark:!border-emerald-500/30"
                : ""
            }
          >
            <FiClock size={14} />{" "}
            {hasOpenShift
              ? isKm
                ? "វេនថតលុយ (បើក)"
                : "Shift Open"
              : isKm
                ? "បើកវេនថតលុយ"
                : "Cash Drawer"}
          </Button>
          <Button small variant="secondary" onClick={() => setBundlesOpen(true)}>
            <FiLayers size={14} /> {isKm ? "ឈុតសម្ភារៈ" : "Project Kits"}
          </Button>
          <Button small variant="secondary" onClick={() => openCustomItemModal("")}>
            <FiEdit3 size={14} /> {isKm ? "+ ទំនិញផ្សេង" : "+ Custom Item"}
          </Button>
          {btSupported && (
            <Button
              small
              variant="secondary"
              loading={btBusy}
              loadingText={isKm ? "កំពុងភ្ជាប់..." : "Connecting..."}
              onClick={handleConnectBluetooth}
              className={
                btStatus.connected
                  ? "!bg-emerald-50 !text-emerald-700 !border-emerald-200 dark:!bg-emerald-500/15 dark:!text-emerald-300 dark:!border-emerald-500/30"
                  : ""
              }
            >
              <FiBluetooth size={14} />{" "}
              {btStatus.connected
                ? btStatus.deviceName || "BT Connected"
                : isKm
                  ? "ម៉ាស៊ីនព្រីន Bluetooth"
                  : "Bluetooth Printer"}
            </Button>
          )}
        </div>
      </div>

      {/* Offline Status & Queued Sales Sync Banner */}
      {(!isOnline || offlineQueue.length > 0) && (
        <div className="rounded-2xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
              <FiWifiOff size={15} />
            </span>
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-amber-900 dark:text-amber-200">
                {!isOnline
                  ? isKm
                    ? "កំពុងប្រើប្រាស់ Offline — នៅតែអាចលក់ និងព្រីនវិក្កយបត្របានធម្មតា!"
                    : "Offline Mode — You can keep selling & printing receipts normally!"
                  : isKm
                    ? `មានវិក្កយបត្រ Offline ចំនួន ${offlineQueue.length} រង់ចាំផ្ញើចូលប្រព័ន្ធ`
                    : `${offlineQueue.length} offline sale(s) ready to sync to cloud`}
              </div>
              {offlineQueue.length > 0 && (
                <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-300/90">
                  {isKm ? "សរុបកំពុងរង់ចាំ" : "Pending total"}:{" "}
                  {fmt(
                    offlineQueue.reduce(
                      (s, q) => s + Number(q.orderPayload?.total_usd || 0),
                      0,
                    ),
                  )}{" "}
                  • {isKm ? "នឹង Sync ស្វ័យប្រវត្តិពេលមានអ៊ីនធឺណិត" : "Auto-syncs when online"}
                </div>
              )}
            </div>
          </div>

          {offlineQueue.length > 0 && (
            <Button
              small
              disabled={syncingOffline || !isOnline}
              onClick={() => handleSyncOfflineQueue(false)}
              className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900 shrink-0"
            >
              <FiRefreshCw size={13} className={syncingOffline ? "animate-spin" : ""} />
              {syncingOffline
                ? isKm
                  ? "កំពុង Sync..."
                  : "Syncing..."
                : isKm
                  ? `Sync ឥឡូវ (${offlineQueue.length})`
                  : `Sync Now (${offlineQueue.length})`}
            </Button>
          )}
        </div>
      )}

      {/* Parked / Held Carts Strip */}
      {heldCarts.length > 0 && (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-2.5 flex items-center gap-2 overflow-x-auto custom-scroll">
          <span className="text-[11px] font-extrabold text-slate-500 whitespace-nowrap px-1.5 flex items-center gap-1">
            <FiPause size={12} /> {isKm ? `កន្ត្រកផ្អាក (${heldCarts.length})` : `Held (${heldCarts.length})`}
          </span>
          {heldCarts.map((h) => (
            <div
              key={h.id}
              className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs shrink-0"
            >
              <button
                type="button"
                onClick={() => handleResumeHeldCart(h)}
                className="inline-flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-100 hover:underline cursor-pointer"
              >
                <FiPlay size={11} className="text-emerald-600" />
                <span className="max-w-28 truncate">{h.label}</span>
                <span className="text-[11px] text-slate-500">
                  ({h.itemCount}) {fmt(h.totalUsd)}
                </span>
              </button>
              <button
                type="button"
                onClick={() => handleDeleteHeldCart(h.id)}
                className="p-1 rounded-lg text-slate-400 hover:text-rose-600 cursor-pointer"
                title={isKm ? "លុបកន្ត្រកផ្អាក" : "Discard held cart"}
              >
                <FiX size={12} />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Mobile Native-Style Catalog ⇄ Cart Switcher (hidden on lg+ desktop) */}
      <div className="lg:hidden grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        <button
          type="button"
          onClick={() => setMobileView("catalog")}
          className={`py-2.5 rounded-xl text-xs font-extrabold transition cursor-pointer flex items-center justify-center gap-1.5 ${
            mobileView === "catalog"
              ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-sm"
              : "text-slate-600 dark:text-slate-300"
          }`}
        >
          <FiPackage size={14} /> {isKm ? "ជ្រើសសម្ភារៈ" : "Materials"} ({filteredMaterials.length})
        </button>
        <button
          type="button"
          onClick={() => setMobileView("cart")}
          className={`py-2.5 rounded-xl text-xs font-extrabold transition cursor-pointer flex items-center justify-center gap-1.5 ${
            mobileView === "cart"
              ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-sm"
              : "text-slate-600 dark:text-slate-300"
          }`}
        >
          <FiShoppingCart size={14} /> {isKm ? "កន្ត្រក" : "Cart"} ({cart.length})
          {cart.length > 0 && (
            <span className="px-1.5 py-0.5 rounded-md bg-amber-500 text-white text-[10px]">
              {fmt(orderTotals.totalUsd)}
            </span>
          )}
        </button>
      </div>

      {/* Main Split Layout: Catalog (Left 7 cols) + Cart & Checkout (Right 5 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* LEFT: Fast Material & Fraction Grid */}
        <div
          className={`lg:col-span-7 space-y-3 ${
            mobileView === "cart" ? "hidden lg:block" : "block"
          }`}
        >
          {/* Search + Fast Camera Scan + Category Pills */}
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 space-y-2.5 shadow-sm">
            <div className="flex items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <FiSearch
                  size={15}
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={handleSearchKeyDown}
                  placeholder={
                    isKm
                      ? "ស្វែងរក ដែកគោល, ទុយោ, សោ ឬស្កេន SKU..."
                      : "Search nails, pipes, locks or scan SKU..."
                  }
                  className="w-full pl-9 pr-9 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base sm:text-sm outline-none focus:border-slate-900 dark:focus:border-slate-400"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <FiX size={15} />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setScannerOpen(true)}
                aria-label={isKm ? "ស្កេនបាកូដ" : "Scan Barcode"}
                className="px-3.5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 active:scale-[0.97] dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-900 font-extrabold text-xs flex items-center gap-1.5 shrink-0 transition cursor-pointer"
              >
                <FiCamera size={16} />
                <span className="hidden sm:inline">{isKm ? "ស្កេនកូដ" : "Scan"}</span>
              </button>
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 custom-scroll">
              <button
                type="button"
                onClick={() => setCatFilter("all")}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                  catFilter === "all"
                    ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                    : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                }`}
              >
                {isKm ? `ទាំងអស់ (${materials.length})` : `All (${materials.length})`}
              </button>
              {activeCategories.map((c) => (
                <button
                  key={c.dbValue}
                  type="button"
                  onClick={() => setCatFilter(c.dbValue)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                    catFilter === c.dbValue
                      ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                      : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                  }`}
                >
                  {isKm ? c.km : c.en}
                </button>
              ))}
            </div>
          </div>

          {/* Material Cards with Direct 1-Tap Fraction / Weight Buttons */}
          {filteredMaterials.length === 0 ? (
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center space-y-3">
              <div className="text-xs sm:text-sm text-slate-400">
                {isKm
                  ? "រកមិនឃើញសម្ភារៈក្នុងបញ្ជីទេ — អ្នកអាចលក់ជាទំនិញផ្សេងភ្លាមៗបាន!"
                  : "No matching material in catalog — you can add it as a Quick Custom Item right away!"}
              </div>
              <Button
                small
                onClick={() => openCustomItemModal(search.trim())}
                className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:!text-slate-900"
              >
                <FiEdit3 size={13} />{" "}
                {search.trim()
                  ? isKm
                    ? `+ បន្ថែម "${search.trim()}" ជាទំនិញផ្សេង`
                    : `+ Add "${search.trim()}" as Custom Item`
                  : isKm
                    ? "+ បន្ថែមទំនិញផ្សេង"
                    : "+ Add Custom Item"}
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {filteredMaterials.map((mat) => {
                const health = getDepotStockHealth(mat);
                const imgUrl = normalizeImageUrl(mat.image || "");
                const options = getMaterialSaleOptions(mat);
                const hasMultiple = options.length > 1;
                const displayName = formatDepotDisplayName(mat.name, isKm);
                const baseUnitLabel = formatDepotUnitLabel(mat.base_unit, isKm);
                const inCartCount = inCartQtyByMat.get(mat.id) || 0;
                const mainPrice =
                  priceTier === "contractor"
                    ? Number(mat.contractor_price_usd || mat.retail_price_usd || 0)
                    : Number(mat.retail_price_usd || 0);

                return (
                  <div
                    key={mat.id}
                    className={`rounded-2xl bg-white dark:bg-slate-900 border p-3 shadow-sm transition flex flex-col justify-between gap-2.5 ${
                      inCartCount > 0
                        ? "border-slate-900 dark:border-white ring-1 ring-slate-900/10 dark:ring-white/20"
                        : "border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-600"
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <button
                        type="button"
                        onClick={() => setInspectingMatId(mat.id)}
                        title={isKm ? "ចុចមើលរូបភាព & ព័ត៌មានលម្អិត" : "Tap to inspect photo & details"}
                        className="relative shrink-0 cursor-pointer group"
                      >
                        <div className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 group-hover:border-slate-400 dark:group-hover:border-slate-500 overflow-hidden flex items-center justify-center transition">
                          {imgUrl ? (
                            <img
                              src={imgUrl}
                              alt={displayName}
                              className="w-full h-full object-contain p-1 bg-white dark:bg-slate-900 group-hover:scale-105 transition-transform"
                            />
                          ) : (
                            <FiLayers className="text-slate-400" size={17} />
                          )}
                        </div>
                        {inCartCount > 0 && (
                          <span className="absolute -top-1.5 -right-1.5 z-10 min-w-5 h-5 px-1 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-[10px] font-black leading-none flex items-center justify-center shadow ring-2 ring-white dark:ring-slate-900">
                            ×{inCartCount}
                          </span>
                        )}
                      </button>

                      <div className="min-w-0 flex-1">
                        <div className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white leading-snug line-clamp-2">
                          {displayName}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[10.5px]">
                          <span
                            className={`px-1.5 py-0.5 rounded font-bold tabular-nums ${
                              health.status === "out"
                                ? "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
                                : health.status === "low"
                                  ? "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                                  : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                            }`}
                          >
                            {mat.stock_qty} {baseUnitLabel}
                          </span>
                          {mat.sku && (
                            <span className="font-mono text-[10px] text-slate-400">#{mat.sku}</span>
                          )}
                        </div>
                      </div>
                    </div>

                    {hasMultiple ? (
                      <div className="grid grid-cols-2 gap-1.5">
                        {options.map((opt) => {
                          const optPrice =
                            priceTier === "contractor" ? opt.contractor_usd : opt.retail_usd;
                          const cleanOptLabel = formatDepotUnitLabel(opt.label, isKm);
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => addToCart(mat, opt.id)}
                              className="px-2.5 py-2 rounded-xl bg-slate-50 hover:bg-slate-900 hover:text-white active:scale-[0.98] dark:bg-slate-950 dark:hover:bg-white dark:hover:text-slate-900 border border-slate-200 dark:border-slate-800 text-left transition cursor-pointer"
                            >
                              <div className="text-[11px] font-bold truncate">{cleanOptLabel}</div>
                              <div className="text-xs font-black tabular-nums flex items-baseline justify-between gap-1 mt-0.5">
                                <span>{fmt(optPrice)}</span>
                                <span className="text-[9.5px] font-semibold opacity-60 truncate">
                                  {fmtKHR(optPrice)}
                                </span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => addToCart(mat)}
                        className="w-full px-3 py-2.5 rounded-xl bg-slate-50 hover:bg-slate-900 hover:text-white active:scale-[0.98] dark:bg-slate-950 dark:hover:bg-white dark:hover:text-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs font-extrabold transition cursor-pointer"
                      >
                        <span>+ 1 {baseUnitLabel}</span>
                        <span className="tabular-nums">
                          {fmt(mainPrice)}{" "}
                          <span className="text-[10px] font-semibold opacity-65">
                            ({fmtKHR(mainPrice)})
                          </span>
                        </span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* RIGHT: Sticky Counter Cart & Payment Panel */}
        <div
          className={`lg:col-span-5 lg:sticky lg:top-20 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 shadow-sm space-y-3.5 ${
            mobileView === "catalog" ? "hidden lg:block" : "block"
          }`}
        >
          {/* Cart Header + Hold Cart + Price Tier Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <span className="text-sm font-extrabold text-slate-900 dark:text-white">
                {isKm ? "កន្ត្រកគិតលុយ" : "Checkout Cart"}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-xs font-extrabold">
                {cart.length}
              </span>
              {cart.length > 0 && (
                <button
                  type="button"
                  onClick={handleParkCart}
                  title={isKm ? "ផ្អាកកន្ត្រកនេះសិន" : "Hold / Park this cart"}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  <FiPause size={11} /> {isKm ? "ផ្អាក" : "Hold"}
                </button>
              )}
            </div>

            <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-950 p-0.5 border border-slate-200 dark:border-slate-800">
              {[
                { id: "retail", km: "លក់រាយ", en: "Retail" },
                { id: "contractor", km: "មេជាង", en: "Contractor" },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => handleTierSwitch(t.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold cursor-pointer transition ${
                    priceTier === t.id
                      ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                      : "text-slate-500"
                  }`}
                >
                  {isKm ? t.km : t.en}
                </button>
              ))}
            </div>
          </div>

          {/* Smart Saved & History Customer Picker */}
          <div className="space-y-2 text-xs">
            <DepotCustomerPicker
              compact
              customers={customers}
              orders={orders}
              selectedCustomerId={selectedCustomerId}
              customerName={customerName}
              customerPhone={customerPhone}
              siteLocation={siteLocation}
              priceTier={priceTier}
              onSelectCustomer={(entry) => handleSelectCustomer(entry)}
              onClearCustomer={() => handleSelectCustomer(null)}
              onCustomerSaved={() => onReload?.(true)}
              triggerToast={triggerToast}
            />
            <div className="grid grid-cols-2 gap-1.5">
              <input
                type="text"
                value={customerName}
                onChange={(e) => {
                  setCustomerName(e.target.value);
                  if (selectedCustomerId) setSelectedCustomerId("");
                }}
                placeholder={isKm ? "ឈ្មោះអតិថិជន (ជម្រើស)" : "Customer name (opt)"}
                className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-semibold outline-none"
              />
              <input
                type="tel"
                inputMode="tel"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder={isKm ? "លេខទូរស័ព្ទ (ជម្រើស)" : "Phone (opt)"}
                className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 outline-none"
              />
            </div>

            {/* 1-Tap Reorder Last Order + Personal Delivery Fee Memory Indicator */}
            {(lastCustomerOrder || personalFeeBadge) && (
              <div className="flex flex-wrap items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-xl bg-amber-50/80 dark:bg-amber-500/10 border border-amber-200/80 dark:border-amber-500/25">
                {lastCustomerOrder ? (
                  <button
                    type="button"
                    onClick={handleReorderLastOrder}
                    className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-slate-900 dark:text-amber-200 hover:underline cursor-pointer"
                    title={
                      isKm
                        ? `ផ្ទុកទំនិញពីវិក្កយបត្រមុន #${lastCustomerOrder.id}`
                        : `Load items from last order #${lastCustomerOrder.id}`
                    }
                  >
                    <FiRotateCcw size={12} className="text-amber-600 dark:text-amber-400 shrink-0" />
                    <span>
                      {isKm
                        ? `ទិញដូចលើកមុន (${lastCustomerOrder.items.length} មុខ • ${fmt(lastCustomerOrder.total_usd)})`
                        : `Reorder Last (${lastCustomerOrder.items.length} items • ${fmt(lastCustomerOrder.total_usd)})`}
                    </span>
                  </button>
                ) : (
                  <span />
                )}
                {personalFeeBadge && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                    <FiTruck size={10} />
                    {isKm ? "ថ្លៃដឹកផ្ទាល់ខ្លួន" : "Personal Fee"}: {fmt(personalFeeBadge.feeUsd)}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Cart Items */}
          {cart.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl space-y-2">
              <div>
                {isKm
                  ? "ចុចលើសម្ភារៈ ឬទម្ងន់ (១ខាំ / កន្លះគីឡូ / ១គីឡូ) ដើម្បីបន្ថែម"
                  : "Tap any material or weight fraction to add to cart"}
              </div>
              <button
                type="button"
                onClick={() => openCustomItemModal("")}
                className="text-xs font-bold text-slate-700 dark:text-slate-200 underline cursor-pointer"
              >
                {isKm ? "+ ឬបន្ថែមទំនិញផ្សេងដោយដៃ" : "+ Or add a Quick Custom Item"}
              </button>
            </div>
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto custom-scroll pr-1">
              {cart.map((line, idx) => {
                const mat = line.material_id
                  ? materials.find((m) => m.id === line.material_id)
                  : null;
                const opts = mat ? getMaterialSaleOptions(mat) : [];
                const activeSec = line.section_id || line.unit_mode || "base";
                return (
                  <div
                    key={`${line.material_id || "custom"}-${activeSec}-${idx}`}
                    className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 space-y-2 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 dark:text-white truncate flex items-center gap-1.5">
                          <span className="truncate">{formatDepotDisplayName(line.name, isKm)}</span>
                          {line.is_custom && (
                            <span className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-[9.5px] font-bold text-slate-600 dark:text-slate-300 shrink-0">
                              {isKm ? "ផ្សេង" : "Custom"}
                            </span>
                          )}
                        </div>
                        {!line.is_custom && line.conversion !== 1 && (
                          <div className="text-[10px] text-slate-500">
                            {isKm ? "កាត់ស្តុក" : "Deducts"}: {line.base_qty_ordered}{" "}
                            {formatDepotUnitLabel(line.base_unit, isKm)}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setCart((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-slate-400 hover:text-rose-600 cursor-pointer p-1"
                      >
                        <FiTrash2 size={14} />
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {opts.length > 1 ? (
                        <select
                          value={activeSec}
                          onChange={(e) => updateCartLine(idx, { section_id: e.target.value })}
                          className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-[11px] font-bold max-w-36"
                        >
                          {opts.map((o) => (
                            <option key={o.id} value={o.id}>
                              {formatDepotUnitLabel(o.label, isKm)}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="text-[11px] font-semibold text-slate-500">
                          {formatDepotUnitLabel(line.sale_unit, isKm)}
                        </span>
                      )}

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            updateCartLine(
                              idx,
                              { qty_ordered: round2(Number(line.qty_ordered || 0) - 1) },
                              { removeIfZero: true },
                            )
                          }
                          className="w-7 h-7 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-center cursor-pointer"
                        >
                          <FiMinus size={12} />
                        </button>
                        <input
                          type="number"
                          step="any"
                          min="0.01"
                          value={line.qty_ordered}
                          onChange={(e) =>
                            updateCartLine(idx, { qty_ordered: e.target.value })
                          }
                          onBlur={() => {
                            if (!line.qty_ordered || Number(line.qty_ordered) <= 0) {
                              updateCartLine(idx, { qty_ordered: 1 });
                            }
                          }}
                          className="w-12 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-center font-extrabold"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            updateCartLine(idx, {
                              qty_ordered: round2(Number(line.qty_ordered) + 1),
                            })
                          }
                          className="w-7 h-7 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-center cursor-pointer"
                        >
                          <FiPlus size={12} />
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          step="any"
                          min="0"
                          value={line.unit_price_usd}
                          onChange={(e) =>
                            updateCartLine(idx, { unit_price_usd: e.target.value })
                          }
                          className="w-16 px-1.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-right font-bold"
                        />
                        <span className="font-black text-slate-900 dark:text-white min-w-14 text-right tabular-nums">
                          {fmt(line.line_total_usd)}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Pickup vs Driver Delivery Toggle */}
          <div className="grid grid-cols-2 gap-1.5 text-xs">
            <button
              type="button"
              onClick={() => setNeedsDelivery(false)}
              className={`py-2 px-2.5 rounded-xl border font-bold cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                !needsDelivery
                  ? "bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900"
                  : "bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300"
              }`}
            >
              <FiCheckCircle size={13} /> {isKm ? "យកនៅដេប៉ូផ្ទាល់" : "Counter Pickup"}
            </button>
            <button
              type="button"
              onClick={() => setNeedsDelivery(true)}
              className={`py-2 px-2.5 rounded-xl border font-bold cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                needsDelivery
                  ? "bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900"
                  : "bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300"
              }`}
            >
              <FiTruck size={13} /> {isKm ? "អ្នកដឹកយកទៅជូន" : "Driver Delivery"}
            </button>
          </div>

          {needsDelivery && (
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
              <CambodiaLocationPicker
                compact
                value={siteLocation}
                onChange={setSiteLocation}
                onSelectMeta={({ province, district, formatted }) => {
                  if (!formatted) return;
                  if (district?.c) {
                    const z = lookupDeliveryZoneFee(deliveryZones, {
                      districtCode: district.c,
                      addressText: formatted,
                    });
                    setDeliveryFeeUsd(String(z.feeUsd));
                  } else if (province?.id && province.id !== "prey_veng") {
                    const z = lookupDeliveryZoneFee(deliveryZones, { districtCode: "other" });
                    setDeliveryFeeUsd(String(z.feeUsd));
                  }
                }}
                defaultProvinceId="prey_veng"
                label={isKm ? "ទីតាំងដឹកជញ្ជូន" : "Delivery Location"}
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder={isKm ? "លេខទូរស័ព្ទអតិថិជន" : "Customer phone"}
                  className="px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 outline-none"
                />
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-bold text-slate-500 whitespace-nowrap">
                    {isKm ? "ថ្លៃដឹក $" : "Fee $"}
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={deliveryFeeUsd}
                    onChange={(e) => setDeliveryFeeUsd(e.target.value)}
                    className="w-full px-2 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold text-right"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Totals Box */}
          <div className="p-3 rounded-xl bg-slate-900 text-white space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-300">
              <span>{isKm ? "បញ្ចុះតម្លៃ ($)" : "Discount ($)"}</span>
              <input
                type="number"
                min="0"
                step="0.1"
                value={discountUsd}
                onChange={(e) => setDiscountUsd(e.target.value)}
                className="w-20 px-2 py-1 rounded-lg bg-white/10 border border-white/15 text-right font-bold text-white outline-none"
              />
            </div>
            <div className="flex items-baseline justify-between pt-1 border-t border-white/15">
              <span className="text-xs font-bold text-slate-300">
                {isKm ? "សរុបត្រូវបង់" : "Total Due"}
              </span>
              <div className="text-right">
                <div className="text-2xl font-black text-amber-400 tabular-nums">
                  {fmt(orderTotals.totalUsd)}
                </div>
                <div className="text-xs font-bold text-slate-300 tabular-nums">
                  {fmtKHR(orderTotals.totalUsd, exchangeRate)}
                </div>
              </div>
            </div>
          </div>

          {/* Payment Method Switch */}
          <div className="grid grid-cols-3 gap-1.5 text-xs">
            {[
              { id: "cash", km: "សាច់ប្រាក់", en: "Cash", Icon: FiDollarSign },
              { id: "bank", km: "KHQR", en: "KHQR", Icon: FiSmartphone },
              { id: "credit", km: "កត់ជំពាក់", en: "Credit", Icon: FiFileText },
            ].map(({ id, km, en, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setPaymentMethod(id)}
                className={`py-2.5 rounded-xl border font-extrabold cursor-pointer transition inline-flex items-center justify-center gap-1.5 ${
                  paymentMethod === id
                    ? "bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900"
                    : "bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300"
                }`}
              >
                <Icon size={13} /> {isKm ? km : en}
              </button>
            ))}
          </div>

          {/* Cash Tender + Exact Dual-Currency Change */}
          {paymentMethod === "cash" && cart.length > 0 && (
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                    {isKm ? "ទទួលប្រាក់ ($ USD)" : "Received ($ USD)"}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={tenderedUsd}
                    onChange={(e) => setTenderedUsd(e.target.value)}
                    placeholder="0.00"
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-extrabold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                    {isKm ? "ទទួលប្រាក់ (៛ រៀល)" : "Received (៛ KHR)"}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="100"
                    value={tenderedKhr}
                    onChange={(e) => setTenderedKhr(e.target.value)}
                    placeholder="0"
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-extrabold"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {[
                  { label: isKm ? "គ្រប់ល្មម" : "Exact", usd: orderTotals.totalUsd, khr: "" },
                  { label: "$5", usd: 5, khr: "" },
                  { label: "$10", usd: 10, khr: "" },
                  { label: "$20", usd: 20, khr: "" },
                  { label: "៛10,000", usd: "", khr: 10000 },
                  { label: "៛50,000", usd: "", khr: 50000 },
                ].map((q) => (
                  <button
                    key={q.label}
                    type="button"
                    onClick={() => {
                      setTenderedUsd(q.usd !== "" ? String(q.usd) : "");
                      setTenderedKhr(q.khr !== "" ? String(q.khr) : "");
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-bold cursor-pointer hover:border-slate-400"
                  >
                    {q.label}
                  </button>
                ))}
              </div>

              {(Number(tenderedUsd || 0) > 0 || Number(tenderedKhr || 0) > 0) && (
                <div
                  className={`flex items-center justify-between pt-1.5 border-t border-slate-200 dark:border-slate-800 font-extrabold ${
                    cashCalc.isEnoughCash
                      ? "text-emerald-700 dark:text-emerald-400"
                      : "text-rose-600 dark:text-rose-400"
                  }`}
                >
                  <span>
                    {cashCalc.isEnoughCash
                      ? isKm
                        ? "ប្រាក់អាប់ (Change)"
                        : "Change Due"
                      : isKm
                        ? "មិនទាន់គ្រប់ប្រាក់"
                        : "Insufficient Cash"}
                  </span>
                  <span>
                    {cashCalc.isEnoughCash
                      ? `${fmt(cashCalc.changeUsd)} (${cashCalc.changeKhr.toLocaleString()}៛)`
                      : `−${fmt(Math.max(0, orderTotals.totalUsd - cashCalc.totalGivenInUsd))}`}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Credit Partial Deposit */}
          {paymentMethod === "credit" && cart.length > 0 && (
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5 text-xs">
              <div className="flex items-center justify-between">
                <label className="font-bold text-slate-600 dark:text-slate-300">
                  {isKm ? "ប្រាក់កក់មុន ($ USD)" : "Deposit Now ($)"}
                </label>
                <div className="flex gap-1">
                  {[
                    { label: "0%", val: 0 },
                    { label: "50%", val: round2(orderTotals.totalUsd * 0.5) },
                  ].map((b) => (
                    <button
                      key={b.label}
                      type="button"
                      onClick={() => setCreditDepositUsd(String(b.val))}
                      className="px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] font-bold cursor-pointer"
                    >
                      {b.label}
                    </button>
                  ))}
                </div>
              </div>
              <input
                type="number"
                min="0"
                step="any"
                value={creditDepositUsd}
                onChange={(e) => setCreditDepositUsd(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-extrabold"
              />
              <div className="flex justify-between text-[11px] font-bold text-rose-600">
                <span>{isKm ? "កត់ជំពាក់នៅសល់" : "Balance to Credit"}</span>
                <span>{fmt(orderTotals.balanceDueUsd)}</span>
              </div>
              {orderTotals.paidUsd > 0.009 && (
                <button
                  type="button"
                  disabled={checkingOut}
                  onClick={() => openPosKhqrModal("credit_deposit")}
                  className="w-full mt-1 py-2 px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:border-slate-900 dark:hover:border-slate-400 text-[11px] font-extrabold text-slate-800 dark:text-slate-100 flex items-center justify-center gap-1.5 cursor-pointer transition"
                >
                  <FiSmartphone size={13} />
                  <span>
                    {isKm
                      ? `ស្កេនបង់ប្រាក់កក់តាម ABA KHQR (${fmt(orderTotals.paidUsd)})`
                      : `Collect Deposit via ABA KHQR (${fmt(orderTotals.paidUsd)})`}
                  </span>
                </button>
              )}
            </div>
          )}

          {/* Checkout CTA */}
          <div className="flex gap-2">
            {cart.length > 0 && (
              <Button variant="secondary" onClick={resetCart} disabled={checkingOut}>
                {isKm ? "សម្អាត" : "Clear"}
              </Button>
            )}
            {paymentMethod === "bank" ? (
              <Button
                full
                disabled={cart.length === 0 || checkingOut}
                onClick={() => openPosKhqrModal("bank")}
                className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
              >
                <FiSmartphone size={15} />{" "}
                {isKm
                  ? `បង្ហាញ KHQR (${fmt(orderTotals.totalUsd)})`
                  : `Show KHQR (${fmt(orderTotals.totalUsd)})`}
              </Button>
            ) : (
              <Button
                full
                loading={checkingOut}
                loadingText={isKm ? "កំពុងរក្សាទុក..." : "Processing..."}
                disabled={cart.length === 0}
                onClick={() => executeCheckout()}
                className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
              >
                <FiCheckCircle size={15} />{" "}
                {isKm
                  ? `បញ្ចប់ការលក់ (${fmt(orderTotals.totalUsd)})`
                  : `Complete Sale (${fmt(orderTotals.totalUsd)})`}
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Mobile Floating Sticky Checkout Bar — cleanly elevated above the 60px bottom nav bar + iOS Home Indicator */}
      {mobileView === "catalog" && cart.length > 0 && (
        <div className="lg:hidden fixed bottom-above-nav inset-x-3 z-30">
          <button
            type="button"
            onClick={() => setMobileView("cart")}
            className="w-full px-4 py-3 rounded-2xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-2xl ring-1 ring-black/15 dark:ring-white/20 flex items-center justify-between gap-2 cursor-pointer active:scale-[0.99] transition"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="px-2.5 py-1 rounded-xl bg-amber-500 text-white text-xs font-black shrink-0">
                {cart.length} {isKm ? "មុខ" : "items"}
              </span>
              <div className="text-left min-w-0">
                <div className="text-sm font-black leading-tight tabular-nums">
                  {fmt(orderTotals.totalUsd)}
                </div>
                <div className="text-[11px] opacity-80 tabular-nums truncate">
                  {fmtKHR(orderTotals.totalUsd, exchangeRate)}
                </div>
              </div>
            </div>
            <span className="text-xs font-extrabold flex items-center gap-1 shrink-0 whitespace-nowrap">
              {isKm ? "ទៅគិតលុយ →" : "Checkout →"}
            </span>
          </button>
        </div>
      )}

      {/* Quick Custom Item Modal (+ ទំនិញផ្សេង) */}
      <Modal
        open={customModalOpen}
        onClose={() => setCustomModalOpen(false)}
        size="sm"
        title={isKm ? "បន្ថែមទំនិញផ្សេង (Custom Item)" : "Add Quick Custom Item"}
        subtitle={
          isKm
            ? "សម្រាប់ទំនិញលក់រាយភ្លាមៗដែលមិនទាន់មានក្នុងបញ្ជីដេប៉ូ"
            : "For one-off items not yet added to your materials catalog"
        }
      >
        <form onSubmit={handleAddCustomItem} className="space-y-3 text-xs sm:text-sm">
          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1">
              {isKm ? "ឈ្មោះទំនិញ *" : "Item Name *"}
            </label>
            <input
              required
              autoFocus
              type="text"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder={isKm ? "ឧ. វីសអ៊ីណុក / កាត់ដែកពិសេស / ខ្សែនីឡុង" : "e.g. Special screw / Steel cut"}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-semibold outline-none"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1">
              {isKm ? "ឯកតា / ទម្ងន់" : "Unit / Weight"}
            </label>
            <div className="flex flex-wrap gap-1.5 mb-1.5">
              {["ដុំ", "១ ខាំ (100g)", "កន្លះគីឡូ (0.5 Kg)", "១ គីឡូ", "ម៉ែត្រ", "ឈុត"].map((u) => (
                <button
                  key={u}
                  type="button"
                  onClick={() => setCustomUnit(u)}
                  className={`px-2 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${
                    customUnit === u
                      ? "bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900"
                      : "bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                  }`}
                >
                  {u}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={customUnit}
              onChange={(e) => setCustomUnit(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-semibold outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {isKm ? "ចំនួន *" : "Qty *"}
              </label>
              <input
                required
                type="number"
                step="any"
                min="0.01"
                value={customQty}
                onChange={(e) => setCustomQty(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-extrabold outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {isKm ? "តម្លៃរាយ ($ USD) *" : "Unit Price ($ USD) *"}
              </label>
              <input
                required
                type="number"
                step="any"
                min="0"
                value={customPrice}
                onChange={(e) => setCustomPrice(e.target.value)}
                placeholder="0.50"
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-extrabold outline-none"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" type="button" onClick={() => setCustomModalOpen(false)}>
              {isKm ? "បោះបង់" : "Cancel"}
            </Button>
            <Button
              type="submit"
              className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
            >
              <FiPlus size={14} /> {isKm ? "បន្ថែមចូលកន្ត្រក" : "Add to Cart"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Live KHQR Payment Modal (supports full Bank sale AND Credit Partial Deposit via ABA!) */}
      <DepotKhqrModal
        open={Boolean(khqrSession)}
        onClose={() => setKhqrSession(null)}
        amountUsd={khqrSession?.amountUsd ?? orderTotals.totalUsd}
        billNumber={khqrSession?.billNumber || ""}
        customerName={customerName.trim() || "Walk-in"}
        depotSettings={depotSettings}
        onConfirmPaid={() => {
          const mode = khqrSession?.mode || "bank";
          setKhqrSession(null);
          if (mode === "credit_deposit") {
            executeCheckout("credit", { depositMethod: "bank" });
          } else {
            executeCheckout("bank");
          }
        }}
        triggerToast={triggerToast}
      />

      {/* Post-Sale Instant Receipt, Bluetooth Print & Driver Pick-List Modal */}
      <Modal
        open={Boolean(completedSale)}
        onClose={() => setCompletedSale(null)}
        size="sm"
        title={isKm ? "ការលក់ជោគជ័យ!" : "Sale Completed!"}
        subtitle={completedSale?.order?.id ? `#${completedSale.order.id}` : ""}
      >
        {completedSale?.order && (
          <div className="space-y-4 text-center">
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
              <FiCheckCircle size={32} className="mx-auto text-emerald-600" />
              <div className="text-2xl font-black text-slate-900 dark:text-white">
                {fmt(completedSale.order.total_usd)}
              </div>
              <div className="text-xs font-semibold text-slate-500">
                {fmtKHR(completedSale.order.total_usd, exchangeRate)}
              </div>
              {completedSale.offlineQueued && (
                <div className="mt-2 px-2.5 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/30 text-[11px] font-bold text-amber-800 dark:text-amber-300 flex items-center justify-center gap-1.5">
                  <FiWifiOff size={13} className="shrink-0" />
                  <span>
                    {isKm
                      ? "បានរក្សាទុកក្នុងម៉ាស៊ីន (Offline) — នឹង Sync ស្វ័យប្រវត្តិពេលមានអ៊ីនធឺណិតវិញ"
                      : "Saved locally (Offline) — auto-syncs once internet reconnects"}
                  </span>
                </div>
              )}
              {completedSale.changeUsd > 0.004 && (
                <div className="mt-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-sm font-extrabold text-emerald-700 dark:text-emerald-400">
                  {isKm ? "ប្រាក់អាប់" : "Change"}: {fmt(completedSale.changeUsd)} (
                  {Math.round(completedSale.changeKhr).toLocaleString()}៛)
                </div>
              )}
            </div>

            {/* 1-Tap Wireless Bluetooth ESC/POS Thermal Print (Android / Desktop Chrome) */}
            {btSupported && (
              <Button
                full
                variant="secondary"
                loading={btBusy}
                loadingText={isKm ? "កំពុងព្រីន Bluetooth..." : "Printing Bluetooth..."}
                onClick={() => handlePrintBluetoothSale(completedSale)}
                className={
                  btStatus.connected
                    ? "!bg-emerald-50 !text-emerald-700 !border-emerald-200 dark:!bg-emerald-500/15 dark:!text-emerald-300"
                    : ""
                }
              >
                <FiBluetooth size={15} />{" "}
                {isKm ? "បោះពុម្ពតាម Bluetooth Thermal" : "Print via Bluetooth Thermal"}
              </Button>
            )}

            <div className="grid grid-cols-2 gap-2">
              <Button
                small
                variant="secondary"
                onClick={() =>
                  printDepotPosReceipt(completedSale.order, {
                    depotSettings,
                    changeUsd: completedSale.changeUsd,
                    changeKhr: completedSale.changeKhr,
                  })
                }
              >
                <FiPrinter size={14} /> {isKm ? "បង្កាន់ដៃ 80mm" : "Thermal 80mm"}
              </Button>
              <Button
                small
                variant="secondary"
                onClick={() =>
                  printDepotOrderDocument(completedSale.order, {
                    paper: "A5",
                    depotSettings,
                  })
                }
              >
                <FiPrinter size={14} /> {isKm ? "វិក្កយបត្រ A5" : "Invoice A5"}
              </Button>
              <Button
                small
                variant="secondary"
                loading={sharingPng}
                loadingText={isKm ? "កំពុងបង្កើត..." : "Generating..."}
                onClick={async () => {
                  setSharingPng(true);
                  try {
                    await shareOrDownloadDepotOrderImage(completedSale.order, { depotSettings });
                  } finally {
                    setSharingPng(false);
                  }
                }}
              >
                <FiImage size={14} /> {isKm ? "ផ្ញើរូប PNG" : "Share PNG"}
              </Button>
              <Button
                small
                variant="secondary"
                onClick={() => {
                  const ord = completedSale.order;
                  setCompletedSale(null);
                  setDriverSlipOrder(ord);
                }}
              >
                <FiTruck size={14} /> {isKm ? "ផ្ញើអ្នកដឹក" : "Driver Slip"}
              </Button>
              <Button
                small
                variant="secondary"
                className="col-span-2"
                onClick={async () => {
                  try {
                    const txt = formatDepotOrderPlainText(completedSale.order, { depotSettings });
                    await navigator.clipboard.writeText(txt);
                    setCopiedSaleText(true);
                    setTimeout(() => setCopiedSaleText(false), 1800);
                    triggerToast?.(
                      isKm
                        ? "បានចម្លងសង្ខេបវិក្កយបត្រខ្មែរសម្រាប់ផ្ញើ Messenger / Telegram!"
                        : "Copied Khmer receipt summary!",
                      "success",
                    );
                  } catch {
                    triggerToast?.(isKm ? "មិនអាចចម្លងបានទេ" : "Clipboard unavailable", "error");
                  }
                }}
              >
                {copiedSaleText ? <FiCheck size={14} className="text-emerald-600" /> : <FiCopy size={14} />}{" "}
                {copiedSaleText
                  ? isKm
                    ? "បានចម្លងសង្ខេបវិក្កយបត្រ!"
                    : "Copied Khmer Summary!"
                  : isKm
                    ? "ចម្លងសង្ខេបវិក្កយបត្រខ្មែរ (Messenger / Telegram)"
                    : "Copy Khmer Invoice Text (Chat / SMS)"}
              </Button>
            </div>

            <Button
              full
              onClick={() => setCompletedSale(null)}
              className="!bg-slate-900 hover:!bg-slate-800 dark:!bg-white dark:hover:!bg-slate-200 dark:!text-slate-900"
            >
              {isKm ? "+ លក់អតិថិជនបន្ទាប់" : "+ Next Customer"}
            </Button>
          </div>
        )}
      </Modal>

      {/* Driver Pick-List Modal from POS */}
      <DriverPickListModal
        open={Boolean(driverSlipOrder)}
        onClose={() => setDriverSlipOrder(null)}
        order={driverSlipOrder}
        depotSettings={depotSettings}
        onOrderUpdated={() => onReload?.(true)}
        triggerToast={triggerToast}
      />

      {/* Lazy-Loaded Depot Material Bundles / Project Kits Modal */}
      {bundlesOpen && (
        <Suspense fallback={null}>
          <DepotBundlesModal
            open={bundlesOpen}
            onClose={() => setBundlesOpen(false)}
            materials={materials}
            priceTier={priceTier}
            contractorId={selectedCustomerId || null}
            contractorPriceMemory={contractorPriceMemory}
            actorEmail={actorEmail}
            onApplyLines={handleApplyBundleLines}
            triggerToast={triggerToast}
          />
        </Suspense>
      )}

      {/* Lazy-Loaded Depot Shift & Cash Drawer Modal */}
      {shiftModalOpen && (
        <Suspense fallback={null}>
          <DepotShiftDrawerModal
            open={shiftModalOpen}
            onClose={() => setShiftModalOpen(false)}
            orders={orders}
            payments={payments}
            expenses={expenses}
            depotSettings={depotSettings}
            actorEmail={actorEmail}
            triggerToast={triggerToast}
          />
        </Suspense>
      )}

      {/* Lazy-Loaded Material Quick Inspector from POS Thumbnail */}
      {inspectingMat && (
        <Suspense fallback={null}>
          <DepotMaterialInspectorModal
            open={Boolean(inspectingMat)}
            material={inspectingMat}
            onClose={() => setInspectingMatId(null)}
            isAdmin={isAdmin}
            actorEmail={actorEmail}
            onUpdated={() => onReload?.(true)}
            triggerToast={triggerToast}
          />
        </Suspense>
      )}

      {/* Lazy-Loaded Continuous Smartphone Barcode Scanner */}
      <Suspense fallback={null}>
        {scannerOpen && (
          <BarcodeScanner
            continuous
            brandTitle="SOKLEANG"
            brandAccent="DEPOT"
            brandAccentColor="#f59e0b"
            lastScanNotice={scanNotice}
            onScanSuccess={handleBarcodeScanned}
            onClose={() => {
              setScannerOpen(false);
              setScanNotice("");
            }}
          />
        )}
      </Suspense>
    </div>
  );
}
