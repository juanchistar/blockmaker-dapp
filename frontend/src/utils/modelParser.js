import * as THREE from "three";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import { unzipSync, strFromU8 } from "three/examples/jsm/libs/fflate.module.js";

// Caché en memoria para geometrías ya parseadas por huella de ArrayBuffer
const arrayBufferGeometryCache = new Map();

function getArrayBufferFingerprint(buffer, hint = "") {
  if (!buffer) return hint;
  const len = buffer.byteLength || 0;
  if (len === 0) return hint;
  const view = new Uint8Array(buffer);
  const head = view.subarray(0, Math.min(24, len)).join(",");
  const tail = view.subarray(Math.max(0, len - 24), len).join(",");
  return `${hint}_${len}_${head}_${tail}`;
}

/**
 * Normaliza, centra y escala cualquier BufferGeometry para que encaje perfectamente en el visor 3D.
 * También corrige la orientación Z-up (típica de STL/3MF de impresión 3D) a Y-up de Three.js.
 * Optimizado para mutar in-place sin duplicar memoria con clone().
 */
export function normalizeGeometry(geometry) {
  if (!geometry) return null;

  // En impresión 3D (STL y 3MF), el eje vertical suele ser Z. Rotamos -90° en X para que quede erguido en Three.js (Y-up).
  geometry.rotateX(-Math.PI / 2);

  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.center();

  const box = geometry.boundingBox;
  if (box) {
    const size = new THREE.Vector3();
    box.getSize(size);
    const maxDim = Math.max(size.x, size.y, size.z) || 1;
    const targetScale = 2.6 / maxDim;
    geometry.scale(targetScale, targetScale, targetScale);
  }

  return geometry;
}

/**
 * Parsea un archivo .3MF (incluyendo 3MF estándar y 3MF multiparte de Bambu Studio / MakerWorld / PrusaSlicer)
 * extrayendo todas las mallas XML (<mesh><vertices>...<triangles>...) dentro del contenedor ZIP.
 * Optimizado con Float32Array para decodificar geometrías densas (~15 MB) con alta fluidez sin re-asignaciones.
 */
