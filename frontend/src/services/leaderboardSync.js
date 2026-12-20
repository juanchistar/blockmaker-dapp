/**
 * Helper centralizado para sincronizar actividad on-chain (minteos, compras)
 * y misiones (quests) con la tabla `public.leaderboard` de Supabase a través del endpoint `/api/sync-quest`.
 *
 * - Reutiliza en memoria (TTL 5 min, invalidación inmediata al cambiar de wallet o desconectar)
 *   una firma EIP-191 válida con alcance `quest_sync` para llamadas no-onchain (`quest`, `daily_quest`, `batch_sync`).
 * - Evita disparar `batch_sync` automático si ya hubo un sync reciente exitoso para esa wallet.
 * - Exige siempre firma fresca específica y `txHash` válido para `mint`, `purchase` y `register_referral`.
 */

const SESSION_SIG_TTL_MS = 5 * 60 * 1000; // 5 minutos (alineado con el servidor)
const FRESH_SIGNATURE_ACTIONS = new Set(["mint", "purchase", "register_referral"]);
const BATCH_SYNC_COOLDOWN_MS = 5 * 60 * 1000;

let debounceTimer = null;
let pendingBatch = null;
let sessionAuthCache = null; // { wallet, signature, message, timestamp, expiresAt }
const lastSuccessfulSyncByWallet = new Map();

export function clearLeaderboardAuthCache() {
  sessionAuthCache = null;
  lastSuccessfulSyncByWallet.clear();
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  pendingBatch = null;
}

export function buildQuestSyncMessage(walletAddress, timestamp = Date.now(), extraLine = null) {
  const normalizedAddress = walletAddress.toLowerCase().trim();
  const base = `BlockMaker Quest Sync\nWallet: ${normalizedAddress}\nAction: quest_sync\nTimestamp: ${timestamp}`;
  return extraLine ? `${base}\n${extraLine}` : base;
}

export function cacheQuestSessionAuth({ walletAddress, signature, message, timestamp }) {
  if (!walletAddress || !signature || !message || timestamp === undefined) return;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) return;
  sessionAuthCache = {
    wallet: walletAddress.toLowerCase().trim(),
    signature,
    message,
    timestamp: ts,
    expiresAt: ts + SESSION_SIG_TTL_MS - 10_000, // margen de seguridad de 10s
  };
}

function getCachedSessionAuth(normalizedAddress) {
  if (!sessionAuthCache) return null;
  if (sessionAuthCache.wallet !== normalizedAddress) {
    // Cambio de wallet: invalidar caché inmediatamente
    sessionAuthCache = null;
    return null;
  }
  if (Date.now() >= sessionAuthCache.expiresAt) {
    sessionAuthCache = null;
    return null;
  }
  return sessionAuthCache;
}

async function signSyncRequest({ walletAddress, type, signMessageAsync, signature, message, timestamp }) {
  const normalizedAddress = walletAddress.toLowerCase().trim();
  const requiresFresh = FRESH_SIGNATURE_ACTIONS.has(type);

  // 1. Si el caller ya entregó una firma explícita (ej. "Sign & Claim" en Daily Web3 Login)
  if (signature && message && timestamp !== undefined) {
    const auth = { signature, message, timestamp: Number(timestamp) };
    if (!requiresFresh && message.toLowerCase().includes("action: quest_sync")) {
      cacheQuestSessionAuth({ walletAddress: normalizedAddress, ...auth });
    }
    return auth;
  }

  // 2. Reutilizar firma en memoria solo para acciones no-onchain
  if (!requiresFresh) {
    const cached = getCachedSessionAuth(normalizedAddress);
    if (cached) {
      return {
        signature: cached.signature,
        message: cached.message,
        timestamp: cached.timestamp,
      };
    }
  }

  // 3. Solicitar firma EIP-191 (scope `quest_sync` para no-onchain, acción exacta para on-chain/referidos)
  const ts = Date.now();
  const actionLabel = requiresFresh ? type : "quest_sync";
  const msg = `BlockMaker Quest Sync\nWallet: ${normalizedAddress}\nAction: ${actionLabel}\nTimestamp: ${ts}`;

  let sig;
  if (typeof signMessageAsync === "function") {
    sig = await signMessageAsync({ message: msg });
  } else if (typeof window !== "undefined" && window.ethereum?.request) {
    sig = await window.ethereum.request({
      method: "personal_sign",
      params: [msg, normalizedAddress],
    });
  } else {
    throw new Error("No connected wallet available to sign the request.");
  }

  const auth = { signature: sig, message: msg, timestamp: ts };
  if (!requiresFresh) {
    cacheQuestSessionAuth({ walletAddress: normalizedAddress, ...auth });
  }
  return auth;
}

