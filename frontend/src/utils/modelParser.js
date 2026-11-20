import * as THREE from "three";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import { unzipSync, strFromU8 } from "three/examples/jsm/libs/fflate.module.js";

// Caché en memoria para modelos y geometrías ya parseadas por huella de ArrayBuffer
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
 * Convierte un atributo de transformación 3MF (12 números flotantes) en un THREE.Matrix4 estándar.
 */
function parseTransformMatrix(transformStr) {
  if (!transformStr) return new THREE.Matrix4();
  const t = transformStr.trim().split(/\s+/).map(Number);
  if (t.length < 12) return new THREE.Matrix4();
  const m = new THREE.Matrix4();
  m.set(
    t[0], t[3], t[6], t[9],
    t[1], t[4], t[7], t[10],
    t[2], t[5], t[8], t[11],
    0.0, 0.0, 0.0, 1.0
  );
  return m;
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
 * Extrae los triángulos de un bloque XML <mesh> en un Float32Array plano de posiciones (3 vértices por triángulo).
 */
function extractMeshTriangles(meshContent) {
  if (!meshContent) return null;

  const vertexRegex =
    /<vertex\s+[^>]*?x\s*=\s*["']([^"']+)["'][^>]*?y\s*=\s*["']([^"']+)["'][^>]*?z\s*=\s*["']([^"']+)["'][^>]*?\/?>/gi;
  const vCoords = [];
  let vMatch;
  while ((vMatch = vertexRegex.exec(meshContent)) !== null) {
    vCoords.push(
      parseFloat(vMatch[1]),
      parseFloat(vMatch[2]),
      parseFloat(vMatch[3])
    );
  }

  if (vCoords.length === 0) return null;

  const triangleRegex =
    /<triangle\s+[^>]*?v1\s*=\s*["'](\d+)["'][^>]*?v2\s*=\s*["'](\d+)["'][^>]*?v3\s*=\s*["'](\d+)["'][^>]*?\/?>/gi;
  const tMatches = [];
  let tMatch;
  while ((tMatch = triangleRegex.exec(meshContent)) !== null) {
    tMatches.push(
      parseInt(tMatch[1], 10),
      parseInt(tMatch[2], 10),
      parseInt(tMatch[3], 10)
    );
  }

  const triCount = (tMatches.length / 3) | 0;
  if (triCount === 0) return null;

  const positions = new Float32Array(triCount * 9);
  let pIdx = 0;
  const vLen = vCoords.length;

  for (let i = 0; i < tMatches.length; i += 3) {
    const i1 = tMatches[i] * 3;
    const i2 = tMatches[i + 1] * 3;
    const i3 = tMatches[i + 2] * 3;

    if (i1 + 2 < vLen && i2 + 2 < vLen && i3 + 2 < vLen) {
      positions[pIdx++] = vCoords[i1];
      positions[pIdx++] = vCoords[i1 + 1];
      positions[pIdx++] = vCoords[i1 + 2];
      positions[pIdx++] = vCoords[i2];
      positions[pIdx++] = vCoords[i2 + 1];
      positions[pIdx++] = vCoords[i2 + 2];
      positions[pIdx++] = vCoords[i3];
      positions[pIdx++] = vCoords[i3 + 1];
      positions[pIdx++] = vCoords[i3 + 2];
    }
  }

  return pIdx === positions.length ? positions : positions.subarray(0, pIdx);
}

/**
 * Comprueba si dos cajas 2D en el plano de impresión (X, Y) se solapan.
 */
function boxesOverlap2D(a, b) {
  return !(a.maxX < b.minX || a.minX > b.maxX || a.maxY < b.minY || a.minY > b.maxY);
}

/**
 * Parsea un archivo .3MF completo con soporte nativo para proyectos multi-placa
 * de Bambu Studio, OrcaSlicer, PrusaSlicer y 3MF estándar (especificación de producción).
 *
 * Retorna:
 * {
 *   geometry: THREE.BufferGeometry (vista de todas las placas ordenadas),
 *   plates: [ { id, name, geometry, triangleCount } ],
 *   isMultiPlate: boolean
 * }
 */
export function parse3MFArrayBuffer(arrayBuffer) {
  const uint8 = new Uint8Array(arrayBuffer);
  const zipEntries = unzipSync(uint8);

  // 1. Mapear todos los archivos .model dentro del contenedor ZIP (ej. 3D/3dmodel.model y 3D/Objects/*.model)
  const modelTexts = {};
  for (const [name, content] of Object.entries(zipEntries)) {
    if (name.toLowerCase().endsWith(".model")) {
      const cleanName = name.startsWith("/") ? name.slice(1) : name;
      modelTexts[cleanName.toLowerCase()] = strFromU8(content);
    }
  }

  if (Object.keys(modelTexts).length === 0) {
    throw new Error("El archivo .3MF no contiene modelos 3D internos (.model).");
  }

  // 2. Extraer placas de Metadata/model_settings.config si existe (formato Bambu Studio / OrcaSlicer)
  const plateMap = new Map(); // objectId -> plateId
  const rawPlates = [];
  const settingsKey = Object.keys(zipEntries).find(
    (k) =>
      k.toLowerCase() === "metadata/model_settings.config" ||
      k.toLowerCase() === "metadata/slice_info.config"
  );

  if (settingsKey) {
    const settingsXml = strFromU8(zipEntries[settingsKey]);
    const plateBlocks = settingsXml.match(/<plate>[\s\S]*?<\/plate>/gi) || [];
    plateBlocks.forEach((pb, idx) => {
      const idMatch = pb.match(/<metadata\s+key=["']plater_id["']\s+value=["'](\d+)["']/i);
      const nameMatch = pb.match(/<metadata\s+key=["']plater_name["']\s+value=["']([^"']*)["']/i);
      const plateId = idMatch ? parseInt(idMatch[1], 10) : idx + 1;
      const plateName =
        nameMatch && nameMatch[1].trim()
          ? nameMatch[1].trim()
          : `Placa ${idx + 1}`;

      const objRegex = /<metadata\s+key=["']object_id["']\s+value=["'](\d+)["']/gi;
      let om;
      const objIds = [];
      while ((om = objRegex.exec(pb)) !== null) {
        const objId = parseInt(om[1], 10);
        plateMap.set(objId, plateId);
        objIds.push(objId);
      }
      if (objIds.length > 0) {
        rawPlates.push({ id: plateId, name: plateName, objIds });
      }
    });
  }

  // 3. Extraer definiciones de objetos y componentes de todos los archivos .model
  // Clave: "filepath#objectid"
  const objectsStore = new Map();

  for (const [filePath, xmlText] of Object.entries(modelTexts)) {
    const objRegex = /<object\s+([^>]*?)>([\s\S]*?)<\/object>/gi;
    let om;
    while ((om = objRegex.exec(xmlText)) !== null) {
      const attrStr = om[1];
      const body = om[2];
      const idMatch = attrStr.match(/\bid=["'](\d+)["']/i);
      if (!idMatch) continue;
      const objId = parseInt(idMatch[1], 10);

      const hasMesh = /<mesh[\s>]/i.test(body);

      // Extraer <component> con soporte para extensión de producción (p:path)
      const components = [];
      const compRegex = /<component\s+([^>]*?)\/?>/gi;
      let cm;
      while ((cm = compRegex.exec(body)) !== null) {
        const cAttrs = cm[1];
        const pMatch = cAttrs.match(/(?:p:path|path)=["']([^"']+)["']/i);
        const oMatch = cAttrs.match(/objectid=["'](\d+)["']/i);
        const tMatch = cAttrs.match(/transform=["']([^"']+)["']/i);
        if (oMatch) {
          let compPath = pMatch ? pMatch[1] : filePath;
          if (compPath.startsWith("/")) compPath = compPath.slice(1);
          components.push({
            path: compPath.toLowerCase(),
            objectId: parseInt(oMatch[1], 10),
            transform: parseTransformMatrix(tMatch ? tMatch[1] : null),
          });
        }
      }

      objectsStore.set(`${filePath}#${objId}`, {
        filePath,
        objId,
        hasMesh,
        meshBody: hasMesh ? body : null,
        components,
      });
    }
  }

  // Caché para mallas decodificadas locales
  const meshTrianglesCache = new Map();
  function getCachedMeshTriangles(key, body) {
    if (meshTrianglesCache.has(key)) return meshTrianglesCache.get(key);
    const tris = extractMeshTriangles(body);
    if (tris) meshTrianglesCache.set(key, tris);
    return tris;
  }

  // Transformación ultra-rápida de vértices usando aritmética afín directa (10x más rápido)
  function applyMatrixToPositions(sourcePos, matrix) {
    const e = matrix.elements;
    // Si es matriz identidad, clonar directamente sin cálculos
    if (
      e[0] === 1 && e[1] === 0 && e[2] === 0 && e[3] === 0 &&
      e[4] === 0 && e[5] === 1 && e[6] === 0 && e[7] === 0 &&
      e[8] === 0 && e[9] === 0 && e[10] === 1 && e[11] === 0 &&
      e[12] === 0 && e[13] === 0 && e[14] === 0 && e[15] === 1
    ) {
      return new Float32Array(sourcePos);
    }

    const len = sourcePos.length;
    const out = new Float32Array(len);
    const m0 = e[0], m1 = e[1], m2 = e[2];
    const m4 = e[4], m5 = e[5], m6 = e[6];
    const m8 = e[8], m9 = e[9], m10 = e[10];
    const m12 = e[12], m13 = e[13], m14 = e[14];

    for (let i = 0; i < len; i += 3) {
      const x = sourcePos[i];
      const y = sourcePos[i + 1];
      const z = sourcePos[i + 2];
      out[i] = m0 * x + m4 * y + m8 * z + m12;
      out[i + 1] = m1 * x + m5 * y + m9 * z + m13;
      out[i + 2] = m2 * x + m6 * y + m10 * z + m14;
    }
    return out;
  }

  // Resolución recursiva de mallas aplicando matrices afines
  function resolveObjectMeshes(filePath, objId, currentMatrix, outputChunks, visited = new Set()) {
    const key = `${filePath}#${objId}`;
    if (visited.has(key)) return; // Evitar ciclos de referencia
    visited.add(key);

    const objDef = objectsStore.get(key);
    if (!objDef) return;

    if (objDef.hasMesh && objDef.meshBody) {
      const rawPos = getCachedMeshTriangles(key, objDef.meshBody);
      if (rawPos && rawPos.length > 0) {
        outputChunks.push(applyMatrixToPositions(rawPos, currentMatrix));
      }
    }

    if (objDef.components && objDef.components.length > 0) {
      for (const comp of objDef.components) {
        const nextMatrix = currentMatrix.clone().multiply(comp.transform);
        resolveObjectMeshes(comp.path, comp.objectId, nextMatrix, outputChunks, visited);
      }
    }
  }

  // 4. Leer <build> del archivo raíz (ej. 3D/3dmodel.model)
  const rootKey =
    Object.keys(modelTexts).find((k) => k.endsWith("3dmodel.model")) ||
    Object.keys(modelTexts)[0];
  const rootXml = modelTexts[rootKey] || "";

  const itemRegex = /<item\s+([^>]*?)\/?>/gi;
  let im;
  const buildItems = [];
  while ((im = itemRegex.exec(rootXml)) !== null) {
    const itemAttrs = im[1];
    const oMatch = itemAttrs.match(/objectid=["'](\d+)["']/i);
    const tMatch = itemAttrs.match(/transform=["']([^"']+)["']/i);
    const pMatch = itemAttrs.match(/(?:slic3rpe:plater_id|plater_id|plate_id)=["'](\d+)["']/i);

    if (oMatch) {
      const objId = parseInt(oMatch[1], 10);
      const plateHint = pMatch ? parseInt(pMatch[1], 10) : null;
      buildItems.push({
        objectId: objId,
        transform: parseTransformMatrix(tMatch ? tMatch[1] : null),
        plateHint,
      });
    }
  }

  // Si <build> no tiene items, tomar todos los objetos que tengan <mesh> como fallback
  if (buildItems.length === 0) {
    for (const [key, objDef] of objectsStore.entries()) {
      if (objDef.hasMesh) {
        buildItems.push({
          objectId: objDef.objId,
          transform: new THREE.Matrix4(),
          plateHint: 1,
          customPath: objDef.filePath,
        });
      }
    }
  }

  // 5. Agrupar piezas resueltas por placa
  const plateChunksMap = new Map(); // plateId -> Float32Array[]
  const plateMetaMap = new Map(); // plateId -> { id, name }

  if (rawPlates.length > 0) {
    for (const p of rawPlates) {
      plateChunksMap.set(p.id, []);
      plateMetaMap.set(p.id, { id: p.id, name: p.name });
    }
  }

  for (const item of buildItems) {
    const itemPath = item.customPath || rootKey;
    const plateId =
      plateMap.get(item.objectId) ||
      item.plateHint ||
      (rawPlates.length > 0 ? rawPlates[0].id : 1);

    if (!plateChunksMap.has(plateId)) {
      plateChunksMap.set(plateId, []);
      plateMetaMap.set(plateId, {
        id: plateId,
        name: `Placa ${plateId}`,
      });
    }

    const chunks = plateChunksMap.get(plateId);
    resolveObjectMeshes(itemPath, item.objectId, item.transform, chunks, new Set());
  }

  // 6. Construir geometrías y bounding boxes por placa
  const processedPlates = [];

  for (const [plateId, chunks] of plateChunksMap.entries()) {
    if (chunks.length === 0) continue;

    let totalFloats = 0;
    for (const c of chunks) totalFloats += c.length;
    if (totalFloats === 0) continue;

    const mergedPositions = new Float32Array(totalFloats);
    let offset = 0;
    for (const c of chunks) {
      mergedPositions.set(c, offset);
      offset += c.length;
    }

    // Calcular BoundingBox nativo de esta placa en el plano de impresión
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

    for (let i = 0; i < totalFloats; i += 3) {
      const x = mergedPositions[i];
      const y = mergedPositions[i + 1];
      const z = mergedPositions[i + 2];
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }

    // Geometría individual para inspección de placa (centrada y normalizada)
    const singleGeom = new THREE.BufferGeometry();
    singleGeom.setAttribute(
      "position",
      new THREE.BufferAttribute(new Float32Array(mergedPositions), 3)
    );
    normalizeGeometry(singleGeom);

    const meta = plateMetaMap.get(plateId) || { id: plateId, name: `Placa ${plateId}` };

    processedPlates.push({
      id: plateId,
      name: meta.name,
      positions: mergedPositions,
      geometry: singleGeom,
      triangleCount: (totalFloats / 9) | 0,
      bounds: { minX, maxX, minY, maxY, minZ, maxZ },
    });
  }

  // Ordenar placas por id
  processedPlates.sort((a, b) => a.id - b.id);

  if (processedPlates.length === 0) {
    throw new Error("No se encontraron mallas 3D válidas dentro del archivo .3MF.");
  }

  // 7. Generar geometría unificada "Todas las placas"
  // Si hay múltiples placas, comprobar si comparten origen o se solapan en XY
  let doGridSeparation = false;
  if (processedPlates.length > 1) {
    for (let i = 0; i < processedPlates.length; i++) {
      for (let j = i + 1; j < processedPlates.length; j++) {
        if (boxesOverlap2D(processedPlates[i].bounds, processedPlates[j].bounds)) {
          doGridSeparation = true;
          break;
        }
      }
      if (doGridSeparation) break;
    }
  }

  let totalCombinedFloats = 0;
  for (const p of processedPlates) totalCombinedFloats += p.positions.length;
  const allPositions = new Float32Array(totalCombinedFloats);

  if (doGridSeparation && processedPlates.length > 1) {
    // Organizar placas solapadas en una grilla ordenada en el plano de la cama
    let maxDimX = 1;
    let maxDimY = 1;
    for (const p of processedPlates) {
      const w = p.bounds.maxX - p.bounds.minX;
      const h = p.bounds.maxY - p.bounds.minY;
      if (w > maxDimX) maxDimX = w;
      if (h > maxDimY) maxDimY = h;
    }

    const margin = Math.max(maxDimX, maxDimY) * 0.28;
    const slotW = maxDimX + margin;
    const slotD = maxDimY + margin;

    const cols = Math.ceil(Math.sqrt(processedPlates.length));
    const rows = Math.ceil(processedPlates.length / cols);

    let offsetAll = 0;
    processedPlates.forEach((p, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);

      const targetX = (col - (cols - 1) / 2) * slotW;
      const targetY = (row - (rows - 1) / 2) * slotD;

      const currCenterX = (p.bounds.minX + p.bounds.maxX) / 2;
      const currCenterY = (p.bounds.minY + p.bounds.maxY) / 2;

      const dx = targetX - currCenterX;
      const dy = targetY - currCenterY;

      const pos = p.positions;
      for (let i = 0; i < pos.length; i += 3) {
        allPositions[offsetAll + i] = pos[i] + dx;
        allPositions[offsetAll + i + 1] = pos[i + 1] + dy;
        allPositions[offsetAll + i + 2] = pos[i + 2];
      }
      offsetAll += pos.length;
    });
  } else {
    // Si no se solapan (ya vienen separadas por el slicer), se unen directamente
    let offsetAll = 0;
    for (const p of processedPlates) {
      allPositions.set(p.positions, offsetAll);
      offsetAll += p.positions.length;
    }
  }

  const allGeometry = new THREE.BufferGeometry();
  allGeometry.setAttribute("position", new THREE.BufferAttribute(allPositions, 3));
  normalizeGeometry(allGeometry);

  const isMultiPlate = processedPlates.length > 1;

  return {
    geometry: allGeometry,
    plates: processedPlates.map((p) => ({
      id: p.id,
      name: p.name,
      geometry: p.geometry,
      triangleCount: p.triangleCount,
    })),
    isMultiPlate,
  };
}

/**
 * Detecta automáticamente si un ArrayBuffer es un contenedor .3MF (ZIP magic bytes PK\x03\x04)
 * o un archivo .STL (binario o ASCII) y devuelve un objeto estructurado:
 * {
 *   geometry: THREE.BufferGeometry,
 *   plates: Array,
 *   isMultiPlate: boolean
 * }
 *
 * Mantiene compatibilidad total con invocaciones directas que esperan .geometry.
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

  let result;
  if (isZip3MF) {
    try {
      result = parse3MFArrayBuffer(arrayBuffer);
    } catch (err3mf) {
      console.warn("[modelParser] Advertencia al parsear 3MF complejo, usando fallback visual:", err3mf);
      const fallbackBox = new THREE.BoxGeometry(1.6, 1.6, 1.6);
      const geom = normalizeGeometry(fallbackBox);
      result = {
        geometry: geom,
        plates: [{ id: 1, name: "Placa 1", geometry: geom }],
        isMultiPlate: false,
      };
    }
  } else if (fileNameHint.toLowerCase().endsWith(".scad")) {
    const box = new THREE.BoxGeometry(1.6, 1.6, 1.6);
    const geom = normalizeGeometry(box);
    result = {
      geometry: geom,
      plates: [{ id: 1, name: "Placa 1", geometry: geom }],
      isMultiPlate: false,
    };
  } else {
    try {
      const stlLoader = new STLLoader();
      const rawGeometry = stlLoader.parse(arrayBuffer);
      const geom = normalizeGeometry(rawGeometry);
      result = {
        geometry: geom,
        plates: [{ id: 1, name: "Placa 1", geometry: geom }],
        isMultiPlate: false,
      };
    } catch (err) {
      console.warn("[modelParser] Error al parsear STL, usando geometría segura:", err);
      const fallbackBox = new THREE.BoxGeometry(1.6, 1.6, 1.6);
      const geom = normalizeGeometry(fallbackBox);
      result = {
        geometry: geom,
        plates: [{ id: 1, name: "Placa 1", geometry: geom }],
        isMultiPlate: false,
      };
    }
  }

  if (result) {
    arrayBufferGeometryCache.set(fp, result);
  }
  return result;
}
