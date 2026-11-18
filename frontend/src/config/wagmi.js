import { getDefaultConfig } from "@rainbow-me/rainbowkit";
import { defineChain } from "viem";
import { hardhat } from "viem/chains";

/**
 * Definición oficial de la red Soneium Minato Testnet (Chain ID: 1946)
 */
export const soneiumMinato = defineChain({
  id: 1946,
  name: "Soneium Minato Testnet",
  nativeCurrency: {
    decimals: 18,
    name: "Ether",
    symbol: "ETH",
  },
  rpcUrls: {
    default: {
      http: ["https://rpc.minato.soneium.org/"],
    },
    public: {
      http: ["https://rpc.minato.soneium.org/"],
    },
  },
  blockExplorers: {
    default: {
      name: "Soneium Minato Blockscout",
      url: "https://soneium-minato.blockscout.com",
    },
  },
  testnet: true,
});

export const wagmiConfig = getDefaultConfig({
  appName: "BlockMaker 3D Marketplace",
  // Project ID público de desarrollo para WalletConnect / RainbowKit
  projectId:
    import.meta.env.VITE_WALLETCONNECT_PROJECT_ID ||
    "3a8170812b534d0ff9d794f19a901d64",
  chains: [soneiumMinato, hardhat],
  ssr: false,
});
