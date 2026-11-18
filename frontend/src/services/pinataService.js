/**
 * Servicio de Almacenamiento Descentralizado (IPFS vía Pinata) para BlockMaker
 * Gestiona la subida de modelos 3D (.stl, .3mf, .scad), fotos reales del producto
 * y sus metadatos JSON ERC-1155, además de la descarga directa para compradores.
 */

const PINATA_FILE_ENDPOINT = "https://api.pinata.cloud/pinning/pinFileToIPFS";
const PINATA_JSON_ENDPOINT = "https://api.pinata.cloud/pinning/pinJSONToIPFS";

const DEFAULT_GATEWAY =
  import.meta.env.VITE_PINATA_GATEWAY || "https://gateway.pinata.cloud/ipfs/";

const ALLOWED_EXTENSIONS = ["stl", "3mf", "scad"];
const ALLOWED_IMAGE_EXTENSIONS = ["jpg", "jpeg", "png", "webp", "gif"];

/**
 * Obtiene y valida que el JWT de Pinata esté configurado en /frontend/.env
 */
function getPinataJwt() {
  const jwt = import.meta.env.VITE_PINATA_JWT;
  if (!jwt || jwt.trim() === "" || jwt === "pega_aqui_tu_jwt_de_pinata") {
    throw new Error(
      "Falta configurar VITE_PINATA_JWT en el archivo /frontend/.env"
    );
  }
  return jwt.trim();
}

/**
 * Extrae y valida la extensión del archivo 3D (.stl, .3mf, .scad)
 * @param {File} file
 * @returns {string} Extensión en mayúsculas (ej. "STL")
 */
export function validate3DFile(file) {
  if (!file) {
    throw new Error("No se seleccionó ningún archivo 3D.");
  }
  const parts = file.name.split(".");
  const ext = parts.length > 1 ? parts.pop().toLowerCase() : "";

  if (!ALLOWED_EXTENSIONS.includes(ext)) {
    throw new Error(
      `Formato no soportado (.${ext}). Usa archivos .STL, .3MF u .SCAD.`
    );
  }
  return ext.toUpperCase();
}

/**
 * Valida que un archivo sea una imagen válida (.jpg, .png, .webp, .gif)
 */
export function validatePhotoFile(file) {
  if (!file) return false;
  const parts = file.name.split(".");
  const ext = parts.length > 1 ? parts.pop().toLowerCase() : "";
  if (!ALLOWED_IMAGE_EXTENSIONS.includes(ext) && !file.type.startsWith("image/")) {
    throw new Error(
      `Imagen no soportada (${file.name}). Usa fotos .JPG, .PNG o .WEBP.`
    );
  }
  return true;
}

/**
 * Convierte un CID o URI ipfs:// en una URL HTTP accesible por el navegador y Three.js
 * @param {string} uriOrCid
 * @returns {string}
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
 * Sube una foto real del producto impreso a Pinata IPFS.
 * @param {File} photoFile Archivo de imagen (.jpg, .png, .webp)
 * @param {string} title Título del diseño
 * @returns {Promise<{ photoCid: string, photoIpfsUri: string, photoGatewayUrl: string }>}
 */
