import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useAccount, usePublicClient, useSignMessage } from "wagmi";
import toast from "react-hot-toast";
import {
  CONTRACT_ADDRESS,
  DESIGN_REGISTRY_ABI,
  isValidContractAddress,
  IS_CONTRACT_DEPLOYED,
  publicSoneiumClient,
} from "../config/contract";
import { soneiumMinato } from "../config/wagmi";
import {
  getInspectedModels,
  getCreatorMaxDownloads,
  checkCreatorOnChainSales,
} from "../services/questsTracker";
import {
  syncLeaderboardActivity,
  debouncedSyncQuests,
  buildQuestSyncMessage,
  clearLeaderboardAuthCache,
  hasCachedQuestSessionAuth,
} from "../services/leaderboardSync";
import { supabase, isSupabaseConfigured } from "../services/supabaseClient";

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
    status: "Reclamar",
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
    id: 15,
    categoryKey: "profile.missions.categories.onboarding",
    titleKey: "profile.missions.onboarding.startale",
    category: "Onboarding",
    title: "Explorar Startale Labs",
    points: 50,
    isCompleted: false,
    status: "Pendiente",
  },
  {
    id: 16,
    categoryKey: "profile.missions.categories.onboarding",
    titleKey: "profile.missions.onboarding.paymaker",
    category: "Onboarding",
    title: "Conocé PayMaker",
    description: "Visita el gateway de cobros on-chain en USDC del ecosistema BlockMaker (https://pay.blockmaker.xyz)",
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

export function getQuestsStorageKey(walletAddress) {
  return `blockmaker_quests_${(walletAddress || "guest").toLowerCase()}`;
}

export function getCheckinStorageKey(walletAddress) {
  return `blockmaker_last_checkin_${(walletAddress || "guest").toLowerCase()}`;
}

export function getWeb3LoginStorageKey(walletAddress) {
  return `blockmaker_last_web3_login_${(walletAddress || "guest").toLowerCase()}`;
}

export function getDailyDateString() {
  return new Date().toISOString().slice(0, 10); // Formato YYYY-MM-DD en UTC
}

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
 * Carga o inicializa las misiones para una wallet específica
 */
function loadMissionsForWallet(walletAddress) {
  if (typeof window === "undefined") return INITIAL_MISSIONS;

  const todayIso = getDailyDateString();
  const legacyToday = new Date().toDateString();
  const questsKey = getQuestsStorageKey(walletAddress);
  const checkinKey = getCheckinStorageKey(walletAddress);
  const web3LoginKey = getWeb3LoginStorageKey(walletAddress);

  let loadedQuests = INITIAL_MISSIONS;

  try {
    const savedQuests = localStorage.getItem(questsKey);
    if (savedQuests) {
      loadedQuests = JSON.parse(savedQuests);

      // Sincronizar automáticamente nuevas misiones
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
                  description: im.description || m.description,
                  status:
                    m.id === 6 && !m.isCompleted ? "Pendiente" : m.status,
                }
              : m
          );
        }
      });
    }

    // Reset diario de Check-in (id: 8) para esta wallet
    const lastCheckin = localStorage.getItem(checkinKey);
    if (lastCheckin !== todayIso && lastCheckin !== legacyToday) {
      loadedQuests = loadedQuests.map((m) =>
        m.id === 8 ? { ...m, isCompleted: false, status: "Reclamar" } : m
      );
    }

    // Reset diario de Web3 Login (id: 11) para esta wallet
    const lastWeb3Login = localStorage.getItem(web3LoginKey);
    if (lastWeb3Login !== todayIso && lastWeb3Login !== legacyToday) {
      loadedQuests = loadedQuests.map((m) =>
        m.id === 11 ? { ...m, isCompleted: false, status: "Reclamar" } : m
      );
    }

    localStorage.setItem(questsKey, JSON.stringify(loadedQuests));
  } catch (e) {
    console.error("Error al procesar misiones por wallet:", e);
  }

  return loadedQuests;
}

/**
 * Custom Hook: useMissions
 */
