/**
 * Helper centralizado para sincronizar actividad on-chain (minteos, compras)
 * y misiones (quests) con la tabla `public.leaderboard` de Supabase a través del endpoint `/api/sync-quest`.
 */

let debounceTimer = null;
let pendingBatch = null;

export async function syncLeaderboardActivity({
  walletAddress,
  type = "quest",
  questId,
  points,
  isDaily,
  date,
  txHash,
  completedQuestIds,
  totalPoints,
  mintsCount,
  purchasesCount,
  referee,
  referrer,
  hasMinted,
}) {
  if (!walletAddress) {
    console.warn("[LeaderboardSync] Se intentó sincronizar sin walletAddress.");
    return null;
  }

  const payload = {
    walletAddress: walletAddress.toLowerCase().trim(),
    type,
    questId: questId !== undefined && questId !== null ? String(questId) : undefined,
    points: points !== undefined ? Number(points) : undefined,
    isDaily: isDaily !== undefined ? Boolean(isDaily) : undefined,
    date: date || undefined,
    txHash: txHash || undefined,
    completedQuestIds: Array.isArray(completedQuestIds)
      ? completedQuestIds.map(String)
      : undefined,
    totalPoints: totalPoints !== undefined ? Number(totalPoints) : undefined,
    mintsCount: mintsCount !== undefined ? Number(mintsCount) : undefined,
    purchasesCount: purchasesCount !== undefined ? Number(purchasesCount) : undefined,
    referee: referee ? referee.toLowerCase().trim() : undefined,
    referrer: referrer ? referrer.toLowerCase().trim() : undefined,
    hasMinted: Boolean(hasMinted),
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
        `[LeaderboardSync] ❌ Error HTTP ${res.status} al sincronizar ${type} en Supabase para ${walletAddress}:`,
        data
      );
      return {
        success: false,
        status: res.status,
        error: data.error || `HTTP ${res.status}`,
        code: data.code,
        details: data.details,
        hint: data.hint,
      };
    }

    console.log(
      `[LeaderboardSync] ✅ Guardado en Supabase (${type}): ${walletAddress} -> Total pts: ${data.updatedPoints} | Quests: ${data.completedQuests?.length || 0}`
    );

    return data;
  } catch (err) {
    console.error(`[LeaderboardSync] ❌ Excepción de red al contactar /api/sync-quest:`, err);
    return { success: false, error: err.message };
  }
}

/**
 * Sincronización debounced para agrupar múltiples quests en un solo upsert batch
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
