import React, { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback } from "react";
import { useParams, Link, useNavigate, useNavigationType } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAccount, usePublicClient, useChainId } from "wagmi";
import { formatEther } from "viem";
import toast from "react-hot-toast";
import {
  ArrowLeft,
  ShoppingBag,
  Download,
  ExternalLink,
  Box,
  Camera,
  CheckCircle2,
  Sparkles,
  FileCode2,
  Flag,
  AlertTriangle,
  RefreshCw,
  Heart,
  Bookmark,
  BookmarkCheck,
  Layers,
} from "lucide-react";
import ModelViewer, { preload3DGeometry } from "./ModelViewer";
import {
  CONTRACT_ADDRESS,
  DESIGN_REGISTRY_ABI,
  isValidContractAddress,
  publicSoneiumClient,
} from "../config/contract";
import {
  fetchMetadataFromIPFS,
  resolveIpfsUrl,
  getFallbackIpfsGatewayUrls,
} from "../services/pinataService";
import { recordInspectedModel } from "../services/questsTracker";
import { isTokenHidden } from "../utils/moderation";
import { soneiumMinato } from "../config/wagmi";
import { SONEIUM_MINATO_CHAIN_ID } from "../utils/networkSwitch";
import {
  getLikesCount,
  hasUserLiked,
  toggleLike,
  isModelSaved,
  toggleSaveModel,
} from "../services/interactionsService";
import { useEthPrice } from "../hooks/useEthPrice";

// Caché global en memoria de URLs de imágenes validadas exitosamente en la sesión
const globalLoadedPhotosCache = new Set();

function formatEthDisplay(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return "0.0000";
  if (num >= 0.01) return num.toFixed(4);
  const fixed6 = num.toFixed(6);
  if (Number(fixed6) === 0) {
    return num.toFixed(8).replace(/0+$/, "");
  }
  const [intPart, decPart = ""] = fixed6.split(".");
  let trimmedDec = decPart.replace(/0+$/, "");
  if (trimmedDec.length < 4) {
    trimmedDec = trimmedDec.padEnd(4, "0");
  }
  return `${intPart}.${trimmedDec}`;
}

