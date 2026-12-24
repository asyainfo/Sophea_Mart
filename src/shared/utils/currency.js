export const USD_TO_KHR = 4000;

let runtimeExchangeRate = USD_TO_KHR;

export function setRuntimeExchangeRate(rate) {
  const n = Number(rate);
  if (Number.isFinite(n) && n >= 3000 && n <= 6000) {
    runtimeExchangeRate = Math.round(n);
  }
  return runtimeExchangeRate;
}

export function getRuntimeExchangeRate() {
  return runtimeExchangeRate;
}

export const fmt = (usd) => {
  const num = Number(usd);
  const safe = Number.isFinite(num) ? num : 0;
  return `$${safe.toFixed(2)}`;
};

export const fmtKHR = (usd, rate = runtimeExchangeRate) => {
  const num = Number(usd);
  const safe = Number.isFinite(num) ? num : 0;
  const r = Number.isFinite(Number(rate)) && Number(rate) > 0 ? Number(rate) : USD_TO_KHR;
  const rounded = Math.round((safe * r) / 100) * 100;
  return `៛${rounded.toLocaleString("en-US")}`;
};

export function computeBillTotals({
  items = [],
  discountType = "usd",
  discountValue = 0,
  exchangeRate = USD_TO_KHR,
  tenderedUsd = 0,
  tenderedKhr = 0,
  paymentMethod = "cash",
} = {}) {
  const safeRate =
    Number.isFinite(Number(exchangeRate)) && Number(exchangeRate) >= 1000
      ? Math.round(Number(exchangeRate))
      : USD_TO_KHR;

  let totalItems = 0;
  let rawSubtotal = 0;
  for (const item of items || []) {
    const qty = Math.max(0, Number(item?.qty ?? item?.quantity ?? 0) || 0);
    const price = Math.max(0, Number(item?.price || 0) || 0);
    totalItems += qty;
    rawSubtotal += price * qty;
  }

  const subtotalUsd = Math.round(rawSubtotal * 100) / 100;
  const rawDiscount = Math.max(0, parseFloat(discountValue) || 0);
  const computedDiscount =
    discountType === "pct"
      ? subtotalUsd * (Math.min(100, rawDiscount) / 100)
      : rawDiscount;
  const discountUsd = Math.min(
    subtotalUsd,
    Math.round(computedDiscount * 100) / 100,
  );
  const totalUsd = Math.max(0, Math.round((subtotalUsd - discountUsd) * 100) / 100);
  const totalKhr = Math.round((totalUsd * safeRate) / 100) * 100;

  const givenUsd = Math.max(0, parseFloat(tenderedUsd) || 0);
  const givenKhr = Math.max(0, parseFloat(tenderedKhr) || 0);
  const totalGivenInUsd = givenUsd + givenKhr / safeRate;
  const totalGivenKhr = Math.round(givenUsd * safeRate + givenKhr);
  const exactKhrMatch =
    givenKhr > 0 && totalKhr > 0 && totalGivenKhr >= totalKhr;

  const diff = exactKhrMatch
    ? (totalGivenKhr - totalKhr) / safeRate
    : totalGivenInUsd - totalUsd;
  const changeUsd = diff > 0.004 ? Math.round(diff * 100) / 100 : 0;
  const changeKhr = exactKhrMatch
    ? Math.max(0, Math.round((totalGivenKhr - totalKhr) / 100) * 100)
    : diff > 0.004
      ? Math.round((diff * safeRate) / 100) * 100
      : 0;

  let wholeUsdChange = Math.floor(changeUsd + 0.001);
  let remainderKhrChange =
    Math.round(((changeUsd - wholeUsdChange) * safeRate) / 100) * 100;
  if (remainderKhrChange >= safeRate) {
    wholeUsdChange += 1;
    remainderKhrChange = 0;
  }

  return {
    totalItems,
    subtotalUsd,
    discountUsd,
    totalUsd,
    totalKhr,
    givenUsd,
    givenKhr,
    totalGivenInUsd,
    changeUsd,
    changeKhr,
    wholeUsdChange,
    remainderKhrChange,
    isEnoughCash:
      paymentMethod === "bank" ||
      paymentMethod === "credit" ||
      (givenUsd === 0 && givenKhr === 0) ||
      exactKhrMatch ||
      totalGivenInUsd + 0.005 >= totalUsd,
  };
}
