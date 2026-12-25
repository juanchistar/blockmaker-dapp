/**
 * Vercel Serverless Function: /api/sync-quest
 *
 * Sincroniza puntos y misiones en `public.leaderboard` de Supabase.
 * - Solo usa SUPABASE_SERVICE_ROLE_KEY (sin prefijos VITE_ ni fallbacks inseguros).
 * - Restringe CORS/Origin a los dominios oficiales de BlockMaker.
 * - Exige firma EIP-191 válida con ventana de tiempo (anti-replay).
 * - Nunca confía en puntajes ni contadores enviados por el cliente;
 *   los eventos on-chain (`mint`, `purchase`, `register_referral`) se validan en Soneium Minato.
 */

import { createClient } from "@supabase/supabase-js";
import { createPublicClient, http, isAddress, verifyMessage } from "viem";

const ALLOWED_ORIGINS = new Set([
  "https://app.blockmaker.xyz",
  "https://blockmaker.xyz",
  "http://localhost:5173",
  "http://localhost:4173",
]);

const SONEIUM_MINATO_RPC =
  process.env.SONEIUM_MINATO_RPC_URL || "https://rpc.minato.soneium.org";

const TARGET_CONTRACT = (
  process.env.VITE_CONTRACT_ADDRESS ||
  process.env.CONTRACT_ADDRESS ||
  "0x284AA6Ef4eab7345a451603Cf25ae67ddCa81E7F"
).toLowerCase();

const SIGNATURE_MAX_AGE_MS = 5 * 60 * 1000; // 5 minutos
const MAX_REFERRALS = 15;
const MAX_REFERRALS_PER_IP = 2;

const SERVER_POINTS = {
  mint: 100,
  purchase: 50,
  referralReferee: 75,
  referralReferrer: 150,
  defaultQuest: 25,
  dailyQuest: {
    "8": 25,
    "11": 15,
  },
  quests: {
    "1": 100,
    "2": 50,
    "3": 100,
    "4": 200,
    "5": 50,
    "6": 50,
    "7": 100,
    "9": 500,
    "10": 300,
    "12": 50,
    "13": 75,
    "14": 40,
    "15": 50,
    "16": 50,
    "17": 50,
  },
};

const publicClient = createPublicClient({
  transport: http(SONEIUM_MINATO_RPC),
});

function isAllowedOrigin(req) {
  const origin = req.headers?.origin;
  const vercelUrl = process.env.VERCEL_URL
    ? `https://${process.env.VERCEL_URL}`
    : null;

  if (!origin) {
    const fetchSite = req.headers?.["sec-fetch-site"];
    return !fetchSite || fetchSite === "same-origin" || fetchSite === "none";
  }

  if (ALLOWED_ORIGINS.has(origin)) return true;
  if (vercelUrl && origin === vercelUrl) return true;
  return false;
}

const NON_ONCHAIN_ACTIONS = new Set(["quest", "daily_quest", "batch_sync"]);

async function verifyWalletAuth({ walletAddress, signature, message, timestamp, action }) {
  if (!walletAddress || !isAddress(walletAddress)) {
    return { ok: false, error: "Invalid wallet address." };
  }
  if (
    typeof signature !== "string" ||
    !signature.startsWith("0x") ||
    typeof message !== "string" ||
    !message.trim()
  ) {
    return { ok: false, error: "Wallet signature and message are required." };
  }

  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > SIGNATURE_MAX_AGE_MS) {
    return { ok: false, error: "Signature timestamp is missing or expired." };
  }

  const normalizedWallet = walletAddress.trim().toLowerCase();
  const lowerMsg = message.toLowerCase();
  const normalizedAction = String(action).toLowerCase();
  const actionMatches =
    lowerMsg.includes(normalizedAction) ||
    (NON_ONCHAIN_ACTIONS.has(normalizedAction) && lowerMsg.includes("action: quest_sync"));

  if (
    !lowerMsg.includes(normalizedWallet) ||
    !message.includes(String(ts)) ||
    !actionMatches
  ) {
    return { ok: false, error: "Signed message does not match request parameters." };
  }

  try {
    const valid = await verifyMessage({
      address: walletAddress,
      message,
      signature,
    });
    if (!valid) {
      return { ok: false, error: "Invalid wallet signature." };
    }
    return { ok: true, normalizedAddress: normalizedWallet };
  } catch {
    return { ok: false, error: "Failed to verify wallet signature." };
  }
}

async function verifyContractTx(txHash, expectedFrom) {
  if (typeof txHash !== "string" || !/^0x[a-fA-F0-9]{64}$/.test(txHash)) {
    return { ok: false, error: "Valid txHash is required for on-chain actions." };
  }

  try {
    const receipt = await publicClient.getTransactionReceipt({ hash: txHash });
    if (!receipt || receipt.status !== "success") {
      return { ok: false, error: "Transaction was not confirmed successfully." };
    }
    if (!receipt.from || receipt.from.toLowerCase() !== expectedFrom) {
      return { ok: false, error: "Transaction sender does not match wallet." };
    }
    if (!receipt.to || receipt.to.toLowerCase() !== TARGET_CONTRACT) {
      return { ok: false, error: "Transaction target does not match BlockMaker contract." };
    }
    return { ok: true, txKey: `tx_${txHash.toLowerCase()}` };
  } catch {
    return { ok: false, error: "Unable to verify transaction on Soneium Minato." };
  }
}

