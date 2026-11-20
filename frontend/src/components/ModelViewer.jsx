import React, { Suspense, useEffect, useState, useRef, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Canvas } from "@react-three/fiber";
import { OrbitControls, Center, Html } from "@react-three/drei";
import { RotateCcw, Box, Eye, Sparkles, Layers } from "lucide-react";
import * as THREE from "three";
import { resolveIpfsUrl, getFallbackIpfsGatewayUrls } from "../services/pinataService";
import { getPresetStlUrl } from "../utils/stlGenerator";
import { parse3DArrayBuffer } from "../utils/modelParser";

// Caché de recursos compatibles con React <Suspense> y geometrías ya parseadas
const geometryResourceCache = new Map();
const parsedGeometryMemoryCache = new Map();

/**
 * Función utilitaria exportada para precargar en idle o segundo plano geometrías 3D pesadas
 */
export function preload3DGeometry({ modelFile, modelUrl, presetFallback }) {
  if (typeof window === "undefined") return;
  try {
    getGeometryResource({ modelFile, modelUrl, presetFallback });
  } catch (err) {
    console.warn("[preload3DGeometry] Error en precarga:", err);
  }
}

function createSuspenseResource(promise) {
  let status = "pending";
  let result;
  const suspender = promise.then(
    (res) => {
      status = "success";
      result = res;
    },
    (err) => {
      status = "error";
      result = err;
    }
  );
  return {
    read() {
      if (status === "pending") throw suspender;
      if (status === "error") throw result;
      return result;
    },
    promise,
  };
}

function getGeometryResource({ modelFile, modelUrl, presetFallback = "soneiumLogo" }) {
  const cacheKey = modelFile
    ? `file:${modelFile.name}:${modelFile.size}:${modelFile.lastModified}`
    : `url:${modelUrl || presetFallback}`;

  if (geometryResourceCache.has(cacheKey)) {
    return geometryResourceCache.get(cacheKey);
  }

  // Si la geometría ya fue parseada previamente en memoria, retornar recurso instantáneo (0 ms)
  if (parsedGeometryMemoryCache.has(cacheKey)) {
    const cachedGeom = parsedGeometryMemoryCache.get(cacheKey);
    const instantResource = {
      read() {
        return cachedGeom;
      },
      promise: Promise.resolve(cachedGeom),
    };
    geometryResourceCache.set(cacheKey, instantResource);
    return instantResource;
  }

  const loadPromise = (async () => {
    try {
      if (modelFile && typeof modelFile.arrayBuffer === "function") {
        const buffer = await modelFile.arrayBuffer();
        const parsed = parse3DArrayBuffer(buffer, modelFile.name || "");
        parsedGeometryMemoryCache.set(cacheKey, parsed);
        return parsed;
      }

      const targetUrl =
        modelUrl && modelUrl.trim() !== ""
          ? modelUrl.startsWith("blob:") || modelUrl.startsWith("data:")
            ? modelUrl
            : resolveIpfsUrl(modelUrl)
          : getPresetStlUrl(presetFallback);

      const candidateUrls = [
        targetUrl,
        ...(modelUrl ? getFallbackIpfsGatewayUrls(modelUrl) : []),
      ].filter((u, idx, arr) => u && arr.indexOf(u) === idx);

      let buffer = null;
      let finalUrl = targetUrl;
      let lastErr = null;

      for (const candidate of candidateUrls) {
        try {
          const response = await fetch(candidate);
          if (response.ok) {
            buffer = await response.arrayBuffer();
            finalUrl = candidate;
            break;
          }
        } catch (e) {
          lastErr = e;
        }
      }

      if (!buffer) {
        throw lastErr || new Error(`No se pudo descargar el archivo 3D`);
      }

      const parsed = parse3DArrayBuffer(buffer, finalUrl);
      parsedGeometryMemoryCache.set(cacheKey, parsed);
      return parsed;
    } catch (err) {
      console.warn("Usando geometría de respaldo tras error al cargar modelo 3D:", err);
      const fallbackUrl = getPresetStlUrl(presetFallback);
      const fallbackRes = await fetch(fallbackUrl);
      const fallbackBuf = await fallbackRes.arrayBuffer();
      const fallbackParsed = parse3DArrayBuffer(fallbackBuf, "fallback.stl");
      return fallbackParsed;
    }
  })();

  const resource = createSuspenseResource(loadPromise);
  geometryResourceCache.set(cacheKey, resource);
  return resource;
}

