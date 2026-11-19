/**
 * Helper centralizado para sincronizar actividad on-chain (minteos, compras)
 * y misiones (quests) con la tabla `public.leaderboard` de Supabase a través del endpoint `/api/sync-quest`.
 */

export async function syncLeaderboardActivity({
  walletAddress,
  type = "quest",
  questId,
  points,
  txHash,
}) {
  if (!walletAddress) {
    console.warn("[LeaderboardSync] Se intentó sincronizar sin walletAddress.");
    return null;
  }

  const payload = {
    walletAddress: walletAddress.toLowerCase().trim(),
    type,
    questId,
    points: points !== undefined ? Number(points) : undefined,
    txHash: txHash || undefined,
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
      };
    }

    if (data.alreadyCompleted) {
      console.log(
        `[LeaderboardSync] ℹ️ Quest ${questId} ya estaba registrada en Supabase para ${walletAddress}.`
      );
    } else {
      console.log(
        `[LeaderboardSync] ✅ Guardado en Supabase (${type}): ${walletAddress} -> Total pts: ${data.updatedPoints} | Minteos: ${data.mintsCount} | Compras: ${data.purchasesCount}`
      );
    }

    return data;
  } catch (err) {
    console.error(`[LeaderboardSync] ❌ Excepción de red al contactar /api/sync-quest:`, err);
    return { success: false, error: err.message };
  }
}