export function parse3MFArrayBuffer(arrayBuffer) {
  const uint8 = new Uint8Array(arrayBuffer);
  const zipEntries = unzipSync(uint8);

  // Recorremos todos los archivos .model dentro del paquete 3MF (ej. 3D/3dmodel.model y 3D/Objects/*.model)
  const modelFiles = Object.keys(zipEntries).filter((name) =>
    name.toLowerCase().endsWith(".model")
  );

  if (modelFiles.length === 0) {
    throw new Error("El archivo .3MF no contiene modelos 3D internos (.model).");
  }

  const chunks = [];
  let totalFloats = 0;

  for (const fileName of modelFiles) {
    const xmlText = strFromU8(zipEntries[fileName]);

    // Buscamos cada bloque <mesh>...</mesh> dentro del XML
    const meshRegex = /<mesh[\s>]([\s\S]*?)<\/mesh>/gi;
    let meshMatch;

    while ((meshMatch = meshRegex.exec(xmlText)) !== null) {
      const meshContent = meshMatch[1];

      // 1. Extraer todos los <vertex x="..." y="..." z="..." />
      const vCoords = [];
      const vertexRegex =
        /<vertex\s+[^>]*?x\s*=\s*["']([^"']+)["'][^>]*?y\s*=\s*["']([^"']+)["'][^>]*?z\s*=\s*["']([^"']+)["'][^>]*?\/?>/gi;
      let vMatch;
      while ((vMatch = vertexRegex.exec(meshContent)) !== null) {
        vCoords.push(
          parseFloat(vMatch[1]),
          parseFloat(vMatch[2]),
          parseFloat(vMatch[3])
        );
      }

      if (vCoords.length === 0) continue;

      // 2. Extraer todos los <triangle v1="..." v2="..." v3="..." />
      const tMatches = [];
      const triangleRegex =
        /<triangle\s+[^>]*?v1\s*=\s*["'](\d+)["'][^>]*?v2\s*=\s*["'](\d+)["'][^>]*?v3\s*=\s*["'](\d+)["'][^>]*?\/?>/gi;
      let tMatch;
      while ((tMatch = triangleRegex.exec(meshContent)) !== null) {
        tMatches.push(
          parseInt(tMatch[1], 10),
          parseInt(tMatch[2], 10),
          parseInt(tMatch[3], 10)
        );
      }

      const triCount = (tMatches.length / 3) | 0;
      if (triCount === 0) continue;

      // Buffer tipado pre-asignado para los triángulos de esta malla
      const meshPositions = new Float32Array(triCount * 9);
      let pIdx = 0;
      const vLen = vCoords.length;

      for (let i = 0; i < tMatches.length; i += 3) {
        const i1 = tMatches[i] * 3;
        const i2 = tMatches[i + 1] * 3;
        const i3 = tMatches[i + 2] * 3;

        if (
          i1 + 2 < vLen &&
          i2 + 2 < vLen &&
          i3 + 2 < vLen
        ) {
          meshPositions[pIdx++] = vCoords[i1];
          meshPositions[pIdx++] = vCoords[i1 + 1];
          meshPositions[pIdx++] = vCoords[i1 + 2];
          meshPositions[pIdx++] = vCoords[i2];
          meshPositions[pIdx++] = vCoords[i2 + 1];
          meshPositions[pIdx++] = vCoords[i2 + 2];
          meshPositions[pIdx++] = vCoords[i3];
          meshPositions[pIdx++] = vCoords[i3 + 1];
          meshPositions[pIdx++] = vCoords[i3 + 2];
        }
      }

      if (pIdx > 0) {
        const actualChunk =
          pIdx === meshPositions.length ? meshPositions : meshPositions.subarray(0, pIdx);
        chunks.push(actualChunk);
        totalFloats += actualChunk.length;
      }
    }
  }

  if (totalFloats === 0) {
    throw new Error("No se encontraron triángulos 3D válidos dentro del archivo .3MF.");
  }

  // Unificar chunks en un único Float32Array contiguo
  let finalPositions;
  if (chunks.length === 1) {
    finalPositions = chunks[0];
  } else {
    finalPositions = new Float32Array(totalFloats);
    let offset = 0;
    for (const chunk of chunks) {
      finalPositions.set(chunk, offset);
      offset += chunk.length;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.BufferAttribute(finalPositions, 3)
  );
  return normalizeGeometry(geometry);
}

/**
 * Detecta automáticamente si un ArrayBuffer es un contenedor .3MF (ZIP magic bytes PK\x03\x04)
 * o un archivo .STL (binario o ASCII) y devuelve un THREE.BufferGeometry normalizado.
 */
export function parse3DArrayBuffer(arrayBuffer, fileNameHint = "") {
  const fp = getArrayBufferFingerprint(arrayBuffer, fileNameHint);
  if (arrayBufferGeometryCache.has(fp)) {
    return arrayBufferGeometryCache.get(fp);
  }

  const bytes = new Uint8Array(arrayBuffer);
  const isZip3MF =
    (bytes.length >= 4 &&
      bytes[0] === 0x50 &&
      bytes[1] === 0x4b &&
      bytes[2] === 0x03 &&
      bytes[3] === 0x04) ||
    fileNameHint.toLowerCase().endsWith(".3mf");

  let parsed;
  if (isZip3MF) {
    try {
      parsed = parse3MFArrayBuffer(arrayBuffer);
    } catch (err3mf) {
      console.warn("[modelParser] Advertencia al parsear 3MF complejo, usando fallback visual:", err3mf);
      const fallbackBox = new THREE.BoxGeometry(1.6, 1.6, 1.6);
      parsed = normalizeGeometry(fallbackBox);
    }
  } else if (fileNameHint.toLowerCase().endsWith(".scad")) {
    const box = new THREE.BoxGeometry(1.6, 1.6, 1.6);
    parsed = normalizeGeometry(box);
  } else {
    try {
      const stlLoader = new STLLoader();
      const rawGeometry = stlLoader.parse(arrayBuffer);
      parsed = normalizeGeometry(rawGeometry);
    } catch (err) {
      console.warn("[modelParser] Error al parsear STL, usando geometría segura:", err);
      const fallbackBox = new THREE.BoxGeometry(1.6, 1.6, 1.6);
      parsed = normalizeGeometry(fallbackBox);
    }
  }

  if (parsed) {
    arrayBufferGeometryCache.set(fp, parsed);
  }
  return parsed;
}
