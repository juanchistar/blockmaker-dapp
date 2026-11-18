import { parseAbiItem } from "viem";
import { DESIGN_REGISTRY_ABI, isValidContractAddress } from "../config/contract";

/**
 * Servicio centralizado para el rastreo y persistencia de métricas de Quests:
 * - Modelos 3D inspeccionados por wallet (sin duplicados)
 * - Descargas reales de archivos STL/3MF por modelo y por creador
 * - Ventas reales verificadas on-chain en Soneium Minato
 */

// =========================================================================
// 1. INSPECCIÓN DE MODELOS EN EL VISOR 3D (Misión 5)
// =========================================================================

export function getInspectedStorageKey(walletAddress) {
  return `blockmaker_inspected_models_${(walletAddress || "guest").toLowerCase()}`;
}

export function getInspectedModels(walletAddress) {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(getInspectedStorageKey(walletAddress));
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function recordInspectedModel(modelId, walletAddress) {
  if (typeof window === "undefined") return;
  if (modelId === null || modelId === undefined || modelId === "") return;

  const key = getInspectedStorageKey(walletAddress);
  const strId = String(modelId);

  try {
    const current = getInspectedModels(walletAddress);
    if (!current.includes(strId)) {
      const updated = [...current, strId];
      localStorage.setItem(key, JSON.stringify(updated));

      // Notificar a hooks y componentes activos
      window.dispatchEvent(
        new CustomEvent("blockmaker_model_inspected", {
          detail: { modelId: strId, walletAddress, count: updated.length },
        })
      );
    }
  } catch (err) {
    console.error("Error al registrar modelo 3D inspeccionado:", err);
  }
}

// =========================================================================
// 2. DESCARGAS REALES DE MODELOS STL/3MF (Misión 10)
// =========================================================================

export function getDownloadsStorageKey(creatorAddress) {
  return `blockmaker_creator_downloads_${(creatorAddress || "guest").toLowerCase()}`;
}

export function recordModelDownload(modelId, creatorAddress) {
  if (typeof window === "undefined") return;
  if (modelId === null || modelId === undefined || modelId === "") return;

  const strId = String(modelId);

  try {
    // 1. Registro global por modelo
    const globalRaw = localStorage.getItem("blockmaker_model_downloads");
    const globalObj = globalRaw ? JSON.parse(globalRaw) : {};
    globalObj[strId] = (globalObj[strId] || 0) + 1;
    localStorage.setItem("blockmaker_model_downloads", JSON.stringify(globalObj));

    // 2. Registro asociado al creador del modelo
    if (creatorAddress) {
      const creatorKey = getDownloadsStorageKey(creatorAddress);
      const creatorRaw = localStorage.getItem(creatorKey);
      const creatorObj = creatorRaw ? JSON.parse(creatorRaw) : {};
      creatorObj[strId] = (creatorObj[strId] || 0) + 1;
      localStorage.setItem(creatorKey, JSON.stringify(creatorObj));
    }

    // Notificar evento en tiempo real
    window.dispatchEvent(
      new CustomEvent("blockmaker_download_recorded", {
        detail: {
          modelId: strId,
          creatorAddress,
          downloads: globalObj[strId],
        },
      })
    );
  } catch (err) {
    console.error("Error al registrar descarga de modelo:", err);
  }
}

export function getCreatorMaxDownloads(creatorAddress, creatorModels = []) {
  if (typeof window === "undefined" || !creatorAddress) return 0;

  let maxDownloads = 0;

  try {
    const creatorKey = getDownloadsStorageKey(creatorAddress);
    const creatorRaw = localStorage.getItem(creatorKey);
    if (creatorRaw) {
      const creatorObj = JSON.parse(creatorRaw);
      const values = Object.values(creatorObj);
      if (values.length > 0) {
        maxDownloads = Math.max(0, ...values.map((v) => Number(v) || 0));
      }
    }
  } catch (err) {
    console.warn("Error al leer descargas locales del creador:", err);
  }

  // Combinar con métricas on-chain si los modelos del creador tienen totalMinted
  if (Array.isArray(creatorModels) && creatorModels.length > 0) {
    for (const m of creatorModels) {
      const onChainMinted = Number(m.totalMinted || 0);
      if (onChainMinted > maxDownloads) {
        maxDownloads = onChainMinted;
      }
    }
  }

  return maxDownloads;
}

// =========================================================================
// 3. CONSULTA DE VENTAS REALES ON-CHAIN EN SONEIUM MINATO (Misión 9)
// =========================================================================

export async function checkCreatorOnChainSales(
  publicClient,
  contractAddress,
  creatorAddress,
  creatorModels = []
) {
  if (
    !publicClient ||
    !creatorAddress ||
    !isValidContractAddress(contractAddress)
  ) {
    return { hasSales: false, count: 0 };
  }

  const normalizedCreator = creatorAddress.toLowerCase();

  // 1. Consulta directa de eventos DesignPurchased en Soneium Minato
  try {
    const logs = await publicClient.getLogs({
      address: contractAddress,
      event: parseAbiItem(
        "event DesignPurchased(uint256 indexed tokenId, address indexed buyer, address indexed creator, uint256 amount, uint256 totalPrice, uint256 feeAmount, uint256 creatorProceeds)"
      ),
      args: {
        creator: creatorAddress,
      },
      fromBlock: 0n,
    });

    if (logs && logs.length > 0) {
      return { hasSales: true, count: logs.length };
    }
  } catch (err) {
    console.warn(
      "[questsTracker] Consulta de getLogs restringida o con error, verificando estado de designs:",
      err
    );
  }

  // 2. Verificación secundaria: Inspeccionar totalMinted de los diseños acuñados por este creador
  try {
    if (Array.isArray(creatorModels) && creatorModels.length > 0) {
      for (const m of creatorModels) {
        if (!m.tokenId && m.tokenId !== 0) continue;
        if (m.isDemo) continue;

        const designData = await publicClient.readContract({
          address: contractAddress,
          abi: DESIGN_REGISTRY_ABI,
          functionName: "designs",
          args: [BigInt(m.tokenId)],
        });

        const creator = (designData?.[1] ?? designData?.creator ?? "").toLowerCase();
        if (creator === normalizedCreator) {
          const totalMinted = Number(
            designData?.[5] ?? designData?.totalMinted ?? 0
          );
          const initialSupply = Number(
            designData?.[4] ?? designData?.initialSupply ?? 1
          );

          // Si se han emitido más tokens que la cantidad inicial acuñada, hubo venta
          if (totalMinted > initialSupply || (initialSupply === 1 && totalMinted > 1)) {
            return { hasSales: true, count: totalMinted - initialSupply };
          }
        }
      }
    }
  } catch (err) {
    console.warn("[questsTracker] Error al verificar designs on-chain:", err);
  }

  return { hasSales: false, count: 0 };
}
