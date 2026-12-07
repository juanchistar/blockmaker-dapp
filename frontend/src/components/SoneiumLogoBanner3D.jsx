import React, { useRef, useState, useEffect } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";

// Caché en memoria de la geometría para evitar re-descargas y re-parseos innecesarios
let cachedSoneiumGeometry = null;
let pendingLoadPromise = null;

export async function getOrLoadSoneiumGeometry() {
  if (cachedSoneiumGeometry) {
    return cachedSoneiumGeometry;
  }
  if (pendingLoadPromise) {
    return pendingLoadPromise;
  }

  pendingLoadPromise = (async () => {
    try {
      const response = await fetch("/models/soneium-logo.stl");
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} al cargar /models/soneium-logo.stl`);
      }
      const buffer = await response.arrayBuffer();
      const loader = new STLLoader();
      const geom = loader.parse(buffer);
      geom.computeVertexNormals();
      geom.center();

      // Normalizar dimensiones a ~2.6 unidades para ajuste óptimo en el encuadre
      geom.computeBoundingBox();
      if (geom.boundingBox) {
        const sizeX = geom.boundingBox.max.x - geom.boundingBox.min.x;
        const sizeY = geom.boundingBox.max.y - geom.boundingBox.min.y;
        const sizeZ = geom.boundingBox.max.z - geom.boundingBox.min.z;
        const maxDim = Math.max(sizeX, sizeY, sizeZ);
        if (maxDim > 0) {
          const targetScale = 2.5 / maxDim;
          geom.scale(targetScale, targetScale, targetScale);
        }
      }

      cachedSoneiumGeometry = geom;
      return cachedSoneiumGeometry;
    } finally {
      pendingLoadPromise = null;
    }
  })();

  return pendingLoadPromise;
}

/**
 * Malla 3D del logo con rotación continua y balanceo suave
 */
function RotatingLogoMesh() {
  const meshRef = useRef();
  const [geometry, setGeometry] = useState(() => cachedSoneiumGeometry);

  useEffect(() => {
    let mounted = true;
    if (!geometry) {
      getOrLoadSoneiumGeometry()
        .then((geom) => {
          if (mounted) setGeometry(geom);
        })
        .catch((err) => {
          console.warn("[SoneiumLogoBanner3D] Error cargando logo STL:", err);
        });
    }
    return () => {
      mounted = false;
    };
  }, [geometry]);

  useFrame((state, delta) => {
    if (!meshRef.current) return;
    // Rotación suave continua sobre eje Y
    meshRef.current.rotation.y += delta * 0.55;
    // Leve oscilación sobre eje X para lucir la profundidad y los biseles 3D
    meshRef.current.rotation.x = 0.14 + Math.sin(state.clock.elapsedTime * 0.7) * 0.08;
    meshRef.current.rotation.z = Math.cos(state.clock.elapsedTime * 0.5) * 0.04;
  });

  if (!geometry) return null;

  return (
    <mesh ref={meshRef} geometry={geometry}>
      <meshStandardMaterial
        color="#818cf8"
        roughness={0.22}
        metalness={0.78}
        emissive="#1e1b4b"
        emissiveIntensity={0.2}
      />
    </mesh>
  );
}

/**
 * Componente: SoneiumLogoBanner3D
 * Renderiza el logo oficial de Soneium en 3D en el sector derecho del banner principal,
 * con iluminación de estudio, resplandor ambiental y gestión limpia de WebGL.
 */
export default function SoneiumLogoBanner3D() {
  const [contextLost, setContextLost] = useState(false);
  const [canvasKey, setCanvasKey] = useState(0);
  const rendererRef = useRef(null);

  const handleCreated = ({ gl }) => {
    rendererRef.current = gl;
    const canvas = gl.domElement;

    const onContextLost = (event) => {
      event.preventDefault();
      console.warn("[SoneiumLogoBanner3D] WebGL Context Lost detectado.");
      setContextLost(true);
    };

    const onContextRestored = () => {
      console.log("[SoneiumLogoBanner3D] WebGL Context Restored detectado. Remontando logo 3D.");
      setContextLost(false);
      setCanvasKey((k) => k + 1);
    };

    canvas.addEventListener("webglcontextlost", onContextLost, false);
    canvas.addEventListener("webglcontextrestored", onContextRestored, false);

    gl.__cleanupContextListeners = () => {
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);
    };
  };

  useEffect(() => {
    return () => {
      if (rendererRef.current) {
        if (rendererRef.current.__cleanupContextListeners) {
          rendererRef.current.__cleanupContextListeners();
        }
        try {
          rendererRef.current.dispose();
        } catch {}
      }
    };
  }, []);

  return (
    <div
      className="relative w-full h-full min-h-[180px] sm:min-h-[220px] md:min-h-[240px] flex items-center justify-center pointer-events-none select-none"
      aria-label="Logo 3D Soneium animado"
    >
      {/* Resplandores ambientales de fondo acordes a la paleta de Soneium */}
      <div className="absolute w-44 h-44 rounded-full bg-indigo-500/15 blur-2xl pointer-events-none" />
      <div className="absolute w-32 h-32 rounded-full bg-cyan-500/15 blur-xl pointer-events-none" />

      {!contextLost && (
        <Canvas
          key={canvasKey}
          onCreated={handleCreated}
          camera={{ position: [0, 0, 4.4], fov: 38 }}
          dpr={[1, 1.5]}
          gl={{
            antialias: true,
            alpha: true,
            powerPreference: "high-performance",
          }}
          className="w-full h-full"
        >
          {/* Iluminación de estudio en 3 puntos */}
          <ambientLight intensity={0.65} />
          {/* Luz principal frontal-superior derecha */}
          <directionalLight position={[4, 5, 4]} intensity={1.6} color="#ffffff" />
          {/* Luz de relleno azulada/índigo izquierda */}
          <directionalLight position={[-4, -1, 3]} intensity={0.9} color="#818cf8" />
          {/* Luz de contra cian desde atrás para resaltar bordes */}
          <pointLight position={[0, -3, -3]} intensity={1.4} color="#06b6d4" />

          <RotatingLogoMesh />
        </Canvas>
      )}
    </div>
  );
}
