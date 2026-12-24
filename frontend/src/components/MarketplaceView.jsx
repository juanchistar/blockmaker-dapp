import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { Routes, Route } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  useAccount,
  useReadContract,
  useWriteContract,
  usePublicClient,
  useChainId,
  useSwitchChain,
} from "wagmi";
import { parseEther, formatEther } from "viem";
import toast from "react-hot-toast";
import {
  ShoppingBag,
  Sparkles,
  ExternalLink,
  CheckCircle2,
  Layers,
  X,
  Cuboid,
  Download,
  Camera,
  Box,
  FolderCheck,
  Info,
  SearchX,
  RotateCcw,
  AlertTriangle,
  RefreshCw,
} from "lucide-react";
import ModelViewer from "./ModelViewer";
import ModelCard from "./ModelCard";
import CreatorProfile from "./CreatorProfile";
import ModelDetail from "./ModelDetail";
import SoneiumLogoBanner3D from "./SoneiumLogoBanner3D";
import ErrorBoundary from "./ErrorBoundary";
import {
  CONTRACT_ADDRESS,
  DESIGN_REGISTRY_ABI,
  isValidContractAddress,
  publicSoneiumClient,
} from "../config/contract";
import {
  fetchMetadataFromIPFS,
  resolveIpfsUrl,
  downloadPurchased3DFile,
} from "../services/pinataService";
import {
  recordInspectedModel,
  recordModelDownload,
} from "../services/questsTracker";
import { getPresetStlUrl } from "../utils/stlGenerator";
import { isTokenHidden } from "../utils/moderation";
import { soneiumMinato } from "../config/wagmi";
import { syncLeaderboardActivity } from "../services/leaderboardSync";
import {
  switchToSoneiumMinato,
  SONEIUM_MINATO_CHAIN_ID,
} from "../utils/networkSwitch";
import { isModelSaved } from "../services/interactionsService";

const MARKETPLACE_CATEGORIES = [
  "Para usted",
  "Tendencia",
  "Guardados",
  "Hogar",
  "Juguetes y juegos",
  "Herramientas",
  "Pasatiempo y DIY",
  "Arte",
];

// Modelos mock/demo eliminados para mostrar exclusivamente los modelos reales del contrato on-chain
const FEATURED_DESIGNS = [];

function getStoredPurchasesKey(walletAddress) {
  return `blockmaker_purchased_tokens_${(walletAddress || "guest").toLowerCase()}`;
}

const CATEGORY_KEY_MAP = {
  "Para usted": "mint.categories.forYou",
  Tendencia: "mint.categories.trending",
  Guardados: "mint.categories.saved",
  Hogar: "mint.categories.home",
  "Juguetes y juegos": "mint.categories.toys",
  Herramientas: "mint.categories.tools",
  "Pasatiempo y DIY": "mint.categories.diy",
  Arte: "mint.categories.art",
};

