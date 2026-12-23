/**
 * Servicio de Almacenamiento Descentralizado (IPFS vía Pinata) para BlockMaker
 * Gestiona la subida de modelos 3D (.stl, .3mf), fotos reales del producto
 * y sus metadatos JSON ERC-1155, además de la descarga directa para compradores.
 */

import {
  validate3DFileSecurity,
  validatePhotoFileSecurity,
  sanitizeTextInput,
  MAX_FILE_SIZE_BYTES,
} from "../utils/fileSecurityValidator";

const PINATA_FILE_ENDPOINT = "https://api.pinata.cloud/pinning/pinFileToIPFS";
const PINATA_JSON_ENDPOINT = "https://api.pinata.cloud/pinning/pinJSONToIPFS";

const RAW_GATEWAY =
  import.meta.env.VITE_PINATA_GATEWAY || "https://gateway.pinata.cloud";

/**
 * Normaliza el gateway de Pinata/IPFS:
 * - Limpia barras finales repetidas para evitar `//ipfs/`.
 * - Garantiza que siempre termine exactamente en `/ipfs/`.
 */
export function getNormalizedGatewayBase(customGateway = RAW_GATEWAY) {
  const raw = String(customGateway || "https://gateway.pinata.cloud").trim();
  const withoutTrailingSlashes = raw.replace(/\/+$/, "");
  const withoutIpfsSuffix = withoutTrailingSlashes.replace(/\/ipfs$/i, "");
  return `${withoutIpfsSuffix}/ipfs/`;
}

/**
 * Mapa de CIDs de directorios IPFS conocidos anclados en Pinata que contienen subrutas internas
 * (ej. colecciones o modelos con caracteres especiales en el título que fueron anclados como carpetas).
 */
export const KNOWN_IPFS_DIRECTORY_SUBPATHS = {
  // Grogu Navideño / Sin AMS (Token 4) - directorio Pinata con subruta interna
  "bafybeihuuoalbsudkbwbueudkonmilcd7zpybkrclf3mj6npcsh3x7ywbu": " Sin AMS_ce0168cc943f585a.webp",
  "bafybeid5wlwmk7hfu6iz66cvkqcnxprwvjmigbh3bkmfq5qcexjjezr234": " Sin AMS_f5488367db7c4db2.webp",
  "bafybeid7pgqr67zdh2shey226sodn5ies3cncs7u4hd2xacoezsawt4tni": " Sin AMS_1fbb51d4001d7f5d.webp",
  "bafybeigelsj76rjqtnoq2pktob57eut677y2et72muc3mxpfsxr4jsfbxe": " Sin AMS_SANTA_Grogu.3mf",
};

/**
 * Sanitiza una cadena para su uso seguro como nombre de archivo o metadata en Pinata IPFS,
 * eliminando barras (/ y \), caracteres reservados y colapsando espacios en blanco
 * para prevenir que Pinata interprete el nombre como jerarquía de carpetas (directory pinning).
 */
