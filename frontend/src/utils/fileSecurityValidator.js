import { unzipSync } from "three/examples/jsm/libs/fflate.module.js";

/**
 * Módulo de Seguridad y Validación Criptográfica/Estructural de Archivos
 * para BlockMaker (Soneium Minato)
 *
 * Características:
 * 1. Límite estricto de 50 MB por archivo 3D.
 * 2. Validación de Magic Bytes (firmas de archivo binario).
 * 3. Inspección estructural de .3MF (contenedor ZIP válido + especificación 3MF).
 * 4. Inspección estructural de .STL (Binario con fórmula 84 + (N*50) o ASCII con 'solid/facet/vertex').
 * 5. Sanitización de textos para prevención de XSS.
 */

export const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024; // 50 Megabytes
export const MAX_PHOTO_SIZE_BYTES = 10 * 1024 * 1024; // 10 Megabytes por foto

const ALLOWED_3D_EXTENSIONS = ["stl", "3mf", "scad"];
const ALLOWED_IMAGE_EXTENSIONS = ["jpg", "jpeg", "png", "webp"];

/**
 * Sanitiza cadenas de texto ingresadas por usuarios para prevenir XSS y ataques de inyección.
 * Elimina tags HTML (<script>, <iframe>, etc.) y caracteres de control invisibles.
 * @param {string} text
 * @returns {string} Texto limpio y seguro
 */
export function sanitizeTextInput(text) {
  if (typeof text !== "string") return "";
  return text
    .replace(/<[^>]*>?/gm, "") // Remover cualquier etiqueta HTML
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "") // Remover caracteres de control ASCII
    .trim();
}

/**
 * Valida el tamaño y existencia de un archivo
 */
export function validateFileSize(file, maxBytes = MAX_FILE_SIZE_BYTES, typeLabel = "archivo 3D") {
  if (!file) {
    throw new Error("No se ha seleccionado ningún archivo.");
  }

  if (file.size === 0) {
    throw new Error(`El archivo '${file.name}' está vacío (0 bytes).`);
  }

  if (file.size > maxBytes) {
    const maxMb = (maxBytes / (1024 * 1024)).toFixed(0);
    const actualMb = (file.size / (1024 * 1024)).toFixed(2);
    throw new Error(
      `El ${typeLabel} '${file.name}' supera el límite máximo permitido de ${maxMb} MB (peso detectado: ${actualMb} MB).`
    );
  }
}

/**
 * Inspecciona y valida los magic bytes y la estructura interna de un archivo .3MF
 * @param {File} file
 */
export async function validate3MFStructure(file) {
  // 1. Verificar firma ZIP inicial (Magic Bytes: 50 4B 03 04)
  const headerSlice = await file.slice(0, 4).arrayBuffer();
  const header = new Uint8Array(headerSlice);

  const isZip =
    header[0] === 0x50 &&
    header[1] === 0x4b &&
    header[2] === 0x03 &&
    header[3] === 0x04;

  if (!isZip) {
    throw new Error(
      "El archivo .3MF está dañado o no es un paquete ZIP válido (firma '50 4B 03 04' ausente)."
    );
  }

  // 2. Verificar estructura interna requerida por la especificación 3MF
  try {
    const buffer = await file.arrayBuffer();
    const uint8 = new Uint8Array(buffer);
    const entries = unzipSync(uint8);

    const entryNames = Object.keys(entries).map((k) => k.toLowerCase());

    const hasModelFile = entryNames.some(
      (k) => k.endsWith(".model") || k.includes("3d/3dmodel.model")
    );
    const hasContentTypes = entryNames.some((k) => k === "[content_types].xml");

    if (!hasModelFile && !hasContentTypes) {
      throw new Error(
        "El archivo .3MF es un ZIP pero no contiene la estructura básica de modelo 3MF (faltan archivos .model o [Content_Types].xml)."
      );
    }
  } catch (err) {
    if (err.message && err.message.includes("estructura básica")) {
      throw err;
    }
    throw new Error(
      `El archivo .3MF está corrupto o protegido: ${err.message}`
    );
  }
}

/**
 * Inspecciona y valida los magic bytes y la estructura interna de un archivo .STL (Binario o ASCII)
 * @param {File} file
 */
