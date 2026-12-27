import { useState, useEffect, useRef, useMemo, useCallback, memo } from "react";
import { Html5Qrcode } from "html5-qrcode";
import {
  FiCamera,
  FiCameraOff,
  FiPlus,
  FiMinus,
  FiTrash2,
  FiSearch,
  FiCheckCircle,
  FiPrinter,
  FiRefreshCw,
  FiDollarSign,
  FiSmartphone,
  FiShoppingBag,
  FiZap,
  FiVolume2,
  FiVolumeX,
  FiX,
  FiArrowDown,
  FiArrowRight,
  FiTag,
  FiChevronDown,
  FiWifiOff,
  FiUploadCloud,
  FiPauseCircle,
  FiPlay,
  FiUsers,
  FiMaximize,
  FiClock,
  FiBluetooth,
  FiShare2,
  FiFileText,
} from "react-icons/fi";
import { QRCodeSVG } from "qrcode.react";
import { adminApi } from "../services/adminApi";
import { analyticsApi } from "../services/analyticsApi";
import { supabase } from "../../../shared/services/supabase";
import { fmt, computeBillTotals } from "../../../shared/utils/currency";
import { buildDynamicKhqr, getCustomerKhqrPresentation } from "../../../shared/utils/khqr";
import {
  connectBluetoothPrinter,
  disconnectThermalPrinter,
  getPrinterStatus,
  loadPrinterPrefs,
  savePrinterPrefs,
  printReceiptSystem,
  printReceiptBluetooth,
  shareOrDownloadReceiptImage,
} from "../../../shared/utils/thermalPrinter";
import {
  DEFAULT_KHQR_CONFIG,
  loadLocalExchangeRate,
  loadLocalKhqrConfig,
} from "../../../shared/utils/storePrefs";
import {
  extractClearanceDiscount,
  normalizeImageUrl,
  normalizeTagList,
  toCambodiaDateKey,
} from "../utils/product";
import { getCategoryLabel, getCategorySearchString } from "../data/categories";
import Button from "../../../shared/components/ui/Button";
import { useTranslation } from "react-i18next";

const DEFAULT_RATE = 4000;
const MIN_RATE = 1000;
const MAX_RATE = 10000;
const MAX_QTY = 999;
const MAX_CASH_USD = 100000;
const MAX_CASH_KHR = 400000000;
const SCAN_COOLDOWN_MS = 1200;
const PAGE_SIZE = 36;
const HELD_BILLS_KEY = "sophea_pos_held_bills_v2";
const MAX_HELD_BILLS = 8;

function loadHeldBills() {
  try {
    const raw = JSON.parse(localStorage.getItem(HELD_BILLS_KEY) || "[]");
    return Array.isArray(raw) ? raw.slice(0, MAX_HELD_BILLS) : [];
  } catch {
    return [];
  }
}

function saveHeldBills(list) {
  try {
    localStorage.setItem(HELD_BILLS_KEY, JSON.stringify(list.slice(0, MAX_HELD_BILLS)));
  } catch {
    // Ignore quota errors
  }
}

let sharedAudioCtx = null;
function playScannerSound(type = "scan") {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!sharedAudioCtx || sharedAudioCtx.state === "closed") {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === "suspended") sharedAudioCtx.resume();

    const now = sharedAudioCtx.currentTime;
    if (type === "scan") {
      const o1 = sharedAudioCtx.createOscillator();
      const o2 = sharedAudioCtx.createOscillator();
      const g = sharedAudioCtx.createGain();
      const g2 = sharedAudioCtx.createGain();

      o1.type = "triangle";
      o2.type = "square";
      o1.frequency.setValueAtTime(2650, now);
      o2.frequency.setValueAtTime(5300, now);
      g2.gain.setValueAtTime(0.18, now);

      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.32, now + 0.005);
      g.gain.setValueAtTime(0.32, now + 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.072);

      o1.connect(g);
      o2.connect(g2);
      g2.connect(g);
      g.connect(sharedAudioCtx.destination);
      o1.start(now);
      o2.start(now);
      o1.stop(now + 0.075);
      o2.stop(now + 0.075);
    } else if (type === "complete") {
      [2100, 2800].forEach((freq, i) => {
        const o = sharedAudioCtx.createOscillator();
        const g = sharedAudioCtx.createGain();
        const s = now + i * 0.085;
        o.type = "triangle";
        o.frequency.setValueAtTime(freq, s);
        g.gain.setValueAtTime(0.28, s);
        g.gain.exponentialRampToValueAtTime(0.001, s + 0.075);
        o.connect(g);
        g.connect(sharedAudioCtx.destination);
        o.start(s);
        o.stop(s + 0.08);
      });
    } else {
      [0, 0.12].forEach((offset) => {
        const o = sharedAudioCtx.createOscillator();
        const g = sharedAudioCtx.createGain();
        const s = now + offset;
        o.type = "sawtooth";
        o.frequency.setValueAtTime(240, s);
        g.gain.setValueAtTime(0.22, s);
        g.gain.exponentialRampToValueAtTime(0.001, s + 0.09);
        o.connect(g);
        g.connect(sharedAudioCtx.destination);
        o.start(s);
        o.stop(s + 0.095);
      });
    }
  } catch {
    // Ignore audio context restrictions
  }
}

function releaseCameraHardware() {
  try {
    const el = document.getElementById("pos-continuous-reader");
    if (!el) return;
    el.querySelectorAll("video").forEach((v) => {
      v.srcObject?.getTracks?.().forEach((t) => t.stop());
      v.srcObject = null;
    });
  } catch {
    // Ignore cleanup errors
  }
}

function createPosOrderId() {
  const timePart = Date.now().toString(36).toUpperCase().slice(-5);
  let randPart = "";
  try {
    if (typeof crypto !== "undefined" && crypto.getRandomValues) {
      const bytes = new Uint8Array(2);
      crypto.getRandomValues(bytes);
      randPart = ((bytes[0] << 8) | bytes[1])
        .toString(36)
        .toUpperCase()
        .padStart(3, "0")
        .slice(-3);
    }
  } catch {
    // Fallback below
  }
  if (!randPart) {
    randPart = Math.floor(100 + Math.random() * 900).toString();
  }
  return `POS-${timePart}${randPart}`;
}

const PosProductCard = memo(function PosProductCard({
  product,
  qtyInBill,
  safeRate,
  onSelect,
}) {
  const price = Math.max(0, Number(product.price ?? product.price_usd ?? 0));
  const khr = Math.round((price * safeRate) / 100) * 100;
  const imgSrc = normalizeImageUrl(product);
  const sizes = normalizeTagList(product.sizes);
  const stockQty = Number(product.stock ?? 0);
  const isOut = stockQty <= 0;
  const isLow = stockQty > 0 && stockQty < 5;
  const clearance = extractClearanceDiscount(product);

  return (
    <button
      type="button"
      onClick={() => onSelect(product)}
      className={`relative flex flex-col items-start text-left p-2.5 rounded-xl border transition active:scale-[0.97] w-full overflow-hidden cursor-pointer ${
        qtyInBill > 0
          ? "border-2 border-blue-600 bg-blue-50/70 dark:bg-blue-500/15"
          : isOut
            ? "border-rose-200/80 dark:border-rose-500/30 bg-white/80 dark:bg-slate-900/80 opacity-85 hover:border-rose-400"
            : clearance.isDiscounted
              ? "border-rose-300/90 dark:border-rose-500/40 bg-white dark:bg-slate-900 hover:border-rose-500"
              : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-blue-400"
      }`}
    >
      {qtyInBill > 0 && (
        <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-full bg-blue-600 text-white text-[10px] font-extrabold z-10">
          ×{qtyInBill}
        </span>
      )}
      {(isOut || isLow) && (
        <span
          className={`absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-full text-[9.5px] font-extrabold z-10 ${
            isOut
              ? "bg-rose-600 text-white"
              : "bg-amber-500 text-white"
          }`}
        >
          {isOut ? "Out (0)" : `Low (${stockQty})`}
        </span>
      )}
      <div className="relative w-full mb-2">
        {imgSrc ? (
          <img
            src={imgSrc}
            alt={product.name}
            loading="lazy"
            decoding="async"
            className="w-full h-18 object-contain rounded-lg bg-slate-50 dark:bg-slate-950 p-1"
          />
        ) : (
          <div className="w-full h-18 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400">
            <FiShoppingBag size={20} />
          </div>
        )}
        {clearance.isDiscounted && (
          <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded-md bg-rose-600 text-white text-[9.5px] font-black shadow-xs">
            -{clearance.discountPct}%
          </span>
        )}
      </div>
      <div className="text-xs font-semibold text-slate-900 dark:text-white w-full truncate">
        {product.name}
      </div>
      <div className="flex items-center justify-between w-full mt-0.5 gap-1">
        <div className="flex items-baseline gap-1 min-w-0 flex-wrap">
          <span
            className={`text-xs font-extrabold tabular-nums ${
              clearance.isDiscounted
                ? "text-rose-600 dark:text-rose-400"
                : "text-blue-600 dark:text-blue-400"
            }`}
          >
            {fmt(price)}
          </span>
          {clearance.isDiscounted && (
            <span className="text-[10px] font-semibold text-slate-400 line-through tabular-nums">
              {fmt(clearance.originalPrice)}
            </span>
          )}
        </div>
        {sizes[0] ? (
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-300 font-semibold truncate max-w-[60px]">
            {sizes[0]}
          </span>
        ) : (
          <span className="text-[10px] text-slate-400">Qty {stockQty}</span>
        )}
      </div>
      <div className="text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
        {khr.toLocaleString()} ៛
      </div>
    </button>
  );
});

