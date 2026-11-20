import { parseAbiItem } from "viem";
import {
  DESIGN_REGISTRY_ABI,
  isValidContractAddress,
  publicSoneiumClient,
} from "../config/contract";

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
  const client = publicClient || publicSoneiumClient;

  if (
    !client ||
    !creatorAddress ||
    !isValidContractAddress(contractAddress)
  ) {
    return { hasSales: false, count: 0 };
  }

  const normalizedCreator = creatorAddress.toLowerCase();

  // 1. Verificación primaria: Estado contable on-chain de los diseños del creador
  // Compara totalMinted con balanceOf(creator, tokenId). En DesignRegistry3D,
  // cuando un comprador ejecuta buyDesign, totalMinted se incrementa mientras que
  // el balance del creador se mantiene intacto (totalMinted > creatorBalance).
  try {
    let candidateDesigns = [];

    if (Array.isArray(creatorModels) && creatorModels.length > 0) {
      candidateDesigns = creatorModels.filter((m) => {
        if (!m || m.isDemo) return false;
        const c = String(m.creatorAddress || m.creator || "").toLowerCase();
        return !c || c === normalizedCreator;
      });
    }

    // Si candidateDesigns está vacío, consultar getAllDesigns() del contrato
    if (candidateDesigns.length === 0) {
      try {
        const allDesigns = await client.readContract({
          address: contractAddress,
          abi: DESIGN_REGISTRY_ABI,
          functionName: "getAllDesigns",
        });
        if (Array.isArray(allDesigns)) {
          candidateDesigns = allDesigns.filter(
            (d) => String(d.creator || "").toLowerCase() === normalizedCreator
          );
        }
      } catch (errDesigns) {
        console.warn("[questsTracker] Error al llamar getAllDesigns:", errDesigns);
      }
    }

    let totalSalesDetected = 0;
    for (const design of candidateDesigns) {
      const rawTokenId = design.tokenId ?? design.id;
      if (rawTokenId === undefined || rawTokenId === null) continue;

      const tokenId = BigInt(rawTokenId);

      try {
        const designData = await client.readContract({
          address: contractAddress,
          abi: DESIGN_REGISTRY_ABI,
          functionName: "designs",
          args: [tokenId],
        });

        const designCreator = String(
          designData?.[1] ?? designData?.creator ?? ""
        ).toLowerCase();

        if (designCreator === normalizedCreator || !designCreator) {
          const totalMinted = BigInt(
            designData?.[5] ?? designData?.totalMinted ?? design.totalMinted ?? 0
          );

          if (totalMinted > 0n) {
            // Consultar el balance del creador para este tokenId
            const creatorBalance = await client.readContract({
              address: contractAddress,
              abi: DESIGN_REGISTRY_ABI,
              functionName: "balanceOf",
              args: [creatorAddress, tokenId],
            });

            // Si totalMinted > creatorBalance, significa que al menos un token fue vendido/adquirido por otro usuario
            if (totalMinted > BigInt(creatorBalance)) {
              const salesForThis = Number(totalMinted - BigInt(creatorBalance));
              totalSalesDetected += Math.max(1, salesForThis);
            }
          }
        }
      } catch (errToken) {
        console.warn(`[questsTracker] Error al verificar tokenId ${tokenId}:`, errToken);
      }
    }

    if (totalSalesDetected > 0) {
      return { hasSales: true, count: totalSalesDetected };
    }
  } catch (err) {
    console.warn("[questsTracker] Error en verificación contable de ventas:", err);
  }

  // 2. Verificación secundaria: Eventos DesignPurchased en rango de bloques seguro (<1000)
  try {
    const currentBlock = await client.getBlockNumber();
    const fromBlock = currentBlock > 950n ? currentBlock - 950n : 0n;

    const logs = await client.getLogs({
      address: contractAddress,
      event: parseAbiItem(
        "event DesignPurchased(uint256 indexed tokenId, address indexed buyer, address indexed creator, uint256 amount, uint256 totalPrice, uint256 feeAmount, uint256 creatorProceeds)"
      ),
      args: {
        creator: creatorAddress,
      },
      fromBlock,
      toBlock: currentBlock,
    });

    if (logs && logs.length > 0) {
      return { hasSales: true, count: logs.length };
    }
  } catch (errLogs) {
    console.warn("[questsTracker] Error en getLogs seguro:", errLogs);
  }

  return { hasSales: false, count: 0 };
}
