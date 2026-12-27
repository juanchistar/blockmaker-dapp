import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from "react";
import toast from "react-hot-toast";
import i18n from "../i18n";
import { supabase, isSupabaseConfigured } from "../services/supabaseClient";

const AuthContext = createContext({
  user: null,
  session: null,
  isGoogleAuthenticated: false,
  isLoadingAuth: false,
  displayName: "",
  avatarUrl: "",
  hybridProfile: null,
  isLinkingWallet: false,
  signInWithGoogle: async () => {},
  signOutGoogle: async () => {},
  linkWalletToAccount: async () => ({ success: false }),
  refreshHybridProfile: async () => null,
});

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [user, setUser] = useState(null);
  const [isLoadingAuth, setIsLoadingAuth] = useState(true);
  const [isLinkingWallet, setIsLinkingWallet] = useState(false);
  const [hybridProfile, setHybridProfile] = useState(null);

  const ensureAndLoadProfile = useCallback(async (authUser) => {
    if (!authUser?.id || !isSupabaseConfigured() || !supabase) {
      setHybridProfile(null);
      return null;
    }

    const meta = authUser.user_metadata || {};
    const name =
      meta.full_name ||
      meta.name ||
      (authUser.email ? authUser.email.split("@")[0] : "Creator");
    const avatar = meta.avatar_url || meta.picture || null;

    try {
      const { data: existing, error: fetchErr } = await supabase
        .from("leaderboard")
        .select(
          "id, auth_user_id, wallet_address, points, points_pending, mints_count, purchases_count, completed_quests, referrals_count, referred_by, display_name, avatar_url, airdrop_eligible"
        )
        .eq("auth_user_id", authUser.id)
        .maybeSingle();

      if (fetchErr) {
        console.warn("[AuthContext] Error consultando perfil híbrido:", fetchErr.message);
        return null;
      }

      if (existing) {
        setHybridProfile(existing);
        return existing;
      }

      // Crear fila Web2 sin wallet (airdrop_eligible = false hasta vincular wallet)
      const { data: inserted, error: insertErr } = await supabase
        .from("leaderboard")
        .upsert(
          {
            auth_user_id: authUser.id,
            wallet_address: null,
            display_name: name,
            avatar_url: avatar,
            points: 0,
            points_pending: 0,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "auth_user_id" }
        )
        .select(
          "id, auth_user_id, wallet_address, points, points_pending, mints_count, purchases_count, completed_quests, referrals_count, referred_by, display_name, avatar_url, airdrop_eligible"
        )
        .maybeSingle();

      if (insertErr) {
        console.warn("[AuthContext] No se pudo inicializar fila Web2 en leaderboard:", insertErr.message);
        return null;
      }

      setHybridProfile(inserted || null);
      return inserted || null;
    } catch (err) {
      console.warn("[AuthContext] Excepción en ensureAndLoadProfile:", err);
      return null;
    }
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured() || !supabase) {
      setIsLoadingAuth(false);
      return;
    }

    let mounted = true;

    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!mounted) return;
        const currentSession = data?.session || null;
        setSession(currentSession);
        setUser(currentSession?.user || null);
        if (currentSession?.user) {
          ensureAndLoadProfile(currentSession.user);
        }
      })
      .catch((err) => {
        console.warn("[AuthContext] Error en getSession:", err);
      })
      .finally(() => {
        if (mounted) setIsLoadingAuth(false);
      });

    const { data: authListener } = supabase.auth.onAuthStateChange(
      (_event, nextSession) => {
        if (!mounted) return;
        setSession(nextSession || null);
        setUser(nextSession?.user || null);
        if (nextSession?.user) {
          ensureAndLoadProfile(nextSession.user);
        } else {
          setHybridProfile(null);
        }
      }
    );

    return () => {
      mounted = false;
      authListener?.subscription?.unsubscribe();
    };
  }, [ensureAndLoadProfile]);

  const signInWithGoogle = useCallback(async () => {
    if (!isSupabaseConfigured() || !supabase) {
      toast.error(
        i18n.t("auth.supabaseUnavailable", {
          defaultValue: "Supabase Auth no está configurado en este entorno.",
        })
      );
      return;
    }

    try {
      const redirectTo =
        typeof window !== "undefined"
          ? `${window.location.origin}${window.location.pathname}`
          : "https://app.blockmaker.xyz";

      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo,
          queryParams: {
            prompt: "select_account",
          },
        },
      });

      if (error) {
        console.error("[AuthContext] Error Google OAuth:", error.message);
        toast.error(
          i18n.t("auth.googleSignInError", {
            defaultValue: "No se pudo iniciar sesión con Google.",
          })
        );
      }
    } catch (err) {
      console.error("[AuthContext] Excepción Google OAuth:", err);
      toast.error(
        i18n.t("auth.googleSignInError", {
          defaultValue: "No se pudo iniciar sesión con Google.",
        })
      );
    }
  }, []);

  const signOutGoogle = useCallback(async () => {
    if (!isSupabaseConfigured() || !supabase) return;
    try {
      await supabase.auth.signOut();
      setSession(null);
      setUser(null);
      setHybridProfile(null);
      toast.success(
        i18n.t("auth.googleSignedOut", {
          defaultValue: "Sesión de Google cerrada.",
        })
      );
    } catch (err) {
      console.error("[AuthContext] Error al cerrar sesión Google:", err);
    }
  }, []);

  const refreshHybridProfile = useCallback(async () => {
    if (!user) return null;
    return ensureAndLoadProfile(user);
  }, [user, ensureAndLoadProfile]);

  /**
   * Vincula una wallet EVM conectada al perfil Google actual en public.leaderboard
   * y unifica points_pending sin perder jamás puntos de wallets ya existentes.
   */
  const linkWalletToAccount = useCallback(
    async (rawWalletAddress) => {
      if (!user?.id || !rawWalletAddress || !isSupabaseConfigured() || !supabase) {
        return { success: false, error: "Missing auth session or wallet." };
      }

      const walletLower = String(rawWalletAddress).trim().toLowerCase();
      if (!/^0x[a-f0-9]{40}$/.test(walletLower)) {
        return { success: false, error: "Invalid wallet address." };
      }

      setIsLinkingWallet(true);
      try {
        const meta = user.user_metadata || {};
        const fallbackName =
          meta.full_name ||
          meta.name ||
          (user.email ? user.email.split("@")[0] : "Creator");
        const fallbackAvatar = meta.avatar_url || meta.picture || null;

        // 1. Leer fila Web2 del usuario (auth_user_id) y fila existente de la wallet (si existe)
        const [{ data: web2Row }, { data: walletRow }] = await Promise.all([
          supabase
            .from("leaderboard")
            .select(
              "id, auth_user_id, wallet_address, points, points_pending, completed_quests, display_name, avatar_url"
            )
            .eq("auth_user_id", user.id)
            .maybeSingle(),
          supabase
            .from("leaderboard")
            .select(
              "id, auth_user_id, wallet_address, points, points_pending, completed_quests, display_name, avatar_url"
            )
            .eq("wallet_address", walletLower)
            .maybeSingle(),
        ]);

        // Si ya está vinculada a esta misma cuenta y sin puntos pendientes, no hacer nada destructivo
        if (
          walletRow &&
          walletRow.auth_user_id === user.id &&
          Number(walletRow.points_pending || 0) === 0
        ) {
          setHybridProfile(walletRow);
          return { success: true, mergedPoints: 0, profile: walletRow };
        }

        // Proteger contra secuestro si la wallet ya pertenece a otro auth_user_id
        if (walletRow && walletRow.auth_user_id && walletRow.auth_user_id !== user.id) {
          const errMsg = i18n.t("auth.walletAlreadyLinkedOther", {
            defaultValue: "Esta wallet ya está vinculada a otra cuenta de Google.",
          });
          toast.error(errMsg);
          return { success: false, error: errMsg };
        }

        let mergedPending = 0;

        if (walletRow) {
          // CASO A: La wallet YA existe (ej. una de las 6 wallets actuales) -> PRESERVAR sus puntos íntegros y sumar points_pending
          const isDistinctWeb2Row = Boolean(web2Row && web2Row.id !== walletRow.id);
          const web2Pending = isDistinctWeb2Row
            ? Number(web2Row.points_pending || 0) + Number(web2Row.points || 0)
            : Number(walletRow.points_pending || 0);
          mergedPending = web2Pending;

          const mergedQuestsSet = new Set([
            ...(Array.isArray(walletRow.completed_quests) ? walletRow.completed_quests.map(String) : []),
            ...(isDistinctWeb2Row && Array.isArray(web2Row.completed_quests)
              ? web2Row.completed_quests.map(String)
              : []),
          ]);

          // Liberar auth_user_id de la fila temporal Web2 antes de asignarlo a la fila de la wallet (UNIQUE auth_user_id)
          if (isDistinctWeb2Row) {
            const { error: delErr } = await supabase
              .from("leaderboard")
              .delete()
              .eq("id", web2Row.id);
            if (delErr) {
              throw new Error(delErr.message);
            }
          }

          const { data: updatedWalletRow, error: updErr } = await supabase
            .from("leaderboard")
            .update({
              auth_user_id: user.id,
              points: Number(walletRow.points || 0) + mergedPending,
              points_pending: 0,
              completed_quests: Array.from(mergedQuestsSet),
              display_name: walletRow.display_name || web2Row?.display_name || fallbackName,
              avatar_url: walletRow.avatar_url || web2Row?.avatar_url || fallbackAvatar,
              updated_at: new Date().toISOString(),
            })
            .eq("id", walletRow.id)
            .select(
              "id, auth_user_id, wallet_address, points, points_pending, mints_count, purchases_count, completed_quests, referrals_count, referred_by, display_name, avatar_url, airdrop_eligible"
            )
            .single();

          if (updErr) {
            throw new Error(updErr.message);
          }
          setHybridProfile(updatedWalletRow);
        } else if (web2Row) {
          // CASO B: La wallet es nueva -> asignar wallet_address a la fila Web2 y acreditar points_pending
          mergedPending = Number(web2Row.points_pending || 0);
          const { data: updatedWeb2Row, error: updErr } = await supabase
            .from("leaderboard")
            .update({
              wallet_address: walletLower,
              points: Number(web2Row.points || 0) + mergedPending,
              points_pending: 0,
              updated_at: new Date().toISOString(),
            })
            .eq("id", web2Row.id)
            .select(
              "id, auth_user_id, wallet_address, points, points_pending, mints_count, purchases_count, completed_quests, referrals_count, referred_by, display_name, avatar_url, airdrop_eligible"
            )
            .single();

          if (updErr) {
            throw new Error(updErr.message);
          }
          setHybridProfile(updatedWeb2Row);
        } else {
          // CASO C: Ninguna fila existía aún -> crear fila vinculada directamente
          const { data: insertedRow, error: insErr } = await supabase
            .from("leaderboard")
            .insert({
              auth_user_id: user.id,
              wallet_address: walletLower,
              points: 0,
              points_pending: 0,
              display_name: fallbackName,
              avatar_url: fallbackAvatar,
              updated_at: new Date().toISOString(),
            })
            .select(
              "id, auth_user_id, wallet_address, points, points_pending, mints_count, purchases_count, completed_quests, referrals_count, referred_by, display_name, avatar_url, airdrop_eligible"
            )
            .single();

          if (insErr) {
            throw new Error(insErr.message);
          }
          setHybridProfile(insertedRow);
        }

        // 2. Asociar también los modelos Web2 pendientes del usuario en public.models a su wallet
        try {
          await supabase
            .from("models")
            .update({
              wallet_address: walletLower,
              updated_at: new Date().toISOString(),
            })
            .eq("auth_user_id", user.id)
            .is("wallet_address", null);
        } catch (modelsErr) {
          console.warn("[AuthContext] Error asociando wallet en public.models:", modelsErr);
        }

        toast.success(
          i18n.t("auth.walletLinkedSuccess", {
            points: mergedPending,
            defaultValue:
              mergedPending > 0
                ? `Wallet vinculada con éxito (+${mergedPending} pts unificados).`
                : "Wallet vinculada con éxito a tu cuenta de Google.",
          }),
          { icon: "🔗" }
        );

        return { success: true, mergedPoints: mergedPending };
      } catch (err) {
        console.error("[AuthContext] Error al vincular wallet:", err);
        const msg =
          err.message ||
          i18n.t("auth.walletLinkError", {
            defaultValue: "No se pudo vincular la wallet.",
          });
        toast.error(msg);
        return { success: false, error: msg };
      } finally {
        setIsLinkingWallet(false);
      }
    },
    [user]
  );

  const displayName = useMemo(() => {
    if (!user) return "";
    const meta = user.user_metadata || {};
    return (
      hybridProfile?.display_name ||
      meta.full_name ||
      meta.name ||
      (user.email ? user.email.split("@")[0] : "Creator")
    );
  }, [user, hybridProfile]);

  const avatarUrl = useMemo(() => {
    if (!user) return "";
    const meta = user.user_metadata || {};
    return hybridProfile?.avatar_url || meta.avatar_url || meta.picture || "";
  }, [user, hybridProfile]);

  const value = useMemo(
    () => ({
      user,
      session,
      isGoogleAuthenticated: Boolean(user),
      isLoadingAuth,
      isLinkingWallet,
      displayName,
      avatarUrl,
      hybridProfile,
      signInWithGoogle,
      signOutGoogle,
      linkWalletToAccount,
      refreshHybridProfile,
    }),
    [
      user,
      session,
      isLoadingAuth,
      isLinkingWallet,
      displayName,
      avatarUrl,
      hybridProfile,
      signInWithGoogle,
      signOutGoogle,
      linkWalletToAccount,
      refreshHybridProfile,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}

export default AuthContext;