function formatFileSize(design) {
  if (!design) return null;
  if (design.fileSizeFormatted) return design.fileSizeFormatted;
  const bytes = Number(design.fileSize || design.modelFile?.size || 0);
  if (!bytes || bytes <= 0) return "1.2 MB";
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/**
 * Página de Detalle del Modelo (ModelDetail.jsx)
 * Ruta: /model/:id
 * Lee el :id de la URL (useParams), busca el modelo en el estado global o consulta el contrato/IPFS,
 * y presenta un layout de dos columnas con el Visor 3D grande a la izquierda y la información + compra/descarga a la derecha.
 */
export default function ModelDetail({
  models = [],
  contractAddress = CONTRACT_ADDRESS,
  isBuying = false,
  buyingTokenId = null,
  isDownloadingId = null,
  onBuy,
  onDownload,
}) {
  const { t } = useTranslation();
  const { formatUsd } = useEthPrice();
  const { id } = useParams();
  const navigate = useNavigate();
  const navigationType = useNavigationType();

  // Asegurar que la vista de detalle /model/:id abra siempre desde arriba (0,0)
  useLayoutEffect(() => {
    if (typeof window === "undefined" || navigationType === "POP") return;
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    if (document.documentElement) document.documentElement.scrollTop = 0;
    if (document.body) document.body.scrollTop = 0;
  }, [id, navigationType]);
  const { address, isConnected } = useAccount();
  const chainId = useChainId();
  const isWrongNetwork = Boolean(
    isConnected && chainId && chainId !== SONEIUM_MINATO_CHAIN_ID
  );
  const publicClient = usePublicClient({ chainId: soneiumMinato.id });
  const isContractDeployed = isValidContractAddress(contractAddress);

  const [viewMode, setViewMode] = useState("photos"); // "photos" | "3d"
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const [photoStates, setPhotoStates] = useState({}); // { [idx]: { stage: number, loaded: boolean } }
  const userSelectedPhotoRef = useRef(false);
  const imgRef = useRef(null);
  const [licenseAmount, setLicenseAmount] = useState(1);
  const [fetchedModel, setFetchedModel] = useState(null);
  const [isLoadingChain, setIsLoadingChain] = useState(false);
  const [hasErc1155Balance, setHasErc1155Balance] = useState(false);

  // Estados reactivos de Like y Guardados
  const [likesCount, setLikesCount] = useState(() => getLikesCount(id));
  const [isLiked, setIsLiked] = useState(() => hasUserLiked(id, address));
  const [isSaved, setIsSaved] = useState(() => isModelSaved(id, address));

  useEffect(() => {
    setLikesCount(getLikesCount(id));
    setIsLiked(hasUserLiked(id, address));
    setIsSaved(isModelSaved(id, address));

    const handleLikeUpdated = (e) => {
      if (String(e.detail?.modelId) === String(id)) {
        setLikesCount(e.detail.count);
        if (address && e.detail.walletAddress === address.toLowerCase()) {
          setIsLiked(e.detail.isLiked);
        }
      }
    };

    const handleFavoritesUpdated = (e) => {
      if (String(e.detail?.modelId) === String(id)) {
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
  }, [id, address]);

  const handleToggleLike = () => {
    const res = toggleLike(id, address);
    setIsLiked(res.isLiked);
    setLikesCount(res.count);
    if (res.isLiked) {
      toast.success(t("detail.liked", { defaultValue: "¡Te gusta este modelo!" }), { icon: "❤️" });
    }
  };

  const handleToggleSave = () => {
    const res = toggleSaveModel(id, address);
    setIsSaved(res.isSaved);
    if (res.isSaved) {
      toast.success(t("detail.saved", { defaultValue: "¡Guardado en tus Favoritos!" }), { icon: "🔖" });
    } else {
      toast("Eliminado de tus favoritos", { icon: "🗑️" });
    }
  };

  // 1. Buscar primero en el catálogo global cargado
  const catalogModel = models.find(
    (m) => String(m.tokenId) === String(id) || String(m.id) === String(id)
  );

  const model = catalogModel || fetchedModel;

  // Reiniciar estado de fotos y priorizar fotos reales únicamente al cambiar de modelo (id)
  useEffect(() => {
    userSelectedPhotoRef.current = false;
    setActivePhotoIdx(0);
    setPhotoStates({});
    const hasAnyPhotos =
      (Array.isArray(model?.photos) && model.photos.length > 0) ||
      (Array.isArray(model?.photoUris) && model.photoUris.length > 0) ||
      (Array.isArray(model?.photoGatewayUrls) && model.photoGatewayUrls.length > 0) ||
      Boolean(model?.image);
    setViewMode(hasAnyPhotos ? "photos" : "3d");
  }, [id]);

  // Precargar en segundo plano / idle la geometría 3D para que al abrir la pestaña 3D aparezca de inmediato
  useEffect(() => {
    if (!model) return;
    const modelUrlTarget =
      resolveIpfsUrl(model.modelCid || model.modelUrl) || model.modelUrl;

    const timer = setTimeout(() => {
      preload3DGeometry({
        modelFile: model.modelFile,
        modelUrl: modelUrlTarget,
        presetFallback: model.presetFallback || "torusKnot",
      });
    }, 300);

    return () => clearTimeout(timer);
  }, [model?.modelCid, model?.modelUrl, model?.presetFallback]);

  const isModerated =
    isTokenHidden(id) || (model && isTokenHidden(model.tokenId ?? model.id));

  // Registrar inspección 3D para la misión de Quests (solo si no está moderado)
  useEffect(() => {
    if (id && !isModerated) {
      recordInspectedModel(id, address);
    }
  }, [id, address, isModerated]);

  // 2. Si no está en el estado local o para validar el saldo ERC-1155 en tiempo real desde la blockchain
  useEffect(() => {
    let isCancelled = false;

    async function verifyContractAndMetadata() {
      if (!id || isModerated || !isContractDeployed) return;

      const numericId = Number(id);
      if (Number.isNaN(numericId) || numericId <= 0) return;

      try {
        // Verificar saldo del token ERC-1155 en la wallet conectada con RPC público fijo
        if (address) {
          try {
            const bal = await publicSoneiumClient.readContract({
              address: contractAddress,
              abi: DESIGN_REGISTRY_ABI,
              functionName: "balanceOf",
              args: [address, BigInt(numericId)],
            });
            if (!isCancelled && Number(bal) > 0) {
              setHasErc1155Balance(true);
            }
          } catch {}
        }

        // Si el modelo aún no estaba en el estado local, consultarlo directamente desde el contrato vía RPC público
        if (!catalogModel) {
          setIsLoadingChain(true);
          try {
            const onChainDesign = await publicSoneiumClient.readContract({
              address: contractAddress,
              abi: DESIGN_REGISTRY_ABI,
              functionName: "designs",
              args: [BigInt(numericId)],
            });

            const onChainPrice = onChainDesign?.price ?? onChainDesign?.[2];
            const onChainActive = onChainDesign?.active ?? onChainDesign?.[6];
            const onChainCreator = onChainDesign?.creator ?? onChainDesign?.[1];
            const onChainUri = onChainDesign?.metadataURI ?? onChainDesign?.[3];
            const onChainRoyalty = onChainDesign?.royaltyBps ?? onChainDesign?.[4];
            const onChainTotalMinted = onChainDesign?.totalMinted ?? onChainDesign?.[5];

            if (
              onChainActive &&
              onChainCreator &&
              onChainCreator !== "0x0000000000000000000000000000000000000000" &&
              onChainUri
            ) {
              let meta = {};
              try {
                meta = await fetchMetadataFromIPFS(onChainUri);
              } catch {}

              if (!isCancelled) {
                setFetchedModel({
                  tokenId: numericId,
                  title:
                    meta.title || meta.name || `Diseño 3D #${numericId}`,
                  author: meta.author || onChainCreator,
                  creatorAddress: onChainCreator,
                  description:
                    meta.description ||
                    "Modelo 3D registrado en Soneium Minato Testnet.",
                  rawPrice: onChainPrice,
                  priceEth: formatEther(onChainPrice || 0n),
                  royaltyBps: Number(onChainRoyalty || 0),
                  totalMinted: Number(onChainTotalMinted || 0),
                  format: meta.properties?.fileFormat || "STL",
                  fileSize: meta.properties?.fileSize || 0,
                  licenseType: meta.properties?.licenseType || "ERC-1155",
                  category: meta.properties?.category || "Pasatiempo y DIY",
                  originalFileName: meta.properties?.originalFileName || "",
                  modelCid: meta.modelCid || "",
                  modelUrl: meta.modelGatewayUrl || "",
                  photos: meta.photoGatewayUrls || [],
                  metadataUri: onChainUri,
                  color: "#6366F1",
                  isDemo: false,
                });
              }
            }
          } catch (readErr) {
            console.error("[ModelDetail] Error al consultar diseño en Soneium Minato RPC:", readErr);
          }
        }
      } catch (err) {
        console.error("[ModelDetail] Error en verifyContractAndMetadata:", err);
      } finally {
        if (!isCancelled) setIsLoadingChain(false);
      }
    }

    verifyContractAndMetadata();

    return () => {
      isCancelled = true;
    };
  }, [id, isModerated, catalogModel, publicClient, isContractDeployed, contractAddress, address]);

  const isOwned = Boolean(model?.isUnlocked || hasErc1155Balance);
  const isThisBuying = Boolean(isBuying && model && buyingTokenId === model.tokenId);
  const isThisDownloading = Boolean(model && isDownloadingId === model.tokenId);

  // Recolectar y resolver todas las fotos reales desde IPFS (descartando blob: expirados) con useMemo
  // Ejecutado incondicionalmente arriba para cumplir estrictamente las Reglas de Hooks de React
  const resolvedPhotos = useMemo(() => {
    if (!model) return [];
    const rawPhotoSources =
      (Array.isArray(model.photos) && model.photos.length > 0
        ? model.photos
        : null) ||
      (Array.isArray(model.photoGatewayUrls) && model.photoGatewayUrls.length > 0
        ? model.photoGatewayUrls
        : null) ||
      (Array.isArray(model.photoUris) && model.photoUris.length > 0
        ? model.photoUris
        : null) ||
      (Array.isArray(model.photoCids) && model.photoCids.length > 0
        ? model.photoCids
        : null) ||
      (model.image ? [model.image] : []);

    return rawPhotoSources
      .map((item) => {
        const primaryUrl = resolveIpfsUrl(item);
        const fallbacks = getFallbackIpfsGatewayUrls(item);
        return {
          raw: item,
          primaryUrl,
          fallbacks,
          urls: [primaryUrl, ...fallbacks].filter(Boolean),
        };
      })
      .filter((entry) => Boolean(entry.primaryUrl));
  }, [
    model?.photos,
    model?.photoGatewayUrls,
    model?.photoUris,
    model?.photoCids,
    model?.image,
  ]);

  const hasPhotos = resolvedPhotos.length > 0;
  const safeActiveIdx =
    activePhotoIdx < resolvedPhotos.length ? activePhotoIdx : 0;
  const activePhotoEntry = resolvedPhotos[safeActiveIdx] || null;
  const activePhotoState = photoStates[safeActiveIdx] || { stage: 0, loaded: false };
  const activeStage = activePhotoState.stage;
  const isActiveLoaded = Boolean(activePhotoState.loaded);
  const activeMaxStages = activePhotoEntry?.urls?.length || 1;
  const isActiveFailed = hasPhotos && activeStage >= activeMaxStages;
  const activeDisplayUrl =
    activePhotoEntry?.urls && activeStage < activePhotoEntry.urls.length
      ? activePhotoEntry.urls[activeStage]
      : "";

  const handlePhotoLoad = useCallback((idx, loadedUrl, loadedStage) => {
    if (loadedUrl) {
      globalLoadedPhotosCache.add(loadedUrl);
    }
    setPhotoStates((prev) => {
      const current = prev[idx] || { stage: 0, loaded: false };
      if (typeof loadedStage === "number" && current.stage !== loadedStage) {
        return prev;
      }
      if (current.loaded) return prev;
      return { ...prev, [idx]: { stage: current.stage, loaded: true } };
    });
  }, []);

  const handlePhotoError = useCallback((idx, entry, failedStage) => {
    const maxStages = entry?.urls?.length || 1;
    setPhotoStates((prev) => {
      const current = prev[idx] || { stage: 0, loaded: false };
      if (current.loaded) return prev;
      if (typeof failedStage === "number" && current.stage !== failedStage) {
        return prev;
      }
      if (current.stage < maxStages - 1) {
        return { ...prev, [idx]: { stage: current.stage + 1, loaded: false } };
      }
      return { ...prev, [idx]: { stage: maxStages, loaded: false } };
    });
  }, []);

  // Verificación reactiva de caché y fallback automático entre gateways IPFS si el actual tarda
  useEffect(() => {
    if (!activeDisplayUrl || isActiveLoaded) return;

    // 1. Si la URL ya se cargó en la sesión, marcar de inmediato (0 ms de spinner)
    if (globalLoadedPhotosCache.has(activeDisplayUrl)) {
      handlePhotoLoad(safeActiveIdx, activeDisplayUrl, activeStage);
      return;
    }

    // 2. Si el elemento img ya completó la carga por caché del navegador
    if (imgRef.current && imgRef.current.complete && imgRef.current.naturalWidth > 0) {
      handlePhotoLoad(safeActiveIdx, activeDisplayUrl, activeStage);
      return;
    }

    // 3. Fallback automático: si el gateway actual queda pendiente, alternar al siguiente gateway IPFS
    const timer = setTimeout(() => {
      handlePhotoError(safeActiveIdx, activePhotoEntry, activeStage);
    }, 3500);

    return () => clearTimeout(timer);
  }, [
    activeDisplayUrl,
    safeActiveIdx,
    activeStage,
    isActiveLoaded,
    handlePhotoLoad,
    handlePhotoError,
    activePhotoEntry,
  ]);

  // Si la imagen inicial falla en todos los gateways pero hay otras miniaturas válidas, mostrar la primera disponible
  useEffect(() => {
    if (
      !hasPhotos ||
      !isActiveFailed ||
      userSelectedPhotoRef.current ||
      resolvedPhotos.length <= 1
    ) {
      return;
    }

    const firstLoadedIdx = resolvedPhotos.findIndex((entry, idx) => {
      if (idx === safeActiveIdx) return false;
      const st = photoStates[idx] || { stage: 0, loaded: false };
      const maxStages = entry?.urls?.length || 1;
      return st.loaded && st.stage < maxStages;
    });

    if (firstLoadedIdx !== -1) {
      setActivePhotoIdx(firstLoadedIdx);
      return;
    }

    const firstPendingIdx = resolvedPhotos.findIndex((entry, idx) => {
      if (idx === safeActiveIdx) return false;
      const st = photoStates[idx] || { stage: 0, loaded: false };
      const maxStages = entry?.urls?.length || 1;
      return st.stage < maxStages;
    });

    if (firstPendingIdx !== -1) {
      setActivePhotoIdx(firstPendingIdx);
    }
  }, [hasPhotos, isActiveFailed, resolvedPhotos, photoStates, safeActiveIdx]);

  if (isModerated) {
    return (
      <div className="space-y-6">
        <button
          type="button"
          onClick={() => navigate("/")}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gray-900 hover:bg-gray-800 text-gray-300 hover:text-white text-xs sm:text-sm font-medium transition shadow-md"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{t("detail.backToMarket")}</span>
        </button>

        <div className="rounded-2xl bg-gray-900 border border-gray-800 p-10 sm:p-14 text-center space-y-5 shadow-xl max-w-2xl mx-auto">
          <div className="w-14 h-14 rounded-2xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center mx-auto text-rose-400">
            <Flag className="w-7 h-7" />
          </div>
          <div className="space-y-2">
            <h2 className="text-lg sm:text-xl font-bold text-white">
              Este modelo no está disponible o fue retirado del marketplace
            </h2>
            <p className="text-xs sm:text-sm text-gray-400 max-w-md mx-auto leading-relaxed">
              {t("detail.moderatedHint", {
                defaultValue:
                  "El acceso a los archivos 3D y la compra de licencias para este diseño han sido deshabilitados.",
              })}
            </p>
          </div>
          <div className="pt-2">
            <button
              type="button"
              onClick={() => navigate("/")}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs sm:text-sm font-semibold shadow-lg shadow-indigo-600/25 transition"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>
                {t("detail.backToHome", { defaultValue: "Volver al inicio" })}
              </span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (isLoadingChain && !model) {
    return (
      <div className="rounded-2xl bg-gray-900 p-12 text-center space-y-4 shadow-lg">
        <div className="w-8 h-8 border-2 border-indigo-400 border-t-transparent rounded-full animate-spin mx-auto" />
        <p className="text-sm text-gray-300">
          {t("detail.loadingChain", { id })}
        </p>
      </div>
    );
  }

  if (!model) {
    return (
      <div className="space-y-6">
        <button
          type="button"
          onClick={() => navigate("/")}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gray-900 hover:bg-gray-800 text-gray-300 hover:text-white text-xs sm:text-sm font-medium transition shadow-md"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{t("detail.backToMarket")}</span>
        </button>

        <div className="rounded-2xl bg-gray-900 p-12 text-center space-y-3 shadow-lg">
          <h2 className="text-lg font-bold text-white">
            {t("detail.notFoundTitle", { id })}
          </h2>
          <p className="text-xs sm:text-sm text-gray-400 max-w-md mx-auto">
            {t("detail.notFoundHint")}
          </p>
        </div>
      </div>
    );
  }

  const fileSizeBadge = formatFileSize(model);

  const unitPrice = parseFloat(model.priceEth) || 0;
  const totalAmount = unitPrice * licenseAmount;
  const totalPrice = formatEthDisplay(totalAmount);
  const creatorProceeds = formatEthDisplay(totalAmount * 0.975);
  const marketplaceFee = formatEthDisplay(totalAmount * 0.025);
  const unitPriceUsd = formatUsd(unitPrice);
  const totalPriceUsd = formatUsd(totalAmount);

  const handleReportCopyright = () => {
    toast(
      t("detail.reportToast"),
      {
        icon: "🚩",
        duration: 6500,
        style: {
          background: "#18181b",
          color: "#f43f5e",
          border: "1px solid rgba(244, 63, 94, 0.25)",
          padding: "12px 16px",
          fontSize: "12px",
          lineHeight: "1.4",
          maxWidth: "440px",
          boxShadow: "0 10px 25px -5px rgba(0, 0, 0, 0.5)",
        },
      }
    );
  };

  const ipfsAndReportSection = (
    <>
      {/* Información técnica de almacenamiento IPFS */}
      {model.modelCid && (
        <div className="p-3.5 rounded-xl bg-gray-950/70 text-xs space-y-1.5">
          <div className="flex items-center justify-between text-gray-400">
            <span className="flex items-center gap-1.5">
              <FileCode2 className="w-3.5 h-3.5 text-indigo-400" />
              <span>{t("detail.cidLabel")}</span>
            </span>
            <a
              href={resolveIpfsUrl(model.modelCid)}
              target="_blank"
              rel="noreferrer"
              className="text-indigo-400 hover:underline inline-flex items-center gap-1"
            >
              <span>{t("detail.viewGateway")}</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
          <p className="font-mono text-[11px] text-gray-300 truncate">
            {model.modelCid}
          </p>
        </div>
      )}

      {/* Botón sutil de reporte de Copyright y Slashing */}
      <div className="pt-1 text-center">
        <button
          type="button"
          onClick={handleReportCopyright}
          className="inline-flex items-center gap-1.5 text-xs text-gray-500 hover:text-rose-400 transition-colors py-1 px-2.5 rounded-lg hover:bg-rose-500/10 group"
          title={t("detail.reportTitle")}
        >
          <Flag className="w-3.5 h-3.5 text-gray-500 group-hover:text-rose-400 transition-colors" />
          <span>{t("detail.reportCopyright")}</span>
        </button>
      </div>
    </>
  );

  return (
    <div className="space-y-6">
      {/* Botón superior izquierdo: Volver al Marketplace */}
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => {
            if (window.history.state && window.history.state.idx > 0) {
              navigate(-1);
            } else {
              navigate("/");
            }
          }}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gray-900 hover:bg-gray-800 text-gray-300 hover:text-white text-xs sm:text-sm font-medium transition shadow-md"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{t("detail.backToMarket")}</span>
        </button>

        <span className="text-xs text-gray-500 font-mono">
          Token ID #{model.tokenId}
        </span>
      </div>

      {/* Layout Principal de Dos Columnas (Desktop: 7/5 con derecha sticky; Móvil: Galería -> Ficha+CTA -> Descripción -> CID) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
        {/* COLUMNA IZQUIERDA ARRIBA (order-1): Contenedor grande para el Visor 3D y Fotos */}
        <div className="order-1 lg:col-span-7 lg:col-start-1 lg:row-start-1 rounded-2xl bg-gray-900 p-4 sm:p-6 shadow-xl space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 bg-gray-950 p-1 rounded-xl text-xs">
              {hasPhotos && (
                <button
                  type="button"
                  onClick={() => setViewMode("photos")}
                  className={`px-3.5 py-1.5 rounded-lg font-semibold transition flex items-center gap-1.5 ${
                    viewMode === "photos"
                      ? "bg-cyan-600 text-white shadow-md"
                      : "text-gray-400 hover:text-white"
                  }`}
                >
                  <Camera className="w-4 h-4" />
                  <span>
                    {t("detail.realPhotos", { count: resolvedPhotos.length })}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setViewMode("3d")}
                className={`px-3.5 py-1.5 rounded-lg font-semibold transition flex items-center gap-1.5 ${
                  viewMode === "3d"
                    ? "bg-indigo-600 text-white shadow-md"
                    : "text-gray-400 hover:text-white"
                }`}
              >
                <Box className="w-4 h-4" />
                <span>{t("detail.interactiveViewer")}</span>
              </button>
            </div>

            <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-gray-950 text-[11px] text-gray-400">
              <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
              <span>{t("detail.freeOrbit")}</span>
            </span>
          </div>

          {viewMode === "photos" && hasPhotos ? (
            <div className="space-y-3">
              <div className="relative h-[400px] sm:h-[500px] rounded-2xl overflow-hidden bg-gray-950 flex items-center justify-center">
                {activeStage < (activePhotoEntry?.urls?.length || 1) && activeDisplayUrl ? (
                  <>
                    {!isActiveLoaded && (
                      <div className="absolute inset-0 bg-gray-950/80 flex flex-col items-center justify-center gap-2 z-10">
                        <div className="w-8 h-8 border-2 border-cyan-400 border-t-transparent rounded-full animate-spin" />
                        <span className="text-xs text-gray-400">
                          {t("detail.loadingImage", { defaultValue: "Cargando imagen desde IPFS..." })}
                        </span>
                      </div>
                    )}
                    <img
                      ref={imgRef}
                      key={`${safeActiveIdx}-${activeDisplayUrl}`}
                      src={activeDisplayUrl}
                      alt={model.title}
                      loading="lazy"
                      onLoad={() =>
                        handlePhotoLoad(safeActiveIdx, activeDisplayUrl, activeStage)
                      }
                      onError={() =>
                        handlePhotoError(safeActiveIdx, activePhotoEntry, activeStage)
                      }
                      className={`max-h-full max-w-full object-contain transition-opacity duration-300 ${
                        isActiveLoaded ? "opacity-100" : "opacity-0"
                      }`}
                    />
                  </>
                ) : (
                  <div className="flex flex-col items-center justify-center p-8 text-center space-y-3 max-w-sm">
                    <div className="w-12 h-12 rounded-2xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400">
                      <Camera className="w-6 h-6" />
                    </div>
                    <h4 className="text-sm font-bold text-white">
                      {model.title}
                    </h4>
                    <p className="text-xs text-gray-400 leading-relaxed">
                      {t("detail.imagePropagating", {
                        defaultValue:
                          "La imagen se está propagando en la red IPFS o el gateway tardó en responder.",
                      })}
                    </p>
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setPhotoStates((prev) => ({
                            ...prev,
                            [safeActiveIdx]: { stage: 0, loaded: false },
                          }));
                        }}
                        className="px-3.5 py-1.5 rounded-xl bg-gray-800 hover:bg-gray-700 text-gray-200 text-xs font-semibold transition"
                      >
                        {t("detail.retryImage", { defaultValue: "Reintentar carga" })}
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode("3d")}
                        className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition flex items-center gap-1.5"
                      >
                        <Box className="w-3.5 h-3.5" />
                        <span>{t("detail.viewIn3D", { defaultValue: "Ver en 3D" })}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {resolvedPhotos.length > 1 && (
                <div className="flex items-center justify-center gap-2.5">
                  {resolvedPhotos.map((entry, idx) => {
                    const thumbState = photoStates[idx] || { stage: 0, loaded: false };
                    const thumbStage = thumbState.stage;
                    const thumbUrl =
                      entry.urls && thumbStage < entry.urls.length
                        ? entry.urls[thumbStage]
                        : entry.primaryUrl;
                    const isThumbFailed = thumbStage >= (entry.urls?.length || 1);
                    return (
                      <button
                        key={`photo-thumb-${idx}-${entry.primaryUrl || idx}`}
                        type="button"
                        onClick={() => {
                          userSelectedPhotoRef.current = true;
                          setActivePhotoIdx(idx);
                        }}
                        className={`w-16 h-16 rounded-xl overflow-hidden bg-gray-950 transition ${
                          idx === safeActiveIdx
                            ? "ring-2 ring-cyan-400 scale-105"
                            : "opacity-60 hover:opacity-100"
                        }`}
                      >
                        {!isThumbFailed ? (
                          <img
                            key={`thumb-img-${idx}-${thumbUrl}`}
                            src={thumbUrl}
                            alt={`${model.title} ${idx + 1}`}
                            loading="lazy"
                            onLoad={() =>
                              handlePhotoLoad(idx, thumbUrl, thumbStage)
                            }
                            onError={() =>
                              handlePhotoError(idx, entry, thumbStage)
                            }
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-gray-500">
                            <Camera className="w-4 h-4" />
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <ModelViewer
              modelFile={model.modelFile}
              modelUrl={resolveIpfsUrl(model.modelCid || model.modelUrl) || model.modelUrl}
              presetFallback={model.presetFallback || "torusKnot"}
              initialColor={model.color || "#6366F1"}
              autoRotate={true}
              compact={false}
              heightClass="h-[400px] sm:h-[500px]"
            />
          )}
        </div>

        {/* COLUMNA DERECHA (order-2, sticky en desktop): Ficha técnica + PRINT PROFILE + Compra/Descarga + CID (desktop) */}
        <div className="order-2 lg:col-span-5 lg:col-start-8 lg:row-start-1 lg:row-span-2 lg:sticky lg:top-24 rounded-2xl bg-gray-900 p-6 sm:p-8 shadow-xl flex flex-col space-y-6">
          <div className="space-y-5">
            {/* 1. Badges con Metadatos (formato, tamaño, categoría, licencia) */}
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-3 py-1 rounded-lg bg-indigo-500/20 text-indigo-300 text-xs font-bold">
                .{model.format || "STL"}
              </span>
              <span className="px-3 py-1 rounded-lg bg-gray-800 text-indigo-200 text-xs font-medium">
                {model.licenseType || "ERC-1155"}
              </span>
              {fileSizeBadge && (
                <span className="px-3 py-1 rounded-lg bg-gray-800 text-gray-300 text-xs font-mono">
                  {fileSizeBadge}
                </span>
              )}
              {model.category && (
                <span className="px-3 py-1 rounded-lg bg-gray-800 text-gray-300 text-xs">
                  {model.category}
                </span>
              )}
              {isOwned && (
                <span className="px-3 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 text-xs font-semibold flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{t("detail.licenseInWallet")}</span>
                </span>
              )}
            </div>

            {/* 2. Título del Modelo ocupando el ancho completo */}
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white leading-tight w-full break-words">
              {model.title}
            </h1>

            {/* 3. Fila de Acciones de Interacción (Like + Guardar) debajo del título y arriba de Created by */}
            <div className="flex items-center gap-2.5 pt-0.5">
              <button
                type="button"
                onClick={handleToggleLike}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition border ${
                  isLiked
                    ? "bg-rose-500/20 border-rose-500/50 text-rose-300 shadow-sm shadow-rose-500/20"
                    : "bg-gray-800/80 border-gray-700/80 text-gray-300 hover:text-white hover:border-gray-600"
                }`}
                title={isLiked ? t("detail.liked") : t("detail.like")}
              >
                <Heart
                  className={`w-4 h-4 transition-transform ${
                    isLiked ? "fill-rose-500 text-rose-500 scale-110" : "text-gray-400"
                  }`}
                />
                <span>{isLiked ? t("detail.liked") : t("detail.like")}</span>
                <span className="px-1.5 py-0.5 rounded-md bg-gray-950/70 font-mono text-[11px] text-gray-200">
                  {likesCount}
                </span>
              </button>

              <button
                type="button"
                onClick={handleToggleSave}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition border ${
                  isSaved
                    ? "bg-amber-500/20 border-amber-500/50 text-amber-300 shadow-sm shadow-amber-500/20"
                    : "bg-gray-800/80 border-gray-700/80 text-gray-300 hover:text-white hover:border-gray-600"
                }`}
                title={isSaved ? t("detail.saved") : t("detail.save")}
              >
                {isSaved ? (
                  <BookmarkCheck className="w-4 h-4 text-amber-400" />
                ) : (
                  <Bookmark className="w-4 h-4 text-gray-400" />
                )}
                <span>{isSaved ? t("detail.saved") : t("detail.save")}</span>
              </button>
            </div>

            {/* 4. Enlace Clickeable a la Wallet del Creador y Royalties */}
            <div className="flex items-center justify-between p-3.5 rounded-xl bg-gray-950/70">
              <div className="text-xs text-gray-400">
                <span>{t("detail.createdBy")} </span>
                <Link
                  to={`/creator/${encodeURIComponent(
                    model.creatorAddress || model.author || ""
                  )}`}
                  className="text-gray-200 hover:text-blue-400 hover:underline font-mono font-semibold transition ml-1"
                >
                  {model.author}
                </Link>
              </div>
              <span className="text-[11px] text-gray-400">
                {t("detail.royalties", { percent: ((model.royaltyBps || 500) / 100).toFixed(1) })}
              </span>
            </div>

            {/* Especificaciones de Perfil de Impresión */}
            <div className="p-4 rounded-xl bg-gray-950/70 border border-gray-800/80 space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-indigo-400">
                <Layers className="w-3.5 h-3.5" />
                <span>{t("detail.printProfile")}</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-1 text-xs">
                <div className="bg-gray-900/90 p-2.5 rounded-lg border border-gray-800">
                  <span className="text-[11px] text-gray-400 block">{t("detail.layerHeight")}</span>
                  <span className="font-mono font-bold text-white text-sm">
                    {model.layerHeight || model.printSettings?.layerHeight || "0.20 mm"}
                  </span>
                </div>
                <div className="bg-gray-900/90 p-2.5 rounded-lg border border-gray-800">
                  <span className="text-[11px] text-gray-400 block">{t("detail.infill")}</span>
                  <span className="font-mono font-bold text-cyan-400 text-sm">
                    {model.printSettings?.infill || "20%"}
                  </span>
                </div>
                <div className="bg-gray-900/90 p-2.5 rounded-lg border border-gray-800 col-span-2 sm:col-span-1">
                  <span className="text-[11px] text-gray-400 block">Formato 3D</span>
                  <span className="font-mono font-bold text-amber-400 text-sm">.{model.format || "STL"}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Bloque Destacado: Precio + Botón de Comprar o Descargar (o Modo Web2 pending_onchain) */}
          {model.onchainStatus === "pending_onchain" ? (
            <div className="rounded-2xl bg-gray-950 p-5 space-y-4 shadow-inner border border-cyan-500/25">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-cyan-500/15 border border-cyan-500/35 text-[11px] font-semibold text-cyan-300">
                  <span>{t("web2Upload.web2SuccessBadge")}</span>
                </span>
                <span className="text-xs font-mono text-gray-400">
                  {model.accessMode === "personal_free"
                    ? t("web2Upload.personalFreeTitle")
                    : t("web2Upload.previewOnlyTitle")}
                </span>
              </div>

              {model.accessMode === "personal_free" ? (
                <div className="space-y-3">
                  <div className="p-3 rounded-xl bg-amber-950/40 border border-amber-500/40 text-xs text-amber-200 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                    <span>{t("web2Upload.personalFreeWarning")}</span>
                  </div>
                  <button
                    type="button"
                    disabled={isThisDownloading}
                    onClick={() => onDownload?.(model)}
                    className="w-full py-3.5 px-6 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-semibold text-sm shadow-lg shadow-emerald-600/25 transition flex items-center justify-center gap-2"
                  >
                    <Download className="w-4 h-4" />
                    <span>{t("detail.downloadFile", { format: model.format || "STL" })}</span>
                  </button>
                </div>
              ) : (
                <div className="p-3.5 rounded-xl bg-gray-900/90 border border-gray-800 text-xs text-gray-300 leading-relaxed">
                  {t("web2Upload.previewOnlyDesc")}
                </div>
              )}
            </div>
          ) : (
          <div className="rounded-2xl bg-gray-950 p-5 space-y-4 shadow-inner">
            <div className="flex items-baseline justify-between">
              <div>
                <span className="text-xs text-gray-400 block">
                  {t("detail.priceLabel")}
                </span>
                <span className="text-2xl sm:text-3xl font-extrabold text-white block">
                  {model.priceEth} ETH
                </span>
                {unitPriceUsd && (
                  <span className="text-xs font-mono text-gray-400 block mt-0.5">
                    {unitPriceUsd}
                  </span>
                )}
              </div>
              <span className="text-xs text-gray-400">
                {t("detail.licensesMinted", { count: model.totalMinted || 1 })}
              </span>
            </div>

            {isOwned ? (
              <div className="space-y-3 pt-1">
                <div className="p-3 rounded-xl bg-emerald-950/50 text-xs text-emerald-200 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>
                    {t("detail.ownedNotice")}
                  </span>
                </div>

                <button
                  type="button"
                  disabled={isThisDownloading}
                  onClick={() => onDownload?.(model)}
                  className="w-full py-3.5 px-6 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 disabled:cursor-not-allowed text-white font-semibold text-sm shadow-lg shadow-emerald-600/25 transition flex items-center justify-center gap-2"
                >
                  {isThisDownloading ? (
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
                      <Download className="w-4 h-4" />
                      <span>{t("detail.downloadFile", { format: model.format || "STL" })}</span>
                    </>
                  )}
                </button>
              </div>
            ) : (
              <div className="space-y-4 pt-1">
                <div className="flex items-center justify-between">
                  <label className="text-xs text-gray-300">
                    {t("detail.quantityToBuy")}
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="50"
                    value={licenseAmount}
                    onChange={(e) =>
                      setLicenseAmount(
                        Math.max(1, Number(e.target.value) || 1)
                      )
                    }
                    className="w-20 px-2.5 py-1.5 rounded-lg bg-gray-900 text-white text-sm text-center focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                  />
                </div>

                <div className="p-3 rounded-xl bg-gray-900/90 text-xs space-y-1">
                  <div className="flex justify-between gap-2 font-semibold text-white">
                    <span>{t("detail.totalToPay")}</span>
                    <span className="text-right">
                      {totalPrice} ETH
                      {totalPriceUsd ? (
                        <span className="text-[11px] font-mono font-normal text-gray-400 ml-1.5">
                          ({totalPriceUsd})
                        </span>
                      ) : null}
                    </span>
                  </div>
                  <div className="flex justify-between text-emerald-400/90 text-[11px]">
                    <span>{t("detail.creatorProceeds")}</span>
                    <span>{creatorProceeds} ETH</span>
                  </div>
                  <div className="flex justify-between text-indigo-400/90 text-[11px]">
                    <span>{t("detail.treasuryFee")}</span>
                    <span>{marketplaceFee} ETH</span>
                  </div>
                </div>

                {isWrongNetwork ? (
                  <div className="space-y-2.5 p-3.5 rounded-2xl bg-amber-950/40 border border-amber-500/40">
                    <div className="flex items-center gap-2 text-amber-300 text-xs font-semibold">
                      <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" />
                      <span>{t("wallet.wrongNetworkTitle")}</span>
                    </div>
                    <p className="text-[11px] text-amber-200/90 leading-relaxed">
                      {t("wallet.wrongNetworkBanner")}
                    </p>
                    <button
                      type="button"
                      onClick={() => onBuy?.(model, licenseAmount)}
                      className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-amber-600 to-rose-600 hover:from-amber-500 hover:to-rose-500 text-white font-semibold text-xs sm:text-sm shadow-md transition flex items-center justify-center gap-2"
                    >
                      <RefreshCw className="w-4 h-4" />
                      <span>{t("wallet.switchNetworkToBuy")}</span>
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={isThisBuying}
                    onClick={() => onBuy?.(model, licenseAmount)}
                    className="w-full py-3.5 px-6 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 disabled:cursor-not-allowed text-white font-semibold text-sm shadow-lg shadow-indigo-600/25 transition flex items-center justify-center gap-2"
                  >
                    {isThisBuying ? (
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
                        <ShoppingBag className="w-4 h-4" />
                        <span>{t("card.buyPrice", { price: totalPrice })}</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            )}
          </div>
          )}

          {/* CID IPFS + Reporte de Copyright en Desktop (debajo de Compra/Descarga) */}
          <div className="hidden lg:block space-y-4">
            {ipfsAndReportSection}
          </div>
        </div>

        {/* COLUMNA IZQUIERDA ABAJO (order-3): Descripción Completa del Modelo debajo de la Galería */}
        <div className="order-3 lg:col-span-7 lg:col-start-1 lg:row-start-2 rounded-2xl bg-gray-900 p-6 sm:p-8 shadow-xl space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400">
            {t("detail.descriptionTitle")}
          </h3>
          <p className="text-sm text-gray-300 leading-relaxed whitespace-pre-line">
            {model.description}
          </p>
        </div>

        {/* CID IPFS + Reporte de Copyright en Mobile (order-4, debajo de la Descripción) */}
        <div className="order-4 lg:hidden rounded-2xl bg-gray-900 p-5 shadow-xl space-y-4">
          {ipfsAndReportSection}
        </div>
      </div>
    </div>
  );
}