export async function syncLeaderboardActivity({
  walletAddress,
  type = "quest",
  questId,
  isDaily,
  date,
  txHash,
  referrer,
  signMessageAsync,
  signature,
  message,
  timestamp,
}) {
  if (!walletAddress) {
    console.warn("[LeaderboardSync] Se intentó sincronizar sin walletAddress.");
    return null;
  }

  const normalizedAddress = walletAddress.toLowerCase().trim();

  // Invalidar caché inmediatamente si se detecta cambio de wallet
  if (sessionAuthCache && sessionAuthCache.wallet !== normalizedAddress) {
    sessionAuthCache = null;
  }

  // Evitar batch_sync automático redundante si ya hubo un sync exitoso reciente
  if (type === "batch_sync") {
    const lastSync = lastSuccessfulSyncByWallet.get(normalizedAddress) || 0;
    if (Date.now() - lastSync < BATCH_SYNC_COOLDOWN_MS) {
      return { success: true, skipped: true };
    }
  }

  if ((type === "mint" || type === "purchase") && !txHash) {
    console.warn(`[LeaderboardSync] Se omitió ${type} porque falta txHash para validación on-chain.`);
    return {
      success: false,
      error: "txHash is required for on-chain actions.",
    };
  }

  let auth;
  try {
    auth = await signSyncRequest({
      walletAddress: normalizedAddress,
      type,
      signMessageAsync,
      signature,
      message,
      timestamp,
    });
  } catch (signErr) {
    console.warn("[LeaderboardSync] Firma EIP-191 cancelada o no disponible:", signErr.message);
    return {
      success: false,
      error: signErr.message || "Wallet signature required.",
    };
  }

  const payload = {
    walletAddress: normalizedAddress,
    type,
    signature: auth.signature,
    message: auth.message,
    timestamp: auth.timestamp,
    questId: questId !== undefined && questId !== null ? String(questId) : undefined,
    isDaily: isDaily !== undefined ? Boolean(isDaily) : undefined,
    date: date || undefined,
    txHash: txHash || undefined,
    referrer: referrer ? referrer.toLowerCase().trim() : undefined,
  };

  try {
    const res = await fetch("/api/sync-quest", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      if (res.status === 401 && !FRESH_SIGNATURE_ACTIONS.has(type)) {
        sessionAuthCache = null;
      }
      console.error(
        `[LeaderboardSync] ❌ Error HTTP ${res.status} al sincronizar ${type} para ${normalizedAddress}:`,
        data
      );
      return {
        success: false,
        status: res.status,
        error: data.error || `HTTP ${res.status}`,
      };
    }

    lastSuccessfulSyncByWallet.set(normalizedAddress, Date.now());

    console.log(
      `[LeaderboardSync] ✅ Guardado en Supabase (${type}): ${normalizedAddress} -> Total pts: ${data.updatedPoints} | Quests: ${data.completedQuests?.length || 0}`
    );

    return data;
  } catch (err) {
    console.error("[LeaderboardSync] ❌ Excepción de red al contactar /api/sync-quest:", err);
    return { success: false, error: err.message };
  }
}

/**
 * Sincronización debounced para agrupar múltiples intentos en una sola llamada firmada
 */
export function debouncedSyncQuests(params, delayMs = 600) {
  if (!params?.walletAddress) return;

  const normalizedAddress = params.walletAddress.toLowerCase().trim();
  if (params.type === "batch_sync") {
    const lastSync = lastSuccessfulSyncByWallet.get(normalizedAddress) || 0;
    if (Date.now() - lastSync < BATCH_SYNC_COOLDOWN_MS) {
      return;
    }
  }

  if (debounceTimer) {
    clearTimeout(debounceTimer);
  }

  pendingBatch = params;

  debounceTimer = setTimeout(() => {
    if (pendingBatch) {
      syncLeaderboardActivity(pendingBatch);
      pendingBatch = null;
    }
  }, delayMs);
}
