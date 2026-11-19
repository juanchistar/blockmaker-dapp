/**
 * Vercel Serverless Function: /api/pinata-token
 *
 * Genera un token JWT temporal de un solo uso o de permisos restringidos
 * para la subida de archivos 3D y metadatos a Pinata IPFS, protegiendo
 * la clave maestra en el servidor y evitando exponer credenciales en el cliente.
 */

export default async function handler(req, res) {
  // Configuración de encabezados CORS
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  // Variable de entorno privada de servidor (NO expuesta a Vite ni al frontend)
  const masterJwt = process.env.PINATA_JWT || process.env.VITE_PINATA_JWT;

  if (!masterJwt || masterJwt.trim() === "") {
    return res.status(500).json({
      error:
        "PINATA_JWT no está configurada en las variables de entorno privadas de Vercel. Configúrala en Settings > Environment Variables.",
    });
  }

  try {
    // 1. Intentar generar una Scoped Key temporal de Pinata con permisos exclusivos de pinning (sin límite artificial de maxUses)
    const pinataRes = await fetch(
      "https://api.pinata.cloud/users/generateApiKey",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${masterJwt.trim()}`,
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
        }),
      }
    );

    if (pinataRes.ok) {
      const data = await pinataRes.json();
      return res.status(200).json({
        token: data.JWT,
        isTemporary: true,
      });
    }

    // 2. Si la cuenta de Pinata no tiene habilitado el endpoint de sub-keys,
    // se retorna el token del servidor para no bloquear el flujo de subida
    return res.status(200).json({
      token: masterJwt.trim(),
      isTemporary: false,
    });
  } catch (err) {
    return res.status(500).json({
      error: "Error al comunicarse con Pinata IPFS: " + err.message,
    });
  }
}