/**
 * Fallback de carga dentro de <Suspense> usando <Html> de @react-three/drei
 */
function MeshLoadingFallback() {
  const { t } = useTranslation();
  return (
    <Html center>
      <div className="flex flex-col items-center gap-2 px-5 py-3.5 rounded-2xl bg-gray-900/95 border border-indigo-500/25 text-xs text-gray-100 shadow-2xl backdrop-blur-md whitespace-nowrap animate-fadeIn">
        <div className="flex items-center gap-2">
          <div className="w-4 h-4 border-2 border-indigo-400 border-t-transparent rounded-full animate-spin" />
          <span className="font-semibold text-indigo-300 tracking-wide">
            {t("viewer.loading", { defaultValue: "Cargando modelo 3D..." })}
          </span>
        </div>
        <span className="text-[11px] text-gray-400">
          {t("viewer.loadingHint", { defaultValue: "Descargando y optimizando malla geométrica..." })}
        </span>
      </div>
    </Html>
  );
}

/**
 * Subcomponente suspendido que lee la geometría 3D (.STL o .3MF multi-placa) dentro de <Suspense>
 */
function SuspendedMesh({ resource, selectedPlateId = "all", color, wireframe }) {
  const modelData = resource.read();
  if (!modelData) return null;

  // Extraer la geometría activa según la placa seleccionada o el conjunto completo
  const activeGeometry = useMemo(() => {
    if (modelData.isBufferGeometry || modelData instanceof THREE.BufferGeometry) {
      return modelData;
    }
    if (selectedPlateId === "all" || !modelData.plates?.length) {
      return modelData.geometry;
    }
    const foundPlate = modelData.plates.find(
      (p) => String(p.id) === String(selectedPlateId)
    );
    return foundPlate?.geometry || modelData.geometry;
  }, [modelData, selectedPlateId]);

  if (!activeGeometry) return null;

  return (
    <Center key={String(selectedPlateId)}>
      <mesh geometry={activeGeometry} castShadow receiveShadow>
        <meshStandardMaterial
          color={color}
          roughness={0.28}
          metalness={0.65}
          wireframe={wireframe}
        />
      </mesh>
    </Center>
  );
}

/**
 * Componente Principal ModelViewer.jsx
 * Renderiza archivos .STL y .3MF con <Suspense> + <Html> y auto-rotación suave en <OrbitControls>.
 */
