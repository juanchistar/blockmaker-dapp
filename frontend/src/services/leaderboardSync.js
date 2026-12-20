/**
 * Helper centralizado para sincronizar actividad on-chain (minteos, compras)
 * y misiones (quests) con la tabla `public.leaderboard` de Supabase a través del endpoint `/api/sync-quest`.
 *
 * - Firma cada solicitud con EIP-191 (`personal_sign` o `signMessageAsync`) incluyendo wallet, acción y timestamp.
 * - No envía puntajes ni contadores como verdad autoritativa (el servidor los calcula y valida on-chain).
 */

let debounceTimer = null;
let pendingBatch = null;

async function signSyncRequest({ walletAddress, type, signMessageAsync, signature, message, timestamp }) {
  if (signature && message && timestamp !== undefined) {
    return { signature, message, timestamp: Number(timestamp) };
  }

  const normalizedAddress = walletAddress.toLowerCase().trim();
  const ts = Date.now();
  const msg = `BlockMaker Quest Sync\nWallet: ${normalizedAddress}\nAction: ${type}\nTimestamp: ${ts}`;

  if (typeof signMessageAsync === "function") {
    const sig = await signMessageAsync({ message: msg });
    return { signature: sig, message: msg, timestamp: ts };
  }

  if (typeof window !== "undefined" && window.ethereum?.request) {
    const sig = await window.ethereum.request({
      method: "personal_sign",
      params: [msg, normalizedAddress],
    });
    return { signature: sig, message: msg, timestamp: ts };
  }

  throw new Error("No connected wallet available to sign the request.");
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
