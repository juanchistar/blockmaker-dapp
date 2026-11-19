/**
 * Vercel Serverless Function: /api/sync-quest
 *
 * Sincroniza misiones/quests off-chain completadas por una wallet hacia la tabla `leaderboard` en Supabase.
 * Valida que la quest no haya sido completada previamente para evitar duplicación de puntos.
 */

import { createClient } from "@supabase/supabase-js";

export default async function handler(req, res) {
  // Encabezados CORS
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed. Use POST." });
  }

  const { walletAddress, questId, points } = req.body || {};

  if (!walletAddress || typeof walletAddress !== "string") {
    return res.status(400).json({ error: "walletAddress es requerido y debe ser un string válido." });
  }

  if (questId === undefined || questId === null) {
    return res.status(400).json({ error: "questId es requerido." });
  }

  const normalizedAddress = walletAddress.trim().toLowerCase();
  const pointsDelta = Math.max(0, Number(points) || 0);

  // Inicializar Supabase con Service Role Key
  const rawSupabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "https://nuzegscjkucmvfguiadt.supabase.co";
  const supabaseUrl = rawSupabaseUrl.trim().replace(".supabase.cc", ".supabase.co").replace(/\/+$/, "");
  const supabaseServiceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();

  if (!supabaseServiceKey) {
    console.warn(
      "[Sync-Quest] ⚠️ Supabase no está configurado en las variables de entorno de Vercel (SUPABASE_SERVICE_ROLE_KEY faltante)."
    );
    return res.status(200).json({
      success: false,
      reason: "Supabase not configured on server",
      walletAddress: normalizedAddress,
    });
  }

  try {
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // 1. Consultar estado actual de la wallet en la tabla leaderboard
    const { data: existing, error: fetchErr } = await supabase
      .from("leaderboard")
      .select("wallet_address, points, mints_count, purchases_count, completed_quests")
      .eq("wallet_address", normalizedAddress)
      .maybeSingle();

    if (fetchErr) {
      console.error(`[Sync-Quest] Error al consultar wallet ${normalizedAddress}:`, fetchErr.message);
      return res.status(500).json({ error: "Error al consultar la base de datos: " + fetchErr.message });
    }

    const currentPoints = Number(existing?.points || 0);
    const currentMints = Number(existing?.mints_count || 0);
    const currentPurchases = Number(existing?.purchases_count || 0);

    let completedQuests = [];
    if (Array.isArray(existing?.completed_quests)) {
      completedQuests = [...existing.completed_quests];
    }

    // 2. Verificar si la misión ya fue completada para esta wallet
    const isAlreadyCompleted = completedQuests.some((q) => {
      if (typeof q === "number" || typeof q === "string") {
        return String(q) === String(questId);
      }
      if (typeof q === "object" && q !== null) {
        return String(q.id) === String(questId);
      }
      return false;
    });

    if (isAlreadyCompleted) {
      return res.status(200).json({
        success: true,
        alreadyCompleted: true,
        points: currentPoints,
        completedQuests,
        message: `La misión ${questId} ya estaba registrada previamente para esta wallet.`,
      });
    }

    // 3. Registrar nueva misión y acumular puntos
    completedQuests.push(questId);
    const updatedPoints = currentPoints + pointsDelta;

    const { error: upsertErr } = await supabase.from("leaderboard").upsert({
      wallet_address: normalizedAddress,
      points: updatedPoints,
      mints_count: currentMints,
      purchases_count: currentPurchases,
      completed_quests: completedQuests,
      updated_at: new Date().toISOString(),
    });

    if (upsertErr) {
      console.error(`[Sync-Quest] Error al guardar en Supabase para ${normalizedAddress}:`, upsertErr.message);
      return res.status(500).json({ error: "Error al actualizar la base de datos: " + upsertErr.message });
    }

    console.log(
      `[Sync-Quest] ✅ Misión ${questId} registrada para ${normalizedAddress}: +${pointsDelta} pts (Total: ${updatedPoints} pts)`
    );

    return res.status(200).json({
      success: true,
      alreadyCompleted: false,
      updatedPoints,
      completedQuests,
    });
  } catch (err) {
    console.error("[Sync-Quest] Excepción no controlada:", err.message);
    return res.status(500).json({ error: "Error interno del servidor: " + err.message });
  }
}
