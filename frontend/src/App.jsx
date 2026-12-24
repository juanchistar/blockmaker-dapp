import React, { useState, useEffect } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  useAccount,
  useWalletClient,
  usePublicClient,
  useSwitchChain,
} from "wagmi";
import Layout from "./components/Layout";
import MarketplaceView from "./components/MarketplaceView";
import MintingView from "./components/MintingView";
import LeaderboardView from "./components/LeaderboardView";
import ErrorBoundary from "./components/ErrorBoundary";
import {
  getSavedContractAddress,
  saveContractAddress,
  isValidContractAddress,
  DESIGN_REGISTRY_ABI,
  DESIGN_REGISTRY_BYTECODE,
} from "./config/contract";
import { soneiumMinato } from "./config/wagmi";

export default function App() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();

  // Actualizar dinámicamente el título de la pestaña según el idioma activo
  useEffect(() => {
    document.title = t("page_title");
  }, [t, i18n.language]);

  // Capturar enlace de referidos (?ref=0x...) en el inicio
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const params = new URLSearchParams(window.location.search);
      const ref = params.get("ref");
      if (ref && /^0x[a-fA-F0-9]{40}$/.test(ref.trim())) {
        const normalized = ref.trim().toLowerCase();
        localStorage.setItem("blockmaker_referrer", normalized);
      }
    } catch (e) {
      console.warn("[App] Error al procesar parámetro de referido ref:", e);
    }
  }, []);
  const [activeTab, setActiveTab] = useState(() =>
    location.pathname === "/marketplace" ? "marketplace" : "home"
  );

  // Sincronizar activeTab cuando cambia la ruta entre / y /marketplace (incluyendo botón Atrás/Adelante)
  useEffect(() => {
    if (location.pathname === "/marketplace") {
      setActiveTab("marketplace");
    } else if (location.pathname === "/" && activeTab === "marketplace") {
      setActiveTab("home");
    }
  }, [location.pathname]);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("Para usted");
  const [selectedCreator, setSelectedCreator] = useState(null);
  const [localMintedDesigns, setLocalMintedDesigns] = useState([]);
  const [contractAddress, setContractAddress] = useState(() =>
    getSavedContractAddress()
  );
  const [isDeploying, setIsDeploying] = useState(false);
  const [deployStatus, setDeployStatus] = useState("");
  const [deployError, setDeployError] = useState("");

  const { address, isConnected, chainId } = useAccount();
  const { data: walletClient } = useWalletClient();
  const publicClient = usePublicClient({ chainId: soneiumMinato.id });
  const { switchChainAsync } = useSwitchChain();

  const isContractReady = isValidContractAddress(contractAddress);

  const handleDesignMinted = (newDesign) => {
    setLocalMintedDesigns((prev) => [newDesign, ...prev]);
  };

  // Manejar navegación hacia el Storefront de un creador (/creator/:address)
  const handleSelectCreator = (creatorAddress) => {
    if (!creatorAddress) return;
    setSelectedCreator(creatorAddress);
    if (activeTab === "minting") {
      setActiveTab("marketplace");
    }
    navigate(`/creator/${encodeURIComponent(creatorAddress)}`);
  };

  const handleBackFromCreator = () => {
    setSelectedCreator(null);
    navigate("/");
  };

  const handleSelectTab = (tabId) => {
    setSelectedCreator(null);
    setActiveTab(tabId);
    if (tabId === "marketplace") {
      if (location.pathname !== "/marketplace") {
        navigate("/marketplace");
      }
    } else if (location.pathname !== "/") {
      navigate("/");
    }
  };

  const ensureSoneiumMinatoChain = async () => {
    if (chainId === soneiumMinato.id) return;

    if (typeof window !== "undefined" && window.ethereum) {
      try {
        await window.ethereum.request({
          method: "wallet_switchEthereumChain",
          params: [{ chainId: "0x79a" }], // 1946 en hexadecimal
        });
        return;
      } catch (switchErr) {
        if (
          switchErr?.code === 4902 ||
          switchErr?.data?.originalError?.code === 4902
        ) {
          await window.ethereum.request({
            method: "wallet_addEthereumChain",
            params: [
              {
                chainId: "0x79a",
                chainName: "Soneium Minato Testnet",
                nativeCurrency: {
                  name: "Ether",
                  symbol: "ETH",
                  decimals: 18,
                },
                rpcUrls: ["https://rpc.minato.soneium.org/"],
                blockExplorerUrls: ["https://soneium-minato.blockscout.com"],
              },
            ],
          });
          return;
        }
      }
    }

    if (switchChainAsync) {
      await switchChainAsync({ chainId: soneiumMinato.id });
    }
  };

  const handleDeployFromBrowserWallet = async () => {
    setDeployError("");
    setDeployStatus("");

    if (!isConnected || !walletClient) {
      setDeployError(
        "Conecta primero tu wallet arriba a la derecha con el botón de RainbowKit."
      );
      return;
    }

    try {
      setIsDeploying(true);
      setDeployStatus("Verificando red Soneium Minato Testnet...");

      await ensureSoneiumMinatoChain();

      setDeployStatus("Firma el despliegue en tu wallet...");

      const hash = await walletClient.deployContract({
        abi: DESIGN_REGISTRY_ABI,
        bytecode: DESIGN_REGISTRY_BYTECODE,
        account: address,
        chain: soneiumMinato,
        args: [],
      });

      setDeployStatus(
        `Tx enviada (${hash.slice(0, 8)}...). Esperando bloque...`
      );

      const receipt = await publicClient.waitForTransactionReceipt({ hash });

      if (receipt.contractAddress) {
        saveContractAddress(receipt.contractAddress);
        setContractAddress(receipt.contractAddress);
        setDeployStatus("¡Contrato desplegado con éxito!");
      }
    } catch (err) {
      setDeployError(
        err.shortMessage || err.message || "Error al desplegar el contrato."
      );
    } finally {
      setIsDeploying(false);
    }
  };

  const isSpecialRoute =
    location.pathname.startsWith("/creator") ||
    location.pathname.startsWith("/model");

  return (
    <Layout
      activeTab={activeTab}
      onSelectTab={handleSelectTab}
      searchQuery={searchQuery}
      onSearchChange={setSearchQuery}
      contractAddress={contractAddress}
      isContractReady={isContractReady}
      isDeploying={isDeploying}
      onDeployContract={handleDeployFromBrowserWallet}
      deployStatus={deployStatus}
      deployError={deployError}
    >
      <ErrorBoundary>
        {activeTab === "minting" && !isSpecialRoute ? (
          <MintingView
            contractAddress={contractAddress}
            onDesignMinted={handleDesignMinted}
          />
        ) : activeTab === "leaderboard" && !isSpecialRoute ? (
          <LeaderboardView />
        ) : (
          <MarketplaceView
            contractAddress={contractAddress}
            localMintedDesigns={localMintedDesigns}
            onlyOwned={activeTab === "purchases" && !isSpecialRoute}
            showHero={activeTab === "home" && location.pathname === "/" && !isSpecialRoute}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            selectedCategory={selectedCategory}
            onSelectCategory={setSelectedCategory}
            selectedCreator={selectedCreator}
            onSelectCreator={handleSelectCreator}
            onBackFromCreator={handleBackFromCreator}
            onSwitchToMint={() => handleSelectTab("minting")}
          />
        )}
      </ErrorBoundary>
    </Layout>
  );
}
