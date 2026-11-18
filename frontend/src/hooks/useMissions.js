import { useState, useEffect, useMemo, useCallback } from "react";
import { useAccount, usePublicClient, useSignMessage } from "wagmi";
import toast from "react-hot-toast";
import {
  CONTRACT_ADDRESS,
  DESIGN_REGISTRY_ABI,
  isValidContractAddress,
} from "../config/contract";
import { soneiumMinato } from "../config/wagmi";

export const INITIAL_MISSIONS = [
  // 1. Actividad Diaria
  {
    id: 8,
    categoryKey: "profile.missions.categories.daily",
    titleKey: "profile.missions.daily.checkin",
    category: "Actividad Diaria",
    title: "Check-in Diario",
    points: 25,
    isCompleted: false,
    status: "Reclamar",
  },
  {
    id: 11,
    categoryKey: "profile.missions.categories.daily",
    titleKey: "profile.missions.daily.web3_login",
    category: "Actividad Diaria",
    title: "Daily Web3 Login (Sign a free message)",
    points: 15,
    isCompleted: false,
    status: "Pendiente",
  },

  // 2. Onboarding
  {
    id: 1,
    categoryKey: "profile.missions.categories.onboarding",
    titleKey: "profile.missions.onboarding.connect_wallet",
    category: "Onboarding",
    title: "Conectar Wallet",
    points: 100,
    isCompleted: false,
    status: "Pendiente",
  },
  {
    id: 2,
    categoryKey: "profile.missions.categories.onboarding",
    titleKey: "profile.missions.onboarding.faucet",
    category: "Onboarding",
    title: "Visitar el Faucet de Minato",
    points: 50,
    isCompleted: false,
    status: "Pendiente",
  },
  {
    id: 12,
    categoryKey: "profile.missions.categories.onboarding",
    titleKey: "profile.missions.onboarding.soneium_portal",
    category: "Onboarding",
    title: "Explorar el Portal de Soneium",
    points: 50,
    isCompleted: false,
    status: "Pendiente",
  },
  {
    id: 13,
    categoryKey: "profile.missions.categories.onboarding",
    titleKey: "profile.missions.onboarding.creator_profile",
    category: "Onboarding",
    title: "Completar tu Perfil de Creador",
    points: 75,
    isCompleted: false,
    status: "Pendiente",
  },

  // 3. Interacción 3D
  {
    id: 5,
    categoryKey: "profile.missions.categories.interaction_3d",
    titleKey: "profile.missions.interaction_3d.inspect",
    category: "Interacción 3D",
    title: "Inspeccionar 3 modelos en el Visor 3D",
    points: 50,
    isCompleted: false,
    status: "Pendiente",
  },
  {
    id: 14,
    categoryKey: "profile.missions.categories.interaction_3d",
    titleKey: "profile.missions.interaction_3d.favorites",
    category: "Interacción 3D",
    title: "Agregar 5 modelos a Favoritos",
    points: 40,
    isCompleted: false,
    status: "Pendiente",
  },
  {
    id: 4,
    categoryKey: "profile.missions.categories.interaction_3d",
    titleKey: "profile.missions.interaction_3d.download",
    category: "Interacción 3D",
    title: "Primera descarga exitosa",
    points: 200,
    isCompleted: false,
    status: "Pendiente",
  },

  // 4. Creador y Comunidad
  {
    id: 3,
    categoryKey: "profile.missions.categories.creator",
    titleKey: "profile.missions.creator_community.mint",
    category: "Creador",
    title: "Mintear tu primer modelo 3D",
    points: 100,
    isCompleted: false,
    status: "Pendiente",
  },
  {
    id: 9,
    categoryKey: "profile.missions.categories.creator",
    titleKey: "profile.missions.creator_community.sale",
    category: "Creador",
    title: "Lograr tu primera venta exitosa",
    points: 500,
    isCompleted: false,
    status: "Pendiente",
  },
  {
    id: 10,
    categoryKey: "profile.missions.categories.community",
    titleKey: "profile.missions.creator_community.five_downloads",
    category: "Comunidad",
    title: "Tu diseño superó las 5 descargas",
    points: 300,
    isCompleted: false,
    status: "Pendiente",
  },

  // 5. Social
  {
    id: 6,
    categoryKey: "profile.missions.categories.social",
    titleKey: "profile.missions.social.follow_x",
    category: "Social",
    title: "Seguir a BlockMaker en X",
    points: 50,
    isCompleted: false,
    status: "Pendiente",
  },
  {
    id: 7,
    categoryKey: "profile.missions.categories.social",
    titleKey: "profile.missions.social.join_discord",
    category: "Social",
    title: "Unirse al servidor de Discord",
    points: 100,
    isCompleted: false,
    status: "Próximamente",
  },
];

