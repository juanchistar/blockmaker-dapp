import React, { useState, useEffect, useRef } from "react";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { useAccount, useDisconnect, useChainId, useSwitchChain } from "wagmi";
import toast, { Toaster } from "react-hot-toast";
import {
  Box,
  Home,
  Compass,
  ShoppingBag,
  PlusCircle,
  Search,
  Menu,
  X,
  ShieldCheck,
  ExternalLink,
  Rocket,
  Sparkles,
  User,
  Copy,
  LogOut,
  ChevronDown,
  Mail,
  Trophy,
  AlertTriangle,
  RefreshCw,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import {
  switchToSoneiumMinato,
  SONEIUM_MINATO_CHAIN_ID,
} from "../utils/networkSwitch";

const NAV_ITEMS = [
  { id: "home", labelKey: "nav.home", descKey: "nav.homeDesc", icon: Home },
  { id: "marketplace", labelKey: "nav.marketplace", descKey: "nav.marketplaceDesc", icon: Compass },
  { id: "purchases", labelKey: "nav.purchases", descKey: "nav.purchasesDesc", icon: ShoppingBag },
  { id: "minting", labelKey: "nav.minting", descKey: "nav.mintingDesc", icon: PlusCircle },
  { id: "leaderboard", labelKey: "nav.leaderboard", descKey: "nav.leaderboardDesc", icon: Trophy },
];

export default function Layout({
  activeTab,
  onSelectTab,
  searchQuery = "",
  onSearchChange,
  contractAddress,
  isContractReady,
  isDeploying,
  onDeployContract,
  deployStatus,
  deployError,
  children,
}) {
  const location = useLocation();
  const { t, i18n } = useTranslation();
  const currentLang = (i18n.resolvedLanguage || i18n.language || "es").slice(0, 2);
  const toggleLanguage = () =>
    i18n.changeLanguage(currentLang === "es" ? "en" : "es");
  const { address } = useAccount();
  const { disconnect } = useDisconnect();
  const account = address; // Variable con la wallet conectada

  const chainId = useChainId();
  const { switchChainAsync, isPending: isSwitchingChain } = useSwitchChain();
  const isWrongNetwork = Boolean(
    address && chainId && chainId !== SONEIUM_MINATO_CHAIN_ID
  );

  const autoSwitchPromptedRef = useRef(false);

  // Sugerir o forzar automáticamente el cambio a Soneium Minato Testnet al conectar o al detectar red distinta
  useEffect(() => {
    if (address && chainId && chainId !== SONEIUM_MINATO_CHAIN_ID && !autoSwitchPromptedRef.current) {
      autoSwitchPromptedRef.current = true;
      switchToSoneiumMinato({ switchChainAsync })
        .then(() => {
          toast.success(t("wallet.networkSwitched"));
        })
        .catch((err) => {
          console.warn("[Layout] Cambio automático a Soneium Minato no completado:", err);
        });
    } else if (address && chainId === SONEIUM_MINATO_CHAIN_ID) {
      autoSwitchPromptedRef.current = false;
    }
  }, [address, chainId, switchChainAsync, t]);

  const handleManualSwitch = async () => {
    try {
      await switchToSoneiumMinato({ switchChainAsync });
      toast.success(t("wallet.networkSwitched"));
    } catch (err) {
      console.error("[Layout] Error al cambiar a Soneium Minato:", err);
      if (err?.code !== 4001 && !err?.message?.includes("rejected")) {
        toast.error(t("wallet.networkSwitchError"));
      }
    }
  };

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [walletModalOpen, setWalletModalOpen] = useState(false);

  // Estado persistente en localStorage para el colapso de la barra lateral (estilo MakerWorld)
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem("blockmaker_sidebar_collapsed") === "true";
    } catch {
      return false;
    }
  });

  const toggleSidebarCollapse = () => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("blockmaker_sidebar_collapsed", String(next));
      } catch {}
      return next;
    });
  };

  const isProfileActive = Boolean(
    account && location.pathname.toLowerCase() === `/creator/${account.toLowerCase()}`
  );

  const handleNavClick = (tabId) => {
    onSelectTab(tabId);
    setMobileMenuOpen(false);
  };

  const handleDisconnect = () => {
    disconnect();
    setWalletModalOpen(false);
    toast(t("wallet.disconnected"), { icon: "👋" });
  };

  return (
    <div className="min-h-screen bg-gray-950 text-gray-100 flex flex-col">
      {/* Notificaciones Globales de Transacciones Blockchain (Dark Theme) */}
      <Toaster
        position="bottom-right"
        toastOptions={{
          duration: 5000,
          style: {
            background: "#111827",
            color: "#F9FAFB",
            borderRadius: "14px",
            padding: "14px 18px",
            fontSize: "13px",
            fontWeight: 500,
            boxShadow: "0 10px 25px -5px rgba(0, 0, 0, 0.6)",
          },
          success: {
            iconTheme: {
              primary: "#10B981",
              secondary: "#111827",
            },
          },
          error: {
            iconTheme: {
              primary: "#F43F5E",
              secondary: "#111827",
            },
          },
          loading: {
            iconTheme: {
              primary: "#6366F1",
              secondary: "#111827",
            },
          },
        }}
      />

      {/* 1. TOPBAR SUPERIOR FIJO SIN BORDES RÍGIDOS */}
      <header className="fixed top-0 inset-x-0 h-20 z-40 bg-gray-900/90 backdrop-blur-xl shadow-md">
        <div className="h-full px-4 sm:px-6 flex items-center justify-between gap-4">
          {/* Izquierda: Botón menú móvil + Botón alternar barra lateral + Logo Oficial BlockMaker */}
          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="lg:hidden p-2 rounded-xl bg-gray-800 text-gray-300 hover:text-white transition"
              aria-label="Abrir menú de navegación"
            >
              {mobileMenuOpen ? (
                <X className="w-5 h-5" />
              ) : (
                <Menu className="w-5 h-5" />
              )}
            </button>

            {/* Botón para alternar barra lateral colapsada / expandida en desktop (estilo MakerWorld) */}
            <button
              type="button"
              onClick={toggleSidebarCollapse}
              className="hidden lg:flex items-center justify-center p-2 rounded-xl bg-gray-800/80 hover:bg-gray-700 text-gray-300 hover:text-white transition shadow-sm border border-gray-700/50"
              title={isSidebarCollapsed ? t("nav.expandSidebar") : t("nav.collapseSidebar")}
              aria-label={isSidebarCollapsed ? t("nav.expandSidebar") : t("nav.collapseSidebar")}
            >
              {isSidebarCollapsed ? (
                <PanelLeftOpen className="w-5 h-5 text-indigo-400" />
              ) : (
                <PanelLeftClose className="w-5 h-5" />
              )}
            </button>

            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                handleNavClick("home");
              }}
              className="flex shrink-0 items-center gap-2.5 sm:gap-3 py-1 font-bold tracking-tight text-white focus:outline-none"
              title="Ir al Inicio de BlockMaker"
            >
              <img
                src="/logo.png"
                alt="BlockMaker - Decentralized 3D Marketplace"
                className="h-9 sm:h-10 w-auto shrink-0 object-contain"
              />
              <span className="relative inline-flex items-baseline text-xl sm:text-2xl leading-none tracking-tight text-white">
                {/* "Block": blanco #FFFFFF con barrido de luz coordinado hacia "Maker" */}
                <span className="relative inline-block overflow-hidden">
                  <span className="relative z-10 inline-block whitespace-nowrap text-white">
                    Block
                  </span>
                  <span
                    aria-hidden="true"
                    className="animate-bm-block-sweep pointer-events-none absolute inset-0 z-20 inline-block select-none whitespace-nowrap bg-clip-text text-transparent"
                    style={{
                      backgroundImage:
                        "linear-gradient(110deg, transparent 0%, transparent 36%, rgba(56,189,248,0.85) 46%, rgba(255,255,255,1) 50%, rgba(168,85,247,0.8) 54%, transparent 64%, transparent 100%)",
                      backgroundSize: "220% 100%",
                      WebkitTextFillColor: "transparent",
                    }}
                  >
                    Block
                  </span>
                </span>

                {/* "Maker": base blanca #FFFFFF + relleno progresivo del degradado + destello en la "r" */}
                <span className="relative inline-block overflow-hidden">
                  <span className="relative z-10 inline-block whitespace-nowrap text-white">
                    Maker
                  </span>
                  <span
                    aria-hidden="true"
                    className="animate-bm-maker-fill pointer-events-none absolute inset-0 z-20 inline-block select-none whitespace-nowrap bg-clip-text text-transparent"
                    style={{
                      backgroundImage:
                        "linear-gradient(90deg, #a855f7 0%, #c084fc 30%, #38bdf8 68%, #2dd4bf 100%)",
                      WebkitTextFillColor: "transparent",
                    }}
                  >
                    Maker
                  </span>
                </span>

                {/* Destello estelar al terminar el barrido en la letra "r" */}
                <span
                  aria-hidden="true"
                  className="animate-bm-maker-sparkle pointer-events-none absolute -right-4 -top-2 z-30 flex h-6 w-6 items-center justify-center select-none"
                >
                  <span className="absolute inset-0 rounded-full bg-[radial-gradient(circle,rgba(56,189,248,0.95)_0%,rgba(168,85,247,0.5)_50%,transparent_75%)] blur-[2px]" />
                  <svg
                    viewBox="0 0 24 24"
                    className="relative h-5 w-5 fill-white drop-shadow-[0_0_8px_rgba(56,189,248,1)]"
                  >
                    <path d="M12 0.5L14.8 9.2L23.5 12L14.8 14.8L12 23.5L9.2 14.8L0.5 12L9.2 9.2L12 0.5Z" />
                  </svg>
                </span>
              </span>
            </a>
          </div>

          {/* Centro: Barra de búsqueda ancha y prominente */}
          <div className="flex-1 max-w-2xl mx-auto">
            <div className="relative flex items-center">
              <Search className="w-4 h-4 text-gray-400 absolute left-4 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  onSearchChange?.(e.target.value);
                  if (activeTab === "minting" && e.target.value.trim() !== "") {
                    onSelectTab("marketplace");
                  }
                }}
                placeholder={t("nav.searchPlaceholder")}
                className="w-full pl-11 pr-20 py-2.5 rounded-full bg-gray-950/90 hover:bg-gray-950 focus:bg-gray-950 focus:ring-2 focus:ring-indigo-500/40 text-xs sm:text-sm text-gray-100 placeholder-gray-500 focus:outline-none transition"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => onSearchChange?.("")}
                  className="absolute right-3.5 p-1 rounded-full text-gray-400 hover:text-white"
                  title={t("nav.clearSearch")}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              ) : (
                <span className="hidden md:inline-flex items-center px-2.5 py-0.5 rounded-full bg-gray-800/80 text-[10px] text-gray-400 absolute right-3 pointer-events-none">
                  STL · 3MF
                </span>
              )}
            </div>
          </div>

          {/* Derecha: Enlace Oficial de X + Selector de Idioma + Conexión de Wallet con Custom Modal */}
          <div className="flex items-center gap-2 shrink-0">
            {/* Botón Oficial de X (Twitter) */}
            <a
              href="https://x.com/BlockMaker3D"
              target="_blank"
              rel="noopener noreferrer"
              title="Follow BlockMaker on X"
              aria-label="Follow BlockMaker on X"
              className="p-2 rounded-lg text-gray-400 hover:text-blue-500 transition-colors duration-200 flex items-center justify-center"
            >
              <svg
                className="w-4 h-4 fill-current"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
              </svg>
            </a>

            {/* Selector de idioma minimalista (ES / EN): solo texto, acento de marca en hover */}
            <button
              type="button"
              onClick={toggleLanguage}
              title={t("wallet.switchLanguage")}
              aria-label={t("wallet.switchLanguage")}
              className="px-1.5 text-xs sm:text-sm font-semibold tracking-wider text-gray-400 hover:text-indigo-400 bg-transparent transition-colors duration-150 focus:outline-none"
            >
              <span className={currentLang === "es" ? "text-white" : ""}>ES</span>
              <span className="mx-1 text-gray-600">/</span>
              <span className={currentLang === "en" ? "text-white" : ""}>EN</span>
            </button>
            <ConnectButton.Custom>
              {({
                account: rkAccount,
                chain,
                openChainModal,
                openConnectModal,
                authenticationStatus,
                mounted,
              }) => {
                const ready = mounted && authenticationStatus !== "loading";
                const connected =
                  ready &&
                  rkAccount &&
                  chain &&
                  (!authenticationStatus ||
                    authenticationStatus === "authenticated");

                return (
                  <div
                    {...(!ready && {
                      "aria-hidden": true,
                      style: {
                        opacity: 0,
                        pointerEvents: "none",
                        userSelect: "none",
                      },
                    })}
                  >
                    {!connected ? (
                      <button
                        onClick={openConnectModal}
                        type="button"
                        className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs sm:text-sm font-semibold shadow-md transition flex items-center gap-2"
                      >
                        {t("wallet.connect")}
                      </button>
                    ) : chain.unsupported || chain.id !== SONEIUM_MINATO_CHAIN_ID ? (
                      <button
                        onClick={handleManualSwitch}
                        type="button"
                        className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-rose-600 to-amber-600 hover:from-rose-500 hover:to-amber-500 text-white text-xs sm:text-sm font-semibold shadow-md transition flex items-center gap-2"
                        title={t("wallet.wrongNetworkNotice")}
                      >
                        <AlertTriangle className="w-4 h-4 shrink-0 text-amber-200" />
                        <span>{t("wallet.switchToSoneium")}</span>
                      </button>
                    ) : (
                      <div className="flex items-center gap-2">
                        {/* Selector de red Soneium Minato */}
                        <button
                          onClick={openChainModal}
                          type="button"
                          className="hidden sm:flex items-center gap-2 px-3 py-2 rounded-xl bg-gray-800/80 hover:bg-gray-800 text-xs text-gray-200 font-medium transition"
                        >
                          {chain.hasIcon && (
                            <div
                              className="w-4 h-4 rounded-full overflow-hidden shrink-0"
                              style={{ background: chain.iconBackground }}
                            >
                              {chain.iconUrl && (
                                <img
                                  alt={chain.name ?? "Chain icon"}
                                  src={chain.iconUrl}
                                  className="w-4 h-4"
                                />
                              )}
                            </div>
                          )}
                          <span>{chain.name}</span>
                        </button>

                        {/* Botón de la Cuenta Conectada (Abre Modal de la Wallet) */}
                        <button
                          onClick={() => setWalletModalOpen(true)}
                          type="button"
                          className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-gray-800/90 hover:bg-gray-800 text-xs sm:text-sm text-gray-100 font-medium transition border border-gray-700/50 shadow-sm"
                        >
                          <div className="w-6 h-6 rounded-full bg-gradient-to-tr from-indigo-500 to-cyan-400 flex items-center justify-center text-[10px] text-white font-bold shrink-0">
                            {rkAccount.displayName
                              ? rkAccount.displayName.slice(0, 2)
                              : "0x"}
                          </div>
                          <span className="font-mono">{rkAccount.displayName}</span>
                          <ChevronDown className="w-3.5 h-3.5 text-gray-400" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              }}
            </ConnectButton.Custom>
          </div>
        </div>
      </header>

      {/* MODAL / POP-UP DE LA WALLET CONECTADA */}
      {walletModalOpen && account && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fadeIn">
          {/* Fondo para cerrar al hacer clic afuera */}
          <div
            className="fixed inset-0"
            onClick={() => setWalletModalOpen(false)}
          />

          <div className="relative z-10 w-full max-w-sm rounded-2xl bg-gray-900 border border-gray-800 p-6 shadow-2xl space-y-4">
            {/* Header del Modal */}
            <div className="flex items-center justify-between pb-3 border-b border-gray-800">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-indigo-600 via-indigo-500 to-cyan-400 flex items-center justify-center text-white font-bold text-sm shadow-md">
                  {account.slice(2, 4).toUpperCase()}
                </div>
                <div>
                  <p className="text-xs text-gray-400 font-medium">{t("wallet.connected")}</p>
                  <p className="text-sm font-bold text-white font-mono">
                    {`${account.slice(0, 6)}...${account.slice(-4)}`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setWalletModalOpen(false)}
                className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800 transition"
                aria-label="Cerrar modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Opciones del Modal */}
            <div className="space-y-2 pt-1">
              {/* Botón Principal Destacado: "Mi Perfil" */}
              <Link
                to={`/creator/${account}`}
                onClick={() => setWalletModalOpen(false)}
                className="bg-blue-600 hover:bg-blue-700 text-white w-full rounded-lg py-2 mb-2 flex items-center justify-center gap-2 font-semibold text-sm shadow-md shadow-blue-600/30 transition text-center"
              >
                <User className="w-4 h-4" />
                <span>{t("nav.profile")}</span>
              </Link>

              {/* Botón: "Copiar dirección" */}
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(account);
                  toast.success(t("wallet.addressCopied"));
                }}
                className="w-full py-2.5 px-4 rounded-lg bg-gray-800 hover:bg-gray-750 text-gray-200 hover:text-white text-sm font-medium transition flex items-center justify-center gap-2 border border-gray-700/60"
              >
                <Copy className="w-4 h-4 text-gray-400" />
                <span>{t("wallet.copyAddress")}</span>
              </button>

              {/* Botón: "Desconectar" */}
              <button
                type="button"
                onClick={handleDisconnect}
                className="w-full py-2.5 px-4 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 hover:text-rose-300 text-sm font-medium transition flex items-center justify-center gap-2 border border-rose-500/20"
              >
                <LogOut className="w-4 h-4" />
                <span>{t("wallet.disconnect")}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* BACKDROP MÓVIL */}
      {mobileMenuOpen && (
        <div
          onClick={() => setMobileMenuOpen(false)}
          className="fixed inset-0 z-30 bg-black/70 backdrop-blur-sm lg:hidden"
        />
      )}

      {/* 2. SIDEBAR LATERAL IZQUIERDO FIJO (250px expandido, ~72px colapsado en desktop, ocultable en móvil) */}
      <aside
        className={`fixed top-20 bottom-0 left-0 z-30 ${
          isSidebarCollapsed ? "w-[250px] lg:w-[72px]" : "w-[250px]"
        } bg-gray-900/75 backdrop-blur-xl flex flex-col justify-between transition-all duration-200 ease-in-out ${
          mobileMenuOpen
            ? "translate-x-0"
            : "-translate-x-full lg:translate-x-0"
        }`}
      >
        {/* Navegación Principal */}
        <div className={`p-4 ${isSidebarCollapsed ? "lg:px-2" : ""} space-y-6 overflow-y-auto`}>
          <div>
            <p
              className={`px-3 mb-2.5 text-[10px] font-bold uppercase tracking-wider text-gray-500 ${
                isSidebarCollapsed ? "lg:hidden" : ""
              }`}
            >
              {t("nav.explore")}
            </p>
            <nav className="space-y-1.5">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive =
                  activeTab === item.id &&
                  !isProfileActive &&
                  !location.pathname.startsWith("/model");
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavClick(item.id)}
                    title={t(item.labelKey)}
                    className={`w-full ${
                      isSidebarCollapsed
                        ? "px-3.5 lg:px-2 py-2.5 justify-start lg:justify-center"
                        : "px-3.5 py-2.5"
                    } rounded-2xl text-left transition flex items-center gap-3 group relative ${
                      isActive
                        ? "bg-indigo-600 text-white shadow-lg shadow-indigo-600/20"
                        : "text-gray-400 hover:text-gray-100 hover:bg-gray-800/70"
                    }`}
                  >
                    <div
                      className={`p-2 rounded-xl transition shrink-0 ${
                        isActive
                          ? "bg-white/15 text-white"
                          : "bg-gray-800/80 text-gray-400 group-hover:text-indigo-400"
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className={`overflow-hidden ${isSidebarCollapsed ? "lg:hidden" : ""}`}>
                      <p className="text-sm font-semibold leading-tight truncate">
                        {t(item.labelKey)}
                      </p>
                      <p
                        className={`text-[11px] truncate ${
                          isActive ? "text-indigo-100" : "text-gray-500"
                        }`}
                      >
                        {t(item.descKey)}
                      </p>
                    </div>
                  </button>
                );
              })}

              {/* ÍTEM DE MENÚ: "Mi Perfil" (Debajo de Minting) */}
              {account ? (
                <Link
                  to={`/creator/${account}`}
                  onClick={() => setMobileMenuOpen(false)}
                  title={t("nav.profile")}
                  className={`w-full ${
                    isSidebarCollapsed
                      ? "px-3.5 lg:px-2 py-2.5 justify-start lg:justify-center"
                      : "px-3.5 py-2.5"
                  } rounded-2xl text-left transition flex items-center gap-3 group relative ${
                    isProfileActive
                      ? "bg-indigo-600 text-white shadow-lg shadow-indigo-600/20"
                      : "text-gray-400 hover:text-gray-100 hover:bg-gray-800/70"
                  }`}
                >
                  <div
                    className={`p-2 rounded-xl transition shrink-0 ${
                      isProfileActive
                        ? "bg-white/15 text-white"
                        : "bg-gray-800/80 text-gray-400 group-hover:text-indigo-400"
                    }`}
                  >
                    <User className="w-4 h-4" />
                  </div>
                  <div className={`overflow-hidden ${isSidebarCollapsed ? "lg:hidden" : ""}`}>
                    <p className="text-sm font-semibold leading-tight truncate">
                      {t("nav.profile")}
                    </p>
                    <p
                      className={`text-[11px] truncate ${
                        isProfileActive ? "text-indigo-100" : "text-gray-500"
                      }`}
                    >
                      {t("nav.profileDesc")}
                    </p>
                  </div>
                </Link>
              ) : (
                <div
                  title={t("nav.connectToProfile")}
                  className={`w-full ${
                    isSidebarCollapsed
                      ? "px-3.5 lg:px-2 py-2.5 justify-start lg:justify-center"
                      : "px-3.5 py-2.5"
                  } rounded-2xl text-left flex items-center gap-3 opacity-40 cursor-not-allowed select-none text-gray-500`}
                >
                  <div className="p-2 rounded-xl bg-gray-800/50 text-gray-500 shrink-0">
                    <User className="w-4 h-4" />
                  </div>
                  <div className={`overflow-hidden ${isSidebarCollapsed ? "lg:hidden" : ""}`}>
                    <p className="text-sm font-semibold leading-tight truncate">
                      {t("nav.profile")}
                    </p>
                    <p className="text-[11px] truncate text-gray-600">
                      {t("nav.connectToProfile")}
                    </p>
                  </div>
                </div>
              )}
            </nav>
          </div>

          {/* Panel de Regla de Negocio On-Chain */}
          <div
            className={`p-4 rounded-2xl bg-gray-950/60 space-y-2 ${
              isSidebarCollapsed ? "lg:hidden" : ""
            }`}
          >
            <div className="flex items-center gap-2 text-xs font-semibold text-gray-200">
              <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
              <span>{t("nav.economyTitle")}</span>
            </div>
            <div className="text-[11px] text-gray-400 space-y-1">
              <div className="flex justify-between">
                <span>{t("nav.creatorShare")}</span>
                <span className="text-emerald-400 font-semibold">97.5%</span>
              </div>
              <div className="flex justify-between">
                <span>{t("nav.marketplaceFee")}</span>
                <span className="text-indigo-400 font-semibold">2.5%</span>
              </div>
              <div className="flex justify-between">
                <span>{t("nav.standards")}</span>
                <span className="text-gray-300 font-mono">ERC-1155 / 2981</span>
              </div>
            </div>
          </div>
        </div>

        {/* Estado del Contrato en Soneium Minato en el pie del Sidebar */}
        <div
          className={`p-4 bg-gray-950/50 ${
            isSidebarCollapsed ? "lg:p-2.5 lg:flex lg:flex-col lg:items-center" : "space-y-2.5"
          }`}
        >
          {isSidebarCollapsed ? (
            <div className="hidden lg:flex flex-col items-center gap-2 py-1">
              <a
                href={`https://soneium-minato.blockscout.com/address/${contractAddress}`}
                target="_blank"
                rel="noreferrer"
                title={t("nav.activeContractTooltip")}
                className="p-2 rounded-xl bg-gray-900 text-emerald-400 hover:text-emerald-300 transition"
              >
                <ShieldCheck className="w-5 h-5" />
              </a>
              <a
                href="https://soneium.org"
                target="_blank"
                rel="noreferrer"
                title="Soneium Network"
                className="p-1.5 rounded-lg opacity-80 hover:opacity-100 transition"
              >
                <img
                  src="/soneium-symbol-white.svg"
                  alt="Soneium"
                  className="w-5 h-5 object-contain pointer-events-none select-none"
                />
              </a>
            </div>
          ) : null}

          <div className={isSidebarCollapsed ? "lg:hidden space-y-2.5" : "space-y-2.5"}>
            {isContractReady ? (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="flex items-center gap-1.5 text-emerald-400 font-semibold">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>{t("nav.activeContract")}</span>
                  </span>
                  <a
                    href={`https://soneium-minato.blockscout.com/address/${contractAddress}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-indigo-400 hover:underline inline-flex items-center gap-1"
                  >
                    <span>Blockscout</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
                <p className="px-2.5 py-1.5 rounded-xl bg-gray-900 font-mono text-[10px] text-gray-300 truncate">
                  {contractAddress}
                </p>
              </div>
            ) : (
              <button
                type="button"
                disabled={isDeploying}
                onClick={onDeployContract}
                className="w-full py-2 px-3 rounded-xl bg-gradient-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 disabled:opacity-50 text-white font-semibold text-xs shadow-md transition flex items-center justify-center gap-1.5"
              >
                <Rocket className="w-3.5 h-3.5" />
                <span>
                  {isDeploying ? t("nav.deployingContract") : t("nav.deployContract")}
                </span>
              </button>
            )}

            {(deployStatus || deployError) && (
              <p
                className={`text-[10px] leading-snug ${
                  deployError ? "text-rose-400" : "text-indigo-300"
                }`}
              >
                {deployError || deployStatus}
              </p>
            )}

            {/* Enlaces de Soporte y Redes Oficiales */}
            <div className="pt-2 border-t border-gray-800/60 space-y-2">
              <a
                href="mailto:blockmaker@cortantescreativos.com.ar"
                title="Contact Support"
                className="text-[11px] text-gray-400 hover:text-blue-500 transition-colors duration-200 flex items-center gap-1.5 group truncate"
              >
                <Mail className="w-3.5 h-3.5 shrink-0 text-gray-400 group-hover:text-blue-500 transition-colors duration-200" />
                <span className="truncate">blockmaker@cortantescreativos.com.ar</span>
              </a>

              <div className="text-[10px] text-gray-500 flex items-center justify-between pt-0.5">
                <a
                  href="https://soneium.org"
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Soneium Minato Testnet (Chain ID: 1946)"
                  className="inline-flex items-center gap-1.5 opacity-80 hover:opacity-100 transition-opacity"
                >
                  <img
                    src="/soneium-logo-white.svg"
                    alt="Soneium"
                    className="h-3.5 w-auto object-contain pointer-events-none select-none"
                    style={{ maxHeight: "15px" }}
                  />
                  <span className="text-[10px] text-gray-400 font-mono">Minato</span>
                </a>
                <a
                  href="https://x.com/BlockMaker3D"
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Follow BlockMaker on X"
                  aria-label="Follow BlockMaker on X"
                  className="text-gray-400 hover:text-blue-500 transition-colors duration-200 inline-flex items-center gap-1"
                >
                  <svg
                    className="w-3.5 h-3.5 fill-current"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                  >
                    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
                  </svg>
                  <span>@BlockMaker3D</span>
                </a>
              </div>
            </div>
          </div>
        </div>
      </aside>

      {/* 3. ÁREA DE CONTENIDO PRINCIPAL AMPLIA Y CON ESPACIADO RESPIRABLE */}
      <div
        className={`pt-20 ${
          isSidebarCollapsed ? "lg:pl-[72px]" : "lg:pl-[250px]"
        } flex-1 flex flex-col min-w-0 transition-all duration-200 ease-in-out`}
      >
        {/* Banner Global de Advertencia de Red Incorrecta */}
        {isWrongNetwork && (
          <div className="bg-gradient-to-r from-amber-950/90 via-rose-950/90 to-amber-950/90 border-b border-amber-500/40 px-4 sm:px-6 py-3 text-xs sm:text-sm text-amber-200 flex flex-col sm:flex-row items-center justify-between gap-3 shadow-xl z-20">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
              <div>
                <p className="font-semibold text-white">
                  {t("wallet.wrongNetworkTitle")}
                </p>
                <p className="text-[11px] sm:text-xs text-amber-300/90">
                  {t("wallet.wrongNetworkBanner")}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleManualSwitch}
              disabled={isSwitchingChain}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 text-white font-semibold text-xs shadow-lg shadow-indigo-600/30 transition flex items-center gap-2 shrink-0 disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${
                  isSwitchingChain ? "animate-spin" : ""
                }`}
              />
              <span>
                {isSwitchingChain
                  ? t("wallet.switchingNetwork")
                  : t("wallet.switchToSoneium")}
              </span>
            </button>
          </div>
        )}

        <main className="flex-1 max-w-[1440px] w-full mx-auto px-5 sm:px-8 lg:px-10 py-8">
          {children}
        </main>

        {/* Footer Global con Branding de Soneium y Enlaces Oficiales */}
        <footer className="mt-auto border-t border-gray-900 bg-gray-950/60 py-6 px-5 sm:px-8 lg:px-10 text-xs text-gray-500 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex flex-col sm:flex-row items-center gap-3 sm:gap-4 text-center sm:text-left">
            <p>© {new Date().getFullYear()} BlockMaker · Decentralized 3D Marketplace</p>
            <span className="hidden sm:inline-block h-3.5 w-px bg-gray-800" aria-hidden="true" />
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-gray-400 font-medium">Powered by</span>
              <a
                href="https://soneium.org"
                target="_blank"
                rel="noopener noreferrer"
                title="Soneium Network"
                aria-label="Soneium Official Website"
                className="inline-flex items-center opacity-80 hover:opacity-100 transition-opacity duration-200"
              >
                <img
                  src="/soneium-logo-white.svg"
                  alt="Soneium"
                  className="h-4 sm:h-[18px] w-auto object-contain pointer-events-none select-none"
                  style={{ maxHeight: "20px" }}
                />
              </a>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-center sm:justify-end gap-4 sm:gap-6">
            <a
              href="mailto:blockmaker@cortantescreativos.com.ar"
              title="Contact Support"
              className="text-gray-400 hover:text-blue-500 transition-colors duration-200 inline-flex items-center gap-1.5"
            >
              <Mail className="w-3.5 h-3.5 text-gray-400" />
              <span>blockmaker@cortantescreativos.com.ar</span>
            </a>
            <a
              href="https://x.com/BlockMaker3D"
              target="_blank"
              rel="noopener noreferrer"
              title="Follow BlockMaker on X"
              aria-label="Follow BlockMaker on X"
              className="text-gray-400 hover:text-blue-500 transition-colors duration-200 inline-flex items-center gap-1"
            >
              <svg className="w-3.5 h-3.5 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
              </svg>
              <span>@BlockMaker3D</span>
            </a>
          </div>
        </footer>
      </div>
    </div>
  );
}
