/**
 * Vercel Serverless Function: /api/sync-quest
 *
 * Sincroniza y acumula puntos en la tabla `public.leaderboard` de Supabase para:
 * 1. Misiones off-chain completadas (con validación de no duplicidad)
 * 2. Minteos de diseños 3D (+100 puntos y +1 en mints_count)
 * 3. Compras de licencias 3D (+50 puntos y +1 en purchases_count)
 *
 * Utiliza SUPABASE_SERVICE_ROLE_KEY para realizar upsert real con onConflict: 'wallet_address'.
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

  const { walletAddress, questId, points, type = "quest", txHash } = req.body || {};

  if (!walletAddress || typeof walletAddress !== "string") {
    return res.status(400).json({
      error: "walletAddress es requerido y debe ser una dirección de wallet válida.",
      code: "INVALID_WALLET_ADDRESS",
    });
  }

  const normalizedAddress = walletAddress.trim().toLowerCase();

  // Inicializar Supabase con Service Role Key
  const rawSupabaseUrl =
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    "https://nuzegscjkucmvfguiadt.supabase.co";
  const supabaseUrl = rawSupabaseUrl
    .trim()
    .replace(".supabase.cc", ".supabase.co")
    .replace(/\/+$/, "");

  const supabaseServiceKey = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SERVICE_KEY ||
    process.env.VITE_SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_KEY ||
    ""
  ).trim();

  if (!supabaseServiceKey) {
    const errorMsg =
      "SUPABASE_SERVICE_ROLE_KEY no está configurada en las variables de entorno de Vercel. Configúrala en Settings > Environment Variables.";
    console.error(`[Sync-Quest] ❌ ${errorMsg}`);
    return res.status(500).json({
      error: errorMsg,
      code: "MISSING_SERVICE_ROLE_KEY",
      walletAddress: normalizedAddress,
    });
  }

  try {
    const supabase = createClient(supabaseUrl, supabaseServiceKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    // 1. Consultar estado actual de la wallet en la tabla leaderboard
    const { data: existing, error: fetchErr } = await supabase
      .from("leaderboard")
      .select("wallet_address, points, mints_count, purchases_count, completed_quests")
      .eq("wallet_address", normalizedAddress)
      .maybeSingle();

    if (fetchErr) {
      console.error(`[Sync-Quest] ❌ Error al consultar wallet ${normalizedAddress}:`, fetchErr);
      return res.status(500).json({
        error: "Error al consultar la tabla leaderboard: " + fetchErr.message,
        code: fetchErr.code || "DB_FETCH_ERROR",
        details: fetchErr.details || null,
      });
    }

    const currentPoints = Number(existing?.points || 0);
    const currentMints = Number(existing?.mints_count || 0);
    const currentPurchases = Number(existing?.purchases_count || 0);
    let completedQuests = Array.isArray(existing?.completed_quests)
      ? [...existing.completed_quests]
      : [];

    let pointsDelta = 0;
    let mintsDelta = 0;
    let purchasesDelta = 0;

    if (type === "mint") {
      pointsDelta = Math.max(0, Number(points) || 100);
      mintsDelta = 1;
    } else if (type === "purchase") {
      pointsDelta = Math.max(0, Number(points) || 50);
      purchasesDelta = 1;
    } else {
      // Tipo 'quest' o por defecto
      if (questId !== undefined && questId !== null) {
        // Verificar si la misión ya fue completada para evitar duplicar puntos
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

        completedQuests.push(questId);
        pointsDelta = Math.max(0, Number(points) || 0);
      } else {
        pointsDelta = Math.max(0, Number(points) || 0);
      }
    }

    const updatedPoints = currentPoints + pointsDelta;
    const updatedMints = currentMints + mintsDelta;
    const updatedPurchases = currentPurchases + purchasesDelta;

    // 2. Realizar upsert en public.leaderboard con onConflict: 'wallet_address'
    const { data: upsertData, error: upsertErr } = await supabase
      .from("leaderboard")
      .upsert(
        {
          wallet_address: normalizedAddress,
          points: updatedPoints,
          mints_count: updatedMints,
          purchases_count: updatedPurchases,
          completed_quests: completedQuests,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "wallet_address" }
      )
      .select();

    if (upsertErr) {
      console.error(`[Sync-Quest] ❌ Error al hacer upsert en leaderboard para ${normalizedAddress}:`, upsertErr);
      return res.status(500).json({
        error: "Error al actualizar la tabla leaderboard en Supabase: " + upsertErr.message,
        code: upsertErr.code || "DB_UPSERT_ERROR",
        details: upsertErr.details || null,
      });
    }

    console.log(
      `[Sync-Quest] ✅ Puntos guardados en Supabase: ${normalizedAddress} (${type}) | +${pointsDelta} pts (Total: ${updatedPoints}) | Minteos: ${updatedMints} | Compras: ${updatedPurchases}`
    );

    return res.status(200).json({
      success: true,
      alreadyCompleted: false,
      updatedPoints,
      mintsCount: updatedMints,
      purchasesCount: updatedPurchases,
      completedQuests,
      data: upsertData,
    });
  } catch (err) {
    console.error("[Sync-Quest] ❌ Excepción no controlada en el handler:", err);
    return res.status(500).json({
      error: "Error interno del servidor: " + err.message,
      code: "INTERNAL_SERVER_ERROR",
    });
  }
}