export function sanitizePinataName(rawName) {
  if (!rawName || typeof rawName !== "string") return "";
  return rawName
    .replace(/[/\\?%*:|"<>]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Extrae el CID limpio (y subruta si existe) a partir de una URI ipfs://, URL de gateway o CID puro.
 */
export function extractIpfsCidPath(uriOrCid) {
  if (!uriOrCid || typeof uriOrCid !== "string") return "";
  const trimmed = uriOrCid.trim();
  if (!trimmed || trimmed.startsWith("blob:") || trimmed.startsWith("data:")) {
    return "";
  }

  let extracted = "";
  if (trimmed.toLowerCase().startsWith("ipfs://")) {
    extracted = trimmed
      .replace(/^ipfs:\/\/+/i, "")
      .replace(/^ipfs\/+/i, "")
      .replace(/^\/+/, "");
  } else if (trimmed.toLowerCase().startsWith("/ipfs/")) {
    extracted = trimmed.replace(/^\/ipfs\/+/i, "");
  } else if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    try {
      const urlObj = new URL(trimmed);
      const cleanPath = urlObj.pathname.replace(/\/+/g, "/");
      if (cleanPath.toLowerCase().startsWith("/ipfs/")) {
        extracted = cleanPath.replace(/^\/ipfs\/+/i, "");
      } else {
        const rootCandidate = cleanPath.replace(/^\/+/, "");
        if (
          /^(Qm[1-9A-HJ-NP-Za-km-z]{44}|baf[a-z0-9]{40,})/i.test(rootCandidate)
        ) {
          extracted = rootCandidate;
        }
      }
    } catch {
      return "";
    }
  } else {
    extracted = trimmed.replace(/^\/+/, "").replace(/^ipfs\/+/i, "");
  }

  if (!extracted) return "";

  // Si el CID corresponde a un directorio conocido sin subruta, anexar su subruta interna
  const parts = extracted.split("/");
  const baseCid = parts[0];
  if (parts.length === 1 && KNOWN_IPFS_DIRECTORY_SUBPATHS[baseCid]) {
    return `${baseCid}/${encodeURIComponent(KNOWN_IPFS_DIRECTORY_SUBPATHS[baseCid])}`;
  }

  return extracted;
}

/**
 * Convierte cualquier `ipfs://CID`, CID puro o URL de gateway en una URL HTTPS válida:
 * - Limpia barras repetidas en `VITE_PINATA_GATEWAY` (evita `//ipfs/`).
 * - Convierte `ipfs://CID` o CID puro en `https://<gateway>/ipfs/<CID>`.
 * - Resuelve subrutas para CIDs de directorios conocidos.
 * - Repara URLs de gateways Pinata a las que les faltaba `/ipfs/` antes del CID.
 * - Deja intactas las URLs `https://` externas válidas y los `data:` URIs.
 * - Descarta URLs temporales `blob:` para evitar imágenes rotas al cambiar de vista.
 */
export function resolveIpfsUrl(uriOrCid) {
  if (!uriOrCid || typeof uriOrCid !== "string") return "";
  const trimmed = uriOrCid.trim();
  if (!trimmed) return "";

  // Descartar URLs temporales blob: que expiran al desmontar el formulario
  if (trimmed.startsWith("blob:")) {
    return "";
  }

  // Dejar intactos data URIs (ej. SVGs de respaldo)
  if (trimmed.startsWith("data:")) {
    return trimmed;
  }

  const gatewayBase = getNormalizedGatewayBase();

  // 1. Esquema ipfs:// o ruta /ipfs/
  if (
    trimmed.toLowerCase().startsWith("ipfs://") ||
    trimmed.toLowerCase().startsWith("/ipfs/")
  ) {
    const cidPath = extractIpfsCidPath(trimmed);
    return cidPath ? `${gatewayBase}${cidPath}` : "";
  }

  // 2. URLs http:// o https://
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    try {
      const urlObj = new URL(trimmed);
      const cleanPath = urlObj.pathname.replace(/\/+/g, "/");
      const rootCandidate = cleanPath.replace(/^\/+/, "");

      // Si la URL apunta a un CID IPFS (con o sin /ipfs/)
      if (cleanPath.toLowerCase().startsWith("/ipfs/")) {
        const rawCidPath = cleanPath.replace(/^\/ipfs\/+/i, "");
        const [baseCid, ...rest] = rawCidPath.split("/");
        if (rest.length === 0 && KNOWN_IPFS_DIRECTORY_SUBPATHS[baseCid]) {
          return `${gatewayBase}${baseCid}/${encodeURIComponent(KNOWN_IPFS_DIRECTORY_SUBPATHS[baseCid])}`;
        }
        return `${urlObj.origin}/ipfs/${rawCidPath}${urlObj.search}${urlObj.hash}`;
      }

      if (
        /^(Qm[1-9A-HJ-NP-Za-km-z]{44}|baf[a-z0-9]{40,})/i.test(rootCandidate)
      ) {
        const [baseCid, ...rest] = rootCandidate.split("/");
        if (rest.length === 0 && KNOWN_IPFS_DIRECTORY_SUBPATHS[baseCid]) {
          return `${gatewayBase}${baseCid}/${encodeURIComponent(KNOWN_IPFS_DIRECTORY_SUBPATHS[baseCid])}`;
        }
        return `${urlObj.origin}/ipfs/${rootCandidate}${urlObj.search}${urlObj.hash}`;
      }

      return `${urlObj.origin}${cleanPath}${urlObj.search}${urlObj.hash}`;
    } catch {
      return trimmed;
    }
  }

  // 3. CID puro (ej. "bafkrei..." o "Qm...")
  const cleanCid = extractIpfsCidPath(trimmed);
  return cleanCid ? `${gatewayBase}${cleanCid}` : "";
}

/**
 * Devuelve una lista de URLs de gateways IPFS de respaldo
 * (gateway.pinata.cloud, dweb.link, ipfs.io)
 * en caso de que el gateway primario tarde o falle al cargar una imagen.
 * Se eliminó el dominio descontinuado cloudflare-ipfs.com.
 */
export function getFallbackIpfsGatewayUrls(uriOrCid) {
  const cidPath = extractIpfsCidPath(uriOrCid);
  if (!cidPath) return [];
  const primary = resolveIpfsUrl(uriOrCid);
  const candidates = [
    `https://gateway.pinata.cloud/ipfs/${cidPath}`,
    `https://dweb.link/ipfs/${cidPath}`,
    `https://ipfs.io/ipfs/${cidPath}`,
  ];
  return candidates.filter((u) => u && u !== primary);
}

/**
 * Devuelve una URL de gateway IPFS público secundario de respaldo (ipfs.io)
 * en caso de que el gateway primario tarde o falle al cargar una imagen.
 */
export function getFallbackIpfsGatewayUrl(uriOrCid) {
  const fallbacks = getFallbackIpfsGatewayUrls(uriOrCid);
  return fallbacks[0] || "";
}

let cachedPinataToken = null;
let tokenExpiresAt = 0;

/**
 * Invalida la caché del token de Pinata (ej. cuando la clave alcanza MAX_USES_EXCEEDED o 403)
 */
export function clearPinataTokenCache() {
  cachedPinataToken = null;
  tokenExpiresAt = 0;
}

/**
 * Obtiene un token seguro para operar con Pinata IPFS.
 * 1. Intenta solicitar una Scoped Key temporal / token a la Vercel Serverless Function `/api/pinata-token`.
 * 2. Si la función no responde (ej. en desarrollo local con `vite dev`),
 *    utiliza el fallback de `VITE_PINATA_JWT` configurado en `.env` local.
 */
export async function getOrFetchPinataToken() {
  if (cachedPinataToken && Date.now() < tokenExpiresAt) {
    return cachedPinataToken;
  }

  // 1. Intentar llamar al backend serverless de Vercel (/api/pinata-token)
  try {
    const res = await fetch("/api/pinata-token", {
      method: "GET",
      headers: { "Content-Type": "application/json" },
    });

    const contentType = res.headers.get("content-type") || "";
    if (res.ok && contentType.includes("application/json")) {
      const data = await res.json();
      if (data.token && typeof data.token === "string") {
        cachedPinataToken = data.token.trim();
        tokenExpiresAt = Date.now() + 5 * 60 * 1000;
        return cachedPinataToken;
      }
    }
  } catch (err) {
    console.warn(
      "[pinataService] Servidor serverless no disponible, evaluando fallback local:",
      err.message
    );
  }

  // 2. Fallback local SOLO en desarrollo (nunca en build de producción)
  if (import.meta.env.DEV) {
    const localJwt = import.meta.env.VITE_PINATA_JWT;
    if (
      localJwt &&
      localJwt.trim() !== "" &&
      localJwt !== "pega_aqui_tu_jwt_de_pinata"
    ) {
      cachedPinataToken = localJwt.trim();
      tokenExpiresAt = Date.now() + 10 * 60 * 1000;
      return cachedPinataToken;
    }
  }

  throw new Error(
    "Falta configurar la variable 'PINATA_JWT' en las Variables de Entorno de Vercel (o VITE_PINATA_JWT en .env local)."
  );
}

/**
 * Validador síncrono preliminar de extensión de archivo 3D
 */
export function validate3DFile(file) {
  if (!file) {
    throw new Error("No se seleccionó ningún archivo 3D.");
  }
  if (file.size > MAX_FILE_SIZE_BYTES) {
    const maxMb = (MAX_FILE_SIZE_BYTES / (1024 * 1024)).toFixed(0);
    throw new Error(
      `El archivo supera el límite máximo de ${maxMb} MB (peso: ${(file.size / (1024 * 1024)).toFixed(2)} MB).`
    );
  }
  const parts = file.name.split(".");
  const ext = parts.length > 1 ? parts.pop().toLowerCase() : "";
  if (!["stl", "3mf", "scad"].includes(ext)) {
    throw new Error(`Formato no soportado (.${ext}). Usa archivos .STL, .3MF o .SCAD.`);
  }
  return ext.toUpperCase();
}

/**
 * Validador preliminar de imagen
 */
export function validatePhotoFile(file) {
  if (!file) return false;
  const parts = file.name.split(".");
  const ext = parts.length > 1 ? parts.pop().toLowerCase() : "";
  const allowed = ["jpg", "jpeg", "png", "webp"];
  if (!allowed.includes(ext) && !file.type.startsWith("image/")) {
    throw new Error(
      `Imagen no soportada (${file.name}). Usa fotos en formato .JPG, .PNG o .WEBP.`
    );
  }
  return true;
}

/**
 * Sube una foto real del producto impreso a Pinata IPFS con validación de seguridad.
 * @param {File} photoFile Archivo de imagen (.jpg, .png, .webp)
 * @param {string} title Título del diseño
 * @returns {Promise<{ photoCid: string, photoIpfsUri: string, photoGatewayUrl: string }>}
 */
export async function uploadPhotoToIPFS(photoFile, title = "") {
  await validatePhotoFileSecurity(photoFile);
  const jwt = await getOrFetchPinataToken();
  const cleanTitle = sanitizePinataName(title);
  const cleanFileName = sanitizePinataName(photoFile?.name || "photo.jpg");

  const formData = new FormData();
  formData.append("file", photoFile, cleanFileName);

  const pinataMetadata = JSON.stringify({
    name: cleanTitle
      ? `BlockMaker_Photo_${cleanTitle}_${cleanFileName}`
      : `BlockMaker_Photo_${cleanFileName}`,
    keyvalues: {
      app: "BlockMaker",
      type: "product-photo",
    },
  });
  formData.append("pinataMetadata", pinataMetadata);
  formData.append(
    "pinataOptions",
    JSON.stringify({ cidVersion: 1, wrapWithDirectory: false })
  );

  const response = await fetch(PINATA_FILE_ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${jwt}`,
    },
    body: formData,
  });

  if (!response.ok) {
    const errorText = await response.text();
    const isMaxUses =
      response.status === 403 ||
      errorText.includes("MAX_USES_EXCEEDED") ||
      errorText.includes("usage limit");

    if (isMaxUses) {
      clearPinataTokenCache();
      const limitErr = new Error(
        `Error 403 MAX_USES_EXCEEDED en Pinata: ${errorText}`
      );
      limitErr.code = "MAX_USES_EXCEEDED";
      limitErr.status = 403;
      limitErr.rawMessage = errorText;
      throw limitErr;
    }

    throw new Error(
      `Error al subir foto a Pinata (${response.status}): ${errorText}`
    );
  }

  const data = await response.json();
  const photoCid = data.IpfsHash;

  if (!photoCid) {
    throw new Error("Pinata no devolvió un CID válido para la foto subida.");
  }

  return {
    photoCid,
    photoIpfsUri: `ipfs://${photoCid}`,
    photoGatewayUrl: resolveIpfsUrl(photoCid),
  };
}

/**
 * Sube el archivo binario 3D (STL o 3MF) a Pinata IPFS con validación estricta de Magic Bytes.
 * @param {File} file Archivo 3D seleccionado por el usuario
 * @param {string} title Título del diseño para etiquetar el pin en Pinata
 * @returns {Promise<{ modelCid: string, modelIpfsUri: string, modelGatewayUrl: string, format: string, originalFileName: string }>}
 */
export async function uploadModelFileToIPFS(file, title = "") {
  const format = await validate3DFileSecurity(file);
  const cleanTitle = sanitizePinataName(title);
  const cleanFileName = sanitizePinataName(file?.name || `model.${format.toLowerCase()}`);
  const jwt = await getOrFetchPinataToken();

  const formData = new FormData();
  formData.append("file", file, cleanFileName);

  const pinataMetadata = JSON.stringify({
    name: cleanTitle
      ? `BlockMaker_3D_${cleanTitle}_${cleanFileName}`
      : `BlockMaker_3D_${cleanFileName}`,
    keyvalues: {
      app: "BlockMaker",
      network: "Soneium Minato",
      fileFormat: format,
      originalFileName: cleanFileName,
      fileSize: String(file.size),
    },
  });
  formData.append("pinataMetadata", pinataMetadata);

  const pinataOptions = JSON.stringify({
    cidVersion: 1,
    wrapWithDirectory: false,
  });
  formData.append("pinataOptions", pinataOptions);

  const controller = new AbortController();
  // 10 minutos de timeout para subidas de archivos 3D pesados de hasta 150 MB
  const timeoutId = setTimeout(() => controller.abort(), 10 * 60 * 1000);

  let response;
  try {
    response = await fetch(PINATA_FILE_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${jwt}`,
      },
      body: formData,
      signal: controller.signal,
    });
  } catch (fetchErr) {
    clearTimeout(timeoutId);
    if (fetchErr.name === "AbortError") {
      throw new Error(
        "Tiempo de espera agotado al subir el archivo 3D a Pinata IPFS (límite de 10 minutos excedido)."
      );
    }
    throw fetchErr;
  } finally {
    clearTimeout(timeoutId);
  }

  if (!response.ok) {
    const errorText = await response.text();
    const isMaxUses =
      response.status === 403 ||
      errorText.includes("MAX_USES_EXCEEDED") ||
      errorText.includes("usage limit");

    if (isMaxUses) {
      clearPinataTokenCache();
      const limitErr = new Error(
        `Error 403 MAX_USES_EXCEEDED en Pinata: ${errorText}`
      );
      limitErr.code = "MAX_USES_EXCEEDED";
      limitErr.status = 403;
      limitErr.rawMessage = errorText;
      throw limitErr;
    }

    throw new Error(
      `Error al subir archivo 3D a Pinata (${response.status}): ${errorText}`
    );
  }

  const data = await response.json();
  const modelCid = data.IpfsHash;

  return {
    modelCid,
    modelIpfsUri: `ipfs://${modelCid}`,
    modelGatewayUrl: resolveIpfsUrl(modelCid),
    format,
    originalFileName: file.name,
  };
}

export const DEFAULT_IP_RIGHTS = {
  origin: "original",
  derivatives: "restricted",
  license: "personal",
};

export function normalizeIpRights(ipRights = {}) {
  const origin =
    typeof ipRights?.origin === "string" && ipRights.origin.trim()
      ? sanitizeTextInput(ipRights.origin)
      : DEFAULT_IP_RIGHTS.origin;
  const derivatives =
    ipRights?.derivatives === "allowed" || ipRights?.derivatives === "restricted"
      ? ipRights.derivatives
      : DEFAULT_IP_RIGHTS.derivatives;
  const license =
    ipRights?.license === "commercial" || ipRights?.license === "personal"
      ? ipRights.license
      : DEFAULT_IP_RIGHTS.license;
  return { origin, derivatives, license };
}

/**
 * Construye el objeto JSON de metadatos sanitizado y lo sube a Pinata IPFS.
 * Solo persiste URIs y CIDs reales de IPFS (nunca URLs blob: ni objetos File locales).
 */
export async function uploadMetadataJsonToIPFS({
  title,
  author,
  description = "",
  category = "Pasatiempo y DIY",
  modelCid,
  format = "STL",
  fileSize = 0,
  originalFileName = "",
  photoCids = [],
  photoUris = [],
  photoGatewayUrls = [],
  royaltyPercent = 5,
  printSettings = {},
  ipRights,
}) {
  const jwt = await getOrFetchPinataToken();

  const safeTitle = sanitizeTextInput(title);
  const safeAuthor = sanitizeTextInput(author);
  const safeDescription = sanitizeTextInput(description);
  const safeCategory = sanitizeTextInput(category);

  if (!safeTitle || !safeAuthor || !modelCid) {
    throw new Error(
      "Los campos 'title', 'author' y 'modelCid' son obligatorios para generar los metadatos."
    );
  }

  // Garantizar que ninguna URL blob: se filtre en los metadatos
  const cleanPhotoUris = (photoUris || []).filter(
    (u) => typeof u === "string" && !u.startsWith("blob:")
  );
  const cleanPhotoGatewayUrls = (
    photoGatewayUrls && photoGatewayUrls.length > 0
      ? photoGatewayUrls
      : cleanPhotoUris.map((u) => resolveIpfsUrl(u))
  ).filter((u) => typeof u === "string" && !u.startsWith("blob:") && u !== "");

  const primaryImageUri = cleanPhotoUris[0] || "";
  const primaryImageGateway = cleanPhotoGatewayUrls[0] || "";
  const royaltyBps = Math.round((parseFloat(royaltyPercent) || 5) * 100);
  const normalizedIpRights = normalizeIpRights(ipRights);

  const metadataObject = {
    name: safeTitle,
    title: safeTitle,
    author: safeAuthor,
    description:
      safeDescription ||
      `Diseño 3D (${format}) registrado en BlockMaker sobre Soneium Minato.`,
    image: primaryImageUri || primaryImageGateway,
    imageGatewayUrl: primaryImageGateway,
    photos: cleanPhotoUris,
    photoCids: photoCids || [],
    photoGatewayUrls: cleanPhotoGatewayUrls,
    modelCid: modelCid,
    modelUri: `ipfs://${modelCid}`,
    modelGatewayUrl: resolveIpfsUrl(modelCid),
    animation_url: `ipfs://${modelCid}`,
    attributes: [
      { trait_type: "Author", value: safeAuthor },
      { trait_type: "Format", value: format },
      { trait_type: "Category", value: safeCategory },
      { trait_type: "Real Photos", value: cleanPhotoUris.length },
      { trait_type: "Platform", value: "BlockMaker Soneium" },
      { trait_type: "Royalty Bps", value: royaltyBps },
    ],
    properties: {
      modelCid,
      fileFormat: format,
      fileSize,
      licenseType: "ERC-1155",
      ipRights: normalizedIpRights,
      category: safeCategory,
      originalFileName:
        originalFileName ||
        `${safeTitle.replace(/\s+/g, "_")}.${format.toLowerCase()}`,
      photos: cleanPhotoUris,
      photoCids: photoCids || [],
      photoGatewayUrls: cleanPhotoGatewayUrls,
      printSettings,
      layerHeight: printSettings?.layerHeight || "0.20 mm",
      createdAt: new Date().toISOString(),
    },
  };

  const cleanTitle = sanitizePinataName(safeTitle);

  const payload = {
    pinataOptions: {
      cidVersion: 1,
      wrapWithDirectory: false,
    },
    pinataMetadata: {
      name: `BlockMaker_Metadata_${cleanTitle || "Design"}`,
      keyvalues: {
        app: "BlockMaker",
        type: "erc1155-metadata",
        modelCid,
        category: safeCategory,
      },
    },
    pinataContent: metadataObject,
  };

  const response = await fetch(PINATA_JSON_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${jwt}`,
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorText = await response.text();
    const isMaxUses =
      response.status === 403 ||
      errorText.includes("MAX_USES_EXCEEDED") ||
      errorText.includes("usage limit");

    if (isMaxUses) {
      clearPinataTokenCache();
      const limitErr = new Error(
        `Error 403 MAX_USES_EXCEEDED en Pinata: ${errorText}`
      );
      limitErr.code = "MAX_USES_EXCEEDED";
      limitErr.status = 403;
      limitErr.rawMessage = errorText;
      throw limitErr;
    }

    throw new Error(
      `Error al subir JSON de metadatos a Pinata (${response.status}): ${errorText}`
    );
  }

  const data = await response.json();
  const metadataCid = data.IpfsHash;
  const ipfsUri = `ipfs://${metadataCid}`;

  return {
    metadataCid,
    metadataUri: ipfsUri,
    metadataIpfsUri: ipfsUri,
    metadataGatewayUrl: resolveIpfsUrl(metadataCid),
    metadata: metadataObject,
  };
}

/**
 * Flujo Completo de Almacenamiento en IPFS:
 * 1. Valida de antemano el archivo 3D (peso <= 50MB, magic bytes ZIP/STL).
 * 2. Sube el archivo 3D a Pinata (o reutiliza si ya fue subido en este intento).
 * 3. Valida y sube todas las fotos reales del producto a Pinata IPFS (reutilizando las ya subidas).
 * 4. Genera y sube los metadatos JSON compatibles con ERC-1155 con los CIDs reales.
 */
export async function uploadDesignToIPFS({
  file,
  photoFiles = [],
  title,
  author,
  description = "",
  category = "Pasatiempo y DIY",
  royaltyPercent = 5,
  printSettings = {},
  ipRights,
  existingUploads = {},
  onProgressUpdate,
  onStatusChange,
}) {
  await validate3DFileSecurity(file);

  const fileIdentifier = `${file.name}_${file.size}_${file.lastModified || 0}`;

  // 1. Subir archivo 3D o reutilizar si ya fue anclado previamente
  let modelResult = null;
  if (
    existingUploads?.modelResult?.modelCid &&
    existingUploads?.modelFileId === fileIdentifier
  ) {
    modelResult = existingUploads.modelResult;
    if (onStatusChange) {
      onStatusChange(
        `Paso 1/3: Modelo 3D ya presente en IPFS (${modelResult.modelCid.slice(0, 8)}...). Conservado.`
      );
    }
  } else {
    if (onStatusChange) {
      onStatusChange(
        "Paso 1/3: Subiendo archivo 3D (.STL / .3MF validado) a Pinata IPFS..."
      );
    }
    modelResult = await uploadModelFileToIPFS(file, title);
    if (onProgressUpdate) {
      onProgressUpdate({
        modelFileId: fileIdentifier,
        modelResult,
      });
    }
  }

  // 2. Subir o reutilizar todas las fotos reales del producto
  const uploadedPhotos = [];
  const existingPhotos = Array.isArray(existingUploads?.uploadedPhotos)
    ? existingUploads.uploadedPhotos
    : [];

  if (Array.isArray(photoFiles) && photoFiles.length > 0) {
    for (let i = 0; i < photoFiles.length; i++) {
      const currentPhoto = photoFiles[i];
      if (!currentPhoto) continue;
      const photoId = `${currentPhoto.name}_${currentPhoto.size}_${currentPhoto.lastModified || 0}`;
      const found = existingPhotos.find((p) => p.photoId === photoId && p.photoCid);

      if (found) {
        if (onStatusChange) {
          onStatusChange(
            `Paso 2/3: Foto real ${i + 1} de ${photoFiles.length} ya anclada (${found.photoCid.slice(0, 8)}...). Conservada.`
          );
        }
        uploadedPhotos.push(found);
      } else {
        if (onStatusChange) {
          onStatusChange(
            `Paso 2/3: Subiendo foto real ${i + 1} de ${photoFiles.length} a Pinata IPFS...`
          );
        }
        const photoRes = await uploadPhotoToIPFS(currentPhoto, title);
        const savedPhoto = { photoId, ...photoRes };
        uploadedPhotos.push(savedPhoto);
        if (onProgressUpdate) {
          onProgressUpdate({
            modelFileId: fileIdentifier,
            modelResult,
            uploadedPhotos: [...uploadedPhotos],
          });
        }
      }
    }
  }

  if (onStatusChange) {
    onStatusChange(
      `Paso 3/3: Modelo 3D y fotos listos en IPFS. Generando metadatos JSON...`
    );
  }

  const photoCids = uploadedPhotos.map((p) => p.photoCid);
  const photoUris = uploadedPhotos.map((p) => p.photoIpfsUri);
  const photoGatewayUrls = uploadedPhotos.map((p) => p.photoGatewayUrl);

  // 3. Subir metadatos JSON con los CIDs y URLs reales de IPFS
  const metadataResult = await uploadMetadataJsonToIPFS({
    title,
    author,
    description,
    category,
    modelCid: modelResult.modelCid,
    format: modelResult.format,
    fileSize: file.size || 0,
    originalFileName: file.name,
    photoCids,
    photoUris,
    photoGatewayUrls,
    royaltyPercent,
    printSettings,
    ipRights,
  });

  if (onProgressUpdate) {
    onProgressUpdate({
      modelFileId: fileIdentifier,
      modelResult,
      uploadedPhotos: [...uploadedPhotos],
      metadataResult,
    });
  }

  if (onStatusChange) {
    onStatusChange(
      "¡Almacenamiento de modelo 3D, fotos y metadatos en IPFS completado!"
    );
  }

  return {
    modelFileId: fileIdentifier,
    modelResult,
    uploadedPhotos,
    metadataResult,
    ipRights: metadataResult?.metadata?.properties?.ipRights || normalizeIpRights(ipRights),
    modelCid: modelResult.modelCid,
    modelIpfsUri: modelResult.modelIpfsUri,
    modelGatewayUrl: modelResult.modelGatewayUrl,
    photoCids,
    photoUris,
    photoGatewayUrls,
    metadataCid: metadataResult.metadataCid,
    metadataUri: metadataResult.metadataUri,
    metadataIpfsUri: metadataResult.metadataIpfsUri,
    metadataGatewayUrl: metadataResult.metadataGatewayUrl,
    format: modelResult.format,
  };
}

/**
 * Consulta y descarga el archivo 3D original adquirido por un usuario
 */
export async function downloadPurchased3DFile(design) {
  if (!design) {
    throw new Error("No se especificó ningún diseño para descargar.");
  }

  const targetUrl =
    resolveIpfsUrl(design.modelCid || design.animation_url || design.modelUrl) ||
    design.modelUrl;

  if (!targetUrl) {
    throw new Error("El diseño no contiene una URL o CID de modelo válido.");
  }

  const response = await fetch(targetUrl);
  if (!response.ok) {
    throw new Error(
      `Error al descargar archivo desde IPFS (${response.status} ${response.statusText})`
    );
  }

  const blob = await response.blob();
  const format = (design.format || "stl").toLowerCase();
  const filename =
    design.originalFileName ||
    `${(design.title || "blockmaker_model").toLowerCase().replace(/[^a-z0-9_-]/g, "_")}.${format}`;

  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(objectUrl), 10000);

  return filename;
}

/**
 * Descarga, parsea y normaliza el JSON de metadatos desde una URI IPFS o URL gateway.
 * Garantiza que `photoGatewayUrls`, `photos`, `image` y `modelGatewayUrl` estén resueltos con `resolveIpfsUrl`.
 */
export async function fetchMetadataFromIPFS(uriOrCid) {
  const primaryUrl = resolveIpfsUrl(uriOrCid);
  if (!primaryUrl) {
    throw new Error("URI de metadatos vacía o inválida.");
  }

  let response;
  try {
    response = await fetch(primaryUrl);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
  } catch (primaryErr) {
    // Fallback automático al gateway público ipfs.io si el gateway primario falla
    const fallbackUrl = getFallbackIpfsGatewayUrl(uriOrCid);
    if (!fallbackUrl || fallbackUrl === primaryUrl) {
      throw new Error(`Error al leer metadatos de IPFS (${primaryErr.message})`);
    }
    response = await fetch(fallbackUrl);
    if (!response.ok) {
      throw new Error(`Error al leer metadatos de IPFS (${response.status})`);
    }
  }

  const raw = await response.json();

  // Recolectar todas las fuentes posibles de fotos del JSON de metadatos
  const rawPhotoSources =
    (Array.isArray(raw.photoGatewayUrls) && raw.photoGatewayUrls.length > 0
      ? raw.photoGatewayUrls
      : null) ||
    (Array.isArray(raw.photos) && raw.photos.length > 0 ? raw.photos : null) ||
    (Array.isArray(raw.properties?.photoGatewayUrls) &&
    raw.properties.photoGatewayUrls.length > 0
      ? raw.properties.photoGatewayUrls
      : null) ||
    (Array.isArray(raw.properties?.photos) && raw.properties.photos.length > 0
      ? raw.properties.photos
      : null) ||
    (Array.isArray(raw.photoCids) && raw.photoCids.length > 0
      ? raw.photoCids
      : null) ||
    (raw.image ? [raw.image] : []);

  const resolvedPhotos = rawPhotoSources
    .map((item) => resolveIpfsUrl(item))
    .filter(Boolean);

  const resolvedModelCid =
    raw.modelCid ||
    raw.properties?.modelCid ||
    extractIpfsCidPath(raw.modelUri || raw.animation_url || "");

  const resolvedModelGatewayUrl = resolvedModelCid
    ? resolveIpfsUrl(resolvedModelCid)
    : resolveIpfsUrl(raw.modelGatewayUrl || raw.animation_url || "");

  const printSettings =
    raw.printSettings ||
    raw.properties?.printSettings ||
    (raw.properties?.layerHeight ? { layerHeight: raw.properties.layerHeight } : null) ||
    (raw.layerHeight ? { layerHeight: raw.layerHeight } : null) ||
    null;

  const layerHeight =
    printSettings?.layerHeight ||
    raw.layerHeight ||
    raw.properties?.layerHeight ||
    "0.20 mm";

  return {
    ...raw,
    modelCid: resolvedModelCid,
    modelGatewayUrl: resolvedModelGatewayUrl,
    image: resolvedPhotos[0] || resolveIpfsUrl(raw.image || ""),
    photos: resolvedPhotos,
    photoGatewayUrls: resolvedPhotos,
    printSettings,
    layerHeight,
  };
}
