/**
 * Vercel Serverless Function: /api/pinata-token
 *
 * Genera una Scoped Key temporal de Pinata con permisos mínimos exclusivos
 * de pinning (`pinFileToIPFS`, `pinJSONToIPFS`) y límite de usos (`maxUses`).
 * Nunca expone ni devuelve el JWT maestro del servidor al cliente.
 */

const ALLOWED_ORIGINS = new Set([
  "https://app.blockmaker.xyz",
  "https://blockmaker.xyz",
  "http://localhost:5173",
  "http://localhost:4173",
]);

function isAllowedOrigin(req) {
  const origin = req.headers?.origin;
  const vercelUrl = process.env.VERCEL_URL
    ? `https://${process.env.VERCEL_URL}`
    : null;

  if (!origin) {
    // Allow same-origin requests where browsers may omit Origin on GET
    const fetchSite = req.headers?.["sec-fetch-site"];
    return !fetchSite || fetchSite === "same-origin" || fetchSite === "none";
  }

  if (ALLOWED_ORIGINS.has(origin)) return true;
  if (vercelUrl && origin === vercelUrl) return true;
  return false;
}

export default async function handler(req, res) {
  const origin = req.headers?.origin;
  if (origin && isAllowedOrigin(req)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    return isAllowedOrigin(req)
      ? res.status(200).end()
      : res.status(403).end();
  }

  if (req.method !== "GET" && req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed." });
  }

  if (!isAllowedOrigin(req)) {
    return res.status(403).json({ error: "Origin not allowed." });
  }

  // Variable estrictamente privada de servidor (sin fallback a VITE_*)
  const masterJwt = (process.env.PINATA_JWT || "").trim();

  if (!masterJwt) {
    return res.status(500).json({
      error: "PINATA_JWT is not configured on the server.",
    });
  }

  try {
    const pinataRes = await fetch(
      "https://api.pinata.cloud/users/generateApiKey",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${masterJwt}`,
        },
        body: JSON.stringify({
          keyName: `BlockMaker_Session_${Date.now()}`,
          permissions: {
            endpoints: {
              pinning: {
                pinFileToIPFS: true,
                pinJSONToIPFS: true,
              },
            },
          },
          maxUses: 10,
        }),
      }
    );

    if (!pinataRes.ok) {
      return res.status(502).json({
        error: "Unable to generate a temporary Pinata upload token.",
      });
    }

    const data = await pinataRes.json();
    if (!data?.JWT) {
      return res.status(502).json({
        error: "Pinata did not return a temporary token.",
      });
    }

    return res.status(200).json({
      token: data.JWT,
      isTemporary: true,
    });
  } catch {
    return res.status(502).json({
      error: "Error communicating with Pinata IPFS.",
    });
  }
}