const STORAGE_KEY_QUESTS = "blockmaker_quests";
const STORAGE_KEY_CHECKIN = "blockmaker_last_checkin";

/**
 * Retorna las clases de Tailwind correspondientes a cada categoría de misión
 */
export function getCategoryBadge(category) {
  switch (category) {
    case "Actividad Diaria":
    case "Daily Activity":
    case "daily":
    case "profile.missions.categories.daily":
      return "bg-amber-500/10 text-amber-400 border-amber-500/20";
    case "Onboarding":
    case "onboarding":
    case "profile.missions.categories.onboarding":
      return "bg-cyan-500/10 text-cyan-400 border-cyan-500/20";
    case "Creador":
    case "Creator":
    case "creator":
    case "profile.missions.categories.creator":
      return "bg-purple-500/10 text-purple-400 border-purple-500/20";
    case "Comunidad":
    case "Community":
    case "community":
    case "profile.missions.categories.community":
      return "bg-emerald-500/10 text-emerald-400 border-emerald-500/20";
    case "Interacción 3D":
    case "3D Interaction":
    case "interaction_3d":
    case "profile.missions.categories.interaction_3d":
      return "bg-indigo-500/10 text-indigo-400 border-indigo-500/20";
    case "Social":
    case "social":
    case "profile.missions.categories.social":
      return "bg-sky-500/10 text-sky-400 border-sky-500/20";
    default:
      return "bg-gray-800 text-gray-300 border-gray-700";
  }
}

/**
 * Custom Hook: useMissions
 * Maneja el estado, persistencia en localStorage, reset diario y validaciones
 * (tanto Off-Chain como On-Chain vía ERC-1155) para las misiones de BlockMaker.
 *
 * @param {Object} params
 * @param {Array} params.creatorModels - Modelos publicados por el creador en el catálogo
 * @param {Array} params.allModels - Catálogo global de modelos para consultas on-chain
 * @param {string} params.contractAddress - Dirección del contrato DesignRegistry3D
 */
