import { createPublicClient, http } from "viem";
import artifact from "./DesignRegistry3DArtifact.json";
import { soneiumMinato } from "./wagmi";

const STORAGE_KEY = "blockmaker_soneium_contract_address";

export const SONEIUM_RPC_URL = "https://rpc.minato.soneium.org";

export const ENV_CONTRACT_ADDRESS =
  import.meta.env.VITE_CONTRACT_ADDRESS ||
  "0x3c612a46b26ed10b4e4c905a877d64fdde17db7a";

export const publicSoneiumClient = createPublicClient({
  chain: soneiumMinato,
  transport: http(SONEIUM_RPC_URL),
});

export function getSavedContractAddress() {
  if (typeof window !== "undefined") {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved && saved.startsWith("0x") && saved.length === 42) {
      return saved;
    }
  }
  return ENV_CONTRACT_ADDRESS;
}

export function saveContractAddress(address) {
  if (typeof window !== "undefined" && address) {
    window.localStorage.setItem(STORAGE_KEY, address);
  }
}

export function isValidContractAddress(address) {
  return (
    Boolean(address) &&
    address.startsWith("0x") &&
    address.length === 42 &&
    address !== "0x0000000000000000000000000000000000000000"
  );
}

export const CONTRACT_ADDRESS = getSavedContractAddress();
export const IS_CONTRACT_DEPLOYED = isValidContractAddress(CONTRACT_ADDRESS);

export const DESIGN_REGISTRY_ABI = artifact.abi;
export const DESIGN_REGISTRY_BYTECODE = artifact.bytecode;
