import React, { useState, useEffect, useMemo, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAccount } from "wagmi";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import {
  ArrowLeft,
  Copy,
  ExternalLink,
  Layers,
  Sparkles,
  UserX,
  Cuboid,
  Trophy,
  CheckCircle2,
  Clock,
  Zap,
  Camera,
  Wallet,
} from "lucide-react";
import toast from "react-hot-toast";
import ModelCard from "./ModelCard";
import Missions from "./Missions";
import ErrorBoundary from "./ErrorBoundary";
import { isTokenHidden } from "../utils/moderation";
import { useAuth } from "../context/AuthContext";
import { supabase, isSupabaseConfigured } from "../services/supabaseClient";
import { resolveIpfsUrl } from "../services/pinataService";

/**
 * Genera una paleta de colores determinista a partir de la dirección de la wallet del creador
 */
function getAvatarColors(addressStr = "") {
  const clean = String(addressStr).toLowerCase();
  let hash = 0;
  for (let i = 0; i < clean.length; i++) {
    hash = clean.charCodeAt(i) + ((hash << 5) - hash);
  }
  const hue1 = Math.abs(hash) % 360;
  const hue2 = (hue1 + 65) % 360;
  const hue3 = (hue1 + 145) % 360;
  return {
    primary: `hsl(${hue1}, 78%, 56%)`,
    secondary: `hsl(${hue2}, 82%, 48%)`,
    accent: `hsl(${hue3}, 75%, 60%)`,
  };
}

/**
 * Trunca una dirección 0x... de 42 caracteres al formato 0x1234...abcd
 */
function formatCreatorAddress(addressOrName = "") {
  const str = String(addressOrName).trim();
  if (str.startsWith("0x") && str.length === 42) {
    return `${str.slice(0, 6)}...${str.slice(-4)}`;
  }
  return str || "0x0000...0000";
}

/**
 * Componente CreatorProfile.jsx (Storefront del Creador)
 * Muestra la cabecera del creador con avatar autogenerado, su dirección truncada
 * y el grid filtrado únicamente con los modelos 3D que pertenecen a esa wallet.
 */