export default function MarketplaceView({
  contractAddress = CONTRACT_ADDRESS,
  localMintedDesigns = [],
  onlyOwned = false,
  showHero = true,
  searchQuery = "",
  onSearchChange,
  selectedCategory: propSelectedCategory,
  onSelectCategory,
  selectedCreator = null,
  onSelectCreator,
  onBackFromCreator,
  onSwitchToMint,
}) {
  const { t } = useTranslation();
  const isContractDeployed = isValidContractAddress(contractAddress);
  const { address, isConnected } = useAccount();
  const chainId = useChainId();
  const { switchChainAsync } = useSwitchChain();
  const isWrongNetwork = Boolean(
    isConnected && chainId && chainId !== SONEIUM_MINATO_CHAIN_ID
  );
  const publicClient = usePublicClient({ chainId: soneiumMinato.id });

  // Soporta estado controlado desde App.jsx o estado local de respaldo
  const [localCategory, setLocalCategory] = useState("Para usted");
  const selectedCategory = propSelectedCategory ?? localCategory;
  const handleCategoryChange = (cat) => {
    if (onSelectCategory) {
      onSelectCategory(cat);
    } else {
      setLocalCategory(cat);
    }
  };

  const [favTick, setFavTick] = useState(0);
  useEffect(() => {
    const handleFavUpdated = () => setFavTick((t) => t + 1);
    window.addEventListener("blockmaker_favorites_updated", handleFavUpdated);
    return () => window.removeEventListener("blockmaker_favorites_updated", handleFavUpdated);
  }, []);

  const [showTechTooltip, setShowTechTooltip] = useState(false);

  const [selectedDesign, setSelectedDesign] = useState(null);
  const [modalViewMode, setModalViewMode] = useState("3d");
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);

  const [licenseAmount, setLicenseAmount] = useState(1);
  const [onChainDesignsData, setOnChainDesignsData] = useState([]);
  const [isLoadingOnChain, setIsLoadingOnChain] = useState(true);
  const [onChainItems, setOnChainItems] = useState([]);
  const [ownedTokenIds, setOwnedTokenIds] = useState({});
  const [isBuying, setIsBuying] = useState(false);
  const [buyingTokenId, setBuyingTokenId] = useState(null);
  const [purchaseNotice, setPurchaseNotice] = useState(null);
  const [isDownloadingId, setIsDownloadingId] = useState(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(getStoredPurchasesKey(address));
      if (raw) {
        setOwnedTokenIds(JSON.parse(raw));
      } else {
        setOwnedTokenIds({});
      }
    } catch {
      setOwnedTokenIds({});
    }
  }, [address]);

  const markTokenAsOwned = (tokenId) => {
    setOwnedTokenIds((prev) => {
      const updated = { ...prev, [String(tokenId)]: true };
      try {
        localStorage.setItem(
          getStoredPurchasesKey(address),
          JSON.stringify(updated)
        );
      } catch {}
      return updated;
    });
  };

  // 1. Lectura robusta con cliente RPC público fijo (https://rpc.minato.soneium.org)
  const fetchDesignsFromRpc = useCallback(async () => {
    if (!isContractDeployed) {
      setIsLoadingOnChain(false);
      return;
    }
    try {
      setIsLoadingOnChain(true);
      const data = await publicSoneiumClient.readContract({
        address: contractAddress,
        abi: DESIGN_REGISTRY_ABI,
        functionName: "getAllDesigns",
      });
      if (Array.isArray(data)) {
        setOnChainDesignsData(data);
      }
    } catch (err) {
      console.warn(
        "[MarketplaceView] Error al leer getAllDesigns desde RPC público:",
        err
      );
    } finally {
      setIsLoadingOnChain(false);
    }
  }, [contractAddress, isContractDeployed]);

  useEffect(() => {
    fetchDesignsFromRpc();
  }, [fetchDesignsFromRpc]);

  const [active3DCardId, setActive3DCardId] = useState(null);
  const metadataCacheRef = useRef(new Map());

  // 2. Reactividad adicional con useReadContract de Wagmi (sin refetch en foco de ventana)
  const { data: rawDesigns, refetch } = useReadContract({
    address: contractAddress,
    abi: DESIGN_REGISTRY_ABI,
    functionName: "getAllDesigns",
    query: {
      enabled: isContractDeployed,
      refetchOnWindowFocus: false,
      staleTime: 5 * 60 * 1000,
    },
  });

  const { writeContractAsync, error: writeError } = useWriteContract();

  useEffect(() => {
    async function hydrateOnChainDesigns() {
      const source =
        onChainDesignsData.length > 0
          ? onChainDesignsData
          : Array.isArray(rawDesigns)
          ? rawDesigns
          : [];

      if (!source || source.length === 0) {
        setOnChainItems([]);
        return;
      }

      const resolved = await Promise.all(
        source
          .filter((d) => d.active)
          .map(async (d) => {
            let meta = metadataCacheRef.current.get(d.metadataURI);
            if (!meta) {
              try {
                meta = await fetchMetadataFromIPFS(d.metadataURI);
                if (meta && d.metadataURI) {
                  metadataCacheRef.current.set(d.metadataURI, meta);
                }
              } catch {
                meta = {
                  title: `Diseño 3D #${Number(d.tokenId)}`,
                  author: d.creator,
                };
              }
            }

            let hasOnChainBalance = false;
            if (address && isContractDeployed) {
              try {
                const bal = await publicSoneiumClient.readContract({
                  address: contractAddress,
                  abi: DESIGN_REGISTRY_ABI,
                  functionName: "balanceOf",
                  args: [address, BigInt(d.tokenId)],
                });
                hasOnChainBalance = Number(bal) > 0;
              } catch {}
            }

            const isCreator =
              address &&
              d.creator &&
              d.creator.toLowerCase() === address.toLowerCase();

            return {
              tokenId: Number(d.tokenId),
              title: meta.title || meta.name || `Diseño #${Number(d.tokenId)}`,
              author: meta.author || d.creator,
              creatorAddress: d.creator,
              description:
                meta.description || "Modelo 3D registrado en Soneium Minato.",
              rawPrice: d.price,
              priceEth: formatEther(d.price),
              royaltyBps: Number(d.royaltyBps),
              totalMinted: Number(d.totalMinted),
              format: meta.properties?.fileFormat || "STL",
              fileSize: meta.properties?.fileSize || 0,
              licenseType: meta.properties?.licenseType || "ERC-1155",
              category: meta.properties?.category || "Pasatiempo y DIY",
              trending: true,
              originalFileName: meta.properties?.originalFileName || "",
              modelCid: meta.modelCid || "",
              modelUrl: meta.modelGatewayUrl || "",
              photos: meta.photoGatewayUrls || [],
              metadataUri: d.metadataURI,
              color: "#6366F1",
              isDemo: false,
              ownedByCurrentUser: Boolean(hasOnChainBalance || isCreator),
            };
          })
      );
      setOnChainItems(resolved);
    }
    hydrateOnChainDesigns();
  }, [onChainDesignsData, rawDesigns, address, isContractDeployed, contractAddress]);

  // Array completo de modelos (models) combinando creaciones locales y contrato on-chain
  // Excluye cualquier modelo cuyo tokenId figure en VITE_HIDDEN_TOKENS
  const models = useMemo(() => {
    const onChainCids = new Set(
      onChainItems.map((i) => i.modelCid).filter(Boolean)
    );
    const filteredLocal = localMintedDesigns.filter(
      (l) => !l.modelCid || !onChainCids.has(l.modelCid)
    );

    return [...filteredLocal, ...onChainItems]
      .filter((d) => !isTokenHidden(d.tokenId ?? d.id))
      .map((d) => ({
        ...d,
        isUnlocked: Boolean(
          d.ownedByCurrentUser || ownedTokenIds[String(d.tokenId)]
        ),
      }));
  }, [localMintedDesigns, onChainItems, ownedTokenIds]);

  // Variable derivada filteredModels: filtra en tiempo real por searchQuery y selectedCategory
  const filteredModels = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase();

    return models.filter((model) => {
      // 0. Filtro de moderación (VITE_HIDDEN_TOKENS)
      if (isTokenHidden(model.tokenId ?? model.id)) {
        return false;
      }

      // 1. Filtro de sección "Mis Compras"
      if (onlyOwned && !model.isUnlocked) {
        return false;
      }

      // 2. Filtro por categoría seleccionada (selectedCategory)
      if (
        !onlyOwned &&
        selectedCategory &&
        selectedCategory !== "Todos" &&
        selectedCategory !== "Para usted"
      ) {
        if (selectedCategory === "Tendencia") {
          if (!model.trending && (model.totalMinted || 0) < 5) return false;
        } else if (selectedCategory === "Guardados") {
          const isSaved = isModelSaved(model.tokenId ?? model.id, address);
          if (!isSaved) return false;
        } else {
          const modelCategory = (
            model.category || "Pasatiempo y DIY"
          ).toLowerCase();
          if (modelCategory !== selectedCategory.toLowerCase()) {
            return false;
          }
        }
      }

      // 3. Filtro en tiempo real por texto de búsqueda (searchQuery en título, descripción, autor o formato)
      if (!normalizedQuery) return true;

      const matchesTitle = model.title?.toLowerCase().includes(normalizedQuery);
      const matchesDescription = model.description
        ?.toLowerCase()
        .includes(normalizedQuery);
      const matchesAuthor = model.author
        ?.toLowerCase()
        .includes(normalizedQuery);
      const matchesFormat = model.format
        ?.toLowerCase()
        .includes(normalizedQuery);

      return Boolean(
        matchesTitle || matchesDescription || matchesAuthor || matchesFormat
      );
    });
  }, [models, onlyOwned, selectedCategory, searchQuery, address, favTick]);

  const handleBuyLicense = async (design, amount = 1) => {
    setPurchaseNotice(null);

    // 1. Verificación obligatoria de conexión de wallet
    if (!isConnected || !address) {
      toast.error(t("market.connectToBuy"));
      return;
    }

    // 2. Verificación de contrato desplegado
    if (!isContractDeployed) {
      toast.error(t("market.contractNotConfigured"));
      return;
    }

    // 3. Verificación de modelo no simulado / demo
    if (design.isDemo) {
      toast.error(t("market.modelNotOnChain"));
      return;
    }

    const targetTokenId = design.tokenId ?? design.id;
    if (targetTokenId === undefined || targetTokenId === null) {
      toast.error(t("market.modelNotFound", { tokenId: "?" }));
      return;
    }

    const toastId = toast.loading(t("mint.waitingConfirmation"));
    setIsBuying(true);
    setBuyingTokenId(targetTokenId);

    try {
      // Si la wallet conectada está en otra red, forzar cambio antes de proseguir
      if (chainId !== SONEIUM_MINATO_CHAIN_ID) {
        toast.loading(t("wallet.switchingNetwork"), { id: toastId });
        try {
          await switchToSoneiumMinato({ switchChainAsync });
        } catch (switchErr) {
          toast.dismiss(toastId);
          setIsBuying(false);
          setBuyingTokenId(null);
          if (switchErr?.code !== 4001 && !switchErr?.message?.includes("rejected")) {
            toast.error(t("wallet.networkSwitchError"));
          }
          return;
        }
      }

      // 4. Verificación de existencia real y estado activo del diseño en el contrato usando RPC público fijo
      let pricePerUnit = null;

      try {
        const onChainDesign = await publicSoneiumClient.readContract({
          address: contractAddress,
          abi: DESIGN_REGISTRY_ABI,
          functionName: "designs",
          args: [BigInt(targetTokenId)],
        });

        const onChainPrice = onChainDesign?.price ?? onChainDesign?.[2];
        const onChainActive = onChainDesign?.active ?? onChainDesign?.[6];
        const onChainCreator = onChainDesign?.creator ?? onChainDesign?.[1];

        if (
          !onChainDesign ||
          !onChainActive ||
          !onChainCreator ||
          onChainCreator === "0x0000000000000000000000000000000000000000"
        ) {
          toast.error(
            t("market.modelNotFound", { tokenId: targetTokenId }),
            { id: toastId }
          );
          return;
        }

        pricePerUnit = onChainPrice;
      } catch (readErr) {
        console.error(
          "[MarketplaceView] Error al consultar designs(tokenId) en el contrato:",
          readErr
        );
        toast.error(
          t("market.modelNotFound", { tokenId: targetTokenId }),
          { id: toastId }
        );
        return;
      }

      if (!pricePerUnit) {
        pricePerUnit = design.rawPrice
          ? design.rawPrice
          : parseEther(String(design.priceEth || "0"));
      }

      const totalValueWei = pricePerUnit * BigInt(amount);

      if (totalValueWei <= 0n) {
        toast.error("El monto de compra debe ser mayor a 0 ETH.", {
          id: toastId,
        });
        return;
      }

      // 5. Apertura de MetaMask y firma de la transacción con gas en Soneium Minato
      toast.loading(t("mint.waitingWallet"), { id: toastId });

      const hash = await writeContractAsync({
        address: contractAddress,
        abi: DESIGN_REGISTRY_ABI,
        functionName: "buyDesign",
        args: [BigInt(targetTokenId), BigInt(amount)],
        value: totalValueWei,
      });

      // 6. Esperar la confirmación y minado del bloque en la red con RPC público fijo
      toast.loading(t("market.confirmingBlock"), { id: toastId });

      await publicSoneiumClient.waitForTransactionReceipt({ hash });

      // 7. Marcar como adquirido y actualizar datos on-chain
      markTokenAsOwned(targetTokenId);
      toast.success(t("mint.txSuccess"), { id: toastId });

      // Sincronizar compra (+50 puntos y +1 purchases_count) en la tabla leaderboard de Supabase
      if (address) {
        syncLeaderboardActivity({
          walletAddress: address,
          type: "purchase",
          points: 50,
          txHash: hash || null,
        });
      }
      setPurchaseNotice({
        type: "success",
        design: { ...design, tokenId: targetTokenId },
        txHash: hash,
        message: t("market.licenseAcquiredNotice", {
          format: design.format || "STL",
        }),
      });

      fetchDesignsFromRpc();
      refetch?.();
    } catch (err) {
      console.error("Error al comprar licencia en el contrato:", err);
      const isUserRejected =
        err?.message?.includes("User rejected") ||
        err?.message?.includes("User denied") ||
        err?.shortMessage?.includes("User rejected") ||
        err?.cause?.code === 4001;

      if (isUserRejected) {
        toast.error(t("mint.txCancelled"), { id: toastId });
      } else {
        const errorMsg =
          err?.shortMessage ||
          err?.message ||
          t("mint.txError");
        toast.error(errorMsg, { id: toastId });
      }
    } finally {
      setIsBuying(false);
      setBuyingTokenId(null);
    }
  };

  const handleDownloadFile = async (design) => {
    try {
      setIsDownloadingId(design.tokenId);
      const enriched = {
        ...design,
        modelUrl:
          design.modelUrl ||
          getPresetStlUrl(design.presetFallback || "torusKnot"),
      };
      const savedName = await downloadPurchased3DFile(enriched);

      // Registrar descarga real persistente para Quests de creadores
      const mId = design.tokenId ?? design.id;
      const creatorAddr = design.creatorAddress || design.author;
      recordModelDownload(mId, creatorAddr);

      toast.success(t("market.fileDownloaded", { name: savedName }));
    } catch (err) {
      toast.error(t("market.downloadError", { message: err.message }));
    } finally {
      setIsDownloadingId(null);
    }
  };

  const handleResetFilters = () => {
    handleCategoryChange("Para usted");
    onSearchChange?.("");
  };

  return (
    <div className="space-y-8">
      <Routes>
        <Route
          path="/model/:id"
          element={
            <ErrorBoundary>
              <ModelDetail
                models={models}
                contractAddress={contractAddress}
                isBuying={isBuying}
                buyingTokenId={buyingTokenId}
                isDownloadingId={isDownloadingId}
                onBuy={handleBuyLicense}
                onDownload={handleDownloadFile}
              />
            </ErrorBoundary>
          }
        />
        <Route
          path="/creator/:address"
          element={
            <ErrorBoundary>
              <CreatorProfile
                models={models}
                isBuying={isBuying}
                buyingTokenId={buyingTokenId}
                isDownloadingId={isDownloadingId}
                onBack={onBackFromCreator}
                onBuy={handleBuyLicense}
                onDownload={handleDownloadFile}
                onSelectCreator={onSelectCreator}
                onSwitchToMint={onSwitchToMint}
              />
            </ErrorBoundary>
          }
        />
        <Route
          path="*"
          element={
            selectedCreator ? (
              <ErrorBoundary>
                <CreatorProfile
                  creatorAddress={selectedCreator}
                  models={models}
                  isBuying={isBuying}
                  buyingTokenId={buyingTokenId}
                  isDownloadingId={isDownloadingId}
                  onBack={onBackFromCreator}
                  onBuy={handleBuyLicense}
                  onDownload={handleDownloadFile}
                  onSelectCreator={onSelectCreator}
                  onSwitchToMint={onSwitchToMint}
                />
              </ErrorBoundary>
            ) : (
              <>
      {/* Barra Superior de la Vista con Botón "Subir Modelo 3D" en la esquina superior derecha */}
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-white flex items-center gap-2.5">
            {onlyOwned ? (
              <>
                <FolderCheck className="w-5 h-5 text-emerald-400" />
                <span>{t("market.myPurchasesTitle")}</span>
              </>
            ) : (
              <>
                <Layers className="w-5 h-5 text-indigo-400" />
                <span>{t("market.exploreTitle")}</span>
              </>
            )}
          </h2>
        </div>

        <button
          type="button"
          onClick={onSwitchToMint}
          className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs sm:text-sm shadow-lg shadow-indigo-600/25 transition flex items-center gap-2 shrink-0"
        >
          <Cuboid className="w-4 h-4" />
          <span>{t("market.uploadModel")}</span>
        </button>
      </div>

      {/* 1. HERO SECTION SIMPLIFICADO (solo en Home "/", oculto en Marketplace "/marketplace") */}
      {onlyOwned ? (
        <div className="rounded-2xl bg-gradient-to-r from-emerald-950/50 via-gray-900 to-gray-900 p-7 sm:p-10 shadow-lg">
          <h1 className="text-2xl sm:text-3xl font-bold text-white">
            {t("market.libraryTitle", { count: filteredModels.length })}
          </h1>
          <p className="text-sm text-gray-300 mt-2 max-w-2xl leading-relaxed">
            {t("market.libraryDesc")}
          </p>
        </div>
      ) : showHero ? (
        <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-indigo-950/80 via-gray-900 to-gray-900 p-7 sm:p-10 shadow-lg border border-indigo-500/20">
          {/* Halo ambiental CSS ligero (reemplaza Canvas WebGL duplicado en el Hero) */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_78%_50%,rgba(99,102,241,0.18),transparent_60%)]"
          />

          {/* Ícono de información técnico discreto (Tooltip en esquina superior derecha del Hero) */}
          <div
            className="absolute top-5 right-5 z-20"
            onMouseEnter={() => setShowTechTooltip(true)}
            onMouseLeave={() => setShowTechTooltip(false)}
          >
            <button
              type="button"
              onClick={() => setShowTechTooltip((v) => !v)}
              aria-label={t("market.techArchitecture")}
              className="p-2 rounded-full bg-gray-800/80 hover:bg-gray-700 text-gray-400 hover:text-indigo-300 transition shadow-sm"
            >
              <Info className="w-4 h-4" />
            </button>

            {showTechTooltip && (
              <div className="absolute right-0 mt-2 w-72 sm:w-80 p-4 rounded-2xl bg-gray-900 border border-gray-800 shadow-2xl text-xs text-gray-300 space-y-2.5 z-30">
                <div className="font-semibold text-white flex items-center justify-between pb-1">
                  <span>{t("market.techArchitecture")}</span>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300">
                    Soneium Minato Testnet (1946)
                  </span>
                </div>
                <p className="leading-relaxed text-gray-400">
                  {t("market.techDesc")}
                </p>
                <div className="p-2.5 rounded-xl bg-gray-950/80 space-y-1 text-[11px]">
                  <div className="flex justify-between text-emerald-400">
                    <span>{t("market.creatorPayout")}</span>
                    <span className="font-semibold">97.5%</span>
                  </div>
                  <div className="flex justify-between text-indigo-400">
                    <span>{t("market.platformFee")}</span>
                    <span className="font-semibold">2.5%</span>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="relative z-10 flex flex-col md:flex-row items-center justify-between gap-6 md:gap-8">
            <div className="w-full md:max-w-xl lg:max-w-2xl space-y-3 sm:space-y-4 pr-0 md:pr-4 text-left">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-500/15 text-indigo-300 text-xs font-medium">
                <Sparkles className="w-3.5 h-3.5" />
                <span>{t("market.communityBadge")}</span>
              </div>
              <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-white leading-tight">
                {t("market.heroTitle")}
              </h1>
              <p className="text-sm sm:text-base text-gray-300 leading-relaxed max-w-xl">
                {t("market.heroDesc")}
              </p>
            </div>

            {/* Logo 3D Soneium giratorio (solo desktop y cuando no hay otro visor 3D activo en el feed) */}
            {!active3DCardId && (
              <div className="hidden md:flex w-56 h-56 md:w-64 md:h-64 lg:w-72 lg:h-72 shrink-0 items-center justify-center">
                <SoneiumLogoBanner3D />
              </div>
            )}
          </div>
        </div>
      ) : null}

      {/* 3. FILA HORIZONTAL DESPLAZABLE DE CHIPS DE CATEGORÍAS */}
      {!onlyOwned && (
        <div className="flex items-center gap-3 overflow-x-auto no-scrollbar py-1">
          {MARKETPLACE_CATEGORIES.map((categoryName) => {
            const isActive = selectedCategory === categoryName;
            return (
              <button
                key={categoryName}
                type="button"
                onClick={() => handleCategoryChange(categoryName)}
                className={`px-4 py-2 rounded-full text-xs sm:text-sm font-medium transition-all duration-150 whitespace-nowrap shrink-0 ${
                  isActive
                    ? "bg-indigo-600 text-white ring-2 ring-indigo-400/60 shadow-lg shadow-indigo-600/25"
                    : "bg-gray-800 hover:bg-gray-700 text-gray-300 hover:text-white"
                }`}
              >
                {CATEGORY_KEY_MAP[categoryName]
                  ? t(CATEGORY_KEY_MAP[categoryName])
                  : categoryName}
              </button>
            );
          })}
        </div>
      )}

      {/* Notificación de transacción o descarga directa */}
      {(purchaseNotice || writeError) && (
        <div
          className={`p-4 rounded-2xl flex items-start justify-between gap-3 shadow-lg ${
            writeError
              ? "bg-rose-950/70 text-rose-200"
              : purchaseNotice?.type === "success"
              ? "bg-emerald-950/70 text-emerald-200"
              : "bg-indigo-950/70 text-indigo-100"
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between w-full gap-3 text-sm">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5 text-emerald-400" />
              <p className="font-medium">
                {writeError
                  ? `${t("mint.txError")}: ${
                      writeError.shortMessage || writeError.message
                    }`
                  : purchaseNotice?.message}
              </p>
            </div>
            {purchaseNotice?.design && (
              <button
                type="button"
                onClick={() => handleDownloadFile(purchaseNotice.design)}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shrink-0 flex items-center gap-1.5 shadow-lg"
              >
                <Download className="w-4 h-4" />
                <span>{t("market.downloadNow", { format: purchaseNotice.design.format })}</span>
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setPurchaseNotice(null)}
            className="text-gray-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 4. GRID DE TARJETAS ITERANDO SOBRE filteredModels O ESTADO VACÍO (EMPTY STATE) */}
      {filteredModels.length === 0 ? (
        <div className="rounded-2xl bg-gray-900 p-12 text-center space-y-4 shadow-lg">
          <div className="w-12 h-12 rounded-2xl bg-gray-800 flex items-center justify-center mx-auto text-indigo-400">
            <SearchX className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h3 className="text-base sm:text-lg font-bold text-white">
              {t("market.emptySearchTitle")}
            </h3>
            <p className="text-xs sm:text-sm text-gray-400 max-w-md mx-auto">
              {searchQuery
                ? t("market.emptySearchWithQuery", {
                    query: searchQuery,
                    category: CATEGORY_KEY_MAP[selectedCategory]
                      ? t(CATEGORY_KEY_MAP[selectedCategory])
                      : selectedCategory,
                  })
                : onlyOwned
                ? t("market.emptyOwned")
                : t("market.emptyCategory", {
                    category: CATEGORY_KEY_MAP[selectedCategory]
                      ? t(CATEGORY_KEY_MAP[selectedCategory])
                      : selectedCategory,
                  })}
            </p>
          </div>
          {(searchQuery || selectedCategory !== "Para usted") && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gray-800 hover:bg-gray-700 text-gray-200 text-xs font-semibold transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{t("market.resetFilters")}</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-[repeat(auto-fill,minmax(270px,1fr))] gap-6">
          {filteredModels.map((design) => {
            const cardKey = `${design.tokenId}-${design.title}`;
            return (
              <ModelCard
                key={cardKey}
                design={design}
                isBuying={isBuying && buyingTokenId === design.tokenId}
                isDownloading={isDownloadingId === design.tokenId}
                is3DActive={active3DCardId === cardKey}
                onToggle3D={(next) => setActive3DCardId(next ? cardKey : null)}
                onInspect={(item) => {
                  setActive3DCardId(null);
                  setSelectedDesign(item);
                  const hasPhotos =
                    (Array.isArray(item.photos) && item.photos.length > 0) ||
                    (Array.isArray(item.photoUris) && item.photoUris.length > 0) ||
                    Boolean(item.image);
                  setModalViewMode(hasPhotos ? "photos" : "3d");
                  setActivePhotoIdx(0);
                  setLicenseAmount(1);
                  recordInspectedModel(item.tokenId ?? item.id, address);
                }}
                onBuy={handleBuyLicense}
                onDownload={handleDownloadFile}
                onSelectCreator={onSelectCreator}
              />
            );
          })}
        </div>
      )}
              </>
            )
          }
        />
      </Routes>

      {/* Modal Inspector 3D + Galería de Fotos Reales + Detalles Técnicos */}
      {selectedDesign && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4">
          <div className="relative w-full max-w-4xl rounded-3xl bg-gray-900 shadow-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-5">
            <div className="lg:col-span-3 p-4 bg-gray-950 flex flex-col justify-between space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 bg-gray-900 p-1 rounded-xl text-xs">
                  {selectedDesign.photos?.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setModalViewMode("photos")}
                      className={`px-3 py-1 rounded-lg font-medium transition flex items-center gap-1.5 ${
                        modalViewMode === "photos"
                          ? "bg-cyan-600 text-white"
                          : "text-gray-400 hover:text-white"
                      }`}
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>{t("viewer.realPhotos", { count: selectedDesign.photos.length })}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setModalViewMode("3d")}
                    className={`px-3 py-1 rounded-lg font-medium transition flex items-center gap-1.5 ${
                      modalViewMode === "3d"
                        ? "bg-indigo-600 text-white"
                        : "text-gray-400 hover:text-white"
                    }`}
                  >
                    <Box className="w-3.5 h-3.5" />
                    <span>{t("viewer.model3d")}</span>
                  </button>
                </div>
              </div>

              {modalViewMode === "photos" &&
              selectedDesign.photos?.length > 0 ? (
                <div className="space-y-3">
                  <div className="h-80 sm:h-96 rounded-2xl overflow-hidden bg-gray-950 flex items-center justify-center">
                    <img
                      src={resolveIpfsUrl(
                        selectedDesign.photos[activePhotoIdx] ||
                          selectedDesign.photos[0]
                      )}
                      alt={selectedDesign.title}
                      loading="lazy"
                      decoding="async"
                      className="max-h-full max-w-full object-contain"
                    />
                  </div>
                  {selectedDesign.photos.length > 1 && (
                    <div className="flex items-center justify-center gap-2">
                      {selectedDesign.photos.map((url, idx) => (
                        <button
                          key={url}
                          type="button"
                          onClick={() => setActivePhotoIdx(idx)}
                          className={`w-14 h-14 rounded-lg overflow-hidden border-2 ${
                            idx === activePhotoIdx
                              ? "border-cyan-400"
                              : "border-gray-700 opacity-60"
                          }`}
                        >
                          <img
                            src={resolveIpfsUrl(url)}
                            alt=""
                            loading="lazy"
                            decoding="async"
                            className="w-full h-full object-cover"
                          />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <ModelViewer
                  modelFile={selectedDesign.modelFile}
                  modelUrl={selectedDesign.modelUrl}
                  presetFallback={selectedDesign.presetFallback || "torusKnot"}
                  initialColor={selectedDesign.color || "#6366F1"}
                  compact={false}
                  heightClass="h-80 sm:h-96"
                />
              )}
            </div>

            <div className="lg:col-span-2 p-6 flex flex-col justify-between space-y-5">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <span className="px-2.5 py-1 rounded-md bg-indigo-500/20 text-indigo-300 text-xs font-semibold">
                      .{selectedDesign.format}
                    </span>
                    {selectedDesign.category && (
                      <span className="px-2.5 py-1 rounded-md bg-gray-800 text-gray-300 text-xs">
                        {CATEGORY_KEY_MAP[selectedDesign.category]
                          ? t(CATEGORY_KEY_MAP[selectedDesign.category])
                          : selectedDesign.category}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedDesign(null)}
                    className="p-1.5 rounded-lg bg-gray-800 text-gray-400 hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <h3 className="text-xl font-bold text-white">
                  {selectedDesign.title}
                </h3>
                <p className="text-xs text-gray-400 font-mono">
                  {t("market.creatorLabel")}{" "}
                  <button
                    type="button"
                    onClick={() => {
                      const targetCreator =
                        selectedDesign.creatorAddress || selectedDesign.author;
                      setSelectedDesign(null);
                      onSelectCreator?.(targetCreator);
                    }}
                    className="text-gray-200 hover:text-blue-400 hover:underline transition cursor-pointer"
                  >
                    {selectedDesign.author}
                  </button>
                </p>
                <p className="text-sm text-gray-300 leading-relaxed">
                  {selectedDesign.description}
                </p>

                {selectedDesign.modelCid && (
                  <div className="p-3 rounded-xl bg-gray-950/80 text-xs space-y-1">
                    <div className="text-gray-400 flex items-center justify-between">
                      <span>IPFS CID:</span>
                      <a
                        href={resolveIpfsUrl(selectedDesign.modelCid)}
                        target="_blank"
                        rel="noreferrer"
                        className="text-indigo-400 hover:underline inline-flex items-center gap-1"
                      >
                        <span>Gateway IPFS</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                    <p className="font-mono text-[11px] text-gray-300 truncate">
                      {selectedDesign.modelCid}
                    </p>
                  </div>
                )}
              </div>

              <div className="space-y-4 pt-3">
                {selectedDesign.isUnlocked ? (
                  <div className="space-y-3">
                    <div className="p-3 rounded-xl bg-emerald-950/60 text-xs text-emerald-200">
                      {t("market.activeLicenseNotice")}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDownloadFile(selectedDesign)}
                      className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-sm shadow-lg shadow-emerald-600/25 transition flex items-center justify-center gap-2"
                    >
                      <Download className="w-4 h-4" />
                      <span>
                        {t("detail.downloadFile", { format: selectedDesign.format })}
                      </span>
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center justify-between">
                      <label className="text-xs text-gray-300">
                        {t("market.licenseQuantity")}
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
                        className="w-20 px-2.5 py-1.5 rounded-lg bg-gray-950 text-white text-sm text-center focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                      />
                    </div>

                    <div className="p-3 rounded-xl bg-gray-950/80 text-xs space-y-1">
                      <div className="flex justify-between font-semibold text-white">
                        <span>{t("detail.totalToPay")}</span>
                        <span>
                          {(
                            parseFloat(selectedDesign.priceEth) * licenseAmount
                          ).toFixed(4)}{" "}
                          Testnet ETH
                        </span>
                      </div>
                      <div className="flex justify-between text-gray-400 text-[11px]">
                        <span>{t("market.onChainSplit")}</span>
                        <span>{t("market.onChainSplitValue")}</span>
                      </div>
                      <p className="text-[10px] text-amber-300/80 pt-1">
                        {t("market.testnetEthNote")}
                      </p>
                    </div>

                    {isWrongNetwork ? (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await switchToSoneiumMinato({ switchChainAsync });
                            toast.success(t("wallet.networkSwitched"));
                          } catch (err) {
                            if (
                              err?.code !== 4001 &&
                              !err?.message?.includes("rejected")
                            ) {
                              toast.error(t("wallet.networkSwitchError"));
                            }
                          }
                        }}
                        className="w-full py-3 rounded-xl bg-gradient-to-r from-amber-600 to-rose-600 hover:from-amber-500 hover:to-rose-500 text-white font-semibold text-sm shadow-lg shadow-amber-600/25 transition flex items-center justify-center gap-2"
                      >
                        <RefreshCw className="w-4 h-4" />
                        <span>{t("wallet.switchNetworkToBuy")}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isBuying}
                        onClick={async () => {
                          const target = selectedDesign;
                          const qty = licenseAmount;
                          setSelectedDesign(null);
                          await handleBuyLicense(target, qty);
                        }}
                        className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 disabled:cursor-not-allowed text-white font-semibold text-sm shadow-lg shadow-indigo-600/25 transition flex items-center justify-center gap-2"
                      >
                        <ShoppingBag className="w-4 h-4" />
                        <span>
                          {isBuying
                            ? t("card.processing")
                            : t("market.buyAndUnlock")}
                        </span>
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
