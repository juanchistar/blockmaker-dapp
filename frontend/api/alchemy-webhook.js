/**
 * Vercel Serverless Function: /api/alchemy-webhook
 *
 * Endpoint receptor para notificaciones de eventos on-chain de Alchemy (Address Activity Webhook).
 * Procesa y registra en los logs de Vercel las transacciones de contratos y wallets monitoreadas,
 * validando opcionalmente la firma HMAC-SHA256 con ALCHEMY_SIGNING_KEY.
 */

import crypto from "crypto";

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

    activities.forEach((act, index) => {
      const txHash = act.hash || "Sin hash";
      const from = act.fromAddress || "Desconocido";
      const to = act.toAddress || "Desconocido";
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
    });
  }
  console.log("==================================================");

  // 4. Responder siempre con status 200 y { received: true } según los requisitos de Alchemy
  return res.status(200).json({ received: true });
}