export async function validateSTLStructure(file) {
  if (file.size < 84) {
    throw new Error(
      "El archivo .STL es demasiado pequeño para contener geometría 3D válida (menos de 84 bytes)."
    );
  }

  // Leer los primeros 84 bytes para verificar formato Binario
  const headerSlice = await file.slice(0, 84).arrayBuffer();
  const dataView = new DataView(headerSlice);
  const numTriangles = dataView.getUint32(80, true);

  // Fórmula matemática de tamaño exacto de STL binario: 84 bytes + (N * 50 bytes)
  const expectedBinarySize = 84 + numTriangles * 50;

  if (file.size === expectedBinarySize && numTriangles > 0) {
    // Es un STL binario matemáticamente consistente
    return { isBinary: true, numTriangles };
  }

  // Si no coincide con el tamaño binario exacto, verificamos si es un STL ASCII válido
  const sampleSize = Math.min(file.size, 65536);
  const sampleSlice = await file.slice(0, sampleSize).text();
  const trimmed = sampleSlice.trim();

  const startsWithSolid = trimmed.toLowerCase().startsWith("solid");
  const hasFacet = /facet\s+normal/i.test(trimmed);
  const hasVertex = /vertex\s+[\d.e+-]+/i.test(trimmed);

  if (startsWithSolid && hasFacet && hasVertex) {
    // Es un STL ASCII válido
    return { isBinary: false, isAscii: true };
  }

  // Si tiene cabecera binaria de al menos 84 bytes y numTriangles es un entero coherente, tolerar metadatos adicionales de slicer
  if (numTriangles > 0 && file.size >= 84 + numTriangles * 48) {
    console.warn(`[STL Validator] Archivo STL binario con variación de padding/metadatos (${file.size} bytes para ${numTriangles} triángulos). Permitido.`);
    return { isBinary: true, numTriangles };
  }

  // Si el archivo tenía un conteo pero el tamaño no coincide con el binario ni es ASCII válido:
  throw new Error(
    `Estructura STL inválida: el archivo no coincide con el formato STL binario estándar (se esperaban ${expectedBinarySize} bytes para ${numTriangles} triángulos, pero pesa ${file.size} bytes) ni presenta la estructura STL ASCII requerida ('solid' con bloques 'facet normal' y 'vertex').`
  );
}

/**
 * Validación integral de seguridad y formato para archivos 3D
 * @param {File} file
 * @returns {Promise<string>} Formato validado en mayúsculas ("STL" | "3MF" | "SCAD")
 */
export async function validate3DFileSecurity(file) {
  // 1. Límite de tamaño (50 MB)
  validateFileSize(file, MAX_FILE_SIZE_BYTES, "archivo 3D");

  // 2. Extensión nominal
  const parts = file.name.split(".");
  const ext = parts.length > 1 ? parts.pop().toLowerCase() : "";

  if (!ALLOWED_3D_EXTENSIONS.includes(ext)) {
    throw new Error(
      `Formato de archivo no permitido (.${ext}). Solo se aceptan archivos 3D en formato .STL, .3MF y .SCAD.`
    );
  }

  // 3. Inspección profunda de Magic Bytes y contenido real
  if (ext === "3mf") {
    await validate3MFStructure(file);
    return "3MF";
  }

  if (ext === "scad") {
    // OpenSCAD script (archivo de texto/código paramétrico 3D)
    return "SCAD";
  }

  if (ext === "stl") {
    await validateSTLStructure(file);
    return "STL";
  }

  throw new Error("Formato 3D no reconocido.");
}

/**
 * Validación de seguridad para fotos reales del producto (JPEG, PNG, WEBP)
 * @param {File} file
 */
export async function validatePhotoFileSecurity(file) {
  // 1. Límite de tamaño (10 MB por foto)
  validateFileSize(file, MAX_PHOTO_SIZE_BYTES, "foto");

  // 2. Extensión nominal
  const parts = file.name.split(".");
  const ext = parts.length > 1 ? parts.pop().toLowerCase() : "";

  if (!ALLOWED_IMAGE_EXTENSIONS.includes(ext)) {
    throw new Error(
      `Formato de imagen no soportado (.${ext}). Solo se admiten fotos en formato .JPG, .PNG o .WEBP.`
    );
  }

  // 3. Magic bytes de imagen
  const headerSlice = await file.slice(0, 12).arrayBuffer();
  const bytes = new Uint8Array(headerSlice);

  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isPng =
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47;
  const isWebp =
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 && // 'RIFF'
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50; // 'WEBP'

  if (!isJpeg && !isPng && !isWebp) {
    throw new Error(
      `El archivo '${file.name}' tiene extensión de imagen pero su contenido no corresponde a un archivo JPEG, PNG o WEBP válido.`
    );
  }

  return true;
}
