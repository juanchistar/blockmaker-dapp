/**
 * Vercel Serverless Function: /api/alchemy-webhook
 *
 * Endpoint receptor para notificaciones de eventos on-chain de Alchemy (Address Activity Webhook).
 * Procesa y registra en los logs de Vercel las transacciones de contratos y wallets monitoreadas,
 * validando opcionalmente la firma HMAC-SHA256 con ALCHEMY_SIGNING_KEY.
 *
 * Actualiza la tabla `leaderboard` en Supabase:
 * - Minteo de modelo: +100 puntos y +1 en mints_count
 * - Compra de licencia o transacción: +50 puntos y +1 en purchases_count
 */

import crypto from "crypto";
import { createClient } from "@supabase/supabase-js";

const TARGET_CONTRACT =
  (process.env.VITE_CONTRACT_ADDRESS ||
    process.env.CONTRACT_ADDRESS ||
    "0x284AA6Ef4eab7345a451603Cf25ae67ddCa81E7F").toLowerCase();

/**
 * Valida la firma HMAC-SHA256 enviada en el encabezado x-alchemy-signature.
 *
 * @param {string|object} body - Cuerpo de la petición (raw o parseado)
 * @param {string} signature - Firma recibida en el header x-alchemy-signature
 * @param {string} signingKey - Clave de firma secreta del webhook de Alchemy
 * @returns {boolean} True si la firma es auténtica
 */