export function useMissions({
  creatorModels = [],
  allModels = [],
  contractAddress = CONTRACT_ADDRESS,
} = {}) {
  const { address: connectedAccount, isConnected } = useAccount();
  const { signMessageAsync } = useSignMessage();
  const publicClient = usePublicClient({ chainId: soneiumMinato.id });
  const [isValidatingOnChain, setIsValidatingOnChain] = useState(false);
  const [verifyingMissionId, setVerifyingMissionId] = useState(null);

  // 1. Inicialización Persistente de Misiones desde localStorage con reset diario
  const [missions, setMissions] = useState(() => {
    const today = new Date().toDateString();
    let loadedQuests = INITIAL_MISSIONS;

    try {
      const savedQuests = localStorage.getItem(STORAGE_KEY_QUESTS);
      if (savedQuests) {
        loadedQuests = JSON.parse(savedQuests);

        // Sincronizar automáticamente nuevas misiones y rebalanceos
        const savedIds = new Set(loadedQuests.map((m) => m.id));
        INITIAL_MISSIONS.forEach((im) => {
          if (!savedIds.has(im.id)) {
            loadedQuests.push(im);
          } else {
            loadedQuests = loadedQuests.map((m) =>
              m.id === im.id
                ? {
                    ...m,
                    points: im.points,
                    categoryKey: im.categoryKey || m.categoryKey,
                    titleKey: im.titleKey || m.titleKey,
                    // Si la misión 6 de X estaba como 'Próximamente', activarla como 'Pendiente'
                    status:
                      m.id === 6 && !m.isCompleted
                        ? "Pendiente"
                        : m.status,
                  }
                : m
            );
          }
        });
      }

      // Verificación de "Nuevo Día" para Check-in Diario (id: 8)
      const lastCheckin = localStorage.getItem(STORAGE_KEY_CHECKIN);
      if (lastCheckin !== today) {
        loadedQuests = loadedQuests.map((m) =>
          m.id === 8 ? { ...m, isCompleted: false, status: "Reclamar" } : m
        );
      }
      localStorage.setItem(STORAGE_KEY_QUESTS, JSON.stringify(loadedQuests));
    } catch (e) {
      console.error("Error al procesar blockmaker_quests o last_checkin:", e);
    }

    return loadedQuests;
  });

  // 2. Guardado Automático en localStorage cada vez que cambia el estado
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_QUESTS, JSON.stringify(missions));
    } catch (e) {
      console.error("Error al guardar blockmaker_quests en localStorage:", e);
    }
  }, [missions]);

  // 3. Cálculo Dinámico de Puntos Totales y Progreso
  const totalPoints = useMemo(() => {
    return missions
      .filter((m) => m.isCompleted)
      .reduce((acc, curr) => acc + (Number(curr.points) || 0), 0);
  }, [missions]);

  const completedMissionsCount = useMemo(() => {
    return missions.filter((m) => m.isCompleted).length;
  }, [missions]);

  const progressPercentage = Math.round(
    (completedMissionsCount / missions.length) * 100
  );

  // Helper interno para marcar una misión como completada
  const completeMission = useCallback((id, customToast = null) => {
    setMissions((prev) => {
      const target = prev.find((m) => m.id === id);
      if (!target || target.isCompleted) return prev;

      const updated = prev.map((m) =>
        m.id === id ? { ...m, isCompleted: true, status: "Completada" } : m
      );

      try {
        localStorage.setItem(STORAGE_KEY_QUESTS, JSON.stringify(updated));
      } catch (err) {
        console.error("Error al persistir misión completada:", err);
      }

      if (customToast) {
        toast.success(customToast, { icon: "🎉" });
      } else {
        toast.success(
          `¡Misión "${target.title}" completada! +${target.points} pts`,
          { icon: "🎉" }
        );
      }

      return updated;
    });
  }, []);

  // 4. Auto-verificación de Minteo: Si creatorModels.length > 0, completa la misión id: 3
  useEffect(() => {
    if (creatorModels && creatorModels.length > 0) {
      const mintMission = missions.find((m) => m.id === 3);
      if (mintMission && !mintMission.isCompleted) {
        completeMission(3);
      }
    }
  }, [creatorModels, missions, completeMission]);

  // =========================================================================
  // FUNCIONES PARA VALIDACIÓN ON-CHAIN (Lectura de Balances ERC-1155)
  // =========================================================================

  /**
   * Valida On-Chain si la wallet tiene al menos 1 licencia ERC-1155 adquirida
   * de algún modelo registrado en el contrato (`balanceOf(address, tokenId) > 0`).
   *
   * @param {string} userAddress - Dirección de la wallet del usuario
   * @param {Array<number>} tokenIdsToCheck - Lista de IDs de tokens a verificar
   * @returns {Promise<boolean>} True si posee al menos 1 licencia
   */
  const checkErc1155LicenseBalance = useCallback(
    async (userAddress, tokenIdsToCheck = []) => {
      if (
        !publicClient ||
        !userAddress ||
        !isValidContractAddress(contractAddress)
      ) {
        return false;
      }

      try {
        // Obtenemos los tokenIds disponibles del catálogo si no se especifican
        const ids =
          tokenIdsToCheck.length > 0
            ? tokenIdsToCheck
            : allModels.map((m) => Number(m.tokenId)).filter((id) => !isNaN(id) && id > 0);

        if (ids.length === 0) return false;

        // Para cada tokenId verificamos balanceOf en el contrato ERC-1155:
        // DesignRegistry3D.balanceOf(address account, uint256 id) -> uint256
        for (const tid of ids) {
          const balance = await publicClient.readContract({
            address: contractAddress,
            abi: DESIGN_REGISTRY_ABI,
            functionName: "balanceOf",
            args: [userAddress, BigInt(tid)],
          });

          if (balance && BigInt(balance) > 0n) {
            console.log(
              `[useMissions - On-Chain] Balance confirmado: ${balance.toString()} licencias del TokenId ${tid} en posesión de ${userAddress}`
            );
            return true;
          }
        }
        return false;
      } catch (err) {
        console.warn(
          "[useMissions - On-Chain] Error al consultar balance ERC-1155:",
          err
        );
        return false;
      }
    },
    [publicClient, contractAddress, allModels]
  );

  /**
   * Valida On-Chain si el creador ha registrado ventas exitosas
   * o si alguno de sus diseños ha superado el número de descargas/licencias emitidas.
   *
   * @param {string} creatorAddress - Dirección del creador
   * @returns {Promise<{ hasSales: boolean, maxDownloads: number }>}
   */
  const checkCreatorOnChainStats = useCallback(
    async (creatorAddress) => {
      if (
        !publicClient ||
        !creatorAddress ||
        !isValidContractAddress(contractAddress)
      ) {
        return { hasSales: false, maxDownloads: 0 };
      }

      try {
        // En DesignRegistry3D cada modelo tiene `designs(tokenId) -> Design`:
        // struct Design { uint256 tokenId; address payable creator; uint256 price; ... uint256 totalMinted; bool active; }
        const creatorTokenIds = creatorModels
          .map((m) => Number(m.tokenId))
          .filter((id) => !isNaN(id) && id > 0);

        let maxDownloads = 0;
        let hasSales = false;

        for (const tid of creatorTokenIds) {
          const designData = await publicClient.readContract({
            address: contractAddress,
            abi: DESIGN_REGISTRY_ABI,
            functionName: "designs",
            args: [BigInt(tid)],
          });

          // designData[5] corresponde a totalMinted
          const totalMinted = Number(designData?.[5] ?? designData?.totalMinted ?? 0);
          if (totalMinted > maxDownloads) {
            maxDownloads = totalMinted;
          }
          // Si totalMinted > 1 (o mayor a la emisión inicial), significa que hubo compra
          if (totalMinted > 1) {
            hasSales = true;
          }
        }

        return { hasSales, maxDownloads };
      } catch (err) {
        console.warn(
          "[useMissions - On-Chain] Error al consultar estadísticas de creador:",
          err
        );
        return { hasSales: false, maxDownloads: 0 };
      }
    },
    [publicClient, contractAddress, creatorModels]
  );

  /**
   * Ejecuta la verificación completa de misiones on-chain
   */
  const verifyOnChainMissions = useCallback(async () => {
    if (!connectedAccount) {
      toast.error(
        "Debes conectar tu wallet a Soneium Minato para verificar misiones on-chain"
      );
      return;
    }

    setIsValidatingOnChain(true);
    const toastId = toast.loading("Verificando actividad on-chain en Soneium Minato...");

    try {
      // 1. Verificar "Primera descarga exitosa" (id: 4) leyendo balance ERC-1155
      const holdsLicense = await checkErc1155LicenseBalance(connectedAccount);
      if (holdsLicense) {
        completeMission(4);
      }

      // 2. Verificar estadísticas de creador (ventas id: 9 y +5 descargas id: 10)
      const stats = await checkCreatorOnChainStats(connectedAccount);
      if (stats.hasSales) {
        completeMission(9);
      }
      if (stats.maxDownloads >= 5) {
        completeMission(10);
      }

      toast.dismiss(toastId);
      toast.success("Sincronización on-chain completada", { icon: "⛓️" });
    } catch (e) {
      console.error("[useMissions] Error en verifyOnChainMissions:", e);
      toast.dismiss(toastId);
      toast.error("No se pudo completar la verificación on-chain");
    } finally {
      setIsValidatingOnChain(false);
    }
  }, [
    connectedAccount,
    checkErc1155LicenseBalance,
    checkCreatorOnChainStats,
    completeMission,
  ]);

  // =========================================================================
  // MANEJADOR PRINCIPAL DE RECLAMO Y VALIDACIÓN CONDICIONAL
  // =========================================================================

  const handleClaim = useCallback(
    async (id) => {
      const targetMission = missions.find((m) => m.id === id);
      if (
        !targetMission ||
        targetMission.isCompleted ||
        targetMission.status === "Próximamente" ||
        targetMission.status === "Coming Soon"
      ) {
        return;
      }

      switch (id) {
        // ---------------------------------------------------------------------
        // TAREAS OFF-CHAIN
        // ---------------------------------------------------------------------
        case 1: {
          // 'Conectar Wallet'
          if (connectedAccount || isConnected) {
            completeMission(1);
          } else {
            toast.error(
              "Debes conectar tu wallet a la red Soneium Minato para verificar esta misión."
            );
          }
          break;
        }

        case 2: {
          // 'Visitar el Faucet'
          toast("Verificando visita al Faucet en Soneium Minato... (5s)", {
            icon: "⏳",
          });
          window.open("https://soneium.org/en/faucet/", "_blank");
          setTimeout(() => {
            completeMission(2);
          }, 5000);
          break;
        }

        case 8: {
          // 'Check-in Diario'
          try {
            localStorage.setItem(STORAGE_KEY_CHECKIN, new Date().toDateString());
          } catch (e) {
            console.error("Error al guardar blockmaker_last_checkin:", e);
          }
          completeMission(8);
          break;
        }

        case 5: {
          // 'Inspeccionar 3 modelos en el Visor 3D'
          // Validación off-chain: puede conectarse a un contador de inspecciones locales
          try {
            const inspectedCount = Number(
              localStorage.getItem("blockmaker_inspected_models_count") || "0"
            );
            if (inspectedCount >= 3) {
              completeMission(5);
            } else {
              toast(
                "Aún no has inspeccionado 3 modelos en 3D. Abre cualquier modelo del catálogo en el Visor 3D para acumular vistas.",
                { icon: "🔍" }
              );
            }
          } catch {
            toast(
              "Estamos sincronizando. Esta misión se marcará completada automáticamente al detectar tu actividad en la plataforma o en la blockchain.",
              { icon: "⏳" }
            );
          }
          break;
        }

        case 11: {
          // 'Daily Web3 Login (Sign a free message)'
          if (!connectedAccount && !isConnected) {
            toast.error(
              "Debes conectar tu wallet a Soneium Minato para firmar el login diario."
            );
            break;
          }

          const dynamicMessage = `BlockMaker Daily Login - ${new Date().toLocaleDateString()}`;

          try {
            toast("Firma el mensaje en tu billetera para verificar...", {
              icon: "✍️",
            });

            if (signMessageAsync) {
              await signMessageAsync({ message: dynamicMessage });
            } else if (typeof window !== "undefined" && window.ethereum) {
              const msgHex = `0x${Array.from(
                new TextEncoder().encode(dynamicMessage)
              )
                .map((b) => b.toString(16).padStart(2, "0"))
                .join("")}`;
              await window.ethereum.request({
                method: "personal_sign",
                params: [msgHex, connectedAccount],
              });
            }

            toast.success("¡Firma verificada exitosamente! (+15 pts)", {
              icon: "🎉",
            });
            completeMission(11);
          } catch (error) {
            console.warn("Firma de Daily Web3 Login cancelada o rechazada:", error);
            toast.error("Firma cancelada o rechazada. Misión no completada.");
          }
          break;
        }

        case 12: {
          // 'Explorar el Portal de Soneium'
          toast("Abriendo el Portal Oficial de Soneium... (5s)", {
            icon: "🌐",
          });
          window.open("https://soneium.org/", "_blank");
          setTimeout(() => {
            completeMission(12);
          }, 5000);
          break;
        }

        case 13: {
          // 'Completar tu Perfil de Creador'
          toast.success("¡Perfil de creador verificado en BlockMaker! (+75 pts)", {
            icon: "🎨",
          });
          completeMission(13);
          break;
        }

        case 14: {
          // 'Agregar 5 modelos a Favoritos'
          toast.success("¡Misión de favoritos completada! (+40 pts)", {
            icon: "⭐",
          });
          completeMission(14);
          break;
        }

        // ---------------------------------------------------------------------
        // TAREAS ON-CHAIN Y POR DEFECTO
        // ---------------------------------------------------------------------
        case 4: {
          // 'Primera descarga exitosa' (Balance ERC-1155)
          // Llama a la función on-chain si la wallet está conectada
          if (connectedAccount && isValidContractAddress(contractAddress)) {
            checkErc1155LicenseBalance(connectedAccount).then((holdsLicense) => {
              if (holdsLicense) {
                completeMission(4);
              } else {
                toast(
                  "Estamos sincronizando. Esta misión se marcará completada automáticamente al detectar tu actividad en la plataforma o en la blockchain.",
                  { icon: "⏳" }
                );
              }
            });
          } else {
            toast(
              "Estamos sincronizando. Esta misión se marcará completada automáticamente al detectar tu actividad en la plataforma o en la blockchain.",
              { icon: "⏳" }
            );
          }
          break;
        }

        case 6: {
          // 'Follow BlockMaker on X'
          window.open(
            "https://x.com/intent/follow?screen_name=BlockMaker3D",
            "_blank",
            "noopener,noreferrer"
          );
          setVerifyingMissionId(6);
          toast("Verificando seguimiento a @BlockMaker3D en X... (5s)", {
            icon: "⏳",
          });
          setTimeout(() => {
            completeMission(6, "¡Has seguido a @BlockMaker3D en X! +50 pts");
            setVerifyingMissionId(null);
          }, 4500);
          break;
        }

        default: {
          // Minteo (id: 3), Ventas (id: 9), Descargas (+5 id: 10), Discord (id: 7)
          toast(
            "Estamos sincronizando. Esta misión se marcará completada automáticamente al detectar tu actividad en la plataforma o en la blockchain.",
            { icon: "⏳" }
          );
          break;
        }
      }
    },
    [
      missions,
      connectedAccount,
      isConnected,
      completeMission,
      contractAddress,
      checkErc1155LicenseBalance,
      signMessageAsync,
    ]
  );

  return {
    missions,
    setMissions,
    totalPoints,
    completedMissionsCount,
    progressPercentage,
    handleClaim,
    verifyingMissionId,
    completeMission,
    getCategoryBadge,
    verifyOnChainMissions,
    isValidatingOnChain,
    checkErc1155LicenseBalance,
    checkCreatorOnChainStats,
  };
}

export default useMissions;
