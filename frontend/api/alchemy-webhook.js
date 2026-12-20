/**
 * Vercel Serverless Function: /api/alchemy-webhook
 *
 * Endpoint receptor para notificaciones de eventos on-chain de Alchemy (Address Activity Webhook).
 * Exige método POST y firma HMAC-SHA256 válida en `x-alchemy-signature`
 * usando `ALCHEMY_SIGNING_KEY` antes de procesar eventos o escribir en Supabase.
 */

import crypto from "crypto";
import { createClient } from "@supabase/supabase-js";

const TARGET_CONTRACT = (
  process.env.VITE_CONTRACT_ADDRESS ||
  process.env.CONTRACT_ADDRESS ||
  "0x284AA6Ef4eab7345a451603Cf25ae67ddCa81E7F"
).toLowerCase();

/**
 * Valida la firma HMAC-SHA256 enviada en el encabezado x-alchemy-signature.
 */
function verifyAlchemySignature(body, signature, signingKey) {
  try {
    if (!signature || typeof signature !== "string" || !signingKey) {
      return false;
    }

    const rawBody =
      typeof body === "string"
        ? body
        : Buffer.isBuffer(body)
          ? body
          : JSON.stringify(body ?? {});

    const hmac = crypto.createHmac("sha256", signingKey.trim());
    hmac.update(rawBody);
    const digest = hmac.digest("hex");

    const sigBuffer = Buffer.from(signature.trim().toLowerCase(), "utf8");
    const digestBuffer = Buffer.from(digest.toLowerCase(), "utf8");

    if (sigBuffer.length !== digestBuffer.length) {
      return false;
    }

    return crypto.timingSafeEqual(sigBuffer, digestBuffer);
  } catch (err) {
    console.error("[Alchemy Webhook] Error durante la verificación de firma:", err.message);
    return false;
  }
}

export default async function handler(req, res) {
  // 1. Solo permitir peticiones POST (webhook server-to-server)
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed. Use POST." });
  }

  // 2. Exigir ALCHEMY_SIGNING_KEY configurada en servidor
  const signingKey = (process.env.ALCHEMY_SIGNING_KEY || "").trim();
  if (!signingKey) {
    console.error("[Alchemy Webhook] ALCHEMY_SIGNING_KEY no está configurada.");
    return res.status(500).json({ error: "Webhook signing key is not configured." });
  }

  // 3. Exigir y verificar firma HMAC-SHA256 antes de procesar cualquier payload
  const signature = req.headers["x-alchemy-signature"];
  if (!signature || !verifyAlchemySignature(req.body, signature, signingKey)) {
    console.warn("[Alchemy Webhook] Petición rechazada: firma x-alchemy-signature ausente o inválida.");
    return res.status(401).json({ error: "Invalid signature" });
  }

  try {
    // 4. Parseo del payload verificado
    let payload = req.body;
    if (typeof payload === "string" || Buffer.isBuffer(payload)) {
      try {
        payload = JSON.parse(payload.toString("utf8"));
      } catch {
        return res.status(400).json({ error: "Invalid JSON payload." });
      }
    }

    const activities = payload?.event?.activity || [];

    if (Array.isArray(activities) && activities.length > 0) {
      const rawSupabaseUrl = (
        process.env.SUPABASE_URL ||
        process.env.VITE_SUPABASE_URL ||
        ""
      ).trim();
      const supabaseServiceKey = (
        process.env.SUPABASE_SERVICE_ROLE_KEY || ""
      ).trim();

      if (!rawSupabaseUrl || !supabaseServiceKey) {
        console.error(
          "[Alchemy Webhook] Faltan SUPABASE_URL y/o SUPABASE_SERVICE_ROLE_KEY en variables de entorno."
        );
        return res.status(500).json({ error: "Database configuration is incomplete." });
      }

      const supabaseUrl = rawSupabaseUrl
        .replace(".supabase.cc", ".supabase.co")
        .replace(/\/+$/, "");
      const supabase = createClient(supabaseUrl, supabaseServiceKey);

      for (const act of activities) {
        const from = act.fromAddress ? act.fromAddress.toLowerCase() : null;
        const to = act.toAddress ? act.toAddress.toLowerCase() : null;

        const contractMatch =
          to &&
          (to === TARGET_CONTRACT ||
            to === (process.env.VITE_CONTRACT_ADDRESS || "").toLowerCase());

        if (contractMatch && from) {
          try {
            const isPurchase = Number(act.value) > 0;
            const pointsDelta = isPurchase ? 50 : 100;
            const mintsDelta = isPurchase ? 0 : 1;
            const purchasesDelta = isPurchase ? 1 : 0;

            const { data: existing, error: fetchErr } = await supabase
              .from("leaderboard")
              .select("wallet_address, points, mints_count, purchases_count, completed_quests")
              .eq("wallet_address", from)
              .maybeSingle();

            if (fetchErr) {
              console.error(`[Alchemy Webhook] Error al consultar leaderboard para ${from}:`, fetchErr.message);
            }

            const newPoints = Number(existing?.points || 0) + pointsDelta;
            const newMints = Number(existing?.mints_count || 0) + mintsDelta;
            const newPurchases = Number(existing?.purchases_count || 0) + purchasesDelta;
            const currentQuests = Array.isArray(existing?.completed_quests)
              ? existing.completed_quests
              : [];

            const { error: upsertErr } = await supabase.from("leaderboard").upsert(
              {
                wallet_address: from,
                points: newPoints,
                mints_count: newMints,
                purchases_count: newPurchases,
                completed_quests: currentQuests,
                updated_at: new Date().toISOString(),
              },
              { onConflict: "wallet_address" }
            );

            if (upsertErr) {
              console.error(`[Alchemy Webhook] Error al hacer upsert en leaderboard para ${from}:`, upsertErr.message);
            }
          } catch (dbErr) {
            console.error("[Alchemy Webhook] Excepción al interactuar con Supabase:", dbErr.message);
          }
        }
      }
    }

    return res.status(200).json({ received: true });
  } catch (err) {
    console.error("[Alchemy Webhook] Error interno inesperado:", err.message);
    return res.status(500).json({ error: "Internal server error." });
  }
}
