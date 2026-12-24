import { useState, useEffect, useCallback } from "react";

const STORAGE_KEY = "blockmaker_eth_usd_price_v1";
const TTL_MS = 60_000;
const COINBASE_URL = "https://api.coinbase.com/v2/prices/ETH-USD/spot";
const COINGECKO_URL =
  "https://api.coingecko.com/api/v3/simple/price?ids=ethereum&vs_currencies=usd";

const usdFormatter = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

let memoryPrice = null;
let memoryTimestamp = 0;
let inflightRequest = null;
let cacheInitialized = false;

const listeners = new Set();
let refreshIntervalId = null;
let isVisibilityListenerBound = false;

function readStoredCache() {
  if (cacheInitialized) return;
  cacheInitialized = true;
  if (typeof window === "undefined") return;

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    const price = Number(parsed?.price);
    const timestamp = Number(parsed?.timestamp);
    if (Number.isFinite(price) && price > 0 && Number.isFinite(timestamp)) {
      memoryPrice = price;
      memoryTimestamp = timestamp;
    }
  } catch {
    // Ignorar errores de lectura de localStorage (modo privado / cuota)
  }
}

function writeStoredCache(price, timestamp) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ price, timestamp })
    );
  } catch {
    // Ignorar errores de escritura de localStorage
  }
}

function notifyListeners() {
  listeners.forEach((listener) => {
    try {
      listener(memoryPrice);
    } catch {
      // Ignorar errores de suscriptores individuales
    }
  });
}

async function fetchFromCoinbase() {
  const res = await fetch(COINBASE_URL, {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) throw new Error(`Coinbase HTTP ${res.status}`);
  const json = await res.json();
  const amount = parseFloat(json?.data?.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error("Invalid Coinbase spot price");
  }
  return amount;
}

async function fetchFromCoinGecko() {
  const res = await fetch(COINGECKO_URL, {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) throw new Error(`CoinGecko HTTP ${res.status}`);
  const json = await res.json();
  const amount = Number(json?.ethereum?.usd);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error("Invalid CoinGecko spot price");
  }
  return amount;
}

async function fetchEthUsdSpot({ force = false } = {}) {
  readStoredCache();

  const isFresh =
    memoryPrice !== null && Date.now() - memoryTimestamp < TTL_MS;
  if (!force && isFresh) {
    return memoryPrice;
  }

  if (inflightRequest) {
    return inflightRequest;
  }

  inflightRequest = (async () => {
    let nextPrice = null;

    try {
      nextPrice = await fetchFromCoinbase();
    } catch {
      try {
        nextPrice = await fetchFromCoinGecko();
      } catch {
        // Silencioso: conservar caché previa si existe o devolver null
        return memoryPrice;
      }
    }

    const now = Date.now();
    memoryPrice = nextPrice;
    memoryTimestamp = now;
    writeStoredCache(nextPrice, now);
    notifyListeners();
    return nextPrice;
  })().finally(() => {
    inflightRequest = null;
  });

  return inflightRequest;
}

function handleVisibilityChange() {
  if (
    typeof document !== "undefined" &&
    document.visibilityState === "visible" &&
    listeners.size > 0
  ) {
    fetchEthUsdSpot();
  }
}

function startBackgroundRefresh() {
  if (typeof window === "undefined") return;

  if (!refreshIntervalId) {
    refreshIntervalId = window.setInterval(() => {
      if (
        typeof document === "undefined" ||
        document.visibilityState === "visible"
      ) {
        fetchEthUsdSpot({ force: true });
      }
    }, TTL_MS);
  }

  if (!isVisibilityListenerBound && typeof document !== "undefined") {
    document.addEventListener("visibilitychange", handleVisibilityChange);
    isVisibilityListenerBound = true;
  }
}

function stopBackgroundRefreshIfIdle() {
  if (listeners.size > 0) return;

  if (refreshIntervalId) {
    window.clearInterval(refreshIntervalId);
    refreshIntervalId = null;
  }

  if (isVisibilityListenerBound && typeof document !== "undefined") {
    document.removeEventListener("visibilitychange", handleVisibilityChange);
    isVisibilityListenerBound = false;
  }
}

/**
 * Formatea una cantidad de ETH a su equivalente estimado en USD (`≈ $XX.XX USD`).
 * Devuelve `null` si el monto no es > 0 o no hay precio disponible.
 */
export function formatUsdEstimate(ethAmount, ethUsdPrice) {
  if (!Number.isFinite(ethUsdPrice) || ethUsdPrice <= 0) return null;

  const numericEth =
    typeof ethAmount === "number"
      ? ethAmount
      : Number(String(ethAmount ?? "").trim().replace(",", "."));

  if (!Number.isFinite(numericEth) || numericEth <= 0) return null;

  return `≈ ${usdFormatter.format(numericEth * ethUsdPrice)} USD`;
}

/**
 * Hook compartido para obtener el precio spot de ETH/USD con caché en memoria + localStorage (TTL 60s)
 * y refresco automático en segundo plano mientras la pestaña está activa.
 */
export function useEthPrice() {
  readStoredCache();
  const [ethPrice, setEthPrice] = useState(memoryPrice);

  useEffect(() => {
    const listener = (nextPrice) => {
      setEthPrice(nextPrice);
    };

    listeners.add(listener);
    startBackgroundRefresh();
    fetchEthUsdSpot();

    return () => {
      listeners.delete(listener);
      stopBackgroundRefreshIfIdle();
    };
  }, []);

  const formatUsd = useCallback(
    (ethAmount) => formatUsdEstimate(ethAmount, ethPrice),
    [ethPrice]
  );

  return { ethPrice, formatUsd };
}

export default useEthPrice;