export default function PosCashierTab({
  products = [],
  user,
  profile,
  khqrConfig,
  activeShift,
  onOpenShiftModal,
  onSaleCompleted,
  onCreditRecorded,
  triggerToast,
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language || "en";
  const isKm = lang.toLowerCase().startsWith("km");
  const isStaff = profile?.role === "admin" || profile?.role === "cashier";

  const [cart, setCart] = useState([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [scrollDirection, setScrollDirection] = useState("vertical");
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [exchangeRate, setExchangeRate] = useState(() => loadLocalExchangeRate());
  const [khqrCfg, setKhqrCfg] = useState(() => ({
    ...DEFAULT_KHQR_CONFIG,
    ...loadLocalKhqrConfig(),
    ...(khqrConfig || {}),
  }));
  const [qrCurrency, setQrCurrency] = useState("USD");
  const [showFullQr, setShowFullQr] = useState(false);
  const [autoCheckKhqr, setAutoCheckKhqr] = useState(() =>
    Boolean(khqrConfig?.auto_verify_payment ?? loadLocalKhqrConfig().auto_verify_payment),
  );
  const [khqrVerifyState, setKhqrVerifyState] = useState({
    checking: false,
    paid: false,
    unconfigured: false,
    statusText: "",
  });
  const [creditCustomerName, setCreditCustomerName] = useState("");
  const [creditDueDate, setCreditDueDate] = useState(() =>
    toCambodiaDateKey(new Date(Date.now() + 7 * 86400000)),
  );
  const [creditCustomers, setCreditCustomers] = useState([]);
  const [tenderedUsd, setTenderedUsd] = useState("");
  const [tenderedKhr, setTenderedKhr] = useState("");

  const [scannerOpen, setScannerOpen] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [lastScannedBanner, setLastScannedBanner] = useState(null);
  const [isCompleting, setIsCompleting] = useState(false);
  const [completedReceipt, setCompletedReceipt] = useState(null);
  const [isBillVisible, setIsBillVisible] = useState(false);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );
  const [offlineCount, setOfflineCount] = useState(0);
  const [isSyncingOffline, setIsSyncingOffline] = useState(false);
  const [heldBills, setHeldBills] = useState(() => loadHeldBills());
  const [printerPrefs, setPrinterPrefs] = useState(() => loadPrinterPrefs());
  const [printerStatus, setPrinterStatus] = useState(() => getPrinterStatus());
  const [connectingPrinter, setConnectingPrinter] = useState(false);
  const [printingBt, setPrintingBt] = useState(false);
  const receiptWidth = printerPrefs.paperWidth || "80mm";
  const [discountType, setDiscountType] = useState("usd");
  const [discountValue, setDiscountValue] = useState("");

  const html5QrCodeRef = useRef(null);
  const lastScanRef = useRef({ code: "", time: 0 });
  const bannerTimerRef = useRef(null);
  const soundEnabledRef = useRef(soundEnabled);
  const billSectionRef = useRef(null);
  const submittingRef = useRef(false);
  const searchInputRef = useRef(null);
  const discountInputRef = useRef(null);
  const completeSaleRef = useRef(null);
  const creditLoadedRef = useRef(false);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    const syncPrinter = () => {
      setPrinterPrefs(loadPrinterPrefs());
      setPrinterStatus(getPrinterStatus());
    };
    window.addEventListener("thermal-printer-changed", syncPrinter);
    return () => window.removeEventListener("thermal-printer-changed", syncPrinter);
  }, []);

  const handleToggleBluetoothPrinter = async () => {
    if (connectingPrinter) return;
    if (printerStatus.connected) {
      await disconnectThermalPrinter();
      triggerToast?.(
        isKm ? "បានផ្តាច់ម៉ាស៊ីនបោះពុម្ព Bluetooth" : "Bluetooth printer disconnected",
        "info",
      );
      return;
    }
    setConnectingPrinter(true);
    try {
      const next = await connectBluetoothPrinter();
      triggerToast?.(
        isKm
          ? `បានភ្ជាប់ម៉ាស៊ីនបោះពុម្ព៖ ${next.deviceName}`
          : `Connected thermal printer: ${next.deviceName}`,
        "success",
      );
    } catch (err) {
      if (err?.name !== "NotFoundError") {
        triggerToast?.(err?.message || "Could not connect Bluetooth printer", "error");
      }
    } finally {
      setConnectingPrinter(false);
    }
  };

  const handlePrintReceiptBluetooth = async (receiptObj) => {
    if (!receiptObj || printingBt) return;
    setPrintingBt(true);
    try {
      await printReceiptBluetooth(receiptObj, receiptWidth);
      triggerToast?.(
        isKm ? "បានបោះពុម្ពវិក្កយបត្រតាម Bluetooth!" : "Printed receipt via Bluetooth!",
        "success",
      );
    } catch (err) {
      triggerToast?.(
        `Bluetooth print failed: ${err?.message || "Check connection"}`,
        "error",
      );
    } finally {
      setPrintingBt(false);
    }
  };

  const [sharingReceiptImg, setSharingReceiptImg] = useState(false);

  const handleShareReceiptImage = async (receiptObj) => {
    if (!receiptObj || sharingReceiptImg) return;
    setSharingReceiptImg(true);
    try {
      const res = await shareOrDownloadReceiptImage(receiptObj, receiptWidth);
      if (res?.mode === "downloaded") {
        triggerToast?.(
          isKm
            ? "បានរក្សាទុករូបភាពវិក្កយបត្រ (PNG)!"
            : "Receipt PNG image saved!",
          "success",
        );
      }
    } catch (err) {
      triggerToast?.(
        err?.message || "Could not export receipt image",
        "error",
      );
    } finally {
      setSharingReceiptImg(false);
    }
  };

  useEffect(() => {
    if (khqrConfig) {
      setKhqrCfg((prev) => ({ ...prev, ...khqrConfig }));
      if (khqrConfig.auto_verify_payment !== undefined) {
        setAutoCheckKhqr(Boolean(khqrConfig.auto_verify_payment));
      }
    }
  }, [khqrConfig]);

  useEffect(() => {
    const onPrefsUpdated = (e) => {
      if (e?.detail?.exchangeRate) setExchangeRate(e.detail.exchangeRate);
      if (e?.detail?.khqrConfig) {
        setKhqrCfg((prev) => ({ ...prev, ...e.detail.khqrConfig }));
        if (e.detail.khqrConfig.auto_verify_payment !== undefined) {
          setAutoCheckKhqr(Boolean(e.detail.khqrConfig.auto_verify_payment));
        }
      }
    };
    window.addEventListener("store-prefs-updated", onPrefsUpdated);
    return () => window.removeEventListener("store-prefs-updated", onPrefsUpdated);
  }, []);

  useEffect(() => {
    if (paymentMethod !== "credit" || creditLoadedRef.current) return;
    creditLoadedRef.current = true;
    analyticsApi.fetchCreditCustomerNames(200).then((names) => {
      if (names?.length) setCreditCustomers(names);
    });
  }, [paymentMethod]);

  const refreshOfflineCount = useCallback(async () => {
    const queued = await adminApi.getOfflineQueue();
    setOfflineCount(queued.length);
    return queued.length;
  }, []);

  const handleFlushOfflineQueue = useCallback(async () => {
    if (isSyncingOffline) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    setIsSyncingOffline(true);
    try {
      const { synced, remaining } = await adminApi.flushOfflineQueue(
        user?.email || "",
      );
      setOfflineCount(remaining);
      if (synced > 0) {
        triggerToast?.(
          isKm
            ? `បានបញ្ជូនវិក្កយបត្រ Offline ចំនួន ${synced} ទៅកាន់ប្រព័ន្ធ!`
            : `Synced ${synced} offline POS sale(s) to Supabase!`,
          "success",
        );
        onSaleCompleted?.(null, []);
      }
    } finally {
      setIsSyncingOffline(false);
    }
  }, [isSyncingOffline, user?.email, triggerToast, isKm, onSaleCompleted]);

  useEffect(() => {
    refreshOfflineCount();
    const onQueueChanged = () => refreshOfflineCount();
    const onOnline = () => {
      setIsOnline(true);
      handleFlushOfflineQueue();
    };
    const onOffline = () => setIsOnline(false);

    window.addEventListener("pos-offline-queue-changed", onQueueChanged);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("pos-offline-queue-changed", onQueueChanged);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [refreshOfflineCount, handleFlushOfflineQueue]);

  useEffect(() => {
    setVisibleLimit(PAGE_SIZE);
  }, [searchQuery, selectedCategory]);

  useEffect(() => {
    const el = billSectionRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const obs = new IntersectionObserver(
      ([entry]) => setIsBillVisible(entry.isIntersecting),
      { threshold: 0.15 },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const safeRate = useMemo(() => {
    const n = Number(exchangeRate);
    if (!Number.isFinite(n) || n < MIN_RATE) return DEFAULT_RATE;
    return Math.min(MAX_RATE, Math.round(n));
  }, [exchangeRate]);

  const { barcodeMap, activeProducts, categories, noBarcodeCount } = useMemo(() => {
    const map = new Map();
    const active = [];
    const catSet = new Set();
    let missing = 0;

    (products || []).forEach((p) => {
      if (!p || p.in_stock === false) return;
      active.push(p);

      const cat = String(p.category || "").trim();
      if (cat) catSet.add(cat);

      const codes = [p.barcode, p.code, p.sku]
        .filter(Boolean)
        .map((c) => String(c).trim().toLowerCase());

      if (codes.length === 0) missing += 1;
      [...codes, String(p.id).toLowerCase()].forEach((c) => {
        if (c) map.set(c, { product: p, isCase: false, packQty: 1 });
      });

      const caseCode = String(p.case_barcode || "").trim().toLowerCase();
      const packQty = Math.max(1, Number(p.case_pack_qty || 1));
      const casePrice = Number(p.case_price || 0);
      if (caseCode && packQty > 1 && casePrice > 0) {
        map.set(caseCode, {
          product: p,
          isCase: true,
          packQty,
          unitPrice: casePrice,
        });
      }
    });

    return {
      barcodeMap: map,
      activeProducts: active,
      categories: Array.from(catSet),
      noBarcodeCount: missing,
    };
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeProducts.filter((p) => {
      if (selectedCategory === "__no_barcode__") {
        if (p.barcode || p.code || p.sku) return false;
      } else if (
        selectedCategory !== "all" &&
        String(p.category || "").trim() !== selectedCategory
      ) {
        return false;
      }
      if (!q) return true;
      return (
        (p.name || "").toLowerCase().includes(q) ||
        String(p.barcode || "").toLowerCase().includes(q) ||
        String(p.case_barcode || "").toLowerCase().includes(q) ||
        getCategorySearchString(p.category).includes(q) ||
        normalizeTagList(p.sizes).join(" ").toLowerCase().includes(q)
      );
    });
  }, [activeProducts, searchQuery, selectedCategory]);

  const displayedProducts = useMemo(
    () => filteredProducts.slice(0, visibleLimit),
    [filteredProducts, visibleLimit],
  );

  const cartUnitsRef = useRef(new Map());
  const { cartQtyMap, cartUnitsMap } = useMemo(() => {
    const qtyMap = new Map();
    const unitMap = new Map();
    cart.forEach((i) => {
      qtyMap.set(i.id, (qtyMap.get(i.id) || 0) + i.qty);
      unitMap.set(
        i.id,
        (unitMap.get(i.id) || 0) + i.qty * Math.max(1, Number(i.packQty || 1)),
      );
    });
    cartUnitsRef.current = unitMap;
    return { cartQtyMap: qtyMap, cartUnitsMap: unitMap };
  }, [cart]);

  const productStockMap = useMemo(() => {
    const map = new Map();
    (products || []).forEach((p) => {
      if (p?.id != null) map.set(p.id, Number(p.stock ?? 0));
    });
    return map;
  }, [products]);

  const showScanFeedback = useCallback((text, isError = false) => {
    if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
    setLastScannedBanner({ text, isError });
    bannerTimerRef.current = setTimeout(() => setLastScannedBanner(null), 2000);
  }, []);

  const addItemToBill = useCallback(
    (productOrEntry) => {
      const isEntry = Boolean(productOrEntry?.product);
      const product = isEntry ? productOrEntry.product : productOrEntry;
      if (!product?.id) return;

      const isCase = Boolean(isEntry && productOrEntry.isCase);
      const packQty = isCase ? Math.max(1, Number(productOrEntry.packQty || 1)) : 1;
      const unitPrice = isCase
        ? Math.max(0, Number(productOrEntry.unitPrice || 0))
        : Math.max(0, Number(product.price ?? product.price_usd ?? 0));
      const lineKey = isCase ? `${product.id}:case` : `${product.id}:unit`;
      const displayName = isCase
        ? `${String(product.name || "Product").slice(0, 100)} (Case ×${packQty})`
        : String(product.name || "Product").slice(0, 120);

      const clearance = !isCase ? extractClearanceDiscount(product) : { isDiscounted: false };
      setCart((prev) => {
        const idx = prev.findIndex((i) => (i.lineKey || `${i.id}:unit`) === lineKey);
        if (idx > -1) {
          if (prev[idx].qty >= MAX_QTY) return prev;
          const next = [...prev];
          next[idx] = { ...next[idx], qty: next[idx].qty + 1 };
          return next;
        }
        return [
          {
            id: product.id,
            lineKey,
            name: displayName,
            price: unitPrice,
            originalPrice: clearance.isDiscounted ? clearance.originalPrice : null,
            discountPct: clearance.isDiscounted ? clearance.discountPct : 0,
            packQty,
            isCase,
            qty: 1,
          },
          ...prev,
        ];
      });

      if (soundEnabledRef.current) playScannerSound("scan");
      try {
        navigator.vibrate?.(35);
      } catch {
        // Ignore
      }
      const stockQty = Number(product.stock ?? 0);
      const currentUnits = cartUnitsRef.current.get(product.id) || 0;
      const nextUnits = currentUnits + packQty;
      if (stockQty <= 0 || nextUnits > stockQty) {
        triggerToast?.(
          isKm
            ? `"${displayName}" — ស្តុកក្នុងប្រព័ន្ធនៅសល់ ${stockQty}`
            : `Low/Zero system stock for "${displayName}" (In stock: ${stockQty})`,
          "info",
        );
      }
      showScanFeedback(`+1 ${displayName} (${fmt(unitPrice)})`, false);
    },
    [showScanFeedback, triggerToast, isKm],
  );

  const updateQty = useCallback((lineKeyOrId, delta) => {
    setCart((prev) =>
      prev
        .map((i) => {
          const key = i.lineKey || i.id;
          return key === lineKeyOrId
            ? { ...i, qty: Math.min(MAX_QTY, i.qty + delta) }
            : i;
        })
        .filter((i) => i.qty > 0),
    );
  }, []);

  const removeItem = useCallback((lineKeyOrId) => {
    setCart((prev) => prev.filter((i) => (i.lineKey || i.id) !== lineKeyOrId));
  }, []);

  const clearBill = useCallback(() => {
    setCart([]);
    setTenderedUsd("");
    setTenderedKhr("");
    setDiscountValue("");
    setDiscountType("usd");
    setCompletedReceipt(null);
    lastScanRef.current = { code: "", time: 0 };
  }, []);

  const holdCurrentBill = useCallback(() => {
    if (!cart.length) return;
    const { totalItems, totalUsd } = computeBillTotals({
      items: cart,
      discountType,
      discountValue,
    });
    const nowTime = new Date().toLocaleTimeString(isKm ? "km-KH" : "en-US", {
      timeZone: "Asia/Phnom_Penh",
      hour: "2-digit",
      minute: "2-digit",
    });
    const entry = {
      id: `HOLD-${Date.now()}`,
      timeLabel: nowTime,
      items: cart,
      paymentMethod,
      discountType,
      discountValue,
      totalItems,
      totalUsd,
    };
    const next = [entry, ...heldBills].slice(0, MAX_HELD_BILLS);
    setHeldBills(next);
    saveHeldBills(next);
    clearBill();
    triggerToast?.(
      isKm
        ? `បានតម្កល់វិក្កយបត្រ (${totalItems} មុខ • ${fmt(totalUsd)})`
        : `Bill put on hold (${totalItems} items • ${fmt(totalUsd)})`,
      "info",
    );
  }, [cart, paymentMethod, discountType, discountValue, heldBills, clearBill, triggerToast, isKm]);

  const resumeHeldBill = useCallback(
    (billId) => {
      const target = heldBills.find((b) => b.id === billId);
      if (!target) return;
      let nextHeld = heldBills.filter((b) => b.id !== billId);

      // Preserve active cart automatically if cashier already scanned something
      if (cart.length > 0) {
        const { totalItems: activeItems, totalUsd: activeUsd } = computeBillTotals({
          items: cart,
          discountType,
          discountValue,
        });
        const nowTime = new Date().toLocaleTimeString(isKm ? "km-KH" : "en-US", {
          timeZone: "Asia/Phnom_Penh",
          hour: "2-digit",
          minute: "2-digit",
        });
        nextHeld = [
          {
            id: `HOLD-${Date.now()}`,
            timeLabel: nowTime,
            items: cart,
            paymentMethod,
            discountType,
            discountValue,
            totalItems: activeItems,
            totalUsd: activeUsd,
          },
          ...nextHeld,
        ].slice(0, MAX_HELD_BILLS);
      }

      setHeldBills(nextHeld);
      saveHeldBills(nextHeld);
      setCart(target.items || []);
      setPaymentMethod(
        ["bank", "credit"].includes(target.paymentMethod) ? target.paymentMethod : "cash",
      );
      setDiscountType(target.discountType === "pct" ? "pct" : "usd");
      setDiscountValue(target.discountValue ? String(target.discountValue) : "");
      setTenderedUsd("");
      setTenderedKhr("");
    },
    [heldBills, cart, paymentMethod, discountType, discountValue, isKm],
  );

  const discardHeldBill = useCallback(
    (billId) => {
      const next = heldBills.filter((b) => b.id !== billId);
      setHeldBills(next);
      saveHeldBills(next);
    },
    [heldBills],
  );

  const handleBarcodeDetectedRef = useRef(null);
  handleBarcodeDetectedRef.current = (rawText) => {
    const cleanCode = String(rawText || "").trim().slice(0, 64);
    if (!cleanCode) return;

    const now = Date.now();
    if (
      lastScanRef.current.code === cleanCode &&
      now - lastScanRef.current.time < SCAN_COOLDOWN_MS
    ) {
      return;
    }

    lastScanRef.current = { code: cleanCode, time: now };
    const match = barcodeMap.get(cleanCode.toLowerCase());

    if (match) {
      addItemToBill(match);
    } else {
      if (soundEnabledRef.current) playScannerSound("error");
      try {
        navigator.vibrate?.([80, 50, 80]);
      } catch {
        // Ignore
      }
      showScanFeedback(
        `${t("pos.barcode_not_found", "Barcode not found")}: ${cleanCode}`,
        true,
      );
      setSelectedCategory("all");
      setSearchQuery(cleanCode);
    }
  };

  const stopScanner = useCallback(async () => {
    const instance = html5QrCodeRef.current;
    html5QrCodeRef.current = null;
    if (instance) {
      try {
        if (instance.isScanning) await instance.stop();
      } catch {
        // Ignore
      }
      try {
        instance.clear();
      } catch {
        // Ignore
      }
    }
    releaseCameraHardware();
    setScannerOpen(false);
    setCameraStarting(false);
  }, []);

  const startScanner = useCallback(async () => {
    if (cameraStarting || html5QrCodeRef.current) return;
    setScannerOpen(true);
    setCameraStarting(true);

    setTimeout(async () => {
      try {
        if (!document.getElementById("pos-continuous-reader")) {
          setCameraStarting(false);
          return;
        }
        const qr = new Html5Qrcode("pos-continuous-reader");
        html5QrCodeRef.current = qr;

        await qr.start(
          { facingMode: "environment" },
          { fps: 18, qrbox: { width: 240, height: 115 }, aspectRatio: 1.777 },
          (decoded) => handleBarcodeDetectedRef.current?.(decoded),
          () => {},
        );
      } catch {
        releaseCameraHardware();
        triggerToast?.(
          t("pos.camera_error", "Could not access back camera. Please check permissions."),
          "error",
        );
        setScannerOpen(false);
        html5QrCodeRef.current = null;
      } finally {
        setCameraStarting(false);
      }
    }, 60);
  }, [cameraStarting, triggerToast, t]);

  useEffect(() => {
    let buf = "";
    let lastTime = 0;

    const onKeyDown = (e) => {
      const tag = e.target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const now = Date.now();
      if (now - lastTime > 80) buf = "";
      lastTime = now;

      if (e.key === "Enter" && buf.length >= 4) {
        e.preventDefault();
        const code = buf.trim();
        buf = "";
        handleBarcodeDetectedRef.current?.(code);
      } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        buf = (buf + e.key).slice(0, 64);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    return () => {
      if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
      stopScanner();
    };
  }, [stopScanner]);

  const handleUsdInput = (val) => {
    if (val === "") return setTenderedUsd("");
    const num = parseFloat(val);
    if (!Number.isFinite(num) || num < 0) return;
    if (num <= MAX_CASH_USD) setTenderedUsd(val);
  };

  const handleKhrInput = (val) => {
    if (val === "") return setTenderedKhr("");
    const num = parseFloat(val);
    if (!Number.isFinite(num) || num < 0) return;
    if (num <= MAX_CASH_KHR) setTenderedKhr(val);
  };

  const handleDiscountInput = (val) => {
    if (val === "") return setDiscountValue("");
    const num = parseFloat(val);
    if (!Number.isFinite(num) || num < 0) return;
    if (discountType === "pct" && num > 100) return setDiscountValue("100");
    if (discountType === "usd" && num > MAX_CASH_USD) return;
    setDiscountValue(val);
  };

  const totals = useMemo(
    () =>
      computeBillTotals({
        items: cart,
        discountType,
        discountValue,
        exchangeRate: safeRate,
        tenderedUsd,
        tenderedKhr,
        paymentMethod,
      }),
    [cart, safeRate, tenderedUsd, tenderedKhr, paymentMethod, discountType, discountValue],
  );

  const handleSearchKeyDown = (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const q = searchQuery.trim().toLowerCase();
    if (!q) return;

    const exact = barcodeMap.get(q);
    if (exact) {
      addItemToBill(exact);
      setSearchQuery("");
    } else if (filteredProducts.length === 1) {
      addItemToBill(filteredProducts[0]);
      setSearchQuery("");
    }
  };

    const khqrDisplay = useMemo(
      () => getCustomerKhqrPresentation(khqrCfg, "ASYA KRI", qrCurrency),
      [khqrCfg, qrCurrency],
    );

    const khqrPayload = useMemo(() => {
      if (paymentMethod !== "bank" || !cart.length || !khqrCfg.bakong_account_id) {
        return { qr: "", error: null };
      }
      return buildDynamicKhqr({
        bakongAccountID: khqrCfg.bakong_account_id,
        accountType: khqrCfg.account_type,
        merchantName: khqrCfg.merchant_name,
        merchantCity: khqrCfg.merchant_city,
        merchantID: khqrCfg.merchant_id,
        accountInformation: khqrCfg.account_information,
        usdAccountInformation: khqrCfg.usd_account_information,
        khrAccountInformation: khqrCfg.khr_account_information,
        acquiringBank: khqrCfg.acquiring_bank,
        rawKhqrString: khqrCfg.raw_khqr_string,
        qrMode: khqrCfg.qr_mode || "",
        amount: qrCurrency === "KHR" ? totals.totalKhr : totals.totalUsd,
        currency: qrCurrency,
        storeLabel: khqrCfg.store_label || "Sophea Mart",
        mobileNumber: "85561470636",
        billNumber: `POS-${Date.now().toString().slice(-6)}`,
        expirationMinutes: 60,
      });
    }, [paymentMethod, cart.length, khqrCfg, qrCurrency, totals.totalUsd, totals.totalKhr]);

    useEffect(() => {
      setKhqrVerifyState({
        checking: false,
        paid: false,
        unconfigured: false,
        statusText: "",
      });
    }, [khqrPayload.qr]);

    const verifyKhqrPayment = useCallback(
      async ({ manual = false, autoComplete = false } = {}) => {
        if (!khqrPayload.qr || !isOnline || khqrVerifyState.paid) return;
        setKhqrVerifyState((prev) => ({ ...prev, checking: true }));
        try {
          const {
            data: { session },
          } = await supabase.auth.getSession();
          const token = session?.access_token;
          if (!token) throw new Error("No session");

          const res = await fetch("/api/khqr-status", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ qr: khqrPayload.qr }),
          });

          if (!res.ok) {
            setAutoCheckKhqr(false);
            setKhqrVerifyState({
              checking: false,
              paid: false,
              unconfigured: true,
              statusText: manual
                ? isKm
                  ? "មុខងារពិនិត្យស្វ័យប្រវត្តិដំណើរការលើ Vercel (បច្ចុប្បន្នអាចបញ្ជាក់ដោយដៃ)"
                  : "Manual Confirm mode (deploy to Vercel + add BAKONG_API_TOKEN for auto-verify)"
                : "",
            });
            return;
          }

          const data = await res.json();
          if (data?.configured === false) {
            setAutoCheckKhqr(false);
            setKhqrVerifyState({
              checking: false,
              paid: false,
              unconfigured: true,
              statusText: isKm
                ? "បន្ថែម BAKONG_API_TOKEN លើ Vercel ដើម្បីពិនិត្យការបង់ប្រាក់ស្វ័យប្រវត្តិ"
                : "Manual Confirm active (add BAKONG_API_TOKEN on Vercel for auto-verify)",
            });
            return;
          }

          if (data?.paid) {
            if (soundEnabledRef.current) playScannerSound("complete");
            setKhqrVerifyState({
              checking: false,
              paid: true,
              unconfigured: false,
              statusText: isKm ? "ទទួលប្រាក់ KHQR ជោគជ័យ!" : "Payment Verified by Bakong!",
            });
            if (autoComplete && !submittingRef.current) {
              completeSaleRef.current?.();
            }
          } else {
            setKhqrVerifyState({
              checking: false,
              paid: false,
              unconfigured: false,
              statusText: manual
                ? isKm
                  ? "កំពុងរង់ចាំអតិថិជនស្កេនបង់ប្រាក់..."
                  : "Waiting for customer scan..."
                : "",
            });
          }
        } catch {
          setKhqrVerifyState((prev) => ({ ...prev, checking: false }));
        }
      },
      [khqrPayload.qr, isOnline, khqrVerifyState.paid, isKm],
    );

    useEffect(() => {
      if (
        !autoCheckKhqr ||
        paymentMethod !== "bank" ||
        !khqrPayload.qr ||
        khqrVerifyState.paid ||
        khqrVerifyState.unconfigured ||
        !isOnline
      ) {
        return;
      }
      const id = setInterval(() => {
        verifyKhqrPayment({ manual: false, autoComplete: true });
      }, 3500);
      return () => clearInterval(id);
    }, [
      autoCheckKhqr,
      paymentMethod,
      khqrPayload.qr,
      khqrVerifyState.paid,
      khqrVerifyState.unconfigured,
      isOnline,
      verifyKhqrPayment,
    ]);

    const handleCompleteSale = async () => {
    if (!isStaff || cart.length === 0 || isCompleting || submittingRef.current) {
      return;
    }

    if (paymentMethod === "cash" && !totals.isEnoughCash) {
      triggerToast?.(
        t(
          "pos.insufficient_cash",
          isKm
            ? "ប្រាក់ទទួលតិចជាងទឹកប្រាក់សរុប!"
            : "Cash received is less than the bill total!",
        ),
        "error",
      );
      return;
    }

    if (paymentMethod === "credit" && !creditCustomerName.trim()) {
      triggerToast?.(
        t(
          "pos.credit_customer_required",
          isKm
            ? "សូមបញ្ចូលឈ្មោះអតិថិជនសម្រាប់ការកត់ជំពាក់!"
            : "Please enter customer name for a credit sale!",
        ),
        "error",
      );
      return;
    }

    submittingRef.current = true;
    setIsCompleting(true);

    const orderId = createPosOrderId();
    const nowIso = new Date().toISOString();
    const safePayment =
      paymentMethod === "bank"
        ? "bank"
        : paymentMethod === "credit"
          ? "credit"
          : "cash";
    const orderStatus = safePayment === "credit" ? "pending" : "completed";
    const cashierName =
      profile?.full_name || user?.email?.split("@")[0] || "Cashier";

    try {
      const orderPayload = {
        id: orderId,
        user_id: user?.id || null,
        payment_method: safePayment,
        total_items: totals.totalItems,
        total_usd: totals.totalUsd,
        discount_usd: totals.discountUsd > 0 ? totals.discountUsd : 0,
        status: orderStatus,
      };

      const orderItemsPayload = cart.map((i) => ({
        order_id: orderId,
        product_id: i.id,
        product_name: i.name,
        quantity: i.qty,
        price: i.price,
        pack_qty: Number(i.packQty || 1),
      }));

      const creditPayload =
        safePayment === "credit"
          ? {
              customerName: creditCustomerName.trim(),
              itemsDesc: `${cart
                .slice(0, 6)
                .map((i) => `${i.qty}× ${i.name}`)
                .join(", ")}${cart.length > 6 ? ` (+${cart.length - 6})` : ""} [${orderId}]`,
              totalUsd: totals.totalUsd,
              dueDate:
                creditDueDate ||
                toCambodiaDateKey(new Date(Date.now() + 7 * 86400000)),
            }
          : null;

      const { queuedOffline, creditError, error: saleErr } =
        await adminApi.completePosSale({
          orderPayload,
          orderItemsPayload,
          creditPayload,
          actorEmail: user?.email || "",
        });

      if (saleErr) throw saleErr;

      if (safePayment === "credit" && !queuedOffline) {
        if (creditError) {
          triggerToast?.(
            `Order saved (${orderId}), but credit record warning: ${creditError.message}`,
            "info",
          );
        } else {
          onCreditRecorded?.();
        }
      }

      if (soundEnabledRef.current) playScannerSound("complete");

      const receiptData = {
        id: orderId,
        date: new Date().toLocaleString(isKm ? "km-KH" : "en-US", {
          timeZone: "Asia/Phnom_Penh",
        }),
        cashier: cashierName,
        paymentMethod: safePayment,
        creditCustomer: safePayment === "credit" ? creditCustomerName.trim() : "",
        items: [...cart],
        subtotalUsd: totals.subtotalUsd,
        discountUsd: totals.discountUsd,
        totalUsd: totals.totalUsd,
        totalKhr: totals.totalKhr,
        changeUsd: safePayment === "cash" ? totals.changeUsd : 0,
        changeKhr: safePayment === "cash" ? totals.changeKhr : 0,
        queuedOffline,
      };
      setCompletedReceipt(receiptData);

      if (printerPrefs.autoPrintReceipt && getPrinterStatus().connected) {
        printReceiptBluetooth(receiptData, receiptWidth).catch((err) => {
          triggerToast?.(
            `Auto-print skipped: ${err?.message || "Printer offline"}`,
            "info",
          );
        });
      }

      setCart([]);
      setTenderedUsd("");
      setTenderedKhr("");
      setDiscountValue("");
      setDiscountType("usd");
      setShowFullQr(false);
      if (safePayment === "credit") {
        setCreditCustomerName("");
      }
      if (queuedOffline) {
        triggerToast?.(
          isKm
            ? `រក្សាទុក Offline: ${orderId} (${fmt(totals.totalUsd)}) — នឹង Sync ពេលមានអ៊ីនធឺណិត`
            : `Saved offline: ${orderId} (${fmt(totals.totalUsd)}) — auto-syncs online`,
          "info",
        );
      } else {
        triggerToast?.(
          safePayment === "credit"
            ? `${orderId} → ${creditCustomerName.trim()} (${fmt(totals.totalUsd)})`
            : `${orderId} (${fmt(totals.totalUsd)})`,
          "success",
        );
      }
      onSaleCompleted?.(
        queuedOffline ? null : { ...orderPayload, created_at: nowIso },
        queuedOffline ? [] : orderItemsPayload,
      );
    } catch (err) {
      console.error("POS Checkout Error:", err);
      triggerToast?.(
        `Failed to record POS sale: ${err.message || "Database error"}`,
        "error",
      );
    } finally {
      submittingRef.current = false;
      setIsCompleting(false);
    }
  };

  completeSaleRef.current = handleCompleteSale;

  useEffect(() => {
    const onPosShortcut = (e) => {
      if (completedReceipt || showFullQr) {
        if (e.key === "Escape") {
          setCompletedReceipt(null);
          setShowFullQr(false);
        }
        return;
      }
      if (e.key === "F2") {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select?.();
      } else if (e.key === "F4") {
        e.preventDefault();
        holdCurrentBill();
      } else if (e.key === "F8") {
        e.preventDefault();
        discountInputRef.current?.focus();
        discountInputRef.current?.select?.();
      } else if (e.key === "F9") {
        e.preventDefault();
        completeSaleRef.current?.();
      }
    };
    window.addEventListener("keydown", onPosShortcut);
    return () => window.removeEventListener("keydown", onPosShortcut);
  }, [completedReceipt, showFullQr, holdCurrentBill]);

  return (
    <div className="space-y-4 pb-28 lg:pb-0">
      {/* Top Toolbar */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3 shadow-sm">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
            <FiZap size={20} />
          </div>
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white truncate">
              {t("pos.title", "Fast POS Counter Scanner")}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {t(
                "pos.subtitle",
                "Scan barcodes continuously or tap products below (auto-deducts stock)",
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenShiftModal && (
            <button
              type="button"
              onClick={onOpenShiftModal}
              className={`h-9 px-3 rounded-xl text-xs font-bold flex items-center gap-1.5 border cursor-pointer transition ${
                activeShift
                  ? "bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300"
                  : "bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-blue-400"
              }`}
            >
              <FiClock size={14} />
              <span>
                {activeShift
                  ? t("shift.open_badge", "Shift Open")
                  : t("shift.start_btn", "Start Shift")}
              </span>
            </button>
          )}

          {/* Rate */}
          <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold">
            <span className="text-slate-500 dark:text-slate-400">
              {t("pos.rate_label", "Rate")}:
            </span>
            <input
              type="number"
              min={MIN_RATE}
              max={MAX_RATE}
              step="50"
              className="no-spin w-14 px-1.5 py-0.5 rounded-md border border-blue-200 dark:border-blue-500/30 bg-white dark:bg-slate-900 text-center font-extrabold text-blue-600 dark:text-blue-400 outline-none"
              value={exchangeRate}
              onChange={(e) => setExchangeRate(e.target.value)}
              onBlur={() => setExchangeRate(safeRate)}
            />
            <span>៛</span>
            {[4000, 4100].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setExchangeRate(preset)}
                className={`px-2 py-0.5 rounded-md text-[11px] font-bold cursor-pointer ${
                  safeRate === preset
                    ? "bg-blue-600 text-white"
                    : "bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300"
                }`}
              >
                {preset}
              </button>
            ))}
          </div>

          {/* Sound Toggle */}
          <div className="inline-flex rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => {
                const next = !soundEnabled;
                setSoundEnabled(next);
                if (next) playScannerSound("scan");
              }}
              className={`px-2.5 py-2 text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                soundEnabled
                  ? "bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-500"
              }`}
            >
              {soundEnabled ? <FiVolume2 size={14} /> : <FiVolumeX size={14} />}
              {soundEnabled ? t("pos.beep_on", "Beep ON") : t("pos.muted", "Muted")}
            </button>
            <button
              type="button"
              onClick={() => playScannerSound("scan")}
              className="px-2.5 py-2 bg-slate-50 dark:bg-slate-900 text-xs font-bold text-slate-700 dark:text-slate-300 border-l border-slate-200 dark:border-slate-800 cursor-pointer"
            >
              {t("pos.test_sound", "Test")}
            </button>
          </div>

            <button
              type="button"
              onClick={handleToggleBluetoothPrinter}
              disabled={connectingPrinter}
              title={
                printerStatus.connected
                  ? `Connected: ${printerStatus.deviceName} (click to disconnect)`
                  : isKm
                    ? "ភ្ជាប់ម៉ាស៊ីនបោះពុម្ព Bluetooth"
                    : "Connect Bluetooth Thermal Printer"
              }
              className={`h-9 px-3 rounded-xl text-xs font-bold flex items-center gap-1.5 border cursor-pointer transition ${
                printerStatus.connected
                  ? "bg-emerald-50 dark:bg-emerald-500/15 border-emerald-300 dark:border-emerald-500/40 text-emerald-700 dark:text-emerald-300"
                  : "bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-blue-400"
              }`}
            >
              <FiBluetooth size={14} className={connectingPrinter ? "animate-pulse" : ""} />
              <span className="max-w-[115px] truncate">
                {connectingPrinter
                  ? isKm
                    ? "កំពុងភ្ជាប់..."
                    : "Pairing..."
                  : printerStatus.connected
                    ? printerStatus.deviceName
                    : isKm
                      ? "ម៉ាស៊ីន BT"
                      : "BT Printer"}
              </span>
            </button>

            <Button
            small
            variant={scannerOpen ? "danger" : "primary"}
            onClick={scannerOpen ? stopScanner : startScanner}
            className="h-9 px-3.5"
          >
            {scannerOpen ? <FiCameraOff size={15} /> : <FiCamera size={15} />}
            {scannerOpen
              ? t("pos.stop_camera", "Close Camera")
              : t("pos.start_camera", "Scan with Camera")}
          </Button>
        </div>
      </div>

      {/* Offline POS Queue & Connectivity Banner */}
      {(!isOnline || offlineCount > 0) && (
        <div
          className={`rounded-2xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 ${
            !isOnline
              ? "bg-amber-50 dark:bg-amber-500/10 border-amber-300 dark:border-amber-500/30 text-amber-800 dark:text-amber-300"
              : "bg-blue-50 dark:bg-blue-500/10 border-blue-200 dark:border-blue-500/30 text-blue-800 dark:text-blue-300"
          }`}
        >
          <div className="flex items-center gap-2.5 text-xs sm:text-sm font-semibold">
            {!isOnline ? (
              <FiWifiOff size={18} className="shrink-0" />
            ) : (
              <FiUploadCloud size={18} className="shrink-0" />
            )}
            <span>
              {!isOnline
                ? isKm
                  ? `កំពុងដំណើរការ Offline — វិក្កយបត្រថ្មីនឹងត្រូវរក្សាទុកក្នុងម៉ាស៊ីន (${offlineCount} កំពុងរង់ចាំ)`
                  : `Offline POS mode active — sales are safely queued in browser storage (${offlineCount} pending)`
                : isKm
                  ? `មានវិក្កយបត្រ Offline ចំនួន ${offlineCount} រង់ចាំបញ្ជូនទៅកាន់ Supabase`
                  : `${offlineCount} offline sale(s) queued and ready to sync to Supabase`}
            </span>
          </div>

          {offlineCount > 0 && isOnline && (
            <Button
              small
              variant="primary"
              onClick={handleFlushOfflineQueue}
              loading={isSyncingOffline}
            >
              <FiRefreshCw size={13} />
              {isKm ? "បញ្ជូនឥឡូវនេះ" : "Sync Now"} ({offlineCount})
            </Button>
          )}
        </div>
      )}

      {/* Main 2-Col Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left Catalog */}
        <div className="lg:col-span-7 space-y-4">
          {scannerOpen && (
            <div
              onClick={() => {
                lastScanRef.current = { code: "", time: 0 };
                showScanFeedback(
                  t("pos.ready_scan", "Ready! Hold barcode in front of camera"),
                  false,
                );
              }}
              className="rounded-2xl overflow-hidden bg-slate-950 border-2 border-blue-600 relative cursor-pointer"
            >
              <div id="pos-continuous-reader" className="w-full min-h-[210px]" />
              {cameraStarting && (
                <div className="absolute inset-0 flex items-center justify-center bg-slate-950/80 text-white text-sm font-semibold">
                  {t("pos.starting_camera", "Starting back-camera scanner...")}
                </div>
              )}
              {lastScannedBanner && (
                <div
                  className={`absolute bottom-3 left-3 right-3 px-3 py-2 rounded-xl text-white font-bold text-xs text-center z-10 ${
                    lastScannedBanner.isError ? "bg-rose-600/95" : "bg-emerald-600/95"
                  }`}
                >
                  {lastScannedBanner.text}
                </div>
              )}
              <div className="bg-slate-900 text-slate-300 px-3 py-2 text-[11px] flex items-center justify-between flex-wrap gap-2">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  {t("pos.continuous_mode", "Continuous Scan Mode")}
                </span>
                <span className="text-blue-400 font-semibold">
                  {t("pos.tap_rescan", "Tap camera to rescan same item")}
                </span>
              </div>
            </div>
          )}

          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 shadow-sm space-y-3">
            {/* Search */}
            <div className="relative">
              <FiSearch size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                ref={searchInputRef}
                type="text"
                maxLength={64}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                placeholder={t(
                  "pos.search_placeholder",
                  "Search product name, category, size, or barcode...",
                )}
                className="w-full pl-10 pr-16 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white outline-none focus:border-blue-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 px-2 py-1 rounded-lg bg-slate-200 dark:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  {t("pos.clear", "Clear")}
                </button>
              )}
            </div>

            {/* Category Chips */}
            <div className="flex gap-2 overflow-x-auto hide-scrollbar pb-1">
              <button
                type="button"
                onClick={() => setSelectedCategory("all")}
                className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-bold cursor-pointer ${
                  selectedCategory === "all"
                    ? "bg-blue-600 text-white"
                    : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300"
                }`}
              >
                {t("pos.all_categories", "All")} ({activeProducts.length})
              </button>
              {noBarcodeCount > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedCategory("__no_barcode__")}
                  className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-bold flex items-center gap-1 cursor-pointer ${
                    selectedCategory === "__no_barcode__"
                      ? "bg-amber-500 text-white"
                      : "bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300"
                  }`}
                >
                  <FiTag size={11} /> No Barcode ({noBarcodeCount})
                </button>
              )}
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-bold cursor-pointer ${
                    selectedCategory === cat
                      ? "bg-blue-600 text-white"
                      : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300"
                  }`}
                >
                  {getCategoryLabel(cat, lang)}
                </button>
              ))}
            </div>

            {/* Count + Layout Toggle */}
            <div className="flex items-center justify-between flex-wrap gap-2">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Showing <strong className="text-slate-900 dark:text-white">{displayedProducts.length}</strong> /{" "}
                <strong className="text-slate-900 dark:text-white">{filteredProducts.length}</strong> products
              </span>

              <div className="flex bg-slate-100 dark:bg-slate-800 p-1 rounded-xl gap-1">
                {[
                  { id: "vertical", icon: <FiArrowDown size={12} />, label: "Grid" },
                  { id: "horizontal", icon: <FiArrowRight size={12} />, label: "Swipe" },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setScrollDirection(m.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                      scrollDirection === m.id
                        ? "bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm"
                        : "text-slate-500 dark:text-slate-400"
                    }`}
                  >
                    {m.icon} {m.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Product Grid */}
            <div
              className={
                scrollDirection === "horizontal"
                  ? "grid grid-rows-2 grid-flow-col auto-cols-[136px] gap-2.5 overflow-x-auto pb-2 custom-scroll"
                  : "grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 max-h-[520px] overflow-y-auto custom-scroll pr-1"
              }
            >
              {displayedProducts.map((p) => (
                <PosProductCard
                  key={p.id}
                  product={p}
                  qtyInBill={cartQtyMap.get(p.id) || 0}
                  safeRate={safeRate}
                  onSelect={addItemToBill}
                />
              ))}
            </div>

            {filteredProducts.length > visibleLimit && (
              <Button
                full
                variant="secondary"
                small
                onClick={() => setVisibleLimit((prev) => prev + 48)}
              >
                <FiChevronDown size={15} /> Show More ({filteredProducts.length - visibleLimit})
              </Button>
            )}
          </div>
        </div>

        {/* Right Bill Counter */}
        <div
          ref={billSectionRef}
          className="lg:col-span-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 shadow-sm lg:sticky lg:top-20 space-y-3.5"
        >
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <FiShoppingBag size={16} className="text-blue-600 dark:text-blue-400" />
                {t("pos.current_bill", "Current Counter Bill")}
              </h3>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {totals.totalItems} {t("pos.items_unit", "items")}
              </span>
            </div>
            {cart.length > 0 && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={holdCurrentBill}
                  title={isKm ? "តម្កល់វិក្កយបត្រ" : "Hold / pause this bill"}
                  className="px-2.5 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <FiPauseCircle size={13} />{" "}
                  {t("pos.hold_bill", "Hold")}
                </button>
                <button
                  type="button"
                  onClick={clearBill}
                  className="px-2.5 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400 text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <FiTrash2 size={12} /> {t("pos.clear", "Clear")}
                </button>
              </div>
            )}
          </div>

          {/* Held Bills Quick Resume Strip */}
          {heldBills.length > 0 && (
            <div className="p-2.5 rounded-xl bg-amber-50/70 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/25 space-y-1.5">
              <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-amber-800 dark:text-amber-300 flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5">
                  <FiPauseCircle size={12} />
                  {t("pos.held_bills", "Held Bills")} ({heldBills.length})
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {heldBills.map((hb) => (
                  <div
                    key={hb.id}
                    className="inline-flex items-center rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-500/30 overflow-hidden text-xs shadow-2xs"
                  >
                    <button
                      type="button"
                      onClick={() => resumeHeldBill(hb.id)}
                      className="px-2 py-1 flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-100 hover:bg-amber-100/60 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <FiPlay size={11} className="text-amber-600 dark:text-amber-400" />
                      <span>{hb.timeLabel}</span>
                      <span className="text-blue-600 dark:text-blue-400">
                        {fmt(hb.totalUsd)}
                      </span>
                      <span className="text-[10px] text-slate-400">
                        ({hb.totalItems})
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => discardHeldBill(hb.id)}
                      className="px-1.5 py-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 border-l border-amber-200 dark:border-slate-800 cursor-pointer"
                      aria-label="Discard held bill"
                    >
                      <FiX size={11} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="max-h-60 overflow-y-auto custom-scroll space-y-2">
            {cart.length === 0 ? (
              <div className="py-8 px-4 text-center text-xs text-slate-400 bg-slate-50 dark:bg-slate-950/60 rounded-xl">
                {t("pos.empty_bill", "Scan a barcode or tap any product to start a bill.")}
              </div>
            ) : (
              cart.map((item) => {
                const rowKey = item.lineKey || item.id;
                const lineKhr =
                  Math.round((item.price * item.qty * safeRate) / 100) * 100;
                const sysStock = productStockMap.get(item.id);
                const unitsForProduct = cartUnitsMap.get(item.id) || 0;
                const overStock =
                  sysStock !== undefined && unitsForProduct > sysStock;
                return (
                  <div
                    key={rowKey}
                    className={`flex items-center justify-between gap-2 p-2.5 rounded-xl ${
                      overStock
                        ? "bg-amber-50 dark:bg-amber-500/10 border border-amber-300/80 dark:border-amber-500/30"
                        : "bg-slate-50 dark:bg-slate-800/50"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-semibold text-xs sm:text-sm text-slate-900 dark:text-white truncate">
                          {item.name}
                        </span>
                        {item.originalPrice > item.price + 0.005 && (
                          <span className="shrink-0 px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 text-[10px] font-extrabold">
                            -{item.discountPct || Math.round((1 - item.price / item.originalPrice) * 100)}%
                          </span>
                        )}
                        {overStock && (
                          <span className="shrink-0 px-1.5 py-0.5 rounded bg-amber-200/80 dark:bg-amber-500/25 text-amber-900 dark:text-amber-200 text-[10px] font-extrabold">
                            {isKm ? `ស្តុក: ${sysStock}` : `Stock: ${sysStock}`}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        {item.originalPrice > item.price + 0.005 && (
                          <span className="line-through text-slate-400 mr-1">
                            {fmt(item.originalPrice)}
                          </span>
                        )}
                        <span
                          className={
                            item.originalPrice > item.price + 0.005
                              ? "font-bold text-rose-600 dark:text-rose-400"
                              : ""
                          }
                        >
                          {fmt(item.price)}
                        </span>{" "}
                        × {item.qty} ={" "}
                        <strong className="text-blue-600 dark:text-blue-400">
                          {fmt(item.price * item.qty)}
                        </strong>{" "}
                        ({lineKhr.toLocaleString()} ៛)
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => updateQty(rowKey, -1)}
                        className="w-7 h-7 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-center cursor-pointer"
                      >
                        <FiMinus size={12} />
                      </button>
                      <span className="w-6 text-center text-xs font-bold">{item.qty}</span>
                      <button
                        type="button"
                        onClick={() => updateQty(rowKey, 1)}
                        className="w-7 h-7 rounded-lg bg-blue-600 text-white flex items-center justify-center cursor-pointer"
                      >
                        <FiPlus size={12} />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeItem(rowKey)}
                        className="p-1 text-rose-500 cursor-pointer"
                      >
                        <FiTrash2 size={13} />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Discount Bar */}
          {cart.length > 0 && (
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <span className="text-xs font-bold text-slate-600 dark:text-slate-300 shrink-0">
                {t("pos.discount", "Discount")}
              </span>
              <div className="flex items-center gap-1.5">
                <div className="inline-flex rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-bold">
                  {[
                    { id: "usd", label: "$" },
                    { id: "pct", label: "%" },
                  ].map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => {
                        setDiscountType(mode.id);
                        setDiscountValue("");
                      }}
                      className={`px-2 py-1 cursor-pointer transition ${
                        discountType === mode.id
                          ? "bg-blue-600 text-white"
                          : "text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
                <input
                  ref={discountInputRef}
                  type="number"
                  min="0"
                  max={discountType === "pct" ? 100 : undefined}
                  step={discountType === "pct" ? "1" : "0.05"}
                  value={discountValue}
                  onChange={(e) => handleDiscountInput(e.target.value)}
                  placeholder="0"
                  className="w-20 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-right text-xs font-bold text-slate-900 dark:text-white outline-none focus:border-blue-500"
                />
              </div>
            </div>
          )}

          {/* Totals Box */}
          <div className="rounded-xl bg-blue-50 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-500/20 p-3.5 space-y-1">
            {totals.discountUsd > 0 && (
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                <span>
                  {t("order_modal.subtotal", "Subtotal")}: {fmt(totals.subtotalUsd)}
                </span>
                <span className="text-rose-600 dark:text-rose-400 font-bold">
                  −{fmt(totals.discountUsd)}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-blue-800 dark:text-blue-300">
                {t("pos.total_due_usd", "TOTAL DUE (USD)")}
              </span>
              <span className="text-2xl font-extrabold text-blue-600 dark:text-blue-400">
                {fmt(totals.totalUsd)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-blue-800 dark:text-blue-300">
                {t("pos.total_due_khr", "TOTAL DUE (KHR)")}
              </span>
              <span className="text-base font-extrabold text-blue-700 dark:text-blue-300">
                {totals.totalKhr.toLocaleString()} ៛
              </span>
            </div>
          </div>

          {/* Payment Method */}
          <div className="grid grid-cols-3 gap-2">
            {[
              { id: "cash", icon: <FiDollarSign size={14} />, label: t("pos.cash_payment", "Cash") },
              { id: "bank", icon: <FiSmartphone size={14} />, label: t("pos.khqr_payment", "ABA KHQR") },
              { id: "credit", icon: <FiUsers size={14} />, label: t("pos.credit_payment", "Credit") },
            ].map((pm) => (
              <button
                key={pm.id}
                type="button"
                onClick={() => setPaymentMethod(pm.id)}
                className={`py-2.5 px-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition ${
                  paymentMethod === pm.id
                    ? pm.id === "credit"
                      ? "border-2 border-amber-500 bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300"
                      : "border-2 border-blue-600 bg-blue-50 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400"
                    : "border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300"
                }`}
              >
                {pm.icon} <span className="truncate">{pm.label}</span>
              </button>
            ))}
          </div>

          {/* Dynamic Bakong / ABA KHQR Panel */}
          {paymentMethod === "bank" && cart.length > 0 && (
            <div className="rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                  {t("pos.dynamic_khqr", "Dynamic KHQR")}
                </span>
                <div className="inline-flex rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 text-[11px] font-bold">
                  {["USD", "KHR"].map((cur) => (
                    <button
                      key={cur}
                      type="button"
                      onClick={() => setQrCurrency(cur)}
                      className={`px-2 py-0.5 cursor-pointer ${
                        qrCurrency === cur
                          ? "bg-blue-600 text-white"
                          : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300"
                      }`}
                    >
                      {cur}
                    </button>
                  ))}
                </div>
              </div>

              {khqrPayload.qr ? (
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-xl bg-white border border-slate-200 shrink-0">
                    <QRCodeSVG value={khqrPayload.qr} size={104} />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1.5 text-xs">
                    <div className="font-extrabold text-slate-900 dark:text-white truncate">
                      {khqrDisplay.merchantName}
                    </div>
                    <div className="text-blue-600 dark:text-blue-400 font-black text-base">
                      {qrCurrency === "KHR"
                        ? `${totals.totalKhr.toLocaleString()} ៛`
                        : fmt(totals.totalUsd)}
                    </div>
                    <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate">
                      {khqrDisplay.subtitle}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <button
                        type="button"
                        onClick={() => setShowFullQr(true)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold cursor-pointer"
                      >
                        <FiMaximize size={11} />{" "}
                        {t("pos.show_customer_qr", "Customer Screen QR")}
                      </button>
                      <button
                        type="button"
                        disabled={khqrVerifyState.checking || khqrVerifyState.paid}
                        onClick={() => verifyKhqrPayment({ manual: true, autoComplete: false })}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold cursor-pointer disabled:opacity-60"
                      >
                        <FiRefreshCw
                          size={11}
                          className={khqrVerifyState.checking ? "animate-spin" : ""}
                        />
                        {khqrVerifyState.paid
                          ? isKm
                            ? "បានបង់ប្រាក់"
                            : "Paid"
                          : isKm
                            ? "ពិនិត្យការបង់"
                            : "Verify Paid"}
                      </button>
                      {!khqrVerifyState.unconfigured && (
                        <button
                          type="button"
                          onClick={() => setAutoCheckKhqr((v) => !v)}
                          className={`px-2 py-1 rounded-lg text-[10.5px] font-bold cursor-pointer border ${
                            autoCheckKhqr
                              ? "bg-blue-50 dark:bg-blue-500/15 border-blue-400 text-blue-700 dark:text-blue-300"
                              : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-500"
                          }`}
                        >
                          {autoCheckKhqr
                            ? isKm
                              ? "Auto 3s: បើក"
                              : "Auto 3s: ON"
                            : isKm
                              ? "Auto: បិទ"
                              : "Auto: OFF"}
                        </button>
                      )}
                    </div>
                    {khqrVerifyState.statusText && (
                      <div
                        className={`text-[10.5px] font-bold mt-1 ${
                          khqrVerifyState.paid
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-slate-500 dark:text-slate-400"
                        }`}
                      >
                        {khqrVerifyState.statusText}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {isKm
                    ? "បន្ថែម Bakong ID នៅក្នុង 'ការកំណត់ & សុវត្ថិភាព' ដើម្បីបង្ហាញ QR កូដស្កេនស្វ័យប្រវត្តិ (បញ្ជីនៅតែអាចកត់ត្រា ABA KHQR បានធម្មតា)។"
                    : "Add your Bakong ID in Settings & Security to auto-render scannable dynamic KHQR codes here (you can still record KHQR payments normally)."}
                </div>
              )}
            </div>
          )}

          {/* Record as Customer Credit Panel */}
          {paymentMethod === "credit" && cart.length > 0 && (
            <div className="rounded-xl bg-amber-50/70 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/25 p-3.5 space-y-2.5 text-xs">
              <div className="font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                <FiFileText size={13} />
                {t("pos.credit_box_title", "Send Bill to Customer Credits Ledger")}
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  {t("credits.form.lbl_name", "Customer Name")} *
                </label>
                <input
                  list="pos-credit-customers"
                  type="text"
                  value={creditCustomerName}
                  onChange={(e) => setCreditCustomerName(e.target.value)}
                  placeholder={isKm ? "ឈ្មោះអតិថិជន..." : "Customer name..."}
                  className="w-full px-3 py-2 rounded-lg border border-amber-300 dark:border-amber-500/40 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-semibold outline-none focus:border-blue-500"
                />
                <datalist id="pos-credit-customers">
                  {creditCustomers.map((n) => (
                    <option key={n} value={n} />
                  ))}
                </datalist>
                {creditCustomers.length > 0 && (
                  <div className="flex flex-wrap gap-1 mt-1.5">
                    {creditCustomers.slice(0, 6).map((name) => {
                      const active = creditCustomerName.trim().toLowerCase() === name.toLowerCase();
                      return (
                        <button
                          key={name}
                          type="button"
                          onClick={() => setCreditCustomerName(name)}
                          className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold border transition cursor-pointer ${
                            active
                              ? "bg-amber-600 text-white border-amber-600"
                              : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-amber-200 dark:border-amber-500/30 hover:border-amber-500"
                          }`}
                        >
                          {name}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  {t("credits.form.lbl_due_date", "Due Date")}:
                </span>
                <div className="flex items-center gap-1.5">
                  {[7, 14, 30].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() =>
                        setCreditDueDate(
                          toCambodiaDateKey(new Date(Date.now() + d * 86400000)),
                        )
                      }
                      className="px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-500/30 text-[10.5px] font-bold text-amber-800 dark:text-amber-300 cursor-pointer"
                    >
                      +{d}d
                    </button>
                  ))}
                  <input
                    type="date"
                    value={creditDueDate}
                    onChange={(e) => setCreditDueDate(e.target.value)}
                    className="px-2 py-1 rounded-lg border border-amber-300 dark:border-amber-500/40 bg-white dark:bg-slate-900 text-[11px] font-semibold text-slate-900 dark:text-white outline-none"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Cash Calculator */}
          {paymentMethod === "cash" && cart.length > 0 && (
            <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-300 inline-flex items-center gap-1.5">
                  <FiDollarSign size={13} />
                  {t("pos.cash_calculator_title", "Cash Received & Change")}
                </span>
                {(tenderedUsd || tenderedKhr) && (
                  <button
                    type="button"
                    onClick={() => {
                      setTenderedUsd("");
                      setTenderedKhr("");
                    }}
                    className="px-2 py-0.5 rounded bg-rose-100 dark:bg-rose-500/20 text-rose-600 dark:text-rose-300 text-[11px] font-bold cursor-pointer"
                  >
                    Reset
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block mb-1">
                    {t("pos.received_usd", "USD ($)")}
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    placeholder="0.00"
                    value={tenderedUsd}
                    onChange={(e) => handleUsdInput(e.target.value)}
                    className="no-spin w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-extrabold text-slate-900 dark:text-white outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block mb-1">
                    {t("pos.received_khr", "Riel (៛)")}
                  </label>
                  <input
                    type="number"
                    inputMode="numeric"
                    min="0"
                    step="100"
                    placeholder="0"
                    value={tenderedKhr}
                    onChange={(e) => handleKhrInput(e.target.value)}
                    className="no-spin w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-extrabold text-slate-900 dark:text-white outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setTenderedUsd(String(totals.totalUsd));
                    setTenderedKhr("");
                  }}
                  className="py-1.5 rounded-lg border border-blue-400 bg-blue-50 dark:bg-blue-500/15 text-blue-600 dark:text-blue-300 text-[11px] font-extrabold cursor-pointer"
                >
                  Exact
                </button>
                {[1, 5, 10, 20, 50].map((b) => (
                  <button
                    key={b}
                    type="button"
                    onClick={() =>
                      handleUsdInput(
                        String(Math.round(((parseFloat(tenderedUsd) || 0) + b) * 100) / 100),
                      )
                    }
                    className="py-1.5 rounded-lg border border-emerald-300 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[11px] font-extrabold cursor-pointer"
                  >
                    +${b}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                {[
                  { km: "+1ពាន់", en: "+1k៛", v: 1000 },
                  { km: "+5ពាន់", en: "+5k៛", v: 5000 },
                  { km: "+1ម៉ឺន", en: "+10k៛", v: 10000 },
                  { km: "+2ម៉ឺន", en: "+20k៛", v: 20000 },
                  { km: "+5ម៉ឺន", en: "+50k៛", v: 50000 },
                  { km: "+10ម៉ឺន", en: "+100k៛", v: 100000 },
                ].map((b) => (
                  <button
                    key={b.v}
                    type="button"
                    onClick={() =>
                      handleKhrInput(String((parseFloat(tenderedKhr) || 0) + b.v))
                    }
                    className="py-1.5 rounded-lg border border-blue-200 dark:border-blue-500/30 bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 text-[11px] font-extrabold cursor-pointer"
                  >
                    {isKm ? b.km : b.en}
                  </button>
                ))}
              </div>

              {(totals.givenUsd > 0 || totals.givenKhr > 0) && (
                <div
                  className={`p-2.5 rounded-xl border text-xs ${
                    totals.isEnoughCash
                      ? "bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-300"
                      : "bg-rose-50 dark:bg-rose-500/15 border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300"
                  }`}
                >
                  {totals.isEnoughCash ? (
                    <>
                      <div className="flex justify-between font-extrabold">
                        <span>{t("pos.change_due", "CHANGE DUE")}:</span>
                        <span>
                          {fmt(totals.changeUsd)} ({totals.changeKhr.toLocaleString()} ៛)
                        </span>
                      </div>
                      {totals.wholeUsdChange > 0 && totals.remainderKhrChange > 0 && (
                        <div className="mt-1 font-semibold opacity-90">
                          ✓ Give: {fmt(totals.wholeUsdChange)} +{" "}
                          {totals.remainderKhrChange.toLocaleString()} ៛
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="flex justify-between font-bold">
                      <span>{t("pos.still_short", "Still short by")}:</span>
                      <span>{fmt(totals.totalUsd - totals.totalGivenInUsd)}</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <Button
            full
            variant={paymentMethod === "credit" ? "primary" : "success"}
            disabled={
              cart.length === 0 ||
              isCompleting ||
              (paymentMethod === "cash" && !totals.isEnoughCash)
            }
            onClick={handleCompleteSale}
            className="py-3 text-base"
          >
            {isCompleting ? (
              t("pos.recording_sale", "Recording Sale...")
            ) : paymentMethod === "credit" ? (
              <>
                <FiFileText size={16} />
                <span>
                  {t("pos.complete_credit", "Record Credit & Deduct Stock")} ({fmt(totals.totalUsd)})
                </span>
              </>
            ) : (
              <>
                <FiCheckCircle size={16} />
                <span>
                  {t("pos.complete_sale", "Complete Sale")} ({fmt(totals.totalUsd)})
                </span>
              </>
            )}
          </Button>

          <div className="hidden lg:flex items-center justify-center gap-3 text-[10.5px] text-slate-400 pt-0.5">
            <span>F2 {t("products_table.scan", "Search")}</span>
            <span>• F4 {t("pos.hold_bill", "Hold")}</span>
            <span>• F8 {t("pos.discount", "Discount")}</span>
            <span>• F9 {t("pos.complete_sale", "Complete")}</span>
          </div>
        </div>
      </div>

      {/* Mobile Jump Bar */}
      {cart.length > 0 && !isBillVisible && (
        <div
          onClick={() => billSectionRef.current?.scrollIntoView({ behavior: "smooth" })}
          className="lg:hidden fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] left-3 right-3 bg-slate-900 dark:bg-slate-800 text-white px-4 py-3 rounded-2xl flex items-center justify-between shadow-2xl z-40 cursor-pointer border border-slate-700"
        >
          <div>
            <div className="font-extrabold text-sm flex items-center gap-1.5">
              <FiShoppingBag size={14} className="text-emerald-400" />
              <span>
                {totals.totalItems} items • {fmt(totals.totalUsd)}
              </span>
            </div>
            <div className="text-[11px] text-slate-400">
              {totals.totalKhr.toLocaleString()} ៛
            </div>
          </div>
          <span className="px-3 py-1.5 rounded-xl bg-emerald-600 text-xs font-bold">
            View Bill ↓
          </span>
        </div>
      )}

      {/* Printable Receipt Modal */}
      {completedReceipt && (
        <div
          onClick={() => setCompletedReceipt(null)}
          className="fixed inset-0 z-[9999] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            id="pos-printable-receipt"
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-2xl text-slate-900 dark:text-white ${
              receiptWidth === "58mm" ? "pos-receipt-58" : ""
            }`}
          >
            <div className="text-center mb-3.5">
              <FiCheckCircle size={34} className="text-emerald-500 mx-auto no-print" />
              <h3 className="text-lg font-extrabold mt-2">SOPHEA MART</h3>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                #{completedReceipt.id} • {completedReceipt.date}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {t("pos.cashier_label", "Cashier")}: {completedReceipt.cashier}
              </div>
              {completedReceipt.paymentMethod === "credit" && (
                <div className="mt-1 inline-block px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 text-[11px] font-bold">
                  {t("pos.credit_receipt_badge", "CREDIT / UNPAID")}: {completedReceipt.creditCustomer}
                </div>
              )}
            </div>

            <div className="border-y border-dashed border-slate-300 dark:border-slate-700 py-2.5 my-3 space-y-1.5 text-xs">
              {completedReceipt.items.map((item) => (
                <div key={item.lineKey || item.id} className="flex justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate">
                      {item.name} × {item.qty}
                    </div>
                    {item.originalPrice > item.price + 0.005 && (
                      <div className="text-[10.5px] text-slate-400 tabular-nums">
                        <span className="line-through mr-1">{fmt(item.originalPrice)}</span>
                        <span className="text-rose-600 dark:text-rose-400 font-bold">
                          {fmt(item.price)} (-{item.discountPct || Math.round((1 - item.price / item.originalPrice) * 100)}%)
                        </span>
                      </div>
                    )}
                  </div>
                  <strong className="shrink-0">{fmt(item.price * item.qty)}</strong>
                </div>
              ))}
            </div>

            <div className="space-y-1 text-sm mb-4">
              {completedReceipt.discountUsd > 0 && (
                <>
                  <div className="flex justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span>{t("order_modal.subtotal", "Subtotal")}:</span>
                    <span>{fmt(completedReceipt.subtotalUsd)}</span>
                  </div>
                  <div className="flex justify-between text-xs text-rose-600 dark:text-rose-400 font-semibold">
                    <span>{t("pos.discount", "Discount")}:</span>
                    <span>−{fmt(completedReceipt.discountUsd)}</span>
                  </div>
                </>
              )}
              <div className="flex justify-between font-extrabold">
                <span>{t("pos.total_due_usd", "TOTAL DUE (USD)")}:</span>
                <span>{fmt(completedReceipt.totalUsd)}</span>
              </div>
              <div className="flex justify-between text-xs text-slate-600 dark:text-slate-400 font-bold">
                <span>{t("pos.total_due_khr", "TOTAL DUE (KHR)")}:</span>
                <span>{completedReceipt.totalKhr.toLocaleString()} ៛</span>
              </div>
              {completedReceipt.changeUsd > 0 && (
                <div className="flex justify-between text-xs font-bold text-emerald-600 dark:text-emerald-400 pt-1">
                  <span>{t("pos.change_due", "CHANGE DUE")}:</span>
                  <span>
                    {fmt(completedReceipt.changeUsd)} (
                    {completedReceipt.changeKhr.toLocaleString()} ៛)
                  </span>
                </div>
              )}
              <div className="text-center text-[11px] text-slate-500 dark:text-slate-400 pt-2">
                {t("order_modal.thank_you_1", "Thank you for shopping with us!")}
              </div>
            </div>

            {/* Thermal Paper Size Switcher + Print Actions (hidden when printing) */}
            <div className="no-print space-y-2.5">
              <div className="flex items-center justify-between text-xs bg-slate-50 dark:bg-slate-950 rounded-xl px-3 py-1.5 border border-slate-200 dark:border-slate-800">
                <span className="font-semibold text-slate-500 dark:text-slate-400">
                  {t("pos.thermal_paper", "Thermal Width")}:
                </span>
                <div className="inline-flex rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700">
                  {["58mm", "80mm"].map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => savePrinterPrefs({ paperWidth: sz })}
                      className={`px-2.5 py-0.5 font-bold cursor-pointer ${
                        receiptWidth === sz
                          ? "bg-blue-600 text-white"
                          : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300"
                      }`}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {printerStatus.connected ? (
                  <>
                    <Button
                      variant="success"
                      loading={printingBt}
                      onClick={() => handlePrintReceiptBluetooth(completedReceipt)}
                      className="flex-1"
                    >
                      <FiBluetooth size={15} />{" "}
                      {isKm ? "បោះពុម្ព BT" : "BT Print"}
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() => printReceiptSystem(completedReceipt, receiptWidth)}
                      title={isKm ? "បោះពុម្ពតាមប្រព័ន្ធ / USB" : "System / USB Print"}
                    >
                      <FiPrinter size={15} />
                    </Button>
                    <Button
                      variant="secondary"
                      loading={sharingReceiptImg}
                      onClick={() => handleShareReceiptImage(completedReceipt)}
                      title={
                        isKm
                          ? "ចែករំលែក ឬរក្សាទុកវិក្កយបត្រជា PNG"
                          : "Share / Save Receipt PNG"
                      }
                    >
                      <FiShare2 size={15} /> PNG
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      variant="secondary"
                      onClick={() => printReceiptSystem(completedReceipt, receiptWidth)}
                      className="flex-1"
                    >
                      <FiPrinter size={15} /> {t("pos.print_receipt", "Print Receipt")}
                    </Button>
                    <Button
                      variant="secondary"
                      loading={sharingReceiptImg}
                      onClick={() => handleShareReceiptImage(completedReceipt)}
                      title={
                        isKm
                          ? "ចែករំលែក ឬរក្សាទុកវិក្កយបត្រជា PNG"
                          : "Share / Save Receipt PNG"
                      }
                    >
                      <FiShare2 size={15} /> PNG
                    </Button>
                    {printerStatus.bleSupported && (
                      <Button
                        variant="ghost"
                        loading={connectingPrinter}
                        onClick={handleToggleBluetoothPrinter}
                        title={isKm ? "ភ្ជាប់ Bluetooth" : "Pair Bluetooth"}
                      >
                        <FiBluetooth size={15} />
                      </Button>
                    )}
                  </>
                )}
                <Button onClick={() => setCompletedReceipt(null)} className="flex-1">
                  <FiRefreshCw size={15} /> {t("pos.next_customer", "Next Customer")}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Fullscreen Customer KHQR Display Modal */}
      {showFullQr && khqrPayload.qr && (
        <div
          onClick={() => setShowFullQr(false)}
          className="fixed inset-0 z-[10020] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-white text-slate-900 shadow-2xl text-center overflow-hidden"
          >
            <div className="bg-[#e1232e] text-white px-5 py-3.5 flex items-center justify-between">
              <span className="text-base font-black tracking-widest">KHQR</span>
              <button
                type="button"
                onClick={() => setShowFullQr(false)}
                className="p-1.5 rounded-full bg-white/20 hover:bg-white/30 text-white cursor-pointer"
              >
                <FiX size={16} />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <div className="text-sm font-extrabold text-slate-900">
                  {khqrDisplay.merchantName}
                </div>
                <div className="text-3xl font-black text-blue-600 mt-1 tabular-nums">
                  {qrCurrency === "KHR"
                    ? `${totals.totalKhr.toLocaleString()} ៛`
                    : fmt(totals.totalUsd)}
                </div>
                <div className="text-xs text-slate-500 font-semibold mt-0.5 tabular-nums">
                  {qrCurrency === "KHR"
                    ? fmt(totals.totalUsd)
                    : `${totals.totalKhr.toLocaleString()} ៛`}
                </div>
              </div>
              <div className="inline-block p-4 rounded-2xl bg-white border-2 border-slate-200 shadow-inner">
                <QRCodeSVG value={khqrPayload.qr} size={220} />
              </div>
              {khqrDisplay.isExactBankQr &&
              khqrDisplay.usdAccountNumber &&
              khqrDisplay.khrAccountNumber ? (
                <div className="space-y-0.5">
                  <div className="text-xs font-extrabold text-slate-700">
                    {khqrDisplay.bankLabel}
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-0.5 text-[11px] font-bold text-slate-600 tabular-nums">
                    <span>USD: {khqrDisplay.usdAccountNumber}</span>
                    <span>KHR: {khqrDisplay.khrAccountNumber}</span>
                  </div>
                </div>
              ) : (
                <div className="text-xs font-bold text-slate-600">
                  {khqrDisplay.subtitle}
                </div>
              )}
              {khqrVerifyState.paid ? (
                <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-extrabold flex items-center justify-center gap-1.5">
                  <FiCheckCircle size={15} />
                  {isKm ? "ទទួលប្រាក់ជោគជ័យ!" : "Payment Confirmed!"}
                </div>
              ) : autoCheckKhqr && !khqrVerifyState.unconfigured ? (
                <div className="text-[11px] font-semibold text-blue-600 flex items-center justify-center gap-1.5">
                  <FiRefreshCw size={12} className="animate-spin" />
                  {isKm ? "កំពុងរង់ចាំការស្កេនបង់ប្រាក់..." : "Listening for Bakong confirmation..."}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
