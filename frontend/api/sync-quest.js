/**
 * Vercel Serverless Function: /api/sync-quest
 *
 * Sincroniza y acumula puntos en la tabla `public.leaderboard` de Supabase:
 * - wallet_address (text, PK, lowercase)
 * - points (int8 / integer)
 * - mints_count (int8 / integer, default 0)
 * - purchases_count (int8 / integer, default 0)
 * - completed_quests (jsonb, array de strings)
 * - updated_at (timestamptz, ISO string)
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

  const body = req.body || {};
  const walletAddress = body.walletAddress || body.wallet_address;

  if (!walletAddress || typeof walletAddress !== "string") {
    return res.status(400).json({
      error: "walletAddress es requerido y debe ser una dirección de wallet válida.",
      code: "INVALID_WALLET_ADDRESS",
    });
  }

  const normalizedAddress = walletAddress.trim().toLowerCase();

  // 1. Leer credenciales de Supabase
  const rawSupabaseUrl =
    (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL)?.trim() ||
    "https://nuzegscjkucmvfguiadt.supabase.co";
  const supabaseUrl = rawSupabaseUrl
    .replace(".supabase.cc", ".supabase.co")
    .replace(/\/+$/, "");

  // Prioridad: SERVICE_ROLE_KEY, fallback a claves alternativas o ANON_KEY
  const supabaseKey = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SERVICE_KEY ||
    process.env.VITE_SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    ""
  ).trim();

  if (!supabaseKey) {
    const errorMsg =
      "SUPABASE_SERVICE_ROLE_KEY no está configurada en las variables de entorno de Vercel.";
    console.error(`[Sync-Quest] ❌ ${errorMsg}`);
    return res.status(500).json({
      error: errorMsg,
      details: "Configúrala en Vercel Settings > Environment Variables",
      hint: "Agrega SUPABASE_SERVICE_ROLE_KEY con tu clave secreta de servicio de Supabase",
      code: "MISSING_SERVICE_ROLE_KEY",
      walletAddress: normalizedAddress,
    });
  }

  try {
    const supabase = createClient(supabaseUrl, supabaseKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    // 2. Consultar fila existente de la wallet en public.leaderboard
    const { data: existing, error: fetchErr } = await supabase
      .from("leaderboard")
      .select("wallet_address, points, mints_count, purchases_count, completed_quests")
      .eq("wallet_address", normalizedAddress)
      .maybeSingle();

    if (fetchErr) {
      console.error(`[Sync-Quest] ❌ Error al consultar leaderboard:`, fetchErr);
      return res.status(500).json({
        error: fetchErr.message || "Error al consultar la tabla leaderboard",
        details: fetchErr.details || null,
        hint: fetchErr.hint || null,
        code: fetchErr.code || "DB_FETCH_ERROR",
      });
    }

    const currentPoints = Number(existing?.points || 0);
    const currentMints = Number(existing?.mints_count || 0);
    const currentPurchases = Number(existing?.purchases_count || 0);

    // Asegurar que completed_quests sea un Set de strings
    const completedQuestsSet = new Set(
      Array.isArray(existing?.completed_quests)
        ? existing.completed_quests.map((q) =>
            typeof q === "object" && q !== null ? String(q.id) : String(q)
          )
        : []
    );

    let finalPoints = currentPoints;
    let finalMints = currentMints;
    let finalPurchases = currentPurchases;

    const type = body.type || "quest";
    const clientDate =
      typeof body.date === "string" && body.date.match(/^\d{4}-\d{2}-\d{2}$/)
        ? body.date
        : new Date().toISOString().slice(0, 10);

    // 3. Procesar según el tipo de actualización
    if (type === "register_referral") {
      const referee = (body.referee || normalizedAddress || "").trim().toLowerCase();
      const referrer = (body.referrer || "").trim().toLowerCase();

      // Validación básica de direcciones EVM
      const evmRegex = /^0x[a-f0-9]{40}$/i;
      if (!evmRegex.test(referee) || !evmRegex.test(referrer)) {
        return res.status(400).json({
          error: "Direcciones de wallet inválidas para registro de referido.",
          code: "INVALID_ADDRESSES",
        });
      }

      // Prevenir auto-referidos
      if (referee === referrer) {
        return res.status(400).json({
          error: "No puedes auto-referirte.",
          code: "SELF_REFERRAL_NOT_ALLOWED",
        });
      }

      // Consultar estado actual del invitado (referee)
      const { data: refereeData, error: refereeFetchErr } = await supabase
        .from("leaderboard")
        .select("wallet_address, points, referred_by")
        .eq("wallet_address", referee)
        .maybeSingle();

      if (refereeFetchErr) {
        console.error("[Sync-Quest] Error al consultar referee:", refereeFetchErr);
        return res.status(500).json({ error: refereeFetchErr.message });
      }

      // Si el invitado ya tiene un referido registrado, no duplicar puntos
      if (refereeData?.referred_by) {
        return res.status(200).json({
          success: false,
          alreadyReferred: true,
          message: "Este usuario ya cuenta con un referente registrado.",
          currentPoints: Number(refereeData.points) || 0,
        });
      }

      // Consultar referente (referrer) - si no existe aún en la tabla, se inicializa desde 0
      const { data: referrerData, error: referrerFetchErr } = await supabase
        .from("leaderboard")
        .select("wallet_address, points, referrals_count")
        .eq("wallet_address", referrer)
        .maybeSingle();

      if (referrerFetchErr && referrerFetchErr.code !== "PGRST116") {
        console.warn("[Sync-Quest] Aviso al consultar referrer:", referrerFetchErr);
      }

      // Actualizar invitado (+75 pts de bienvenida y referred_by = referrer)
      const refereeCurrentPoints = Number(refereeData?.points) || 0;
      const updatedRefereePoints = refereeCurrentPoints + 75;

      const { error: updateRefereeErr } = await supabase
        .from("leaderboard")
        .upsert(
          {
            wallet_address: referee,
            points: updatedRefereePoints,
            referred_by: referrer,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "wallet_address" }
        );

      if (updateRefereeErr) {
        console.error("[Sync-Quest] Error al actualizar referee:", updateRefereeErr);
        return res.status(500).json({ error: updateRefereeErr.message });
      }

      // Actualizar referente (+150 pts e incremento de referrals_count en +1)
      const referrerCurrentPoints = Number(referrerData?.points) || 0;
      const referrerCurrentCount = Number(referrerData?.referrals_count) || 0;
      const updatedReferrerPoints = referrerCurrentPoints + 150;
      const updatedReferrerCount = referrerCurrentCount + 1;

      const { error: updateReferrerErr } = await supabase
        .from("leaderboard")
        .upsert(
          {
            wallet_address: referrer,
            points: updatedReferrerPoints,
            referrals_count: updatedReferrerCount,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "wallet_address" }
        );

      if (updateReferrerErr) {
        console.warn("[Sync-Quest] Error al acreditar puntos al referrer:", updateReferrerErr);
      }

      console.log(
        `[Sync-Quest] 🎁 Referido registrado con éxito: ${referee} (invitado por ${referrer}) | +75 pts invitado | +150 pts referente`
      );

      return res.status(200).json({
        success: true,
        referee,
        referrer,
        updatedRefereePoints,
        updatedReferrerPoints,
        referralsCount: updatedReferrerCount,
      });
    }

    if (type === "daily_quest" || body.isDaily) {
      // Misiones diarias (Check-in diario id: 8 y Web3 Login diario id: 11):
      // Acumulan puntos diariamente (+25 pts / +15 pts) sobre el total de la wallet.
      // Usamos un token con fecha ('daily_<questId>_<date>') para proteger contra doble acreditación el mismo día.
      const qId =
        body.questId !== undefined && body.questId !== null
          ? String(body.questId)
          : "daily";
      const dailyKey = `daily_${qId}_${clientDate}`;

      if (!completedQuestsSet.has(dailyKey)) {
        finalPoints = currentPoints + Math.max(0, Math.round(Number(body.points) || 0));
        completedQuestsSet.add(dailyKey);
      } else {
        console.log(
          `[Sync-Quest] ℹ️ La misión diaria ${qId} ya fue acreditada hoy (${clientDate}) para ${normalizedAddress}.`
        );
      }

      if (body.questId !== undefined && body.questId !== null) {
        completedQuestsSet.add(String(body.questId));
      }
      if (Array.isArray(body.completedQuestIds)) {
        body.completedQuestIds.forEach((id) => completedQuestsSet.add(String(id)));
      }
      if (body.mintsCount !== undefined || body.mints_count !== undefined) {
        finalMints = Math.max(
          currentMints,
          Math.round(Number(body.mintsCount ?? body.mints_count) || 0)
        );
      }
      if (body.purchasesCount !== undefined || body.purchases_count !== undefined) {
        finalPurchases = Math.max(
          currentPurchases,
          Math.round(Number(body.purchasesCount ?? body.purchases_count) || 0)
        );
      }
    } else if (type === "mint") {
      finalPoints = currentPoints + Math.round(Number(body.points) || 100);
      finalMints = currentMints + 1;
    } else if (type === "purchase") {
      finalPoints = currentPoints + Math.round(Number(body.points) || 50);
      finalPurchases = currentPurchases + 1;
    } else if (
      type === "batch_sync" ||
      Array.isArray(body.completedQuestIds) ||
      Array.isArray(body.completed_quests)
    ) {
      const incomingIds = (
        body.completedQuestIds ||
        body.completed_quests ||
        []
      ).map(String);
      incomingIds.forEach((id) => completedQuestsSet.add(id));

      if (body.totalPoints !== undefined && body.totalPoints !== null) {
        finalPoints = Math.max(currentPoints, Math.round(Number(body.totalPoints) || 0));
      } else if (body.points !== undefined) {
        finalPoints = Math.max(currentPoints, Math.round(Number(body.points) || 0));
      }

      if (body.mintsCount !== undefined || body.mints_count !== undefined) {
        finalMints = Math.max(
          currentMints,
          Math.round(Number(body.mintsCount ?? body.mints_count) || 0)
        );
      }
      if (body.purchasesCount !== undefined || body.purchases_count !== undefined) {
        finalPurchases = Math.max(
          currentPurchases,
          Math.round(Number(body.purchasesCount ?? body.purchases_count) || 0)
        );
      }
    } else if (body.questId !== undefined && body.questId !== null) {
      const qId = String(body.questId);
      if (!completedQuestsSet.has(qId)) {
        completedQuestsSet.add(qId);
        finalPoints = currentPoints + Math.max(0, Math.round(Number(body.points) || 0));
      }
    } else if (body.points !== undefined) {
      finalPoints = currentPoints + Math.max(0, Math.round(Number(body.points) || 0));
    }

    // 4. Mapeo exacto a las columnas de public.leaderboard
    const payload = {
      wallet_address: normalizedAddress, // text, PK, siempre lowercase
      points: Math.round(Number(finalPoints) || 0), // int8 / integer
      mints_count: Math.round(Number(finalMints) || 0), // int8 / integer
      purchases_count: Math.round(Number(finalPurchases) || 0), // int8 / integer
      completed_quests: Array.from(completedQuestsSet), // jsonb, array de strings
      updated_at: new Date().toISOString(), // timestamptz
    };

    // 5. Ejecutar upsert real con onConflict: 'wallet_address'
    const { data: upsertData, error: upsertErr } = await supabase
      .from("leaderboard")
      .upsert(payload, { onConflict: "wallet_address" })
      .select();

    if (upsertErr) {
      console.error(`[Sync-Quest] ❌ Error en upsert en public.leaderboard:`, upsertErr);
      return res.status(500).json({
        error: upsertErr.message || "Error al actualizar leaderboard en Supabase",
        details: upsertErr.details || null,
        hint: upsertErr.hint || null,
        code: upsertErr.code || "DB_UPSERT_ERROR",
      });
    }

    console.log(
      `[Sync-Quest] ✅ Guardado en public.leaderboard: ${normalizedAddress} | Puntos: ${payload.points} | Quests: ${payload.completed_quests.length}`
    );

    return res.status(200).json({
      success: true,
      data: upsertData?.[0] || payload,
      updatedPoints: payload.points,
      mintsCount: payload.mints_count,
      purchasesCount: payload.purchases_count,
      completedQuests: payload.completed_quests,
    });
  } catch (err) {
    console.error("[Sync-Quest] ❌ Excepción no controlada:", err);
    return res.status(500).json({
      error: err.message || "Error interno del servidor",
      details: err.details || err.stack || null,
      hint: err.hint || null,
      code: "INTERNAL_SERVER_ERROR",
    });
  }
}
