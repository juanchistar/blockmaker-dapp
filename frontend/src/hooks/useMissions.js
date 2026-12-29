import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useAccount, usePublicClient, useSignMessage } from "wagmi";
import toast from "react-hot-toast";
import i18n from "../i18n";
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
import { useAuth } from "../context/AuthContext";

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
    id: 17,
    categoryKey: "profile.missions.categories.onboarding",
    titleKey: "profile.missions.onboarding.animaker",
    category: "Onboarding",
    title: "Explorar AniMaker",
    description: "Creá tu personaje 3D interactivo y jugá en AniMaker (https://play.blockmaker.xyz)",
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
  const { user: googleUser, isGoogleAuthenticated, refreshHybridProfile } = useAuth();
  const { signMessageAsync } = useSignMessage();
  const publicClient = usePublicClient({ chainId: soneiumMinato.id });
  const [isValidatingOnChain, setIsValidatingOnChain] = useState(false);
  const [verifyingMissionId, setVerifyingMissionId] = useState(null);

  const targetWallet = (walletAddress || connectedAccount || "").trim().toLowerCase();
  const normalizedConnectedWallet = (connectedAccount || "").trim().toLowerCase();
  const isProfileOwnerConnected = Boolean(
    isConnected &&
      normalizedConnectedWallet &&
      targetWallet &&
      normalizedConnectedWallet === targetWallet
  );
  const authUserId =
    !targetWallet && isGoogleAuthenticated && googleUser?.id ? googleUser.id : "";
  const storageScopeId = targetWallet || (authUserId ? `auth_${authUserId}` : "");
  const sessionTriggeredQuestsRef = useRef(new Set());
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

  const isServerDataLoadedForTarget = Boolean(
    targetWallet &&
      !isLoadingServerData &&
      serverData &&
      serverData.walletAddress === targetWallet
  );

  const serverCompletedQuestIds = useMemo(() => {
    const list = Array.isArray(serverData?.completedQuests)
      ? serverData.completedQuests
      : [];
    return new Set(list.map(String));
  }, [serverData]);

  // Métricas reactivas de progreso
  const [inspectedCount, setInspectedCount] = useState(() =>
    getInspectedModels(storageScopeId || connectedAccount).length
  );
  const [maxDownloadsCount, setMaxDownloadsCount] = useState(() =>
    getCreatorMaxDownloads(storageScopeId || connectedAccount, creatorModels)
  );

  // 1. Estado persistente de misiones indexado por wallet o auth_user_id
  const [missions, setMissions] = useState(() =>
    loadMissionsForWallet(storageScopeId || connectedAccount)
  );

  // 1.b Hidratar datos de Supabase public.leaderboard para unificar puntaje y misiones completadas
  useEffect(() => {
    // Limpiar serverData inmediatamente al cambiar de identidad para evitar valores stale
    setServerData(null);

    if ((!targetWallet && !authUserId) || !isSupabaseConfigured() || !supabase) {
      setIsLoadingServerData(false);
      return;
    }

    let isMounted = true;
    setIsLoadingServerData(true);

    const fetchLeaderboardProfile = async () => {
      try {
        const baseQuery = supabase
          .from("leaderboard")
          .select(
            "wallet_address, auth_user_id, points, points_pending, mints_count, purchases_count, completed_quests, referrals_count, referred_by, updated_at"
          );

        const { data, error } = targetWallet
          ? await baseQuery.eq("wallet_address", targetWallet).maybeSingle()
          : await baseQuery.eq("auth_user_id", authUserId).maybeSingle();

        if (error) {
          console.warn("[useMissions] Error al consultar leaderboard en Supabase:", error);
          return;
        }

        if (!isMounted) return;

        if (!data) {
          setServerData({
            walletAddress: targetWallet || null,
            authUserId: authUserId || null,
            points: 0,
            pointsPending: 0,
            mintsCount: 0,
            purchasesCount: 0,
            completedQuests: [],
            referralsCount: 0,
            referredBy: null,
            updatedAt: null,
            existsInDb: false,
          });
          return;
        }

        if (data && isMounted) {
          const completedQuestsArray = Array.isArray(data.completed_quests)
            ? data.completed_quests.map(String)
            : [];
          const serverCompletedSet = new Set(completedQuestsArray);

          setServerData({
            walletAddress: data.wallet_address
              ? String(data.wallet_address).trim().toLowerCase()
              : null,
            authUserId: data.auth_user_id || authUserId || null,
            points: Number(data.points) || 0,
            pointsPending: Number(data.points_pending) || 0,
            mintsCount: Number(data.mints_count) || 0,
            purchasesCount: Number(data.purchases_count) || 0,
            completedQuests: completedQuestsArray,
            referralsCount: Number(data.referrals_count) || 0,
            referredBy: data.referred_by ? String(data.referred_by).trim().toLowerCase() : null,
            updatedAt: data.updated_at || null,
            existsInDb: true,
          });

          // Si Supabase contiene misiones completadas no marcadas localmente, sincronizarlas
          const todayIso = getDailyDateString();
          const legacyToday = new Date().toDateString();
          const checkinKey = getCheckinStorageKey(storageScopeId);
          const web3LoginKey = getWeb3LoginStorageKey(storageScopeId);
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

          if (completedQuestsArray.length > 0 || data) {
            setMissions((prev) => {
              let hasChanges = false;
              const merged = prev.map((m) => {
                // Misiones diarias 8 (Daily Check-in) y 11 (Daily Web3 Login):
                // Completadas hoy solo si figura el token diario de hoy en Supabase o check local de hoy
                if (m.id === 8) {
                  const doneToday = serverCompletedSet.has(checkinDailyToken) || isCheckinDoneToday;
                  if (m.isCompleted !== doneToday) hasChanges = true;
                  return doneToday
                    ? { ...m, isCompleted: true, status: "Completada" }
                    : { ...m, isCompleted: false, status: "Reclamar" };
                }
                if (m.id === 11) {
                  const doneToday = serverCompletedSet.has(web3LoginDailyToken) || isWeb3LoginDoneToday;
                  if (m.isCompleted !== doneToday) hasChanges = true;
                  return doneToday
                    ? { ...m, isCompleted: true, status: "Completada" }
                    : { ...m, isCompleted: false, status: "Reclamar" };
                }

                const serverCompleted = serverCompletedSet.has(String(m.id));
                if (serverCompleted && !m.isCompleted) {
                  hasChanges = true;
                  return { ...m, isCompleted: true, status: "Completada" };
                }
                // Evitar estados stale en localStorage que no existen en public.leaderboard
                if (!serverCompleted && m.isCompleted && m.status !== "Próximamente") {
                  hasChanges = true;
                  return { ...m, isCompleted: false, status: "Pendiente" };
                }
                return m;
              });

              if (hasChanges) {
                try {
                  const key = getQuestsStorageKey(storageScopeId);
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
  }, [targetWallet, authUserId, storageScopeId]);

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
      const activeWallet = targetWallet || normalizedConnectedWallet;
      const scopeId = storageScopeId || activeWallet;
      const questIdStr = String(id);

      // Si es una verificación automática de perfil Web3, exigir wallet dueña conectada + serverData cargado + sesión firmada + no repetida
      if (activeWallet && options?.background) {
        if (!isProfileOwnerConnected || !isServerDataLoadedForTarget) {
          return;
        }
        if (!options?.isDaily && serverCompletedQuestIds.has(questIdStr)) {
          return;
        }
        // Sin firma de sesión EIP-191 en caché, el sync en segundo plano se omitiría: evitar marcar localmente o disparar toasts falsos en cada carga
        if (!hasCachedQuestSessionAuth(activeWallet)) {
          return;
        }
        const dedupKey = `${activeWallet}:${questIdStr}`;
        if (sessionTriggeredQuestsRef.current.has(dedupKey)) {
          return;
        }
        sessionTriggeredQuestsRef.current.add(dedupKey);
      } else if (activeWallet && !options?.isDaily) {
        // Incluso en clicks manuales, evitar re-disparar sync/toast si ya figura completada en Supabase para esta wallet
        if (isServerDataLoadedForTarget && serverCompletedQuestIds.has(questIdStr)) {
          return;
        }
      }

      setMissions((prev) => {
        const target = prev.find((m) => m.id === id);
        if (!target || target.isCompleted) return prev;

        const updated = prev.map((m) =>
          m.id === id ? { ...m, isCompleted: true, status: "Completada" } : m
        );

        try {
          const key = getQuestsStorageKey(scopeId);
          localStorage.setItem(key, JSON.stringify(updated));
        } catch (err) {
          console.error("Error al persistir misión completada:", err);
        }

        // Rama Web3 (con wallet conectada) -> /api/sync-quest firmado con EIP-191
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
          // Sincronizar quest individual usando caché de sesión EIP-191
          syncLeaderboardActivity({
            walletAddress: activeWallet,
            type: "quest",
            questId: id,
            background: Boolean(options?.background),
          }).then((res) => {
            if (res?.updatedPoints !== undefined) {
              setServerData((prev) => ({
                ...(prev || {}),
                points: res.updatedPoints,
                completedQuests: res.completedQuests || prev?.completedQuests || [],
              }));
            }
          });
        } else if (authUserId && isSupabaseConfigured() && supabase) {
          // Rama Web2 (solo-Google sin wallet): actualizar fila por auth_user_id sumando a points_pending y completed_quests
          const rewardPts = Number(target.points) || 0;
          const todayIso = getDailyDateString();
          const questIdStr = String(id);
          const dailyKey = options?.isDaily ? `daily_${questIdStr}_${todayIso}` : null;

          (async () => {
            try {
              const { data: row, error: fetchErr } = await supabase
                .from("leaderboard")
                .select("id, points_pending, completed_quests")
                .eq("auth_user_id", authUserId)
                .maybeSingle();

              if (fetchErr) {
                console.warn("[useMissions] Error leyendo fila Web2 en leaderboard:", fetchErr.message);
                return;
              }

              const existingQuests = new Set(
                Array.isArray(row?.completed_quests) ? row.completed_quests.map(String) : []
              );

              const alreadyCredited = dailyKey
                ? existingQuests.has(dailyKey)
                : existingQuests.has(questIdStr);

              if (alreadyCredited) {
                return;
              }

              if (dailyKey) {
                existingQuests.add(dailyKey);
              }
              existingQuests.add(questIdStr);

              const nextPendingPoints = (Number(row?.points_pending) || 0) + rewardPts;
              const nextQuestsArr = Array.from(existingQuests);

              const { data: savedRow, error: saveErr } = await supabase
                .from("leaderboard")
                .upsert(
                  {
                    auth_user_id: authUserId,
                    wallet_address: null,
                    points_pending: nextPendingPoints,
                    completed_quests: nextQuestsArr,
                    updated_at: new Date().toISOString(),
                  },
                  { onConflict: "auth_user_id" }
                )
                .select("points_pending, completed_quests")
                .maybeSingle();

              if (saveErr) {
                console.warn("[useMissions] Error guardando quest Web2 en leaderboard:", saveErr.message);
                return;
              }

              setServerData((prev) => ({
                ...(prev || {}),
                authUserId,
                points: 0,
                pointsPending: Number(savedRow?.points_pending ?? nextPendingPoints),
                completedQuests: Array.isArray(savedRow?.completed_quests)
                  ? savedRow.completed_quests.map(String)
                  : nextQuestsArr,
                existsInDb: true,
              }));

              refreshHybridProfile?.();
            } catch (web2Err) {
              console.warn("[useMissions] Excepción sincronizando quest Web2:", web2Err);
            }
          })();
        }

        if (customToast) {
          toast.success(customToast, { icon: "🎉" });
        } else {
          const localizedTitle = target.titleKey
            ? i18n.t(target.titleKey, { defaultValue: target.title })
            : i18n.t(`profile.missions.titles.${target.id}`, { defaultValue: target.title });
          toast.success(
            i18n.t("profile.missions.toasts.completedDefault", {
              title: localizedTitle,
              points: target.points,
            }),
            { icon: "🎉" }
          );
        }

        return updated;
      });
    },
    [
      targetWallet,
      normalizedConnectedWallet,
      isProfileOwnerConnected,
      isServerDataLoadedForTarget,
      serverCompletedQuestIds,
      authUserId,
      storageScopeId,
      refreshHybridProfile,
      syncQuestsBatchWithSupabase,
      creatorModels,
      serverData,
    ]
  );

  // 2. Al cambiar la wallet conectada o el objetivo, recargar el progreso local (solo lectura, sin disparar firma EIP-191)
  useEffect(() => {
    const activeScope = storageScopeId || connectedAccount;
    const updatedMissions = loadMissionsForWallet(activeScope);
    setMissions(updatedMissions);
    setInspectedCount(getInspectedModels(activeScope).length);
    setMaxDownloadsCount(getCreatorMaxDownloads(activeScope, creatorModels));
  }, [storageScopeId, connectedAccount, creatorModels]);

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
        completeMission(14, i18n.t("profile.missions.toasts.favoritesCompleted"));
      }
    };

    window.addEventListener("blockmaker_model_inspected", handleInspectedEvent);
    window.addEventListener("blockmaker_download_recorded", handleDownloadEvent);
    window.addEventListener("blockmaker_favorites_updated", handleFavoritesUpdated);

    // Auto-verificar si ya tiene 5 modelos guardados al cargar (solo si la wallet dueña está conectada y serverData cargó)
    if (isProfileOwnerConnected && isServerDataLoadedForTarget && !serverCompletedQuestIds.has("14")) {
      try {
        const raw = localStorage.getItem(`blockmaker_saved_models_${targetWallet}`);
        const savedList = raw ? JSON.parse(raw) : [];
        if (Array.isArray(savedList) && savedList.length >= 5) {
          const favMission = missions.find((m) => m.id === 14);
          if (favMission && !favMission.isCompleted) {
            completeMission(14, i18n.t("profile.missions.toasts.favoritesCompleted"), {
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
  }, [
    targetWallet,
    connectedAccount,
    isProfileOwnerConnected,
    isServerDataLoadedForTarget,
    serverCompletedQuestIds,
    creatorModels,
    completeMission,
    missions,
  ]);

  // 4. Guardar automáticamente en localStorage cuando cambia el estado de missions
  useEffect(() => {
    try {
      const activeScope = storageScopeId || connectedAccount;
      const key = getQuestsStorageKey(activeScope);
      localStorage.setItem(key, JSON.stringify(missions));
    } catch (e) {
      console.error("Error al guardar quests en localStorage:", e);
    }
  }, [missions, storageScopeId, connectedAccount]);

  // 5. Auto-verificación de Minteo: Si creatorModels.length > 0, completa la misión id: 3
  // Solo corre cuando la wallet conectada coincide con el perfil, serverData ya cargó y "3" no está en Supabase ni fue disparada en esta sesión.
  useEffect(() => {
    if (!isProfileOwnerConnected || !isServerDataLoadedForTarget) return;
    if (serverCompletedQuestIds.has("3")) return;
    if (sessionTriggeredQuestsRef.current.has(`${targetWallet}:3`)) return;

    if (creatorModels && creatorModels.length > 0) {
      const mintMission = missions.find((m) => m.id === 3);
      if (mintMission && !mintMission.isCompleted) {
        completeMission(3, i18n.t("profile.missions.toasts.mintAutoCompleted"), {
          background: true,
        });
      }
    }
  }, [
    targetWallet,
    isProfileOwnerConnected,
    isServerDataLoadedForTarget,
    serverCompletedQuestIds,
    creatorModels,
    missions,
    completeMission,
  ]);

  // 5.a Activación desacoplada del bono de Referido tras confirmar el Primer Mint
  useEffect(() => {
    if (!isProfileOwnerConnected || !isServerDataLoadedForTarget) return;
    const activeWallet = targetWallet;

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
              i18n.t("profile.missions.toasts.referralActivated"),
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
  // Solo corre cuando la wallet conectada coincide con el perfil, serverData ya cargó y "9" no está en Supabase ni fue disparada en esta sesión.
  useEffect(() => {
    if (!isProfileOwnerConnected || !isServerDataLoadedForTarget) return;
    if (!isValidContractAddress(contractAddress)) return;
    if (serverCompletedQuestIds.has("9")) return;
    if (sessionTriggeredQuestsRef.current.has(`${targetWallet}:9`)) return;

    const mission9 = missions.find((m) => m.id === 9);
    if (!mission9 || mission9.isCompleted) return;

    let isMounted = true;
    try {
      checkCreatorOnChainSales(
        publicClient,
        contractAddress,
        targetWallet,
        creatorModels
      )
        .then((res) => {
          if (isMounted && res?.hasSales) {
            completeMission(
              9,
              i18n.t("profile.missions.toasts.saleAutoCompleted"),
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
    isProfileOwnerConnected,
    isServerDataLoadedForTarget,
    serverCompletedQuestIds,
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

  // Fuente de verdad única y canónica: public.leaderboard en Supabase (misma fuente que /leaderboard).
  // Evita valores stale inflados desde localStorage o Math.max().
  const totalPoints = useMemo(() => {
    if (serverData && serverData.points !== undefined && serverData.points !== null) {
      return Number(serverData.points) || 0;
    }
    if (isSupabaseConfigured() && supabase && targetWallet) {
      return 0;
    }
    return localQuestPoints;
  }, [serverData, targetWallet, localQuestPoints]);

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
            completeMission(1, i18n.t("profile.missions.toasts.connectWalletSuccess"));
          } else {
            toast.error(i18n.t("profile.missions.toasts.connectWalletError"));
          }
          break;
        }

        case 2: {
          // 'Visitar el Faucet'
          setVerifyingMissionId(2);
          toast(i18n.t("profile.missions.toasts.faucetOpening"), {
            icon: "⏳",
          });
          window.open(
            "https://www.alchemy.com/faucets/soneium-minato",
            "_blank",
            "noopener,noreferrer"
          );
          setTimeout(() => {
            completeMission(2, i18n.t("profile.missions.toasts.faucetCompleted"));
            setVerifyingMissionId(null);
          }, 5000);
          break;
        }

        case 8: {
          // 'Check-in Diario'
          try {
            const checkinKey = getCheckinStorageKey(storageScopeId || connectedAccount);
            localStorage.setItem(checkinKey, getDailyDateString());
          } catch (e) {
            console.error("Error al guardar check-in diario:", e);
          }
          completeMission(8, i18n.t("profile.missions.toasts.checkinCompleted"), { isDaily: true });
          break;
        }

        case 5: {
          // 'Inspeccionar 3 modelos en el Visor 3D'
          const inspected = getInspectedModels(connectedAccount);
          const count = inspected.length;

          if (count >= 3) {
            completeMission(
              5,
              i18n.t("profile.missions.toasts.inspectCompleted")
            );
          } else {
            toast(
              i18n.t("profile.missions.toasts.inspectProgress", {
                count,
                remaining: 3 - count,
              }),
              { icon: "🔍" }
            );
          }
          break;
        }

        case 9: {
          // 'Lograr tu primera venta exitosa' (On-Chain)
          if (!connectedAccount) {
            toast.error(i18n.t("profile.missions.toasts.saleConnectError"));
            break;
          }

          if (!isValidContractAddress(contractAddress)) {
            toast.error(i18n.t("profile.missions.toasts.saleNoContractError"));
            break;
          }

          setVerifyingMissionId(9);
          const toastId = toast.loading(i18n.t("profile.missions.toasts.saleChecking"));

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
                i18n.t("profile.missions.toasts.saleConfirmed")
              );
            } else {
              toast.dismiss(toastId);
              toast(
                i18n.t("profile.missions.toasts.saleNotFound"),
                { icon: "ℹ️" }
              );
            }
          } catch (err) {
            console.error("Error al verificar ventas on-chain:", err);
            toast.dismiss(toastId);
            toast.error(i18n.t("profile.missions.toasts.saleQueryError"));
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
              i18n.t("profile.missions.toasts.fiveDownloadsCompleted")
            );
          } else {
            toast(
              i18n.t("profile.missions.toasts.fiveDownloadsProgress", {
                count: currentDownloads,
              }),
              { icon: "📥" }
            );
          }
          break;
        }

        case 11: {
          // 'Daily Web3 Login (Sign a free message)'
          if (!connectedAccount && !isConnected) {
            toast.error(i18n.t("profile.missions.toasts.web3LoginConnectError"));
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
            toast(i18n.t("profile.missions.toasts.web3LoginPrompt"), {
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

            completeMission(11, i18n.t("profile.missions.toasts.web3LoginSuccess"), {
              isDaily: true,
              signature: loginSignature,
              message: dynamicMessage,
              timestamp: loginTimestamp,
            });
          } catch (error) {
            console.warn("Firma de Daily Web3 Login cancelada:", error);
            toast.error(i18n.t("profile.missions.toasts.web3LoginCancelled"));
          }
          break;
        }

        case 12: {
          // 'Explorar el Portal de Soneium'
          setVerifyingMissionId(12);
          toast(i18n.t("profile.missions.toasts.soneiumOpening"), {
            icon: "🌐",
          });
          window.open("https://soneium.org/", "_blank", "noopener,noreferrer");
          setTimeout(() => {
            completeMission(12, i18n.t("profile.missions.toasts.soneiumCompleted"));
            setVerifyingMissionId(null);
          }, 5000);
          break;
        }

        case 15: {
          // 'Explorar Startale Labs'
          setVerifyingMissionId(15);
          toast(i18n.t("profile.missions.toasts.startaleOpening"), {
            icon: "🌐",
          });
          window.open("https://startale.com/en", "_blank", "noopener,noreferrer");
          setTimeout(() => {
            completeMission(15, i18n.t("profile.missions.toasts.startaleCompleted"));
            setVerifyingMissionId(null);
          }, 5000);
          break;
        }

        case 16: {
          // 'Conocé PayMaker' / 'Explore PayMaker'
          setVerifyingMissionId(16);
          toast(i18n.t("profile.missions.toasts.paymakerOpening"), {
            icon: "💳",
          });
          window.open(
            "https://pay.blockmaker.xyz",
            "_blank",
            "noopener,noreferrer"
          );
          setTimeout(() => {
            completeMission(16, i18n.t("profile.missions.toasts.paymakerCompleted"));
            setVerifyingMissionId(null);
          }, 5000);
          break;
        }

        case 17: {
          // 'Explorar AniMaker' / 'Explore AniMaker'
          setVerifyingMissionId(17);
          toast(i18n.t("profile.missions.toasts.animakerOpening"), {
            icon: "🎮",
          });
          window.open(
            "https://play.blockmaker.xyz",
            "_blank",
            "noopener,noreferrer"
          );
          setTimeout(() => {
            completeMission(17, i18n.t("profile.missions.toasts.animakerCompleted"));
            setVerifyingMissionId(null);
          }, 5000);
          break;
        }

        case 13: {
          // 'Completar tu Perfil de Creador'
          completeMission(13, i18n.t("profile.missions.toasts.creatorProfileCompleted"));
          break;
        }

        case 14: {
          // 'Agregar 5 modelos a Favoritos'
          completeMission(14, i18n.t("profile.missions.toasts.favoritesClaimed"));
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
            completeMission(4, i18n.t("profile.missions.toasts.firstDownloadVerified"));
          } else {
            toast(
              i18n.t("profile.missions.toasts.firstDownloadMissing"),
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
          toast(i18n.t("profile.missions.toasts.followXVerifying"), {
            icon: "⏳",
          });
          setTimeout(() => {
            completeMission(6, i18n.t("profile.missions.toasts.followXCompleted"));
            setVerifyingMissionId(null);
          }, 4500);
          break;
        }

        case 3: {
          // 'Mintear tu primer modelo 3D'
          if (creatorModels && creatorModels.length > 0) {
            completeMission(3, i18n.t("profile.missions.toasts.mintAutoCompleted"));
          } else {
            toast(
              i18n.t("profile.missions.toasts.firstMintMissing"),
              { icon: "✨" }
            );
          }
          break;
        }

        default: {
          toast(
            i18n.t("profile.missions.toasts.defaultAutoInfo"),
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
    pendingPoints: Number(serverData?.pointsPending || 0),
    completedMissionsCount,
    progressPercentage,
    handleClaim,
    verifyingMissionId,
    completeMission,
    getCategoryBadge,
    inspectedCount,
    maxDownloadsCount,
    isValidatingOnChain,
    isLoadingServerData,
    referralsCount: serverData?.referralsCount || 0,
    referredBy: serverData?.referredBy || null,
  };
}

export default useMissions;
