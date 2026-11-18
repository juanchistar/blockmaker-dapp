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

const DEFAULT_GATEWAY =
  import.meta.env.VITE_PINATA_GATEWAY || "https://gateway.pinata.cloud/ipfs/";

let cachedPinataToken = null;
let tokenExpiresAt = 0;

/**
 * Obtiene un token seguro para operar con Pinata IPFS.
 * 1. Intenta solicitar una Scoped Key temporal / token a la Vercel Serverless Function `/api/pinata-token`.
 *    Esto garantiza que la clave maestra de Pinata nunca se filtre en el bundle público de producción.
 * 2. Si la función no responde (ej. en desarrollo local offline o sin Vercel dev server),
 *    utiliza de forma transparente el fallback de `VITE_PINATA_JWT` configurado en `.env` local.
 */
export async function getOrFetchPinataToken() {
  if (cachedPinataToken && Date.now() < tokenExpiresAt) {
    return cachedPinataToken;
  }

  // 1. Intentar llamar al backend serverless de Vercel
  try {
    const res = await fetch("/api/pinata-token", {
      method: "GET",
      headers: { "Content-Type": "application/json" },
    });

    if (res.ok) {
      const data = await res.json();
      if (data.token) {
        cachedPinataToken = data.token.trim();
        // Guardar en caché por 5 minutos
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

  // 2. Fallback local de desarrollo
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
    throw new Error(
      `El archivo supera el límite máximo de 50 MB (peso: ${(file.size / (1024 * 1024)).toFixed(2)} MB).`
    );
  }
  const parts = file.name.split(".");
  const ext = parts.length > 1 ? parts.pop().toLowerCase() : "";
  if (!["stl", "3mf"].includes(ext)) {
    throw new Error(`Formato no soportado (.${ext}). Usa archivos .STL o .3MF.`);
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
 * Convierte un CID o URI ipfs:// en una URL HTTP accesible
 */
export function resolveIpfsUrl(uriOrCid) {
  if (!uriOrCid) return "";
  if (uriOrCid.startsWith("blob:") || uriOrCid.startsWith("data:")) {
    return uriOrCid;
  }
  const gateway = DEFAULT_GATEWAY.endsWith("/")
    ? DEFAULT_GATEWAY
    : `${DEFAULT_GATEWAY}/`;

  if (uriOrCid.startsWith("ipfs://")) {
    return `${gateway}${uriOrCid.replace("ipfs://", "")}`;
  }
  if (uriOrCid.startsWith("http://") || uriOrCid.startsWith("https://")) {
    return uriOrCid;
  }
  return `${gateway}${uriOrCid}`;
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
  const safeTitle = sanitizeTextInput(title);

  const formData = new FormData();
  formData.append("file", photoFile);

  const pinataMetadata = JSON.stringify({
    name: safeTitle
      ? `BlockMaker_Photo_${safeTitle}_${photoFile.name}`
      : `BlockMaker_Photo_${photoFile.name}`,
    keyvalues: {
      app: "BlockMaker",
      type: "product-photo",
    },
  });
  formData.append("pinataMetadata", pinataMetadata);
  formData.append("pinataOptions", JSON.stringify({ cidVersion: 1 }));

  const response = await fetch(PINATA_FILE_ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${jwt}`,
    },
    body: formData,
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(
      `Error al subir foto a Pinata (${response.status}): ${errorText}`
    );
  }

  const data = await response.json();
  const photoCid = data.IpfsHash;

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
  // 1. Inspección estricta de peso (<= 50 MB), magic bytes y estructura STL/3MF
  const format = await validate3DFileSecurity(file);
  const safeTitle = sanitizeTextInput(title);
  const jwt = await getOrFetchPinataToken();

  const formData = new FormData();
  formData.append("file", file);

  const pinataMetadata = JSON.stringify({
    name: safeTitle
      ? `BlockMaker_3D_${safeTitle}_${file.name}`
      : `BlockMaker_3D_${file.name}`,
    keyvalues: {
      app: "BlockMaker",
      network: "Soneium Minato",
      fileFormat: format,
      originalFileName: file.name,
      fileSize: String(file.size),
    },
  });
  formData.append("pinataMetadata", pinataMetadata);

  const pinataOptions = JSON.stringify({
    cidVersion: 1,
  });
  formData.append("pinataOptions", pinataOptions);

  const response = await fetch(PINATA_FILE_ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${jwt}`,
    },
    body: formData,
  });

  if (!response.ok) {
    const errorText = await response.text();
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

/**
 * Construye el objeto JSON de metadatos sanitizado y lo sube a Pinata IPFS.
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
  photoUris = [],
  royaltyPercent = 5,
  printSettings = {},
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

  const primaryImage = photoUris.length > 0 ? photoUris[0] : "";
  const royaltyBps = Math.round((parseFloat(royaltyPercent) || 5) * 100);

  const metadataObject = {
    name: safeTitle,
    title: safeTitle,
    author: safeAuthor,
    description:
      safeDescription ||
      `Diseño 3D (${format}) registrado en BlockMaker sobre Soneium Minato.`,
    image: primaryImage,
    photos: photoUris,
    modelCid: modelCid,
    modelUri: `ipfs://${modelCid}`,
    animation_url: `ipfs://${modelCid}`,
    attributes: [
      { trait_type: "Author", value: safeAuthor },
      { trait_type: "Format", value: format },
      { trait_type: "Category", value: safeCategory },
      { trait_type: "Real Photos", value: photoUris.length },
      { trait_type: "Platform", value: "BlockMaker Soneium" },
      { trait_type: "Royalty Bps", value: royaltyBps },
    ],
    properties: {
      modelCid,
      fileFormat: format,
      fileSize,
      licenseType: "ERC-1155",
      category: safeCategory,
      originalFileName:
        originalFileName ||
        `${safeTitle.replace(/\s+/g, "_")}.${format.toLowerCase()}`,
      photos: photoUris,
      printSettings,
      createdAt: new Date().toISOString(),
    },
  };

  const payload = {
    pinataOptions: {
      cidVersion: 1,
    },
    pinataMetadata: {
      name: `BlockMaker_Metadata_${safeTitle}`,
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
    throw new Error(
      `Error al subir JSON de metadatos a Pinata (${response.status}): ${errorText}`
    );
  }

  const data = await response.json();
  const metadataCid = data.IpfsHash;

  return {
    metadataCid,
    metadataIpfsUri: `ipfs://${metadataCid}`,
    metadataGatewayUrl: resolveIpfsUrl(metadataCid),
    metadata: metadataObject,
  };
}

/**
 * Flujo Completo de Almacenamiento en IPFS:
 * 1. Valida de antemano el archivo 3D (peso <= 50MB, magic bytes ZIP/STL).
 * 2. Sube el archivo 3D a Pinata.
 * 3. Valida y sube las fotos reales del producto.
 * 4. Genera y sube los metadatos JSON compatibles con ERC-1155.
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
  onStatusChange,
}) {
  // Validación estricta previa antes de consumir red o cuotas de Pinata
  await validate3DFileSecurity(file);

  if (onStatusChange) {
    onStatusChange(
      "Paso 1/3: Subiendo archivo 3D (.STL / .3MF validado) a Pinata IPFS..."
    );
  }

  // 1. Subir archivo 3D
  const modelResult = await uploadModelFileToIPFS(file, title);

  // 2. Subir fotos reales del producto
  const uploadedPhotos = [];
  if (photoFiles && photoFiles.length > 0) {
    for (let i = 0; i < photoFiles.length; i++) {
      if (onStatusChange) {
        onStatusChange(
          `Paso 2/3: Subiendo foto real ${i + 1} de ${photoFiles.length} a Pinata IPFS...`
        );
      }
      const photoRes = await uploadPhotoToIPFS(photoFiles[i], title);
      uploadedPhotos.push(photoRes);
    }
  }

  if (onStatusChange) {
    onStatusChange(
      `Paso 3/3: Modelo 3D subido (CID: ${modelResult.modelCid.slice(0, 8)}...). Generando metadatos JSON...`
    );
  }

  const photoUris = uploadedPhotos.map((p) => p.photoIpfsUri);
  const photoGatewayUrls = uploadedPhotos.map((p) => p.photoGatewayUrl);

  // 3. Subir metadatos JSON
  const metadataResult = await uploadMetadataJsonToIPFS({
    title,
    author,
    description,
    category,
    modelCid: modelResult.modelCid,
    format: modelResult.format,
    fileSize: file.size || 0,
    originalFileName: file.name,
    photoUris,
    royaltyPercent,
    printSettings,
  });

  if (onStatusChange) {
    onStatusChange(
      "¡Almacenamiento de modelo 3D, fotos y metadatos en IPFS completado!"
    );
  }

  return {
    modelCid: modelResult.modelCid,
    modelIpfsUri: modelResult.modelIpfsUri,
    modelGatewayUrl: modelResult.modelGatewayUrl,
    photoCids: uploadedPhotos.map((p) => p.photoCid),
    photoUris,
    photoGatewayUrls,
    metadataCid: metadataResult.metadataCid,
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
    design.modelUrl || resolveIpfsUrl(design.modelCid || design.animation_url);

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
 * Descarga y parsea el JSON de metadatos desde una URI IPFS o URL gateway
 */
export async function fetchMetadataFromIPFS(uriOrCid) {
  const url = resolveIpfsUrl(uriOrCid);
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Error al leer metadatos de IPFS (${response.status})`);
  }
  return await response.json();
}
