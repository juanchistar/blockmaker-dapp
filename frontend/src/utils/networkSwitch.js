/**
 * Utilidades para verificación y cambio de red a Soneium Minato Testnet
 * Chain ID oficial: 1946 (0x79a)
 */

export const SONEIUM_MINATO_CHAIN_ID = 1946;
export const SONEIUM_MINATO_HEX_ID = "0x79a";

export const SONEIUM_MINATO_CHAIN_CONFIG = {
  chainId: SONEIUM_MINATO_HEX_ID,
  chainName: "Soneium Minato Testnet",
  nativeCurrency: {
    name: "Ether",
    symbol: "ETH",
    decimals: 18,
  },
  rpcUrls: ["https://rpc.minato.soneium.org/"],
  blockExplorerUrls: ["https://soneium-minato.blockscout.com"],
};

/**
 * Valida si un chainId numérico o string corresponde a Soneium Minato Testnet
 */
export function isSoneiumMinato(chainId) {
  if (!chainId) return false;
  return Number(chainId) === SONEIUM_MINATO_CHAIN_ID;
}

/**
 * Solicita a la wallet del usuario el cambio a Soneium Minato Testnet.
 * Si la red no está agregada en la billetera (error 4902), la añade automáticamente
 * con su RPC oficial, símbolo ETH y explorador Blockscout.
 *
 * @param {Object} options
 * @param {Function} [options.switchChainAsync] Hook de wagmi si está disponible
 * @returns {Promise<boolean>}
 */
export async function switchToSoneiumMinato({ switchChainAsync } = {}) {
  // 1. Intentar primero con el hook de Wagmi
  if (typeof switchChainAsync === "function") {
    try {
      await switchChainAsync({ chainId: SONEIUM_MINATO_CHAIN_ID });
      return true;
    } catch (wagmiErr) {
      console.warn(
        "[NetworkSwitch] switchChainAsync de wagmi falló o requiere fallback directo:",
        wagmiErr
      );
      // Si el usuario canceló explícitamente en su billetera, propagar el error
      if (
        wagmiErr?.code === 4001 ||
        wagmiErr?.cause?.code === 4001 ||
        wagmiErr?.message?.toLowerCase().includes("user rejected")
      ) {
        throw wagmiErr;
      }
    }
  }

  // 2. Fallback directo mediante window.ethereum
  if (typeof window !== "undefined" && window.ethereum) {
    try {
      await window.ethereum.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: SONEIUM_MINATO_HEX_ID }],
      });
      return true;
    } catch (switchError) {
      // Código 4902: La cadena no está registrada en MetaMask / Rabby / etc.
      const isUnrecognized =
        switchError?.code === 4902 ||
        switchError?.data?.originalError?.code === 4902 ||
        switchError?.message?.includes("Unrecognized chain ID") ||
        switchError?.message?.includes("wallet_addEthereumChain") ||
        switchError?.message?.includes("4902");

      if (isUnrecognized) {
        await window.ethereum.request({
          method: "wallet_addEthereumChain",
          params: [SONEIUM_MINATO_CHAIN_CONFIG],
        });
        return true;
      }

      throw switchError;
    }
  }

  throw new Error("No Web3 provider (window.ethereum) found");
}
