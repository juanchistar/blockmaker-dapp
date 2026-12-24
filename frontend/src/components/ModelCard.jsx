import React, { useState, useEffect, useRef, useMemo } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAccount, useChainId } from "wagmi";
import {
  Box,
  Image as ImageIcon,
  ShoppingBag,
  Download,
  RefreshCw,
  Heart,
  Bookmark,
  BookmarkCheck,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import ModelViewer from "./ModelViewer";
import {
  resolveIpfsUrl,
  getFallbackIpfsGatewayUrl,
} from "../services/pinataService";
import { recordInspectedModel } from "../services/questsTracker";
import { SONEIUM_MINATO_CHAIN_ID } from "../utils/networkSwitch";
import {
  getLikesCount,
  hasUserLiked,
  toggleLike,
  isModelSaved,
  toggleSaveModel,
} from "../services/interactionsService";
import { useEthPrice } from "../hooks/useEthPrice";

/**
 * Formatea bytes o cadena de peso de archivo (ej. "1.4 MB" o "556 KB")
 */
function formatFileSizeBadge(design) {
  if (design.fileSizeFormatted) return design.fileSizeFormatted;
  const bytes = Number(design.fileSize || design.modelFile?.size || 0);
  if (!bytes || bytes <= 0) return null;
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/**
 * Genera una imagen SVG data-uri limpia de respaldo cuando el modelo aún no tiene foto subida
 */
function getFallbackCoverImage(design) {
  const accent = encodeURIComponent(design.color || "#6366F1");
  const title = encodeURIComponent((design.title || "Modelo 3D").slice(0, 24));
  const format = encodeURIComponent(design.format || "STL");
  return `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="600" height="450" viewBox="0 0 600 450"><defs><radialGradient id="g" cx="50%" cy="45%" r="60%"><stop offset="0%" stop-color="${accent}" stop-opacity="0.32"/><stop offset="100%" stop-color="%23030712" stop-opacity="1"/></radialGradient></defs><rect width="600" height="450" fill="url(%23g)"/><g transform="translate(300,195)" stroke="${accent}" stroke-width="3" fill="none"><polygon points="0,-68 62,-34 62,34 0,68 -62,34 -62,-34" fill="${accent}" fill-opacity="0.14"/><polyline points="-62,-34 0,0 62,-34"/><line x1="0" y1="0" x2="0" y2="68"/></g><text x="300" y="325" text-anchor="middle" fill="%23F8FAFC" font-family="system-ui,sans-serif" font-size="19" font-weight="700">${title}</text><text x="300" y="352" text-anchor="middle" fill="%2394A3B8" font-family="monospace" font-size="12">Modelo .${format} · Clic en Ver 3D</text></svg>`;
}

/**
 * Componente de Tarjeta de Producto (ModelCard.jsx)
 * - Envuelve la imagen principal, el título y el botón "Detalles" con <Link to={`/model/${modelId}`}>.
 * - Mantiene el botón "Ver 3D" superpuesto para previsualización 3D rápida dentro de la tarjeta.
 */
export default function ModelCard({
  design,
  isBuying,
  isDownloading,
  is3DActive,
  onToggle3D,
  onBuy,
  onDownload,
  onSelectCreator,
}) {
  const { t } = useTranslation();
  const { formatUsd } = useEthPrice();
  const { address, isConnected } = useAccount();
  const chainId = useChainId();
  const isWrongNetwork = Boolean(
    isConnected && chainId && chainId !== SONEIUM_MINATO_CHAIN_ID
  );
  const [local3DActive, setLocal3DActive] = useState(false);
  const is3DViewActive = typeof is3DActive === "boolean" ? is3DActive : local3DActive;
  const setIs3DViewActive = (next) => {
    if (typeof onToggle3D === "function") {
      onToggle3D(next);
    } else {
      setLocal3DActive(next);
    }
  };
  // 0 = gateway primario (Pinata), 1 = gateway IPFS público secundario (ipfs.io), 2 = SVG de respaldo
  const [imgFallbackStage, setImgFallbackStage] = useState(0);
  const [isImgLoaded, setIsImgLoaded] = useState(false);
  const imgRef = useRef(null);

  const modelId = design.tokenId ?? design.id;
  const detailPath = `/model/${modelId}`;
  const creatorPath = `/creator/${encodeURIComponent(
    design.creatorAddress || design.author || ""
  )}`;

  // Estados de Likes y Guardados
  const [likesCount, setLikesCount] = useState(() => getLikesCount(modelId));
  const [isLiked, setIsLiked] = useState(() => hasUserLiked(modelId, address));
  const [isSaved, setIsSaved] = useState(() => isModelSaved(modelId, address));

  useEffect(() => {
    setLikesCount(getLikesCount(modelId));
    setIsLiked(hasUserLiked(modelId, address));
    setIsSaved(isModelSaved(modelId, address));

    const handleLikeUpdated = (e) => {
      if (String(e.detail?.modelId) === String(modelId)) {
        setLikesCount(e.detail.count);
        if (address && e.detail.walletAddress === address.toLowerCase()) {
          setIsLiked(e.detail.isLiked);
        }
      }
    };

    const handleFavoritesUpdated = (e) => {
      if (String(e.detail?.modelId) === String(modelId)) {
        if (address && e.detail.walletAddress === address.toLowerCase()) {
          setIsSaved(e.detail.isSaved);
        }
      }
    };

    window.addEventListener("blockmaker_like_updated", handleLikeUpdated);
    window.addEventListener("blockmaker_favorites_updated", handleFavoritesUpdated);

    return () => {
      window.removeEventListener("blockmaker_like_updated", handleLikeUpdated);
      window.removeEventListener("blockmaker_favorites_updated", handleFavoritesUpdated);
    };
  }, [modelId, address]);

  // Recolectar todas las fotos disponibles del modelo
  const allPhotoCandidates = useMemo(() => {
    const rawList =
      (Array.isArray(design.photos) && design.photos.length > 0
        ? design.photos
        : null) ||
      (Array.isArray(design.photoGatewayUrls) &&
        design.photoGatewayUrls.length > 0
        ? design.photoGatewayUrls
        : null) ||
      (Array.isArray(design.photoUris) &&
        design.photoUris.length > 0
        ? design.photoUris
        : null) ||
      (Array.isArray(design.photoCids) &&
        design.photoCids.length > 0
        ? design.photoCids
        : null) ||
      (design.image ? [design.image] : []);

    return (rawList || []).filter(Boolean);
  }, [
    design.photos,
    design.photoGatewayUrls,
    design.photoUris,
    design.photoCids,
    design.image,
  ]);

  const [currentPhotoIdx, setCurrentPhotoIdx] = useState(0);
  const totalPhotos = allPhotoCandidates.length;
  const safePhotoIdx = currentPhotoIdx < totalPhotos ? currentPhotoIdx : 0;
  const rawPhotoCandidate = allPhotoCandidates[safePhotoIdx] || "";

  const resolvedPrimaryUrl = resolveIpfsUrl(rawPhotoCandidate);
  const resolvedSecondaryUrl = getFallbackIpfsGatewayUrl(rawPhotoCandidate);
  const svgFallbackUrl = getFallbackCoverImage(design);

  useEffect(() => {
    setImgFallbackStage(0);

    // Si no hay foto real, o ya es el SVG fallback, marcar como cargado sin mostrar spinner
    if (!resolvedPrimaryUrl || resolvedPrimaryUrl === svgFallbackUrl) {
      setIsImgLoaded(true);
      return;
    }

    // Verificar si la imagen ya fue cargada por el navegador (ej. desde caché de disco)
    if (imgRef.current && imgRef.current.complete && imgRef.current.naturalWidth > 0) {
      setIsImgLoaded(true);
      return;
    }

    setIsImgLoaded(false);

    // Timeout de seguridad de 4.5 segundos: si un gateway de IPFS se traba o tarda, conmutar y ocultar spinner
    const timer = setTimeout(() => {
      setIsImgLoaded((loaded) => {
        if (!loaded) {
          if (imgFallbackStage === 0 && resolvedSecondaryUrl && resolvedSecondaryUrl !== resolvedPrimaryUrl) {
            setImgFallbackStage(1);
          } else {
            setImgFallbackStage(2);
          }
          return true; // Quitar el spinner pase lo que pase para no trabar la tarjeta
        }
        return loaded;
      });
    }, 4500);

    return () => clearTimeout(timer);
  }, [rawPhotoCandidate, resolvedPrimaryUrl, resolvedSecondaryUrl, svgFallbackUrl]);

  let primaryPhotoUrl = svgFallbackUrl;
  if (imgFallbackStage === 0 && resolvedPrimaryUrl) {
    primaryPhotoUrl = resolvedPrimaryUrl;
  } else if (imgFallbackStage === 1 && resolvedSecondaryUrl) {
    primaryPhotoUrl = resolvedSecondaryUrl;
  }

  const handleImageError = () => {
    if (
      imgFallbackStage === 0 &&
      resolvedSecondaryUrl &&
      resolvedSecondaryUrl !== resolvedPrimaryUrl
    ) {
      setImgFallbackStage(1);
    } else {
      setImgFallbackStage(2);
    }
    // Desactivar spinner de inmediato ante cualquier error
    setIsImgLoaded(true);
  };

  const fileSizeLabel = formatFileSizeBadge(design);
  const priceUsdEstimate = formatUsd(design.priceEth);

  return (
    <div className="catalog-card rounded-2xl bg-gray-900 hover:bg-gray-900/95 transition-colors duration-200 flex flex-col overflow-hidden shadow-lg hover:shadow-xl">
      {/* Contenedor Visual: Imagen Estática con <Link> a /model/:id vs Visor 3D bajo demanda */}
      <div className="p-3 pb-0">
        <div className="relative group/card w-full h-56 rounded-xl overflow-hidden bg-gray-950">
          {is3DViewActive ? (
            <>
              <ModelViewer
                modelFile={design.modelFile}
                modelUrl={design.modelUrl}
                presetFallback={design.presetFallback || "torusKnot"}
                initialColor={design.color || "#6366F1"}
                autoRotate={true}
                compact={true}
                heightClass="h-56"
              />
              {/* Botón superpuesto para regresar a la imagen estática */}
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setIs3DViewActive(false);
                }}
                className="absolute top-3 left-3 z-20 px-3 py-1.5 rounded-xl bg-gray-900/95 hover:bg-gray-800 text-gray-200 text-xs font-semibold transition flex items-center gap-1.5 shadow-md border border-gray-700/60"
              >
                <ImageIcon className="w-3.5 h-3.5 text-cyan-400" />
                <span>{t("card.viewPhoto")}</span>
              </button>
            </>
          ) : (
            <>
              <Link
                to={detailPath}
                className="block w-full h-full focus:outline-none relative"
                title={t("card.viewDetailsOf", { title: design.title })}
              >
                {!isImgLoaded && primaryPhotoUrl !== svgFallbackUrl && (
                  <div className="absolute inset-0 bg-gray-900/80 animate-pulse flex items-center justify-center">
                    <div className="w-6 h-6 border-2 border-indigo-400 border-t-transparent rounded-full animate-spin" />
                  </div>
                )}
                <img
                  ref={imgRef}
                  src={primaryPhotoUrl}
                  alt={design.title}
                  loading="lazy"
                  decoding="async"
                  onLoad={() => setIsImgLoaded(true)}
                  onError={handleImageError}
                  className="w-full h-full object-cover transition-transform duration-300 hover:scale-105"
                />
              </Link>

              {/* Flechas laterales para recorrer las fotos sin entrar al detalle */}
              {totalPhotos > 1 && (
                <>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setCurrentPhotoIdx((prev) => (prev > 0 ? prev - 1 : totalPhotos - 1));
                    }}
                    className="absolute left-2 top-1/2 -translate-y-1/2 z-20 w-7 h-7 rounded-full bg-gray-950/90 hover:bg-gray-900 text-white flex items-center justify-center opacity-90 sm:opacity-0 group-hover/card:opacity-100 transition-opacity duration-200 shadow-lg border border-gray-700/60 active:scale-95"
                    title="Foto anterior"
                    aria-label="Foto anterior"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setCurrentPhotoIdx((prev) => (prev < totalPhotos - 1 ? prev + 1 : 0));
                    }}
                    className="absolute right-2 top-1/2 -translate-y-1/2 z-20 w-7 h-7 rounded-full bg-gray-950/90 hover:bg-gray-900 text-white flex items-center justify-center opacity-90 sm:opacity-0 group-hover/card:opacity-100 transition-opacity duration-200 shadow-lg border border-gray-700/60 active:scale-95"
                    title="Foto siguiente"
                    aria-label="Foto siguiente"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>

                  {/* Indicador sutil de foto activa ej. 1/3 en la esquina superior derecha */}
                  <div className="absolute top-2.5 right-2.5 z-10 px-2 py-0.5 rounded-md bg-black/80 text-[10px] font-mono text-gray-300 pointer-events-none opacity-90 sm:opacity-0 group-hover/card:opacity-100 transition-opacity">
                    {safePhotoIdx + 1}/{totalPhotos}
                  </div>
                </>
              )}

              {/* Botón superpuesto "Ver 3D" en esquina inferior derecha */}
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setIs3DViewActive(true);
                  recordInspectedModel(modelId, address);
                }}
                className="absolute bottom-3 right-3 z-10 px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition flex items-center gap-1.5 shadow-lg border border-indigo-400/40"
              >
                <Box className="w-3.5 h-3.5" />
                <span>{t("card.view3d")}</span>
              </button>
            </>
          )}

          {/* Botones Flotantes Superpuestos en esquina inferior izquierda (bottom-left): Like con Contador y Guardar */}
          <div className="absolute bottom-3 left-3 z-20 flex items-center gap-1.5">
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                const res = toggleLike(modelId, address);
                setIsLiked(res.isLiked);
                setLikesCount(res.count);
              }}
              className={`px-2.5 py-1.5 rounded-xl transition flex items-center gap-1.5 text-xs font-semibold border shadow-md ${
                isLiked
                  ? "bg-rose-600/95 border-rose-400/80 text-white shadow-rose-500/25"
                  : "bg-gray-900/95 border-gray-700/70 text-gray-200 hover:text-white hover:bg-gray-800"
              }`}
              title={isLiked ? t("card.liked") : t("card.like")}
            >
              <Heart
                className={`w-3.5 h-3.5 transition-transform ${
                  isLiked ? "fill-white text-white scale-110" : "text-gray-300"
                }`}
              />
              <span className="font-mono text-xs">{likesCount}</span>
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                const res = toggleSaveModel(modelId, address);
                setIsSaved(res.isSaved);
              }}
              className={`p-1.5 rounded-xl transition flex items-center justify-center border shadow-md ${
                isSaved
                  ? "bg-amber-600/95 border-amber-400/80 text-white shadow-amber-500/25"
                  : "bg-gray-900/95 border-gray-700/70 text-gray-200 hover:text-white hover:bg-gray-800"
              }`}
              title={isSaved ? t("card.saved") : t("card.save")}
            >
              {isSaved ? (
                <BookmarkCheck className="w-3.5 h-3.5 text-white" />
              ) : (
                <Bookmark className="w-3.5 h-3.5 text-gray-300" />
              )}
            </button>
          </div>

          {/* Etiquetas de Información Técnica (Badges Superpuestos en esquina superior izquierda) */}
          <div className="absolute top-2.5 left-2.5 z-10 flex items-center gap-1.5 flex-wrap pointer-events-none">
            <span className="bg-black/80 text-white text-[11px] font-semibold px-2 py-1 rounded-md border border-white/10">
              {design.format || "STL"}
            </span>
            <span className="bg-black/80 text-indigo-200 text-[11px] font-medium px-2 py-1 rounded-md border border-white/10">
              {design.layerHeight || design.printSettings?.layerHeight || "0.20 mm"}
            </span>
            {fileSizeLabel && (
              <span className="bg-black/80 text-gray-300 text-[11px] font-mono px-2 py-1 rounded-md border border-white/10">
                {fileSizeLabel}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Información del Producto */}
      <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
        <div className="space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-1.5 flex-wrap">
              {design.category && (
                <span className="px-2 py-0.5 rounded-md bg-gray-800 text-gray-300 text-[11px]">
                  {design.category}
                </span>
              )}
              {design.isUnlocked && (
                <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 text-[11px] font-semibold">
                  {t("card.purchased")}
                </span>
              )}
            </div>
            <div className="text-right shrink-0">
              <span className="text-sm font-bold text-white block leading-tight">
                {design.priceEth} ETH
              </span>
              {priceUsdEstimate && (
                <span className="text-[11px] font-mono text-gray-400 block leading-tight mt-0.5">
                  {priceUsdEstimate}
                </span>
              )}
            </div>
          </div>

          <Link
            to={detailPath}
            className="block group focus:outline-none"
          >
            <h3 className="text-base font-bold text-white group-hover:text-indigo-400 transition line-clamp-1 pt-0.5">
              {design.title}
            </h3>
          </Link>

          <p className="text-xs text-gray-400 truncate">
            {t("card.createdBy")}{" "}
            <Link
              to={creatorPath}
              onClick={(e) => {
                e.stopPropagation();
                onSelectCreator?.(design.creatorAddress || design.author);
              }}
              className="text-gray-300 hover:text-blue-400 hover:underline transition font-mono cursor-pointer"
              title={t("card.viewCreatorModels")}
            >
              {design.author}
            </Link>
          </p>

          <p className="text-xs text-gray-300 line-clamp-2 leading-relaxed">
            {design.description}
          </p>
        </div>

        {/* Botones de Acción: <Link> en "Detalles" + Botón Comprar/Descargar */}
        <div className="flex items-center gap-2 pt-1">
          <Link
            to={detailPath}
            className="px-3.5 py-2.5 rounded-xl bg-gray-800 hover:bg-gray-700 text-gray-200 text-xs font-medium transition text-center"
          >
            {t("card.details")}
          </Link>

          {design.isUnlocked ? (
            <button
              type="button"
              disabled={isDownloading}
              onClick={() => onDownload(design)}
              className="flex-1 py-2.5 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 disabled:cursor-not-allowed text-white text-xs font-semibold transition flex items-center justify-center gap-2 shadow-md shadow-emerald-600/20"
            >
              {isDownloading ? (
                <>
                  <svg
                    className="animate-spin h-4 w-4 text-white shrink-0"
                    xmlns="http://www.w3.org/2000/svg"
                    fill="none"
                    viewBox="0 0 24 24"
                  >
                    <circle
                      className="opacity-25"
                      cx="12"
                      cy="12"
                      r="10"
                      stroke="currentColor"
                      strokeWidth="4"
                    />
                    <path
                      className="opacity-75"
                      fill="currentColor"
                      d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                    />
                  </svg>
                  <span>{t("card.downloading")}</span>
                </>
              ) : (
                <>
                  <Download className="w-3.5 h-3.5" />
                  <span>{t("card.downloadFormat", { format: design.format })}</span>
                </>
              )}
            </button>
          ) : isWrongNetwork ? (
            <button
              type="button"
              onClick={() => onBuy(design, 1)}
              title={t("wallet.wrongNetworkNotice")}
              className="flex-1 py-2.5 px-3 rounded-xl bg-gradient-to-r from-amber-600 to-rose-600 hover:from-amber-500 hover:to-rose-500 text-white text-xs font-semibold transition flex items-center justify-center gap-1.5 shadow-md shadow-amber-600/20"
            >
              <RefreshCw className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{t("wallet.switchNetworkToBuy")}</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={isBuying}
              onClick={() => onBuy(design, 1)}
              className="flex-1 py-2.5 px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 disabled:cursor-not-allowed text-white text-xs font-semibold transition flex items-center justify-center gap-2 shadow-md shadow-indigo-600/20"
            >
              {isBuying ? (
                <>
                  <svg
                    className="animate-spin h-4 w-4 text-white shrink-0"
                    xmlns="http://www.w3.org/2000/svg"
                    fill="none"
                    viewBox="0 0 24 24"
                  >
                    <circle
                      className="opacity-25"
                      cx="12"
                      cy="12"
                      r="10"
                      stroke="currentColor"
                      strokeWidth="4"
                    />
                    <path
                      className="opacity-75"
                      fill="currentColor"
                      d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                    />
                  </svg>
                  <span>{t("card.processing")}</span>
                </>
              ) : (
                <>
                  <ShoppingBag className="w-3.5 h-3.5" />
                  <span>{t("card.buyPrice", { price: design.priceEth })}</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