function verifyAlchemySignature(body, signature, signingKey) {
  try {
    if (!signature || !signingKey) return false;

    const rawBody = typeof body === "string" ? body : JSON.stringify(body);
    const hmac = crypto.createHmac("sha256", signingKey.trim());
    hmac.update(rawBody, "utf8");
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
  // Configuración de encabezados CORS y métodos permitidos
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, x-alchemy-signature");

  // Responder de inmediato a preflights OPTIONS
  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  // Responder a peticiones GET de prueba o chequeo de salud
  if (req.method === "GET") {
    return res.status(200).json({
      status: "active",
      endpoint: "/api/alchemy-webhook",
      service: "BlockMaker Alchemy Activity Webhook",
    });
  }

  // Solo procesar peticiones POST
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed. Use POST." });
  }

  const signingKey = process.env.ALCHEMY_SIGNING_KEY;
  const signature = req.headers["x-alchemy-signature"];

  // 1. Verificación de firma HMAC-SHA256 si la clave y el header están presentes
  if (signingKey && signingKey.trim() !== "") {
    if (!signature) {
      console.warn(
        "[Alchemy Webhook] ⚠️ Advertencia: ALCHEMY_SIGNING_KEY está configurada pero la petición no incluye el header 'x-alchemy-signature'."
      );
    } else {
      const isValid = verifyAlchemySignature(req.body, signature, signingKey);
      if (isValid) {
        console.log("[Alchemy Webhook] 🔒 Firma HMAC-SHA256 validada exitosamente.");
      } else {
        console.warn(
          "[Alchemy Webhook] ⚠️ Alerta de Seguridad: La firma x-alchemy-signature recibida no coincide con ALCHEMY_SIGNING_KEY."
        );
      }
    }
  }

  // 2. Extracción y parseo del payload enviado por Alchemy
  let payload = req.body;
  if (typeof payload === "string") {
    try {
      payload = JSON.parse(payload);
    } catch (e) {
      console.error("[Alchemy Webhook] Error al parsear JSON del body:", e.message);
    }
  }

  const webhookId = payload?.webhookId || "N/A";
  const eventId = payload?.id || "N/A";
  const network = payload?.event?.network || "Desconocida";
  const activities = payload?.event?.activity || [];

  console.log("==================================================");
  console.log(`[Alchemy Webhook] 🔔 Notificación de evento on-chain`);
  console.log(`[Alchemy Webhook] Red: ${network} | Webhook ID: ${webhookId} | Event ID: ${eventId}`);

  // 3. Registrar actividades recibidas
  if (!Array.isArray(activities) || activities.length === 0) {
    console.log("[Alchemy Webhook] ℹ️ Petición de prueba o evento sin actividades registradas (activity: 0).");
  } else {
    console.log(`[Alchemy Webhook] Total de actividades recibidas: ${activities.length}`);

    // Configurar cliente de Supabase con permisos de servicio (Service Role Key)
    const rawSupabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "https://nuzegscjkucmvfguiadt.supabase.co";
    const supabaseUrl = rawSupabaseUrl.trim().replace(".supabase.cc", ".supabase.co").replace(/\/+$/, "");
    const supabaseServiceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();

    let supabase = null;
    if (supabaseUrl && supabaseServiceKey) {
      supabase = createClient(supabaseUrl, supabaseServiceKey);
    } else {
      console.warn("[Alchemy Webhook] ⚠️ Supabase no configurado en variables de entorno (SUPABASE_SERVICE_ROLE_KEY faltante).");
    }

    for (let index = 0; index < activities.length; index++) {
      const act = activities[index];
      const txHash = act.hash || "Sin hash";
      const from = act.fromAddress ? act.fromAddress.toLowerCase() : null;
      const to = act.toAddress ? act.toAddress.toLowerCase() : null;
      const value = act.value !== undefined ? `${act.value} ${act.asset || "ETH"}` : "0 ETH";
      const category = act.category || "external";
      const blockNum = act.blockNum ? parseInt(act.blockNum, 16) : "N/A";

      console.log(`--------------------------------------------------`);
      console.log(`[Alchemy Webhook] Actividad #${index + 1}:`);
      console.log(`  • Hash Tx:    ${txHash}`);
      console.log(`  • De (From):  ${from}`);
      console.log(`  • A (To):     ${to}`);
      console.log(`  • Valor:      ${value} (Categoría: ${category})`);
      console.log(`  • Bloque:     #${blockNum}`);

      if (act.rawContract?.address) {
        console.log(`  • Contrato:   ${act.rawContract.address}`);
      }

      // Validar si la interacción tiene como destino el contrato de BlockMaker
      const contractMatch =
        to &&
        (to === TARGET_CONTRACT.toLowerCase() ||
          to === (process.env.VITE_CONTRACT_ADDRESS || "").toLowerCase());

      if (contractMatch && from && supabase) {
        try {
          // Si el valor en ETH es mayor a 0, se considera compra de licencia; si es 0, minteo de modelo
          const isPurchase = Number(act.value) > 0;
          const pointsDelta = isPurchase ? 50 : 100;
          const mintsDelta = isPurchase ? 0 : 1;
          const purchasesDelta = isPurchase ? 1 : 0;

          // Consultar registro existente de la wallet en el leaderboard
          const { data: existing, error: fetchErr } = await supabase
            .from("leaderboard")
            .select("wallet_address, points, mints_count, purchases_count, completed_quests")
            .eq("wallet_address", from)
            .maybeSingle();

          if (fetchErr) {
            console.error(`[Alchemy Webhook] Error al consultar leaderboard para ${from}:`, fetchErr.message);
          }

          const currentPoints = Number(existing?.points || 0);
          const currentMints = Number(existing?.mints_count || 0);
          const currentPurchases = Number(existing?.purchases_count || 0);
          const currentQuests = Array.isArray(existing?.completed_quests)
            ? existing.completed_quests
            : [];

          const newPoints = currentPoints + pointsDelta;
          const newMints = currentMints + mintsDelta;
          const newPurchases = currentPurchases + purchasesDelta;

          // Upsert en la tabla leaderboard con onConflict: 'wallet_address'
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
          } else {
            console.log(
              `[Alchemy Webhook] 🏆 Leaderboard actualizado para ${from}: +${pointsDelta} pts (${isPurchase ? "Compra" : "Minteo"}) | Total: ${newPoints} pts | Minteos: ${newMints} | Compras: ${newPurchases}`
            );
          }
        } catch (dbErr) {
          console.error(`[Alchemy Webhook] Excepción al interactuar con Supabase:`, dbErr.message);
        }
      }
    }
  }
  console.log("==================================================");

  // 4. Responder siempre con status 200 y { received: true } según los requisitos de Alchemy
  return res.status(200).json({ received: true });
}
