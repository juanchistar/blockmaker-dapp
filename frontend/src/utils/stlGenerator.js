import * as THREE from "three";

/**
 * Convierte cualquier BufferGeometry de Three.js en un contenido ASCII STL estándar
 * para que STLLoader pueda cargarlo igual que un archivo subido a IPFS o para pruebas de subida a Pinata.
 */
export function geometryToAsciiSTL(geometry, solidName = "BlockMakerModel") {
  const nonIndexed = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  nonIndexed.computeVertexNormals();

  const pos = nonIndexed.attributes.position;
  const normal = new THREE.Vector3();
  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const cb = new THREE.Vector3();
  const ab = new THREE.Vector3();

  const lines = [`solid ${solidName}`];

  for (let i = 0; i < pos.count; i += 3) {
    vA.fromBufferAttribute(pos, i);
    vB.fromBufferAttribute(pos, i + 1);
    vC.fromBufferAttribute(pos, i + 2);

    cb.subVectors(vC, vB);
    ab.subVectors(vA, vB);
    cb.cross(ab).normalize();
    normal.copy(cb);

    lines.push(
      `  facet normal ${normal.x.toFixed(6)} ${normal.y.toFixed(6)} ${normal.z.toFixed(6)}`
    );
    lines.push("    outer loop");
    lines.push(`      vertex ${vA.x.toFixed(6)} ${vA.y.toFixed(6)} ${vA.z.toFixed(6)}`);
    lines.push(`      vertex ${vB.x.toFixed(6)} ${vB.y.toFixed(6)} ${vB.z.toFixed(6)}`);
    lines.push(`      vertex ${vC.x.toFixed(6)} ${vC.y.toFixed(6)} ${vC.z.toFixed(6)}`);
    lines.push("    endloop");
    lines.push("  endfacet");
  }

  lines.push(`endsolid ${solidName}`);
  return lines.join("\n");
}

const cachedBlobUrls = {};

/**
 * Genera una URL (o ruta estática) de un archivo .STL para usar con STLLoader
 * @param {"soneiumLogo" | "torusKnot" | "octaCrystal" | "mechGear" | "icosahedron"} preset
 */
export function getPresetStlUrl(preset = "soneiumLogo") {
  if (preset === "soneiumLogo") {
    return "/models/soneium-logo.stl";
  }

  if (cachedBlobUrls[preset]) {
    return cachedBlobUrls[preset];
  }

  let geometry;
  if (preset === "torusKnot") {
    geometry = new THREE.TorusKnotGeometry(12, 3.6, 96, 16, 2, 3);
  } else if (preset === "octaCrystal") {
    geometry = new THREE.OctahedronGeometry(16, 1);
  } else if (preset === "mechGear") {
    geometry = new THREE.TorusGeometry(14, 4.5, 16, 24);
  } else {
    geometry = new THREE.IcosahedronGeometry(15, 1);
  }

  const stlString = geometryToAsciiSTL(geometry, `BlockMaker_${preset}`);
  const blob = new Blob([stlString], { type: "model/stl" });
  const url = URL.createObjectURL(blob);
  cachedBlobUrls[preset] = url;
  return url;
}

/**
 * Crea un objeto File (.stl) en memoria como respaldo síncrono
 */
export function createSampleStlFile(preset = "soneiumLogo", filename = "soneium_logo.stl") {
  const geometry =
    preset === "octaCrystal"
      ? new THREE.OctahedronGeometry(16, 1)
      : preset === "torusKnot"
      ? new THREE.TorusKnotGeometry(10, 3, 64, 12)
      : new THREE.TorusGeometry(13, 4, 24, 32);

  const stlString = geometryToAsciiSTL(geometry, "SoneiumLogoSample");
  return new File([stlString], filename, { type: "model/stl", lastModified: Date.now() });
}

/**
 * Obtiene el archivo .STL real del logo de Soneium (o preset indicado) como un objeto File genuino
 * para cargar en el dropzone de Minting y validar el flujo de subida e inspección.
 */
export async function fetchSampleStlFile(preset = "soneiumLogo", filename = "soneium_logo.stl") {
  if (preset === "soneiumLogo") {
    try {
      const res = await fetch("/models/soneium-logo.stl");
      if (res.ok) {
        const blob = await res.blob();
        return new File([blob], filename, {
          type: "model/stl",
          lastModified: Date.now(),
        });
      }
    } catch (err) {
      console.warn("[stlGenerator] Error al descargar /models/soneium-logo.stl, usando fallback:", err);
    }
  }
  return createSampleStlFile(preset, filename);
}