export function useMissions({
  creatorModels = [],
  allModels = [],
  contractAddress = CONTRACT_ADDRESS,
  walletAddress = "",
} = {}) {
  const { address: connectedAccount, isConnected } = useAccount();
  const { signMessageAsync } = useSignMessage();
  const publicClient = usePublicClient({ chainId: soneiumMinato.id });
  const [isValidatingOnChain, setIsValidatingOnChain] = useState(false);
  const [verifyingMissionId, setVerifyingMissionId] = useState(null);

  const targetWallet = (walletAddress || connectedAccount || "").toLowerCase();
  const prevConnectedRef = useRef({
    wallet: connectedAccount ? connectedAccount.toLowerCase() : "",
    isConnected: Boolean(isConnected),
  });

  // Invalidar caché de firma EIP-191 solo al desconectar o cambiar a otra wallet (no al montar el perfil)
  useEffect(() => {
    const currentWallet = connectedAccount ? connectedAccount.toLowerCase() : "";
    const prev = prevConnectedRef.current;

    const disconnected = prev.isConnected && !isConnected;
    const switchedWallet = prev.wallet && currentWallet && prev.wallet !== currentWallet;

    if (disconnected || switchedWallet) {
      clearLeaderboardAuthCache();
    }

    prevConnectedRef.current = {
      wallet: currentWallet,
      isConnected: Boolean(isConnected),
    };
  }, [connectedAccount, isConnected]);

  // Estado del perfil oficial sincronizado desde Supabase public.leaderboard
  const [serverData, setServerData] = useState(null);
  const [isLoadingServerData, setIsLoadingServerData] = useState(false);

  // Métricas reactivas de progreso
  const [inspectedCount, setInspectedCount] = useState(() =>
    getInspectedModels(targetWallet || connectedAccount).length
  );
  const [maxDownloadsCount, setMaxDownloadsCount] = useState(() =>
    getCreatorMaxDownloads(targetWallet || connectedAccount, creatorModels)
  );

  // 1. Estado persistente de misiones indexado por wallet
  const [missions, setMissions] = useState(() =>
    loadMissionsForWallet(targetWallet || connectedAccount)
  );

  // 1.b Hidratar datos de Supabase public.leaderboard para unificar puntaje y misiones completadas
  useEffect(() => {
    if (!targetWallet || !isSupabaseConfigured() || !supabase) return;

    let isMounted = true;
    setIsLoadingServerData(true);

    const fetchLeaderboardProfile = async () => {
      try {
        const { data, error } = await supabase
          .from("leaderboard")
          .select("wallet_address, points, mints_count, purchases_count, completed_quests, referrals_count, referred_by")
          .eq("wallet_address", targetWallet)
          .maybeSingle();

        if (error) {
          console.warn("[useMissions] Error al consultar leaderboard en Supabase:", error);
          return;
        }

        if (data && isMounted) {
          const completedQuestsArray = Array.isArray(data.completed_quests)
            ? data.completed_quests.map(String)
            : [];
          const serverCompletedSet = new Set(completedQuestsArray);

          setServerData({
            points: Number(data.points) || 0,
            mintsCount: Number(data.mints_count) || 0,
            purchasesCount: Number(data.purchases_count) || 0,
            completedQuests: completedQuestsArray,
            referralsCount: Number(data.referrals_count) || 0,
            referredBy: data.referred_by || null,
          });

          // Si Supabase contiene misiones completadas no marcadas localmente, sincronizarlas
          const todayIso = getDailyDateString();
          const legacyToday = new Date().toDateString();
          const checkinKey = getCheckinStorageKey(targetWallet);
          const web3LoginKey = getWeb3LoginStorageKey(targetWallet);
          let lastCheckin = null;
          let lastWeb3Login = null;
          try {
            lastCheckin = localStorage.getItem(checkinKey);
            lastWeb3Login = localStorage.getItem(web3LoginKey);
          } catch {}
          const isCheckinDoneToday = lastCheckin === todayIso || lastCheckin === legacyToday;
          const isWeb3LoginDoneToday = lastWeb3Login === todayIso || lastWeb3Login === legacyToday;

          // Reconciliación automática y protegida de misiones diarias completadas hoy:
          // Si el usuario completó hoy el Check-in o Web3 Login pero en Supabase aún no figura el token diario de hoy
          const checkinDailyToken = `daily_8_${todayIso}`;
          const web3LoginDailyToken = `daily_11_${todayIso}`;
          const needsCheckinReconcile = isCheckinDoneToday && !serverCompletedSet.has(checkinDailyToken);
          const needsWeb3LoginReconcile = isWeb3LoginDoneToday && !serverCompletedSet.has(web3LoginDailyToken);

          const canReconcileSilently =
            isConnected &&
            connectedAccount &&
            connectedAccount.toLowerCase() === targetWallet &&
            hasCachedQuestSessionAuth(targetWallet);

          if ((needsCheckinReconcile || needsWeb3LoginReconcile) && canReconcileSilently) {
            (async () => {
              let updatedPts = Number(data.points) || 0;
              let currentQuests = Array.from(serverCompletedSet);

              if (needsCheckinReconcile) {
                const res = await syncLeaderboardActivity({
                  walletAddress: targetWallet,
                  type: "daily_quest",
                  questId: 8,
                  points: 25,
                  isDaily: true,
                  date: todayIso,
                  completedQuestIds: currentQuests,
                  mintsCount: Math.max(creatorModels?.length || 0, Number(data.mints_count) || 0),
                  purchasesCount: Number(data.purchases_count) || 0,
                  background: true,
                });
                if (res?.updatedPoints !== undefined) {
                  updatedPts = res.updatedPoints;
                  if (res.completedQuests) currentQuests = res.completedQuests;
                }
              }

              if (needsWeb3LoginReconcile) {
                const res = await syncLeaderboardActivity({
                  walletAddress: targetWallet,
                  type: "daily_quest",
                  questId: 11,
                  points: 15,
                  isDaily: true,
                  date: todayIso,
                  completedQuestIds: currentQuests,
                  mintsCount: Math.max(creatorModels?.length || 0, Number(data.mints_count) || 0),
                  purchasesCount: Number(data.purchases_count) || 0,
                  background: true,
                });
                if (res?.updatedPoints !== undefined) {
                  updatedPts = res.updatedPoints;
                  if (res.completedQuests) currentQuests = res.completedQuests;
                }
              }

              if (isMounted) {
                setServerData((prev) => ({
                  ...(prev || {}),
                  points: updatedPts,
                  completedQuests: currentQuests,
                }));
              }
            })();
          }

          if (completedQuestsArray.length > 0) {
            setMissions((prev) => {
              let hasChanges = false;
              const merged = prev.map((m) => {
                // Misiones diarias 8 (Daily Check-in) y 11 (Daily Web3 Login):
                // Si HOY no han sido completadas localmente, NUNCA deben sobreescribirse como completadas desde el historial de Supabase
                if (m.id === 8 && !isCheckinDoneToday) {
                  return { ...m, isCompleted: false, status: "Reclamar" };
                }
                if (m.id === 11 && !isWeb3LoginDoneToday) {
                  return { ...m, isCompleted: false, status: "Reclamar" };
                }

                if (serverCompletedSet.has(String(m.id)) && !m.isCompleted) {
                  hasChanges = true;
                  return { ...m, isCompleted: true, status: "Completada" };
                }
                return m;
              });

              if (hasChanges) {
                try {
                  const key = getQuestsStorageKey(targetWallet);
                  localStorage.setItem(key, JSON.stringify(merged));
                } catch (e) {
                  console.error("Error al persistir misiones sincronizadas:", e);
                }
                return merged;
              }
              return prev;
            });
          }
        }
      } catch (err) {
        console.warn("[useMissions] Excepción al sincronizar perfil con Supabase:", err);
      } finally {
        if (isMounted) setIsLoadingServerData(false);
      }
    };

    fetchLeaderboardProfile();

    return () => {
      isMounted = false;
    };
  }, [targetWallet]);

  // Helper interno para sincronizar misiones agrupadas con Supabase
  const syncQuestsBatchWithSupabase = useCallback(
    (wallet, missionsList, options = {}) => {
      if (!wallet || !Array.isArray(missionsList)) return;
      const completed = missionsList.filter((m) => m.isCompleted);
      if (completed.length === 0) return;

      const completedQuestIds = completed.map((m) => String(m.id));
      const questPoints = completed.reduce(
        (acc, m) => acc + (Number(m.points) || 0),
        0
      );
      const mintsCount = Math.max(creatorModels?.length || 0, serverData?.mintsCount || 0);
      const purchasesCount = serverData?.purchasesCount || 0;
      const totalPoints = questPoints + (mintsCount * 100) + (purchasesCount * 50);

      debouncedSyncQuests({
        walletAddress: wallet,
        type: "batch_sync",
        totalPoints,
        completedQuestIds,
        mintsCount,
        purchasesCount,
        background: Boolean(options?.background),
      });
    },
    [creatorModels, serverData]
  );

  // Helper interno para marcar una misión como completada (definido antes de los useEffect que lo consumen)
  const completeMission = useCallback(
    (id, customToast = null, options = {}) => {
      const activeWallet = targetWallet || connectedAccount;
      setMissions((prev) => {
        const target = prev.find((m) => m.id === id);
        if (!target || target.isCompleted) return prev;

        const updated = prev.map((m) =>
          m.id === id ? { ...m, isCompleted: true, status: "Completada" } : m
        );

        try {
          const key = getQuestsStorageKey(activeWallet);
          localStorage.setItem(key, JSON.stringify(updated));
        } catch (err) {
          console.error("Error al persistir misión completada:", err);
        }

        // Si es diaria, sincronizar con type: "daily_quest" para acumular puntos diariamente
        if (activeWallet && options?.isDaily) {
          syncLeaderboardActivity({
            walletAddress: activeWallet,
            type: "daily_quest",
            questId: id,
            isDaily: true,
            date: getDailyDateString(),
            signature: options?.signature,
            message: options?.message,
            timestamp: options?.timestamp,
          }).then((res) => {
            if (res?.updatedPoints !== undefined) {
              setServerData((prev) => ({
                ...(prev || {}),
                points: res.updatedPoints,
                completedQuests: res.completedQuests || prev?.completedQuests || [],
              }));
            }
          });
        } else if (activeWallet) {
          // Sincronizar estado completo de quests en Supabase de forma agrupada
          syncQuestsBatchWithSupabase(activeWallet, updated, {
            background: Boolean(options?.background),
          });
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
    },
    [targetWallet, connectedAccount, syncQuestsBatchWithSupabase, creatorModels, serverData]
  );

  // 2. Al cambiar la wallet conectada o el objetivo, recargar el progreso local (solo lectura, sin disparar firma EIP-191)
  useEffect(() => {
    const activeWallet = targetWallet || connectedAccount;
    const updatedMissions = loadMissionsForWallet(activeWallet);
    setMissions(updatedMissions);
    setInspectedCount(getInspectedModels(activeWallet).length);
    setMaxDownloadsCount(getCreatorMaxDownloads(activeWallet, creatorModels));
  }, [targetWallet, connectedAccount, creatorModels]);

  // 3. Escuchar eventos de interacción 3D, descargas y favoritos en tiempo real
  useEffect(() => {
    const activeWallet = targetWallet || connectedAccount;
    const handleInspectedEvent = () => {
      setInspectedCount(getInspectedModels(activeWallet).length);
    };

    const handleDownloadEvent = () => {
      setMaxDownloadsCount(getCreatorMaxDownloads(activeWallet, creatorModels));
    };

    const handleFavoritesUpdated = (e) => {
      const totalSaved = Number(e.detail?.totalSaved || 0);
      if (totalSaved >= 5) {
        completeMission(14, "¡Misión de favoritos completada (5 modelos guardados)! +40 pts");
      }
    };

    window.addEventListener("blockmaker_model_inspected", handleInspectedEvent);
    window.addEventListener("blockmaker_download_recorded", handleDownloadEvent);
    window.addEventListener("blockmaker_favorites_updated", handleFavoritesUpdated);

    // Auto-verificar si ya tiene 5 modelos guardados al cargar
    if (activeWallet) {
      try {
        const raw = localStorage.getItem(`blockmaker_saved_models_${activeWallet.toLowerCase()}`);
        const savedList = raw ? JSON.parse(raw) : [];
        if (Array.isArray(savedList) && savedList.length >= 5) {
          const favMission = missions.find((m) => m.id === 14);
          if (favMission && !favMission.isCompleted) {
            completeMission(14, "¡Misión de favoritos completada (5 modelos guardados)! +40 pts", {
              background: true,
            });
          }
        }
      } catch {}
    }

    return () => {
      window.removeEventListener("blockmaker_model_inspected", handleInspectedEvent);
      window.removeEventListener("blockmaker_download_recorded", handleDownloadEvent);
      window.removeEventListener("blockmaker_favorites_updated", handleFavoritesUpdated);
    };
  }, [targetWallet, connectedAccount, creatorModels, completeMission, missions]);

  // 4. Guardar automáticamente en localStorage cuando cambia el estado de missions
  useEffect(() => {
    try {
      const activeWallet = targetWallet || connectedAccount;
      const key = getQuestsStorageKey(activeWallet);
      localStorage.setItem(key, JSON.stringify(missions));
    } catch (e) {
      console.error("Error al guardar quests en localStorage:", e);
    }
  }, [missions, targetWallet, connectedAccount]);

  // 5. Auto-verificación de Minteo: Si creatorModels.length > 0, completa la misión id: 3
  useEffect(() => {
    if (creatorModels && creatorModels.length > 0) {
      const mintMission = missions.find((m) => m.id === 3);
      if (mintMission && !mintMission.isCompleted) {
        completeMission(3, "¡Primer modelo acuñado en Soneium Minato! +100 pts", {
          background: true,
        });
      }
    }
  }, [creatorModels, missions, completeMission]);

  // 5.a Activación desacoplada del bono de Referido tras confirmar el Primer Mint
  useEffect(() => {
    const activeWallet = targetWallet || connectedAccount;
    if (!activeWallet) return;

    try {
      if (localStorage.getItem("blockmaker_ref_used") === "1") return;
      const pendingReferrer = localStorage.getItem("blockmaker_referrer");
      if (
        !pendingReferrer ||
        pendingReferrer.toLowerCase() === activeWallet.toLowerCase()
      ) {
        return;
      }

      const hasMinted =
        (creatorModels && creatorModels.length > 0) ||
        (serverData && Number(serverData.mintsCount) >= 1);

      if (hasMinted) {
        syncLeaderboardActivity({
          walletAddress: activeWallet,
          type: "register_referral",
          referee: activeWallet,
          referrer: pendingReferrer,
          hasMinted: true,
        }).then((refRes) => {
          if (refRes?.success) {
            localStorage.removeItem("blockmaker_referrer");
            localStorage.setItem("blockmaker_ref_used", "1");
            if (refRes?.updatedRefereePoints !== undefined) {
              setServerData((prev) => ({
                ...(prev || {}),
                points: refRes.updatedRefereePoints,
                referredBy: pendingReferrer.toLowerCase(),
              }));
            }
            toast.success(
              "¡Bono de bienvenida por referido activado por tu primer Mint! +75 pts",
              { icon: "🎁" }
            );
          } else if (refRes?.alreadyReferred) {
            localStorage.removeItem("blockmaker_referrer");
            localStorage.setItem("blockmaker_ref_used", "1");
          }
        });
      }
    } catch (refErr) {
      console.warn("[useMissions] Error en activación post-mint de referidos:", refErr);
    }
  }, [targetWallet, connectedAccount, creatorModels, serverData]);

  // 5.b Auto-verificación de Primera Venta On-Chain (Misión 9)
  useEffect(() => {
    const activeWallet = targetWallet || connectedAccount;
    if (!activeWallet || !isValidContractAddress(contractAddress)) return;

    const mission9 = missions.find((m) => m.id === 9);
    if (!mission9 || mission9.isCompleted) return;

    let isMounted = true;
    try {
      checkCreatorOnChainSales(
        publicClient,
        contractAddress,
        activeWallet,
        creatorModels
      )
        .then((res) => {
          if (isMounted && res?.hasSales) {
            completeMission(
              9,
              "¡Primera venta on-chain verificada en Soneium Minato! +500 pts",
              { background: true }
            );
          }
        })
        .catch((err) => {
          console.warn("[useMissions] Auto-verificación de venta omitida:", err);
        });
    } catch (err) {
      console.warn("[useMissions] Excepción al lanzar auto-verificación de ventas:", err);
    }

    return () => {
      isMounted = false;
    };
  }, [
    targetWallet,
    connectedAccount,
    contractAddress,
    creatorModels,
    missions,
    completeMission,
    publicClient,
  ]);

  // 6. Enriquecer las misiones con su progreso dinámico (1/3, 2/3, 3/3, etc.)
  const enrichedMissions = useMemo(() => {
    return missions.map((m) => {
      // Misión 5: Inspeccionar 3 modelos en el visor 3D
      if (m.id === 5) {
        const current = Math.min(inspectedCount, 3);
        return {
          ...m,
          progress: {
            current,
            target: 3,
            label: `${current}/3`,
          },
        };
      }

      // Misión 10: Tu diseño superó las 5 descargas
      if (m.id === 10) {
        const current = Math.min(maxDownloadsCount, 5);
        return {
          ...m,
          progress: {
            current,
            target: 5,
            label: `${current}/5`,
          },
        };
      }

      return m;
    });
  }, [missions, inspectedCount, maxDownloadsCount]);

  // 7. Cálculo Dinámico y Unificado de Puntos Totales y Progreso
  const localQuestPoints = useMemo(() => {
    return missions
      .filter((m) => m.isCompleted)
      .reduce((acc, curr) => acc + (Number(curr.points) || 0), 0);
  }, [missions]);

  // Fuente de verdad canónica unificada con Supabase public.leaderboard
  const totalPoints = useMemo(() => {
    const mintsPts = Math.max(creatorModels?.length || 0, serverData?.mintsCount || 0) * 100;
    const purchasesPts = (serverData?.purchasesCount || 0) * 50;
    const computedTotal = localQuestPoints + mintsPts + purchasesPts;

    if (serverData?.points !== undefined && serverData?.points !== null) {
      return Math.max(Number(serverData.points), computedTotal);
    }
    return computedTotal;
  }, [localQuestPoints, serverData, creatorModels]);

  const completedMissionsCount = useMemo(() => {
    return missions.filter((m) => m.isCompleted).length;
  }, [missions]);

  const progressPercentage = Math.round(
    (completedMissionsCount / missions.length) * 100
  );

  /**
   * Valida On-Chain si la wallet tiene al menos 1 licencia ERC-1155 adquirida
   */
  const checkErc1155LicenseBalance = useCallback(
    async (userAddress) => {
      if (
        !publicClient ||
        !userAddress ||
        !isValidContractAddress(contractAddress)
      ) {
        return false;
      }

      try {
        const ids = allModels
          .map((m) => Number(m.tokenId))
          .filter((id) => !isNaN(id) && id > 0);

        if (ids.length === 0) return false;

        const client = publicClient || publicSoneiumClient;
        for (const tid of ids) {
          const balance = await client.readContract({
            address: contractAddress,
            abi: DESIGN_REGISTRY_ABI,
            functionName: "balanceOf",
            args: [userAddress, BigInt(tid)],
          });

          if (balance && BigInt(balance) > 0n) {
            return true;
          }
        }
        return false;
      } catch (err) {
        console.warn("[useMissions] Error al consultar balance ERC-1155:", err);
        return false;
      }
    },
    [publicClient, contractAddress, allModels]
  );

  // =========================================================================
  // MANEJADOR PRINCIPAL DE RECLAMO Y VERIFICACIÓN
  // =========================================================================

  const handleClaim = useCallback(
    async (id) => {
      const targetMission = enrichedMissions.find((m) => m.id === id);
      if (
        !targetMission ||
        targetMission.isCompleted ||
        targetMission.status === "Próximamente" ||
        targetMission.status === "Coming Soon"
      ) {
        return;
      }

      switch (id) {
        case 1: {
          // 'Conectar Wallet'
          if (connectedAccount || isConnected) {
            completeMission(1, "¡Wallet conectada a Soneium Minato! +100 pts");
          } else {
            toast.error(
              "Debes conectar tu wallet a Soneium Minato para verificar esta misión."
            );
          }
          break;
        }

        case 2: {
          // 'Visitar el Faucet'
          setVerifyingMissionId(2);
          toast("Verificando visita al Faucet en Soneium Minato... (5s)", {
            icon: "⏳",
          });
          window.open(
            "https://www.alchemy.com/faucets/soneium-minato",
            "_blank",
            "noopener,noreferrer"
          );
          setTimeout(() => {
            completeMission(2, "¡Visita al Faucet completada! +50 pts");
            setVerifyingMissionId(null);
          }, 5000);
          break;
        }

        case 8: {
          // 'Check-in Diario'
          try {
            const checkinKey = getCheckinStorageKey(connectedAccount);
            localStorage.setItem(checkinKey, getDailyDateString());
          } catch (e) {
            console.error("Error al guardar check-in diario:", e);
          }
          completeMission(8, "¡Check-in diario reclamado! +25 pts", { isDaily: true });
          break;
        }

        case 5: {
          // 'Inspeccionar 3 modelos en el Visor 3D'
          const inspected = getInspectedModels(connectedAccount);
          const count = inspected.length;

          if (count >= 3) {
            completeMission(
              5,
              "¡Inspección 3D completada con 3 modelos distintos! +50 pts"
            );
          } else {
            toast(
              `Has inspeccionado ${count}/3 modelos en 3D. Abre el visor en ${3 - count} modelos más del catálogo para completar la misión.`,
              { icon: "🔍" }
            );
          }
          break;
        }

        case 9: {
          // 'Lograr tu primera venta exitosa' (On-Chain)
          if (!connectedAccount) {
            toast.error(
              "Debes conectar tu wallet a Soneium Minato para verificar tus ventas."
            );
            break;
          }

          if (!isValidContractAddress(contractAddress)) {
            toast.error(
              "El contrato inteligente no está configurado para consultar ventas on-chain."
            );
            break;
          }

          setVerifyingMissionId(9);
          const toastId = toast.loading(
            "Consultando ventas reales on-chain en Soneium Minato..."
          );

          try {
            const activeWallet = targetWallet || connectedAccount;
            const salesResult = await checkCreatorOnChainSales(
              publicClient,
              contractAddress,
              activeWallet,
              creatorModels
            );

            if (salesResult.hasSales) {
              toast.dismiss(toastId);
              completeMission(
                9,
                "¡Venta on-chain confirmada en Soneium Minato! +500 pts"
              );
            } else {
              toast.dismiss(toastId);
              toast(
                "No se encontraron ventas confirmadas on-chain para tu wallet. La misión se completará cuando otro usuario compre una licencia de tus diseños acuñados.",
                { icon: "ℹ️" }
              );
            }
          } catch (err) {
            console.error("Error al verificar ventas on-chain:", err);
            toast.dismiss(toastId);
            toast.error("Error al consultar el contrato en Soneium Minato.");
          } finally {
            setVerifyingMissionId(null);
          }
          break;
        }

        case 10: {
          // 'Tu diseño superó las 5 descargas'
          const currentDownloads = getCreatorMaxDownloads(
            connectedAccount,
            creatorModels
          );

          if (currentDownloads >= 5) {
            completeMission(
              10,
              "¡Tu diseño superó las 5 descargas verificadas! +300 pts"
            );
          } else {
            toast(
              `Tu diseño más descargado tiene ${currentDownloads}/5 descargas. Necesitas alcanzar al menos 5 descargas en alguno de tus modelos para completar la misión.`,
              { icon: "📥" }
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

          const todayIso = getDailyDateString();
          const loginTimestamp = Date.now();
          const dynamicMessage = buildQuestSyncMessage(
            connectedAccount,
            loginTimestamp,
            `Daily Login: ${todayIso}`
          );

          try {
            toast("Firma el mensaje en tu billetera para verificar...", {
              icon: "✍️",
            });

            let loginSignature;
            if (signMessageAsync) {
              loginSignature = await signMessageAsync({ message: dynamicMessage });
            } else if (typeof window !== "undefined" && window.ethereum) {
              loginSignature = await window.ethereum.request({
                method: "personal_sign",
                params: [dynamicMessage, connectedAccount],
              });
            }

            try {
              const web3LoginKey = getWeb3LoginStorageKey(connectedAccount);
              localStorage.setItem(web3LoginKey, todayIso);
            } catch (e) {
              console.error("Error al guardar fecha de Web3 login:", e);
            }

            completeMission(11, "¡Firma verificada exitosamente! +15 pts", {
              isDaily: true,
              signature: loginSignature,
              message: dynamicMessage,
              timestamp: loginTimestamp,
            });
          } catch (error) {
            console.warn("Firma de Daily Web3 Login cancelada:", error);
            toast.error("Firma cancelada o rechazada. Misión no completada.");
          }
          break;
        }

        case 12: {
          // 'Explorar el Portal de Soneium'
          setVerifyingMissionId(12);
          toast("Abriendo el Portal Oficial de Soneium... (5s)", {
            icon: "🌐",
          });
          window.open("https://soneium.org/", "_blank", "noopener,noreferrer");
          setTimeout(() => {
            completeMission(12, "¡Portal de Soneium explorado! +50 pts");
            setVerifyingMissionId(null);
          }, 5000);
          break;
        }

        case 15: {
          // 'Explorar Startale Labs'
          setVerifyingMissionId(15);
          toast("Abriendo el sitio oficial de Startale Labs... (5s)", {
            icon: "🌐",
          });
          window.open("https://startale.com/en", "_blank", "noopener,noreferrer");
          setTimeout(() => {
            completeMission(15, "¡Misión de Startale completada! +50 pts");
            setVerifyingMissionId(null);
          }, 5000);
          break;
        }

        case 16: {
          // 'Conocé PayMaker' / 'Explore PayMaker'
          setVerifyingMissionId(16);
          toast("Abriendo la landing oficial de PayMaker... (5s)", {
            icon: "💳",
          });
          window.open(
            "https://pay.blockmaker.xyz",
            "_blank",
            "noopener,noreferrer"
          );
          setTimeout(() => {
            completeMission(16, "¡Portal de PayMaker explorado! +50 pts");
            setVerifyingMissionId(null);
          }, 5000);
          break;
        }

        case 13: {
          // 'Completar tu Perfil de Creador'
          completeMission(13, "¡Perfil de creador verificado en BlockMaker! +75 pts");
          break;
        }

        case 14: {
          // 'Agregar 5 modelos a Favoritos'
          completeMission(14, "¡Misión de favoritos completada! +40 pts");
          break;
        }

        case 4: {
          // 'Primera descarga exitosa'
          let hasDownloaded = false;
          try {
            const raw = localStorage.getItem(
              `blockmaker_purchased_tokens_${(connectedAccount || "guest").toLowerCase()}`
            );
            hasDownloaded = Boolean(raw && Object.keys(JSON.parse(raw)).length > 0);
          } catch {}

          if (!hasDownloaded && connectedAccount) {
            const holdsLicense = await checkErc1155LicenseBalance(connectedAccount);
            hasDownloaded = holdsLicense;
          }

          if (hasDownloaded) {
            completeMission(4, "¡Primera descarga exitosa verificada! +200 pts");
          } else {
            toast(
              "Aún no has adquirido ni descargado ningún modelo. Completa una descarga desde el Marketplace para verificar esta misión.",
              { icon: "📥" }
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

        case 3: {
          // 'Mintear tu primer modelo 3D'
          if (creatorModels && creatorModels.length > 0) {
            completeMission(3, "¡Primer modelo acuñado en Soneium Minato! +100 pts");
          } else {
            toast(
              "Aún no has acuñado ningún modelo 3D. Sube tu primer archivo STL o 3MF desde la sección Mint.",
              { icon: "✨" }
            );
          }
          break;
        }

        default: {
          toast(
            "Esta misión se marcará completada automáticamente al detectar tu actividad en la plataforma o en la blockchain.",
            { icon: "⏳" }
          );
          break;
        }
      }
    },
    [
      enrichedMissions,
      connectedAccount,
      isConnected,
      completeMission,
      contractAddress,
      publicClient,
      creatorModels,
      checkErc1155LicenseBalance,
      signMessageAsync,
    ]
  );

  return {
    missions: enrichedMissions,
    setMissions,
    totalPoints,
    completedMissionsCount,
    progressPercentage,
    handleClaim,
    verifyingMissionId,
    completeMission,
    getCategoryBadge,
    inspectedCount,
    maxDownloadsCount,
    isValidatingOnChain,
    referralsCount: serverData?.referralsCount || 0,
    referredBy: serverData?.referredBy || null,
  };
}

export default useMissions;