export default function ModelViewer({
  modelFile = null,
  modelUrl = "",
  presetFallback = "soneiumLogo",
  initialColor = "#6366F1",
  autoRotate = true,
  compact = false,
  heightClass = "h-80",
}) {
  const { t } = useTranslation();
  const [wireframe, setWireframe] = useState(false);
  const [rotate, setRotate] = useState(autoRotate);
  const [color, setColor] = useState(initialColor);
  const [contextLost, setContextLost] = useState(false);
  const [canvasKey, setCanvasKey] = useState(0);
  const [selectedPlateId, setSelectedPlateId] = useState("all");
  const [modelMeta, setModelMeta] = useState(null);
  const controlsRef = useRef(null);
  const rendererRef = useRef(null);

  const handleCreated = ({ gl }) => {
    rendererRef.current = gl;
    const canvas = gl.domElement;

    const onContextLost = (event) => {
      // Imprescindible para que el navegador permita la restauración del contexto WebGL
      event.preventDefault();
      console.warn("[ModelViewer] WebGL Context Lost detectado. Se previene la pérdida permanente.");
      setContextLost(true);
    };

    const onContextRestored = () => {
      console.log("[ModelViewer] WebGL Context Restored detectado. Reinicializando lienzo 3D.");
      setContextLost(false);
      setCanvasKey((prev) => prev + 1);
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
        rendererRef.current.dispose();
      }
    };
  }, []);

  const geometryResource = useMemo(
    () => getGeometryResource({ modelFile, modelUrl, presetFallback }),
    [modelFile, modelUrl, presetFallback]
  );

  useEffect(() => {
    let isMounted = true;
    setSelectedPlateId("all");
    if (geometryResource?.promise) {
      geometryResource.promise
        .then((res) => {
          if (isMounted) {
            setModelMeta(res);
          }
        })
        .catch(() => {});
    }
    if (controlsRef.current) {
      controlsRef.current.reset();
    }
    return () => {
      isMounted = false;
    };
  }, [geometryResource]);

  const handleResetCamera = (e) => {
    e.stopPropagation();
    if (controlsRef.current) {
      controlsRef.current.reset();
    }
  };

  const handleSelectPlate = (plateId) => {
    setSelectedPlateId(plateId);
    if (controlsRef.current) {
      controlsRef.current.reset();
    }
  };

  const filamentColors = [
    { name: "Indigo Soneium", hex: "#6366F1" },
    { name: "Cyan Neon", hex: "#06B6D4" },
    { name: "Emerald Maker", hex: "#10B981" },
    { name: "Amber Gold", hex: "#F59E0B" },
    { name: "Titanium Silver", hex: "#E2E8F0" },
  ];

  return (
    <div
      className={`relative w-full ${heightClass} rounded-2xl overflow-hidden bg-gray-950 group select-none`}
    >
      {/* Badge superior izquierdo (en modo expandido) */}
      {!compact && (
        <div className="absolute top-3 left-3 z-10 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-gray-900/85 text-[11px] font-medium text-gray-300 backdrop-blur-md pointer-events-none shadow-sm">
          <Box className="w-3.5 h-3.5 text-indigo-400" />
          <span>{t("viewer.badge")}</span>
        </div>
      )}

      {/* Selector de Placas para proyectos Multi-Placa (ej. Bambu Studio / OrcaSlicer) */}
      {modelMeta?.plates && modelMeta.plates.length > 1 && (
        <div
          className="absolute top-12 left-3 z-10 flex items-center gap-1.5 p-1 rounded-xl bg-gray-900/90 border border-gray-800/80 backdrop-blur-md shadow-lg max-w-[calc(100%-1.5rem)] overflow-x-auto scrollbar-none"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center gap-1 px-1.5 text-[11px] font-semibold text-gray-400 shrink-0">
            <Layers className="w-3.5 h-3.5 text-indigo-400" />
            <span className="hidden sm:inline">{t("viewer.plates", { defaultValue: "Placas:" })}</span>
          </div>

          <button
            type="button"
            onClick={() => handleSelectPlate("all")}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-all shadow-sm ${
              selectedPlateId === "all"
                ? "bg-indigo-600 text-white shadow-indigo-500/25 ring-1 ring-indigo-400/50"
                : "bg-gray-800/70 text-gray-300 hover:text-white hover:bg-gray-700/80"
            }`}
          >
            {t("viewer.allPlates", { defaultValue: "Todas las placas" })} ({modelMeta.plates.length})
          </button>

          {modelMeta.plates.map((plate) => (
            <button
              key={plate.id}
              type="button"
              onClick={() => handleSelectPlate(plate.id)}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition-all shadow-sm ${
                String(selectedPlateId) === String(plate.id)
                  ? "bg-indigo-600 text-white font-semibold shadow-indigo-500/25 ring-1 ring-indigo-400/50"
                  : "bg-gray-800/70 text-gray-300 hover:text-white hover:bg-gray-700/80"
              }`}
              title={`${plate.name} - ${plate.triangleCount?.toLocaleString() || 0} triángulos`}
            >
              {plate.name || `${t("viewer.plate", { defaultValue: "Placa" })} ${plate.id}`}
            </button>
          ))}
        </div>
      )}

      {/* Controles flotantes del Visor 3D */}
      <div
        className="absolute top-3 right-3 z-10 flex items-center gap-1.5"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={() => setWireframe((w) => !w)}
          title={t("viewer.wireframeTitle")}
          className={`px-2.5 py-1 rounded-lg text-xs font-medium transition backdrop-blur-md flex items-center gap-1 shadow-sm ${
            wireframe
              ? "bg-indigo-600 text-white"
              : "bg-gray-900/85 text-gray-300 hover:text-white hover:bg-gray-800"
          }`}
        >
          <Eye className="w-3.5 h-3.5" />
          {!compact && <span>{t("viewer.wireframe")}</span>}
        </button>

        <button
          type="button"
          onClick={() => setRotate((r) => !r)}
          title={t("viewer.rotateTitle")}
          className={`px-2.5 py-1 rounded-lg text-xs font-medium transition backdrop-blur-md flex items-center gap-1 shadow-sm ${
            rotate
              ? "bg-cyan-600 text-white"
              : "bg-gray-900/85 text-gray-300 hover:text-white hover:bg-gray-800"
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" />
          {!compact && <span>{t("viewer.rotate")}</span>}
        </button>

        <button
          type="button"
          onClick={handleResetCamera}
          title={t("viewer.resetCamera")}
          className="p-1.5 rounded-lg bg-gray-900/85 text-gray-300 hover:text-white hover:bg-gray-800 transition backdrop-blur-md shadow-sm"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Selector de color de filamento (en modo expandido) */}
      {!compact && (
        <div
          className="absolute bottom-3 left-3 z-10 flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gray-900/85 backdrop-blur-md shadow-sm"
          onClick={(e) => e.stopPropagation()}
        >
          <span className="text-[11px] text-gray-400 mr-1">{t("viewer.filament")}</span>
          {filamentColors.map((item) => (
            <button
              key={item.hex}
              type="button"
              onClick={() => setColor(item.hex)}
              title={item.name}
              className={`w-4 h-4 rounded-full transition transform ${
                color === item.hex
                  ? "scale-125 ring-2 ring-white ring-offset-1 ring-offset-gray-950"
                  : "opacity-75 hover:opacity-100"
              }`}
              style={{ backgroundColor: item.hex }}
            />
          ))}
        </div>
      )}

      {/* Ayuda de controles orbitales */}
      {!compact && (
        <div className="absolute bottom-3 right-3 z-10 hidden sm:flex items-center gap-2 px-2.5 py-1 rounded-lg bg-gray-900/75 text-[10px] text-gray-400 pointer-events-none">
          <span>{t("viewer.leftClickRotate")}</span>
          <span>·</span>
          <span>{t("viewer.scrollZoom")}</span>
        </div>
      )}

      {/* Fallback limpio ante pérdida temporal de contexto WebGL por ahorro de recursos */}
      {contextLost && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center p-4 bg-gray-950/90 backdrop-blur-sm text-center space-y-2.5">
          <div className="w-9 h-9 rounded-full bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
            <Sparkles className="w-4 h-4 animate-pulse" />
          </div>
          <p className="text-xs font-semibold text-gray-200">
            El navegador pausó el renderizado 3D para optimizar memoria
          </p>
          <button
            type="button"
            onClick={() => {
              setContextLost(false);
              setCanvasKey((k) => k + 1);
            }}
            className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition shadow-md shadow-indigo-600/25"
          >
            Reactivar Visor 3D
          </button>
        </div>
      )}

      {/* Lienzo Three.js con fondo oscuro sólido liso (#030712), Suspense y Auto-Rotación */}
      <Canvas
        key={canvasKey}
        onCreated={handleCreated}
        dpr={[1, 1.5]}
        shadows
        camera={{ position: [3.0, 2.2, 3.5], fov: 40 }}
        gl={{
          antialias: true,
          preserveDrawingBuffer: true,
          powerPreference: "high-performance",
        }}
      >
        <color attach="background" args={["#030712"]} />
        <ambientLight intensity={0.85} />
        <directionalLight
          position={[6, 10, 6]}
          intensity={1.5}
          castShadow
          shadow-mapSize={[1024, 1024]}
        />
        <directionalLight position={[-6, 4, -5]} intensity={0.7} color="#38bdf8" />
        <pointLight position={[0, -4, 3]} intensity={0.4} color="#818cf8" />

        <Suspense fallback={<MeshLoadingFallback />}>
          <SuspendedMesh
            resource={geometryResource}
            selectedPlateId={selectedPlateId}
            color={color}
            wireframe={wireframe}
          />
        </Suspense>

        <OrbitControls
          ref={controlsRef}
          makeDefault
          enableDamping
          dampingFactor={0.08}
          autoRotate={rotate}
          autoRotateSpeed={1.5}
          minDistance={1.5}
          maxDistance={10}
        />
      </Canvas>
    </div>
  );
}