export default function CreatorProfile({
  creatorAddress: propCreatorAddress = "",
  models = [],
  isBuying = false,
  buyingTokenId = null,
  isDownloadingId = null,
  onBack,
  onInspect,
  onBuy,
  onDownload,
  onSelectCreator,
  onSwitchToMint,
}) {
  const { t } = useTranslation();
  const params = useParams();
  const navigate = useNavigate();
  const creatorAddress = params.address
    ? decodeURIComponent(params.address)
    : propCreatorAddress;
  const handleBack = () => {
    if (onBack) onBack();
    else navigate("/");
  };
  const colors = useMemo(
    () => getAvatarColors(creatorAddress),
    [creatorAddress]
  );

  // Filtrar el catálogo global de modelos para mostrar ÚNICAMENTE los de este creador
  const creatorModels = useMemo(() => {
    if (!creatorAddress) return [];
    const target = String(creatorAddress).trim().toLowerCase();

    return models.filter((model) => {
      if (isTokenHidden(model.tokenId ?? model.id)) return false;
      const addr = String(model.creatorAddress || "").trim().toLowerCase();
      const author = String(model.author || "").trim().toLowerCase();
      return (
        (addr && addr === target) ||
        (author && author === target) ||
        (addr && target.includes(addr)) ||
        (author && author.includes(target))
      );
    });
  }, [models, creatorAddress]);

  const displayAddress = formatCreatorAddress(creatorAddress);
  const fullHexAddress = useMemo(() => {
    if (creatorAddress?.startsWith("0x") && creatorAddress.length === 42) {
      return creatorAddress;
    }
    const matchFromModel = creatorModels.find(
      (m) => m.creatorAddress?.startsWith("0x") && m.creatorAddress.length === 42
    );
    return matchFromModel?.creatorAddress || "";
  }, [creatorAddress, creatorModels]);

  const creatorAlias = useMemo(() => {
    const firstWithAuthor = creatorModels.find((m) => m.author);
    if (
      firstWithAuthor?.author &&
      firstWithAuthor.author.toLowerCase() !== fullHexAddress.toLowerCase()
    ) {
      return firstWithAuthor.author;
    }
    return null;
  }, [creatorModels, fullHexAddress]);

  const totalMintedCount = useMemo(
    () =>
      creatorModels.reduce((acc, item) => acc + (Number(item.totalMinted) || 0), 0),
    [creatorModels]
  );

  const address = fullHexAddress || creatorAddress;
  // 1. Escucha el Estado de la Wallet (Ruta Protegida)
  const { address: walletAddress, isConnected } = useAccount();
  const connectedAccount = walletAddress;
  const {
    user: googleUser,
    isGoogleAuthenticated,
    displayName: googleDisplayName,
    avatarUrl: googleAvatarUrl,
    hybridProfile,
    isLinkingWallet,
    linkWalletToAccount,
  } = useAuth();
  const isGoogleOnlyProfile = Boolean(
    isGoogleAuthenticated && (!isConnected || !walletAddress)
  );
  const isWalletLinkedToGoogle = Boolean(
    isGoogleAuthenticated &&
      walletAddress &&
      hybridProfile?.wallet_address &&
      hybridProfile.wallet_address.toLowerCase() === walletAddress.toLowerCase()
  );
  const needsWalletLinkAction = Boolean(
    isGoogleAuthenticated &&
      walletAddress &&
      (!hybridProfile?.wallet_address ||
        hybridProfile.wallet_address.toLowerCase() !== walletAddress.toLowerCase() ||
        Number(hybridProfile?.points_pending || 0) > 0)
  );

  // Cargar modelos Web2 (pending_onchain) del usuario autenticado en Supabase public.models
  const [web2Models, setWeb2Models] = useState([]);
  useEffect(() => {
    if (!isGoogleAuthenticated || !googleUser?.id || !isSupabaseConfigured() || !supabase) {
      setWeb2Models([]);
      return;
    }
    let mounted = true;
    supabase
      .from("models")
      .select("*")
      .eq("auth_user_id", googleUser.id)
      .order("created_at", { ascending: false })
      .then(({ data }) => {
        if (!mounted || !Array.isArray(data)) return;
        const mapped = data.map((row) => {
          const photos = Array.isArray(row.photo_cids)
            ? row.photo_cids.map((c) => resolveIpfsUrl(c)).filter(Boolean)
            : [];
          return {
            tokenId: row.id,
            title: row.title,
            author: googleDisplayName || "Creator",
            creatorAddress: row.wallet_address || "",
            authUserId: row.auth_user_id,
            description: row.description || "",
            priceEth: "0",
            royaltyBps: 0,
            totalMinted: 0,
            format: row.file_format || "STL",
            fileSize: Number(row.file_size) || 0,
            licenseType:
              row.access_mode === "personal_free" ? "Personal Free" : "Preview Only",
            onchainStatus: row.onchain_status || "pending_onchain",
            accessMode: row.access_mode || "preview_only",
            fileHash: row.file_hash || "",
            category: row.category || "Pasatiempo y DIY",
            originalFileName: row.original_file_name || "",
            modelCid: row.ipfs_cid || "",
            modelUrl: resolveIpfsUrl(row.ipfs_cid),
            image: photos[0] || "",
            photos,
            metadataUri: row.metadata_cid ? `ipfs://${row.metadata_cid}` : "",
            color: "#06B6D4",
            isDemo: false,
            ownedByCurrentUser: true,
          };
        });
        setWeb2Models(mapped);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [isGoogleAuthenticated, googleUser?.id, googleDisplayName]);

  const combinedCreatorModels = useMemo(() => {
    if (!web2Models.length) return creatorModels;
    const existingCids = new Set(creatorModels.map((m) => m.modelCid).filter(Boolean));
    const uniqueWeb2 = web2Models.filter((m) => !m.modelCid || !existingCids.has(m.modelCid));
    return [...uniqueWeb2, ...creatorModels];
  }, [creatorModels, web2Models]);

  // 4. Validación de Propietario (solo el dueño puede editar su avatar)
  const isOwner = useMemo(() => {
    if (!connectedAccount) return false;
    return connectedAccount.toLowerCase() === String(address || "").toLowerCase();
  }, [connectedAccount, address]);

  // 1. Input Oculto de Archivos y Estado de Avatar Persistente por Wallet
  const fileInputRef = useRef(null);
  const [avatar, setAvatar] = useState(() => {
    if (!address) return null;
    try {
      return localStorage.getItem(`blockmaker_avatar_${address}`) || null;
    } catch (e) {
      console.error("Error al cargar avatar desde localStorage:", e);
      return null;
    }
  });

  // 3. Limpieza de Efectos: resetear estado de avatar en memoria al desconectar la wallet
  useEffect(() => {
    if (!walletAddress || !isConnected) {
      setAvatar(null);
    }
  }, [walletAddress, isConnected]);

  // Sincronizar avatar si la wallet del perfil cambia en la navegación
  useEffect(() => {
    if (!address) return;
    try {
      const saved = localStorage.getItem(`blockmaker_avatar_${address}`);
      setAvatar(saved || null);
    } catch (e) {
      console.error("Error al sincronizar avatar:", e);
    }
  }, [address]);

  // 2. Función de Carga (FileReader a Base64 y guardado en localStorage)
  const handleAvatarChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      toast.error(t("profile.missions.toasts.avatarInvalidType"));
      return;
    }

    if (file.size > 3 * 1024 * 1024) {
      toast.error(t("profile.missions.toasts.avatarTooLarge"));
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const base64Data = reader.result;
      setAvatar(base64Data);
      try {
        localStorage.setItem(`blockmaker_avatar_${address}`, base64Data);
        toast.success(t("profile.missions.toasts.avatarUpdated"), { icon: "📸" });
      } catch (err) {
        console.error("Error al guardar avatar en localStorage:", err);
        toast.error(t("profile.missions.toasts.avatarStorageError"));
      }
    };
    reader.readAsDataURL(file);
  };

  const handleCopyAddress = () => {
    const textToCopy = fullHexAddress || creatorAddress;
    if (!textToCopy) return;
    navigator.clipboard.writeText(textToCopy);
    toast.success(t("wallet.addressCopied"));
  };

  // 2. Renderizado Condicional: Ruta Protegida si no hay wallet conectada (excepto con ?demo=true para pruebas visuales)
  const isDemo =
    typeof window !== "undefined" &&
    (new URLSearchParams(window.location.search).get("demo") === "true" ||
      window.__BLOCKMAKER_DEMO__ === true);

  if ((!walletAddress || !isConnected) && !isGoogleAuthenticated && !isDemo) {
    return (
      <div className="space-y-6">
        {/* Botón superior para regresar al Marketplace */}
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={handleBack}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gray-900 hover:bg-gray-800 text-gray-300 hover:text-white text-xs sm:text-sm font-medium transition shadow-md"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{t("detail.backToMarket")}</span>
          </button>
        </div>

        {/* Estado de Fallback: Contenedor centrado */}
        <div className="rounded-3xl bg-gray-900/80 border border-gray-800/80 p-10 sm:p-16 text-center shadow-2xl relative overflow-hidden flex flex-col items-center justify-center space-y-6 min-h-[420px]">
          {/* Iluminación ambiental */}
          <div className="absolute w-72 h-72 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />

          {/* Icono de Billetera */}
          <div className="w-20 h-20 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400 shadow-xl shadow-indigo-500/10">
            <Wallet className="w-10 h-10 text-indigo-400" />
          </div>

          {/* Texto descriptivo */}
          <div className="space-y-2 max-w-md">
            <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
              {t("profile.protectedTitle")}
            </h2>
            <p className="text-sm sm:text-base text-gray-300 leading-relaxed">
              {t("profile.protectedDesc")}
            </p>
          </div>

          {/* Botón de Conectar Wallet */}
          <ConnectButton.Custom>
            {({ openConnectModal }) => (
              <button
                type="button"
                onClick={openConnectModal}
                className="inline-flex items-center gap-2.5 px-6 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-sm shadow-xl shadow-indigo-600/30 transition transform hover:-translate-y-0.5 active:translate-y-0 cursor-pointer"
              >
                <Wallet className="w-4 h-4" />
                <span>{t("wallet.connect")}</span>
              </button>
            )}
          </ConnectButton.Custom>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Botón superior para regresar al Marketplace */}
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={handleBack}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gray-900 hover:bg-gray-800 text-gray-300 hover:text-white text-xs sm:text-sm font-medium transition shadow-md"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{t("detail.backToMarket")}</span>
        </button>

        {onSwitchToMint && (
          <button
            type="button"
            onClick={onSwitchToMint}
            className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs sm:text-sm shadow-lg shadow-indigo-600/25 transition flex items-center gap-2"
          >
            <Cuboid className="w-4 h-4" />
            <span>{t("profile.uploadModel")}</span>
          </button>
        )}
      </div>

      {/* Header / Storefront Banner del Creador */}
      <div className="rounded-2xl bg-gray-900 overflow-hidden shadow-xl">
        {/* Banner superior con gradiente generativo basado en la wallet */}
        <div
          className="h-32 sm:h-40 w-full relative"
          style={{
            background: `linear-gradient(125deg, ${colors.primary}33 0%, ${colors.secondary}22 50%, #111827 100%)`,
          }}
        >
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(99,102,241,0.18),transparent_60%)]" />
          <div className="absolute top-4 right-4 px-3 py-1 rounded-full bg-black/50 backdrop-blur-md text-[11px] font-medium text-indigo-300 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5" />
            <span>{t("profile.verifiedStorefront")}</span>
          </div>
        </div>

        {/* Información del Perfil y Avatar Autogenerado */}
        <div className="px-6 sm:px-8 pb-7 pt-0 relative flex flex-col sm:flex-row sm:items-end justify-between gap-6">
          <div className="flex flex-col sm:flex-row sm:items-end gap-5 -mt-12 sm:-mt-14">
            {/* 3. Avatar con Tarjeta / Fallback y Soporte para Subida / Edición */}
            <div className="relative group shrink-0">
              <input
                type="file"
                accept="image/*"
                className="hidden"
                ref={fileInputRef}
                onChange={handleAvatarChange}
              />

              <div
                onClick={() => {
                  if (isOwner) {
                    fileInputRef.current?.click();
                  } else {
                    toast.error(t("profile.onlyOwnerAvatar"));
                  }
                }}
                className={`w-24 h-24 sm:w-28 sm:h-28 rounded-2xl p-1 bg-gray-950 shadow-2xl relative overflow-hidden transition-transform duration-200 ${
                  isOwner ? "cursor-pointer group-hover:scale-[1.02]" : ""
                }`}
                title={
                  isOwner
                    ? t("profile.clickToChangeAvatar")
                    : fullHexAddress || creatorAddress
                }
              >
                {avatar || (isGoogleOnlyProfile && googleAvatarUrl) ? (
                  <img
                    src={avatar || googleAvatarUrl}
                    alt={`Avatar de ${isGoogleOnlyProfile ? googleDisplayName : displayAddress}`}
                    className="w-full h-full object-cover rounded-xl"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div
                    className="w-full h-full rounded-xl flex items-center justify-center relative overflow-hidden"
                    style={{
                      background: `linear-gradient(135deg, ${colors.primary}, ${colors.secondary})`,
                    }}
                  >
                    <div
                      className="w-12 h-12 rounded-lg rotate-45 opacity-40"
                      style={{ backgroundColor: colors.accent }}
                    />
                    <span className="absolute text-xl sm:text-2xl font-extrabold text-white drop-shadow">
                      {String(displayAddress)
                        .replace("0x", "")
                        .slice(0, 2)
                        .toUpperCase()}
                    </span>
                  </div>
                )}

                {/* Overlay oscuro en hover con ícono de cámara y texto "Editar" */}
                {isOwner && (
                  <div className="absolute inset-1 rounded-xl bg-black/60 backdrop-blur-xs opacity-0 group-hover:opacity-100 transition-opacity duration-200 flex flex-col items-center justify-center text-white gap-1 select-none pointer-events-none">
                    <Camera className="w-5 h-5 text-gray-200" />
                    <span className="text-[10px] font-semibold tracking-wide">
                      {t("profile.edit")}
                    </span>
                  </div>
                )}
              </div>

              {/* Botón flotante de cámara en la esquina inferior derecha */}
              {isOwner && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    fileInputRef.current?.click();
                  }}
                  className="absolute -bottom-1 -right-1 p-2 rounded-xl bg-gray-900 hover:bg-gray-800 text-gray-300 hover:text-white border border-gray-700 shadow-lg transition-transform duration-150 hover:scale-110 active:scale-95 z-10"
                  title={t("profile.changeAvatar")}
                  aria-label={t("profile.changeAvatar")}
                >
                  <Camera className="w-3.5 h-3.5 text-indigo-400" />
                </button>
              )}
            </div>

            {/* Dirección truncada como título + controles */}
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="text-2xl sm:text-3xl font-extrabold text-white font-mono tracking-tight">
                  {isGoogleOnlyProfile ? googleDisplayName : displayAddress}
                </h1>
                {isGoogleOnlyProfile ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-cyan-500/15 border border-cyan-500/35 text-[11px] font-semibold text-cyan-300">
                    {t("auth.googleNoWalletBadge")}
                  </span>
                ) : isWalletLinkedToGoogle ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-[11px] font-semibold text-emerald-300">
                    <CheckCircle2 className="w-3 h-3" />
                    <span>{t("auth.walletLinkedBadge")}</span>
                  </span>
                ) : null}
                {!isGoogleOnlyProfile && (
                  <button
                    type="button"
                    onClick={handleCopyAddress}
                    title={t("wallet.copyAddress")}
                    className="p-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-300 hover:text-white transition"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                )}
                {fullHexAddress && (
                  <a
                    href={`https://soneium-minato.blockscout.com/address/${fullHexAddress}`}
                    target="_blank"
                    rel="noreferrer"
                    title={t("profile.viewOnBlockscout")}
                    className="p-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-indigo-400 hover:text-indigo-300 transition"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>

              {creatorAlias && (
                <p className="text-xs sm:text-sm text-indigo-300 font-medium">
                  {t("profile.alias", { alias: creatorAlias })}
                </p>
              )}

              <p className="text-xs text-gray-400">
                {t("profile.designerTagline")}
              </p>
            </div>
          </div>

          {/* Métricas del Creador */}
          <div className="flex items-center gap-3 self-start sm:self-end">
            <div className="px-4 py-2.5 rounded-xl bg-gray-950/80 text-center">
              <p className="text-lg font-extrabold text-white">
                {combinedCreatorModels.length}
              </p>
              <p className="text-[11px] text-gray-400">{t("profile.publishedModels")}</p>
            </div>
            <div className="px-4 py-2.5 rounded-xl bg-gray-950/80 text-center">
              <p className="text-lg font-extrabold text-emerald-400">
                {totalMintedCount}
              </p>
              <p className="text-[11px] text-gray-400">{t("profile.licensesIssued")}</p>
            </div>
          </div>
        </div>
      </div>

      {/* BANNER PARA VINCULAR WALLET Y UNIFICAR PUNTOS PENDIENTES (Usuarios Google) */}
      {(isGoogleOnlyProfile || needsWalletLinkAction) && (
        <div className="rounded-2xl bg-gradient-to-r from-indigo-950/70 via-gray-900 to-cyan-950/40 border border-indigo-500/35 p-5 sm:p-6 shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-500/35 text-[11px] font-semibold text-cyan-300">
                {t("auth.googleNoWalletBadge")}
              </span>
              {Number(hybridProfile?.points_pending || 0) > 0 && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/35 text-[11px] font-mono font-bold text-amber-300">
                  +{Number(hybridProfile.points_pending).toLocaleString()} pts
                </span>
              )}
            </div>
            <h3 className="text-sm sm:text-base font-bold text-white">
              {t("auth.linkWalletBannerTitle")}
            </h3>
            <p className="text-xs text-gray-300 max-w-2xl leading-relaxed">
              {t("auth.linkWalletBannerDesc")}
            </p>
          </div>

          <div className="shrink-0">
            {!walletAddress || !isConnected ? (
              <ConnectButton.Custom>
                {({ openConnectModal }) => (
                  <button
                    type="button"
                    onClick={openConnectModal}
                    className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs sm:text-sm font-semibold shadow-lg shadow-indigo-600/25 transition flex items-center justify-center gap-2"
                  >
                    <Wallet className="w-4 h-4" />
                    <span>{t("auth.linkWalletCta")}</span>
                  </button>
                )}
              </ConnectButton.Custom>
            ) : (
              <button
                type="button"
                disabled={isLinkingWallet}
                onClick={async () => {
                  const res = await linkWalletToAccount(walletAddress);
                  if (res?.success) {
                    navigate(`/creator/${encodeURIComponent(walletAddress.toLowerCase())}`, {
                      replace: true,
                    });
                  }
                }}
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold shadow-lg shadow-indigo-600/25 transition flex items-center justify-center gap-2"
              >
                <Wallet className="w-4 h-4" />
                <span>
                  {isLinkingWallet
                    ? t("auth.linkingWallet")
                    : t("auth.linkWalletConfirmCta")}
                </span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* 2. PANEL DE PUNTUACIÓN Y MISIONES DE TESTNET ('Active Tasks & Quests') */}
      <ErrorBoundary>
        <Missions
          creatorModels={combinedCreatorModels}
          allModels={models}
          walletAddress={isGoogleOnlyProfile ? "" : address}
        />
      </ErrorBoundary>

      {/* Encabezado de la Colección del Creador */}
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold text-white flex items-center gap-2">
          <Layers className="w-5 h-5 text-indigo-400" />
          <span>{t("profile.creatorCatalog", { count: combinedCreatorModels.length })}</span>
        </h2>
      </div>

      {/* Grid de Modelos del Creador o Estado Vacío */}
      {combinedCreatorModels.length === 0 ? (
        <div className="rounded-2xl bg-gray-900 p-12 text-center space-y-4 shadow-lg">
          <div className="w-12 h-12 rounded-2xl bg-gray-800 flex items-center justify-center mx-auto text-gray-400">
            <UserX className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3 className="text-base sm:text-lg font-bold text-white">
              {t("profile.emptyCatalogTitle")}
            </h3>
            <p className="text-xs sm:text-sm text-gray-400 max-w-md mx-auto">
              {t("profile.emptyCatalogDesc", { address: displayAddress })}
            </p>
          </div>
          <button
            type="button"
            onClick={handleBack}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gray-800 hover:bg-gray-700 text-gray-200 text-xs font-semibold transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{t("profile.exploreOtherModels")}</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-[repeat(auto-fill,minmax(270px,1fr))] gap-6">
          {combinedCreatorModels.map((design) => (
            <ModelCard
              key={`${design.tokenId}-${design.title}`}
              design={design}
              isBuying={isBuying && buyingTokenId === design.tokenId}
              isDownloading={isDownloadingId === design.tokenId}
              onInspect={onInspect}
              onBuy={onBuy}
              onDownload={onDownload}
              onSelectCreator={onSelectCreator}
            />
          ))}
        </div>
      )}
    </div>
  );
}