export default async function handler(req, res) {
  const origin = req.headers?.origin;
  if (origin && isAllowedOrigin(req)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    return isAllowedOrigin(req)
      ? res.status(200).end()
      : res.status(403).end();
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST, OPTIONS");
    return res.status(405).json({ error: "Method not allowed. Use POST." });
  }

  if (!isAllowedOrigin(req)) {
    return res.status(403).json({ error: "Origin not allowed." });
  }

  const body = req.body || {};
  const walletAddress = body.walletAddress || body.wallet_address;
  const type = typeof body.type === "string" ? body.type.trim() : "quest";

  // 1. Autenticación criptográfica EIP-191
  const auth = await verifyWalletAuth({
    walletAddress,
    signature: body.signature,
    message: body.message,
    timestamp: body.timestamp,
    action: type,
  });

  if (!auth.ok) {
    return res.status(401).json({ error: auth.error });
  }

  const normalizedAddress = auth.normalizedAddress;

  // 2. Variables estrictamente privadas de servidor (sin VITE_SUPABASE_SERVICE_ROLE_KEY)
  const rawSupabaseUrl = (
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    ""
  ).trim();
  const supabaseServiceKey = (
    process.env.SUPABASE_SERVICE_ROLE_KEY || ""
  ).trim();

  if (!rawSupabaseUrl || !supabaseServiceKey) {
    console.error("[Sync-Quest] Faltan SUPABASE_URL y/o SUPABASE_SERVICE_ROLE_KEY.");
    return res.status(500).json({ error: "Server configuration is incomplete." });
  }

  const supabaseUrl = rawSupabaseUrl
    .replace(".supabase.cc", ".supabase.co")
    .replace(/\/+$/, "");

  try {
    const supabase = createClient(supabaseUrl, supabaseServiceKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    const { data: existing, error: fetchErr } = await supabase
      .from("leaderboard")
      .select("wallet_address, points, mints_count, purchases_count, completed_quests")
      .eq("wallet_address", normalizedAddress)
      .maybeSingle();

    if (fetchErr) {
      console.error("[Sync-Quest] Error al consultar leaderboard:", fetchErr.message);
      return res.status(500).json({ error: "Unable to read leaderboard state." });
    }

    const currentPoints = Number(existing?.points || 0);
    const currentMints = Number(existing?.mints_count || 0);
    const currentPurchases = Number(existing?.purchases_count || 0);
    const completedQuestsSet = new Set(
      Array.isArray(existing?.completed_quests)
        ? existing.completed_quests.map(String)
        : []
    );

    let finalPoints = currentPoints;
    let finalMints = currentMints;
    let finalPurchases = currentPurchases;
    const serverDate = new Date().toISOString().slice(0, 10);

    // 3. Procesar acciones con valores calculados exclusivamente en servidor
    if (type === "register_referral") {
      const referee = normalizedAddress;
      const referrer = typeof body.referrer === "string" ? body.referrer.trim().toLowerCase() : "";

      if (!isAddress(referrer) || referee === referrer) {
        return res.status(400).json({ error: "Invalid referrer address." });
      }

      const { data: refereeData, error: refereeFetchErr } = await supabase
        .from("leaderboard")
        .select("wallet_address, points, mints_count, referred_by, completed_quests")
        .eq("wallet_address", referee)
        .maybeSingle();

      if (refereeFetchErr) {
        console.error("[Sync-Quest] Error al consultar referee:", refereeFetchErr.message);
        return res.status(500).json({ error: "Unable to process referral." });
      }

      if (refereeData?.referred_by) {
        return res.status(200).json({
          success: false,
          alreadyReferred: true,
          currentPoints: Number(refereeData.points) || 0,
        });
      }

      // Exigir al menos 1 minteo real registrado o un txHash válido en Soneium Minato
      if (Number(refereeData?.mints_count || 0) < 1) {
        const txCheck = await verifyContractTx(body.txHash, referee);
        if (!txCheck.ok) {
          return res.status(400).json({ error: txCheck.error });
        }
      }

      const { data: referrerData } = await supabase
        .from("leaderboard")
        .select("wallet_address, points, referrals_count")
        .eq("wallet_address", referrer)
        .maybeSingle();

      const referrerCurrentCount = Number(referrerData?.referrals_count) || 0;
      if (referrerCurrentCount >= MAX_REFERRALS) {
        return res.status(400).json({ error: "Referrer has reached the referral limit." });
      }

      const rawIp =
        req.headers["x-forwarded-for"] ||
        req.headers["x-real-ip"] ||
        req.socket?.remoteAddress ||
        "";
      const clientIp = String(rawIp).split(",")[0].trim();
      const ipTag =
        clientIp && clientIp !== "127.0.0.1" && clientIp !== "::1"
          ? `ref_ip_${clientIp.replace(/[^a-zA-Z0-9_.-]/g, "_")}`
          : null;

      if (ipTag) {
        const { count: ipMatches, error: ipCheckErr } = await supabase
          .from("leaderboard")
          .select("wallet_address", { count: "exact", head: true })
          .contains("completed_quests", [ipTag]);

        if (!ipCheckErr && ipMatches !== null && ipMatches >= MAX_REFERRALS_PER_IP) {
          return res.status(400).json({ error: "Referral limit reached for this network." });
        }
      }

      const refereeQuestsSet = new Set(
        Array.isArray(refereeData?.completed_quests)
          ? refereeData.completed_quests.map(String)
          : []
      );
      if (ipTag) refereeQuestsSet.add(ipTag);
      refereeQuestsSet.add("referral_welcome_bonus");

      const updatedRefereePoints = (Number(refereeData?.points) || 0) + SERVER_POINTS.referralReferee;
      const { error: updateRefereeErr } = await supabase.from("leaderboard").upsert(
        {
          wallet_address: referee,
          points: updatedRefereePoints,
          referred_by: referrer,
          completed_quests: Array.from(refereeQuestsSet),
          updated_at: new Date().toISOString(),
        },
        { onConflict: "wallet_address" }
      );

      if (updateRefereeErr) {
        console.error("[Sync-Quest] Error al actualizar referee:", updateRefereeErr.message);
        return res.status(500).json({ error: "Unable to save referral." });
      }

      const updatedReferrerPoints = (Number(referrerData?.points) || 0) + SERVER_POINTS.referralReferrer;
      const updatedReferrerCount = referrerCurrentCount + 1;
      await supabase.from("leaderboard").upsert(
        {
          wallet_address: referrer,
          points: updatedReferrerPoints,
          referrals_count: updatedReferrerCount,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "wallet_address" }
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

    if (type === "mint" || type === "purchase") {
      const txCheck = await verifyContractTx(body.txHash, normalizedAddress);
      if (!txCheck.ok) {
        return res.status(400).json({ error: txCheck.error });
      }
      if (!completedQuestsSet.has(txCheck.txKey)) {
        completedQuestsSet.add(txCheck.txKey);
        if (type === "mint") {
          finalPoints = currentPoints + SERVER_POINTS.mint;
          finalMints = currentMints + 1;
        } else {
          finalPoints = currentPoints + SERVER_POINTS.purchase;
          finalPurchases = currentPurchases + 1;
        }
      }
    } else if (type === "daily_quest" || body.isDaily) {
      const qId =
        body.questId !== undefined && body.questId !== null
          ? String(body.questId)
          : "daily";
      const dailyKey = `daily_${qId}_${serverDate}`;
      if (!completedQuestsSet.has(dailyKey)) {
        const reward = SERVER_POINTS.dailyQuest[qId] ?? SERVER_POINTS.defaultQuest;
        finalPoints = currentPoints + reward;
        completedQuestsSet.add(dailyKey);
        completedQuestsSet.add(qId);
      }
    } else if (body.questId !== undefined && body.questId !== null) {
      const qId = String(body.questId);
      if (SERVER_POINTS.dailyQuest[qId] !== undefined) {
        return res.status(400).json({ error: "Daily quests must use type=daily_quest." });
      }
      if (!completedQuestsSet.has(qId)) {
        completedQuestsSet.add(qId);
        const reward = SERVER_POINTS.quests?.[qId] ?? SERVER_POINTS.defaultQuest;
        finalPoints = currentPoints + reward;
      }
    } else {
      return res.status(400).json({ error: "Unsupported sync action." });
    }

    const payload = {
      wallet_address: normalizedAddress,
      points: finalPoints,
      mints_count: finalMints,
      purchases_count: finalPurchases,
      completed_quests: Array.from(completedQuestsSet),
      updated_at: new Date().toISOString(),
    };

    const { data: upsertData, error: upsertErr } = await supabase
      .from("leaderboard")
      .upsert(payload, { onConflict: "wallet_address" })
      .select();

    if (upsertErr) {
      console.error("[Sync-Quest] Error en upsert de leaderboard:", upsertErr.message);
      return res.status(500).json({ error: "Unable to update leaderboard." });
    }

    return res.status(200).json({
      success: true,
      data: upsertData?.[0] || payload,
      updatedPoints: payload.points,
      mintsCount: payload.mints_count,
      purchasesCount: payload.purchases_count,
      completedQuests: payload.completed_quests,
    });
  } catch (err) {
    console.error("[Sync-Quest] Error interno inesperado:", err.message);
    return res.status(500).json({ error: "Internal server error." });
  }
}
