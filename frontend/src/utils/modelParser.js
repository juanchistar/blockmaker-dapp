import * as THREE from "three";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import { unzipSync, strFromU8 } from "three/examples/jsm/libs/fflate.module.js";

/**
 * Normaliza, centra y escala cualquier BufferGeometry para que encaje perfectamente en el visor 3D.
 * También corrige la orientación Z-up (típica de STL/3MF de impresión 3D) a Y-up de Three.js.
 */
export function normalizeGeometry(rawGeometry) {
  const geometry = rawGeometry.clone();

  // En impresión 3D (STL y 3MF), el eje vertical suele ser Z. Rotamos -90° en X para que quede erguido en Three.js (Y-up).
  geometry.rotateX(-Math.PI / 2);

  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.center();

  const box = geometry.boundingBox;
  const size = new THREE.Vector3();
  box.getSize(size);
  const maxDim = Math.max(size.x, size.y, size.z) || 1;
  const targetScale = 2.6 / maxDim;
  geometry.scale(targetScale, targetScale, targetScale);

  return geometry;
}

/**
 * Parsea un archivo .3MF (incluyendo 3MF estándar y 3MF multiparte de Bambu Studio / MakerWorld / PrusaSlicer)
 * extrayendo todas las mallas XML (<mesh><vertices>...<triangles>...) dentro del contenedor ZIP.
 */
export function parse3MFArrayBuffer(arrayBuffer) {
  const uint8 = new Uint8Array(arrayBuffer);
  const zipEntries = unzipSync(uint8);

  const positions = [];

  // Recorremos todos los archivos .model dentro del paquete 3MF (ej. 3D/3dmodel.model y 3D/Objects/*.model)
  const modelFiles = Object.keys(zipEntries).filter((name) =>
    name.toLowerCase().endsWith(".model")
  );

  if (modelFiles.length === 0) {
    throw new Error("El archivo .3MF no contiene modelos 3D internos (.model).");
  }

  for (const fileName of modelFiles) {
    const xmlText = strFromU8(zipEntries[fileName]);

    // Buscamos cada bloque <mesh>...</mesh> dentro del XML
    const meshRegex = /<mesh[\s>]([\s\S]*?)<\/mesh>/gi;
    let meshMatch;

    while ((meshMatch = meshRegex.exec(xmlText)) !== null) {
      const meshContent = meshMatch[1];

      // Extraer todos los <vertex x="..." y="..." z="..." />
      const vertices = [];
      const vertexRegex =
        /<vertex\s+[^>]*?x\s*=\s*["']([^"']+)["'][^>]*?y\s*=\s*["']([^"']+)["'][^>]*?z\s*=\s*["']([^"']+)["'][^>]*?\/?>/gi;
      let vMatch;
      while ((vMatch = vertexRegex.exec(meshContent)) !== null) {
        vertices.push(
          parseFloat(vMatch[1]),
          parseFloat(vMatch[2]),
          parseFloat(vMatch[3])
        );
      }

      if (vertices.length === 0) continue;

      // Extraer todos los <triangle v1="..." v2="..." v3="..." />
      const triangleRegex =
        /<triangle\s+[^>]*?v1\s*=\s*["'](\d+)["'][^>]*?v2\s*=\s*["'](\d+)["'][^>]*?v3\s*=\s*["'](\d+)["'][^>]*?\/?>/gi;
      let tMatch;
      while ((tMatch = triangleRegex.exec(meshContent)) !== null) {
        const i1 = parseInt(tMatch[1], 10) * 3;
        const i2 = parseInt(tMatch[2], 10) * 3;
        const i3 = parseInt(tMatch[3], 10) * 3;

        if (
          i1 + 2 < vertices.length &&
          i2 + 2 < vertices.length &&
          i3 + 2 < vertices.length
        ) {
          positions.push(
            vertices[i1],
            vertices[i1 + 1],
            vertices[i1 + 2],
            vertices[i2],
            vertices[i2 + 1],
            vertices[i2 + 2],
            vertices[i3],
            vertices[i3 + 1],
            vertices[i3 + 2]
          );
        }
      }
    }
  }

  if (positions.length === 0) {
    throw new Error("No se encontraron triángulos 3D válidos dentro del archivo .3MF.");
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3)
  );
  return normalizeGeometry(geometry);
}

/**
 * Detecta automáticamente si un ArrayBuffer es un contenedor .3MF (ZIP magic bytes PK\x03\x04)
 * o un archivo .STL (binario o ASCII) y devuelve un THREE.BufferGeometry normalizado.
 */
export function parse3DArrayBuffer(arrayBuffer, fileNameHint = "") {
  const bytes = new Uint8Array(arrayBuffer);
  const isZip3MF =
    (bytes.length >= 4 &&
      bytes[0] === 0x50 &&
      bytes[1] === 0x4b &&
      bytes[2] === 0x03 &&
      bytes[3] === 0x04) ||
    fileNameHint.toLowerCase().endsWith(".3mf");

  if (isZip3MF) {
    return parse3MFArrayBuffer(arrayBuffer);
  }

  const stlLoader = new STLLoader();
  const rawGeometry = stlLoader.parse(arrayBuffer);
  return normalizeGeometry(rawGeometry);
}