export async function uploadPhotoToIPFS(photoFile, title = "") {
  const jwt = getPinataJwt();
  validatePhotoFile(photoFile);

  const formData = new FormData();
  formData.append("file", photoFile);

  const pinataMetadata = JSON.stringify({
    name: title
      ? `BlockMaker_Photo_${title}_${photoFile.name}`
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
 * Paso 1: Sube el archivo binario 3D (STL, 3MF, OpenSCAD) a Pinata IPFS.
 * @param {File} file Archivo 3D seleccionado por el usuario
 * @param {string} title Título del diseño para etiquetar el pin en Pinata
 * @returns {Promise<{ modelCid: string, modelIpfsUri: string, modelGatewayUrl: string, format: string, originalFileName: string }>}
 */
export async function uploadModelFileToIPFS(file, title = "") {
  const jwt = getPinataJwt();
  const format = validate3DFile(file);

  const formData = new FormData();
  formData.append("file", file);

  const pinataMetadata = JSON.stringify({
    name: title ? `BlockMaker_3D_${title}_${file.name}` : `BlockMaker_3D_${file.name}`,
    keyvalues: {
      app: "BlockMaker",
      network: "Soneium Minato",
      fileFormat: format,
      originalFileName: file.name,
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
    throw new Error(`Error al subir archivo 3D a Pinata (${response.status}): ${errorText}`);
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
 * Paso 2 y 3: Construye el objeto JSON de metadatos (título, autor, CID del modelo, fotos reales)
 * y lo sube a Pinata IPFS.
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
}) {
  const jwt = getPinataJwt();

  if (!title || !author || !modelCid) {
    throw new Error(
      "Los campos 'title', 'author' y 'modelCid' son obligatorios para generar el JSON de metadatos."
    );
  }

  const primaryImage = photoUris.length > 0 ? photoUris[0] : "";

  // Estructura de metadatos compatible con ERC-1155 y con el visor híbrido 3D/Fotos de BlockMaker
  const metadataObject = {
    name: title.trim(),
    title: title.trim(),
    author: author.trim(),
    description:
      description.trim() || `Diseño 3D (${format}) registrado en BlockMaker sobre Soneium.`,
    image: primaryImage,
    photos: photoUris,
    modelCid: modelCid,
    modelUri: `ipfs://${modelCid}`,
    animation_url: `ipfs://${modelCid}`,
    attributes: [
      { trait_type: "Author", value: author.trim() },
      { trait_type: "Format", value: format },
      { trait_type: "Category", value: category },
      { trait_type: "Real Photos", value: photoUris.length },
      { trait_type: "Platform", value: "BlockMaker Soneium" },
    ],
    properties: {
      modelCid,
      fileFormat: format,
      fileSize,
      licenseType: "ERC-1155",
      category,
      originalFileName:
        originalFileName || `${title.trim().replace(/\s+/g, "_")}.${format.toLowerCase()}`,
      photos: photoUris,
      createdAt: new Date().toISOString(),
    },
  };

  const payload = {
    pinataOptions: {
      cidVersion: 1,
    },
    pinataMetadata: {
      name: `BlockMaker_Metadata_${title.trim()}.json`,
      keyvalues: {
        app: "BlockMaker",
        author: author.trim(),
        modelCid: modelCid,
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
    throw new Error(`Error al subir JSON de metadatos a Pinata (${response.status}): ${errorText}`);
  }

  const data = await response.json();
  const metadataCid = data.IpfsHash;

  return {
    metadataCid,
    metadataUri: `ipfs://${metadataCid}`,
    metadataGatewayUrl: resolveIpfsUrl(metadataCid),
    metadata: metadataObject,
  };
}

/**
 * Flujo Completo:
 * 1. Sube primero el archivo 3D (STL/3MF/SCAD) a Pinata.
 * 2. Si el creador adjuntó fotos reales del producto impreso, las sube a Pinata.
 * 3. Genera el JSON de metadatos con título, autor, CID del modelo y URIs de las fotos, y lo sube a IPFS.
 */
export async function uploadDesignToIPFS({
  file,
  photoFiles = [],
  title,
  author,
  description = "",
  category = "Pasatiempo y DIY",
  onStatusChange,
}) {
  if (onStatusChange) {
    onStatusChange("Paso 1/3: Subiendo archivo 3D (.STL / .3MF) a Pinata IPFS...");
  }

  // 1. Subir archivo 3D y obtener su CID
  const modelResult = await uploadModelFileToIPFS(file, title);

  // 2. Subir fotos reales del producto (si se seleccionaron)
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
      `Paso 3/3: Modelo 3D subido (CID: ${modelResult.modelCid.slice(0, 8)}...). Subiendo JSON de metadatos...`
    );
  }

  const photoUris = uploadedPhotos.map((p) => p.photoIpfsUri);
  const photoGatewayUrls = uploadedPhotos.map((p) => p.photoGatewayUrl);

  // 3. Generar y subir el JSON de metadatos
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
  });

  if (onStatusChange) {
    onStatusChange("¡Almacenamiento de modelo 3D, fotos y metadatos en IPFS completado!");
  }

  return {
    ...modelResult,
    ...metadataResult,
    photoUris,
    photoGatewayUrls,
  };
}

/**
 * Descarga y parsea el JSON de metadatos desde IPFS dado un metadataURI del contrato
 * @param {string} metadataUri URI devuelta por DesignRegistry3D.uri(tokenId)
 */
export async function fetchMetadataFromIPFS(metadataUri) {
  const url = resolveIpfsUrl(metadataUri);
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`No se pudieron obtener los metadatos desde IPFS: ${url}`);
  }
  const metadata = await response.json();
  const rawPhotos = metadata.photos || metadata.properties?.photos || (metadata.image ? [metadata.image] : []);
  const photoGatewayUrls = Array.isArray(rawPhotos)
    ? rawPhotos.filter(Boolean).map((uri) => resolveIpfsUrl(uri))
    : [];

  return {
    ...metadata,
    modelGatewayUrl: resolveIpfsUrl(
      metadata.modelCid || metadata.modelUri || metadata.animation_url
    ),
    photoGatewayUrls,
  };
}

/**
 * Descarga el archivo 3D (.STL / .3MF / .SCAD) directamente al disco del comprador
 * con su nombre y extensión original.
 */
export async function downloadPurchased3DFile(design) {
  const ext = (design.format || "stl").toLowerCase();
  const cleanTitle = (design.title || `blockmaker_model_${design.tokenId}`)
    .trim()
    .replace(/[^a-zA-Z0-9-_+]/g, "_");
  const fileName =
    design.originalFileName || `${cleanTitle}.${ext}`;

  // Si el archivo aún está en memoria local en la sesión actual
  if (design.modelFile && design.modelFile instanceof Blob) {
    const blobUrl = URL.createObjectURL(design.modelFile);
    const a = document.createElement("a");
    a.href = blobUrl;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(blobUrl), 3000);
    return fileName;
  }

  // Descargar desde IPFS Gateway o URL del modelo
  const targetUrl =
    design.modelUrl ||
    (design.modelCid ? resolveIpfsUrl(design.modelCid) : "");

  if (!targetUrl) {
    throw new Error("No se encontró la URL de descarga del archivo 3D.");
  }

  const response = await fetch(targetUrl);
  if (!response.ok) {
    throw new Error(`Error al descargar desde IPFS (${response.status})`);
  }

  const blob = await response.blob();
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = blobUrl;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(blobUrl), 3000);
  return fileName;
}
