import React, { useState, useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useAccount } from "wagmi";
import toast from "react-hot-toast";
import {
  Trophy,
  Medal,
  Award,
  Crown,
  Download,
  RefreshCw,
  Copy,
  ExternalLink,
  Sparkles,
  ShieldAlert,
  CheckCircle2,
  Layers,
  ShoppingBag,
  Zap,
} from "lucide-react";
import { supabase, isSupabaseConfigured, supabaseUrl } from "../services/supabaseClient";
import { useAuth } from "../context/AuthContext";

const ADMIN_WALLET = "0xd0f32e59f966e56e57b3d919b82a0b4a9a8Bb081".toLowerCase();

/**
 * Genera un identificador público anónimo corto para usuarios Web2 (sin wallet)
 * derivado de auth_user_id (formato bm-xxxx...xxxx), sin exponer nombres ni emails de Google.
 */
function formatAnonymousWeb2Id(row) {
  const raw = String(row?.auth_user_id || row?.id || "").replace(/-/g, "").toLowerCase();
  if (raw.length >= 8) {
    return `bm-${raw.slice(0, 4)}...${raw.slice(-4)}`;
  }
  return "bm-web2...anon";
}

function formatLeaderboardIdentity(row) {
  if (row?.wallet_address) {
    return `${row.wallet_address.slice(0, 6)}...${row.wallet_address.slice(-4)}`;
  }
  return formatAnonymousWeb2Id(row);
}

export default function LeaderboardView() {
  const { t, i18n } = useTranslation();
  const { address } = useAccount();
  const { user: googleUser } = useAuth();
  const connectedAddress = address ? address.trim().toLowerCase() : null;
  const currentAuthUserId = googleUser?.id || null;

  const [leaderboardData, setLeaderboardData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isExporting, setIsExporting] = useState(false);

  const isAdmin = Boolean(
    connectedAddress && connectedAddress === ADMIN_WALLET
  );

  const fetchLeaderboard = async () => {
    setLoading(true);
    setError(null);

    if (!isSupabaseConfigured() || !supabase) {
      setLoading(false);
      setError({
        message: "Supabase no está configurado en el frontend.",
        code: "CONFIG_MISSING",
        details: `Verificá que VITE_SUPABASE_ANON_KEY esté configurada en Vercel Settings > Environment Variables (URL activa: ${supabaseUrl}).`,
      });
      return;
    }

    try {
      const { data, error: sbError } = await supabase
        .from("leaderboard")
        .select("*")
        .order("points", { ascending: false })
        .order("points_pending", { ascending: false })
        .limit(100);

      if (sbError) {
        setError({
          message: sbError.message || "Error al consultar la tabla leaderboard en Supabase.",
          code: sbError.code || "SUPABASE_ERROR",
          details: sbError.details || sbError.hint || null,
        });
        return;
      }

      const normalizedRows = (data || []).map((row) => ({
        ...row,
        wallet_address: row.wallet_address
          ? String(row.wallet_address).trim().toLowerCase()
          : null,
        points: Number(row.points) || 0,
        points_pending: Number(row.points_pending) || 0,
      }));
      setLeaderboardData(normalizedRows);
    } catch (err) {
      console.error("[LeaderboardView] Error al cargar leaderboard:", err);
      setError({
        message: err.message || "Error al conectar con la base de datos de Supabase.",
        code: err.code || err.name || "NETWORK_ERROR",
        details:
          err.details ||
          (err.message === "Failed to fetch"
            ? "Error de conexión o bloqueo de red. Verificá que la URL sea https://nuzegscjkucmvfguiadt.supabase.co (con .co y no .cc)."
            : err.stack || null),
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLeaderboard();
  }, []);

  const totalPointsDistributed = useMemo(() => {
    return leaderboardData.reduce((acc, row) => acc + (Number(row.points) || 0), 0);
  }, [leaderboardData]);

  const userRankInfo = useMemo(() => {
    if (!connectedAddress) return null;
    const index = leaderboardData.findIndex(
      (row) => row.wallet_address?.toLowerCase() === connectedAddress
    );
    if (index === -1) return null;
    return {
      rank: index + 1,
      ...leaderboardData[index],
    };
  }, [leaderboardData, connectedAddress]);

  const top3 = useMemo(() => {
    return leaderboardData.slice(0, 3);
  }, [leaderboardData]);

  const handleCopy = (wallet) => {
    navigator.clipboard.writeText(wallet);
    toast.success(t("leaderboard.toastCopied", { defaultValue: "Dirección copiada" }));
  };

  const handleExportCSV = () => {
    if (!isAdmin) {
      toast.error(
        t("leaderboard.toastAdminOnly", {
          defaultValue: "Solo la wallet administradora puede exportar el snapshot.",
        })
      );
      return;
    }

    try {
      setIsExporting(true);

      const headers = [
        "Posicion",
        "Wallet Address",
        "Puntos Totales",
        "Minteos",
        "Compras",
        "Quests Completadas",
        "Ultima Actualizacion",
      ];

      const rows = leaderboardData.map((row, index) => {
        const questsCount = Array.isArray(row.completed_quests)
          ? row.completed_quests.length
          : 0;
        return [
          index + 1,
          row.wallet_address || formatAnonymousWeb2Id(row),
          row.points || 0,
          row.mints_count || 0,
          row.purchases_count || 0,
          questsCount,
          row.updated_at || "",
        ];
      });

      const csvContent =
        "data:text/csv;charset=utf-8," +
        [headers.join(","), ...rows.map((e) => e.join(","))].join("\n");

      const encodedUri = encodeURI(csvContent);
      const link = document.createElement("a");
      link.setAttribute("href", encodedUri);
      link.setAttribute(
        "download",
        `blockmaker_airdrop_snapshot_${new Date().toISOString().slice(0, 10)}.csv`
      );
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      toast.success(
        t("leaderboard.toastExportSuccess", {
          defaultValue: "Snapshot CSV descargado con éxito.",
        }),
        { icon: "📊" }
      );
    } catch (err) {
      console.error("Error al exportar CSV:", err);
      toast.error(
        t("leaderboard.toastExportError", {
          defaultValue: "Error al generar el archivo CSV.",
        })
      );
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="space-y-8 animate-fadeIn">
      {/* 1. HERO HEADER */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-gray-900 via-indigo-950/40 to-gray-900 border border-indigo-500/20 p-6 sm:p-8 shadow-2xl">
        <div className="absolute -top-20 -right-20 w-72 h-72 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-20 -left-20 w-72 h-72 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <span className="p-1.5 rounded-xl bg-amber-400/10 text-amber-400 border border-amber-400/20 shadow-sm">
                <Trophy className="w-5 h-5 text-amber-400" />
              </span>
              <span className="text-xs font-bold uppercase tracking-wider text-amber-400">
                {t("leaderboard.badge", { defaultValue: "SISTEMA DE REPUTACIÓN Y AIRDROP" })}
              </span>
            </div>

            <h1 className="text-3xl sm:text-4xl font-black text-white tracking-tight">
              {t("leaderboard.title", { defaultValue: "Leaderboard Global" })}
            </h1>

            <p className="text-xs sm:text-sm text-gray-400 max-w-xl leading-relaxed">
              {t("leaderboard.subtitle", {
                defaultValue:
                  "Ranking oficial de creadores y coleccionistas en Soneium Minato. Los puntos acumulan actividad on-chain (minteos y compras) junto a misiones completadas.",
              })}
            </p>
          </div>

          {/* Acciones y Métricas */}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={fetchLeaderboard}
              disabled={loading}
              className="p-2.5 rounded-xl bg-gray-800/80 hover:bg-gray-800 text-gray-300 hover:text-white transition border border-gray-700/60 shadow-sm"
              title={t("leaderboard.refreshTooltip", { defaultValue: "Refrescar ranking" })}
            >
              <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin text-indigo-400" : ""}`} />
            </button>

            {/* Botón de Exportar Snapshot para Administrador */}
            {isAdmin && (
              <button
                type="button"
                onClick={handleExportCSV}
                disabled={isExporting || leaderboardData.length === 0}
                className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-50 text-white font-semibold text-xs sm:text-sm shadow-lg shadow-emerald-900/30 transition flex items-center gap-2"
              >
                <Download className="w-4 h-4" />
                <span>
                  {isExporting
                    ? t("leaderboard.exporting", { defaultValue: "Exportando..." })
                    : t("leaderboard.exportCsv", { defaultValue: "Exportar Snapshot CSV" })}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Barra de Estadísticas Rápidas */}
        <div className="relative z-10 mt-6 pt-6 border-t border-gray-800/80 grid grid-cols-2 sm:grid-cols-3 gap-4">
          <div className="p-3 rounded-2xl bg-gray-950/50 border border-gray-800/60">
            <span className="text-[11px] text-gray-400 block font-medium">
              {t("leaderboard.activeWallets", { defaultValue: "Wallets Activas" })}
            </span>
            <span className="text-xl sm:text-2xl font-bold font-mono text-white">
              {leaderboardData.length}
            </span>
          </div>

          <div className="p-3 rounded-2xl bg-gray-950/50 border border-gray-800/60">
            <span className="text-[11px] text-gray-400 block font-medium">
              {t("leaderboard.totalPoints", { defaultValue: "Puntos Totales" })}
            </span>
            <span className="text-xl sm:text-2xl font-bold font-mono text-amber-400">
              {totalPointsDistributed.toLocaleString()}
            </span>
          </div>

          <div className="p-3 rounded-2xl bg-gray-950/50 border border-gray-800/60 col-span-2 sm:col-span-1">
            <span className="text-[11px] text-gray-400 block font-medium">
              {t("leaderboard.yourRank", { defaultValue: "Tu Posición" })}
            </span>
            <span className="text-xl sm:text-2xl font-bold font-mono text-indigo-400">
              {userRankInfo
                ? `#${userRankInfo.rank} (${userRankInfo.points} ${t("leaderboard.pts", { defaultValue: "pts" })})`
                : connectedAddress
                ? t("leaderboard.unranked", { defaultValue: "Sin ranking" })
                : t("leaderboard.connectWallet", { defaultValue: "Conecta Wallet" })}
            </span>
          </div>
        </div>
      </div>

      {/* 2. PODIO TOP 3 (SI EXISTEN REGISTROS) */}
      {top3.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
          {/* Segundo Puesto (#2) */}
          {top3[1] && (
            <div className="order-2 md:order-1 rounded-2xl p-5 bg-gradient-to-b from-gray-900/90 via-gray-900/60 to-gray-950/80 border border-slate-500/30 shadow-xl flex flex-col justify-between relative overflow-hidden group">
              <div className="absolute top-0 right-0 w-24 h-24 bg-slate-400/5 rounded-full blur-2xl pointer-events-none" />
              <div className="flex items-center justify-between">
                <span className="text-2xl">🥈</span>
                <span className="text-xs font-mono font-bold text-slate-300 px-2 py-0.5 rounded-full bg-slate-400/10 border border-slate-400/20">
                  {t("leaderboard.runnerUp", { defaultValue: "#2 Puesto" })}
                </span>
              </div>
              <div className="my-4 space-y-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <p className="font-mono text-sm font-bold text-white truncate">
                    {formatLeaderboardIdentity(top3[1])}
                  </p>
                  {!top3[1].wallet_address && (
                    <span className="px-1.5 py-0.5 rounded-full bg-cyan-500/10 border border-cyan-500/25 text-[10px] font-sans font-semibold text-cyan-300">
                      {t("auth.googleNoWalletBadge")}
                    </span>
                  )}
                  {((connectedAddress && top3[1].wallet_address && connectedAddress === top3[1].wallet_address.toLowerCase()) ||
                    (currentAuthUserId && top3[1].auth_user_id === currentAuthUserId)) && (
                    <span className="px-1.5 py-0.5 rounded bg-indigo-500/20 border border-indigo-500/40 text-[10px] text-indigo-300 font-bold">
                      {t("leaderboard.youBadge", { defaultValue: "Tú" })}
                    </span>
                  )}
                </div>
                <p className="text-2xl font-black font-mono text-slate-200">
                  {Number(top3[1].points || 0).toLocaleString()}{" "}
                  <span className="text-xs font-normal text-gray-400">
                    {t("leaderboard.pts", { defaultValue: "pts" })}
                  </span>
                </p>
              </div>
              <div className="flex items-center justify-between text-[11px] text-gray-400 border-t border-gray-800/80 pt-3">
                <span>
                  {top3[1].mints_count || 0} {t("leaderboard.mintsUnit", { defaultValue: "minteos" })}
                </span>
                <span>
                  {top3[1].purchases_count || 0} {t("leaderboard.purchasesUnit", { defaultValue: "compras" })}
                </span>
              </div>
            </div>
          )}

          {/* Primer Puesto (#1) - Destacado en el Centro */}
          {top3[0] && (
            <div className="order-1 md:order-2 rounded-2xl p-6 bg-gradient-to-b from-amber-950/30 via-gray-900/90 to-gray-950 border-2 border-amber-400/50 shadow-2xl shadow-amber-950/30 flex flex-col justify-between relative overflow-hidden transform md:-translate-y-2">
              <div className="absolute -top-10 -right-10 w-32 h-32 bg-amber-400/15 rounded-full blur-2xl pointer-events-none" />
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <Crown className="w-5 h-5 text-amber-400 animate-bounce" />
                  <span className="text-3xl">🥇</span>
                </div>
                <span className="text-xs font-mono font-black text-amber-300 px-3 py-1 rounded-full bg-amber-400/20 border border-amber-400/40 shadow-sm">
                  {t("leaderboard.champion", { defaultValue: "#1 Campeón" })}
                </span>
              </div>
              <div className="my-5 space-y-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <p className="font-mono text-base font-black text-white truncate">
                    {formatLeaderboardIdentity(top3[0])}
                  </p>
                  {!top3[0].wallet_address && (
                    <span className="px-1.5 py-0.5 rounded-full bg-cyan-500/10 border border-cyan-500/25 text-[10px] font-sans font-semibold text-cyan-300">
                      {t("auth.googleNoWalletBadge")}
                    </span>
                  )}
                  {((connectedAddress && top3[0].wallet_address && connectedAddress === top3[0].wallet_address.toLowerCase()) ||
                    (currentAuthUserId && top3[0].auth_user_id === currentAuthUserId)) && (
                    <span className="px-2 py-0.5 rounded bg-indigo-500/20 border border-indigo-500/40 text-[10px] text-indigo-300 font-bold">
                      {t("leaderboard.youBadge", { defaultValue: "Tú" })}
                    </span>
                  )}
                </div>
                <p className="text-3xl font-black font-mono text-amber-400">
                  {Number(top3[0].points || 0).toLocaleString()}{" "}
                  <span className="text-sm font-normal text-amber-200">
                    {t("leaderboard.pts", { defaultValue: "pts" })}
                  </span>
                </p>
              </div>
              <div className="flex items-center justify-between text-xs text-amber-200/70 border-t border-amber-900/40 pt-3">
                <span>
                  {top3[0].mints_count || 0} {t("leaderboard.mintsUnit", { defaultValue: "minteos" })}
                </span>
                <span>
                  {top3[0].purchases_count || 0} {t("leaderboard.purchasesUnit", { defaultValue: "compras" })}
                </span>
              </div>
            </div>
          )}

          {/* Tercer Puesto (#3) */}
          {top3[2] && (
            <div className="order-3 md:order-3 rounded-2xl p-5 bg-gradient-to-b from-gray-900/90 via-gray-900/60 to-gray-950/80 border border-amber-700/30 shadow-xl flex flex-col justify-between relative overflow-hidden group">
              <div className="absolute top-0 right-0 w-24 h-24 bg-amber-700/5 rounded-full blur-2xl pointer-events-none" />
              <div className="flex items-center justify-between">
                <span className="text-2xl">🥉</span>
                <span className="text-xs font-mono font-bold text-amber-500 px-2 py-0.5 rounded-full bg-amber-700/10 border border-amber-700/20">
                  {t("leaderboard.thirdPlace", { defaultValue: "#3 Puesto" })}
                </span>
              </div>
              <div className="my-4 space-y-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <p className="font-mono text-sm font-bold text-white truncate">
                    {formatLeaderboardIdentity(top3[2])}
                  </p>
                  {!top3[2].wallet_address && (
                    <span className="px-1.5 py-0.5 rounded-full bg-cyan-500/10 border border-cyan-500/25 text-[10px] font-sans font-semibold text-cyan-300">
                      {t("auth.googleNoWalletBadge")}
                    </span>
                  )}
                  {((connectedAddress && top3[2].wallet_address && connectedAddress === top3[2].wallet_address.toLowerCase()) ||
                    (currentAuthUserId && top3[2].auth_user_id === currentAuthUserId)) && (
                    <span className="px-1.5 py-0.5 rounded bg-indigo-500/20 border border-indigo-500/40 text-[10px] text-indigo-300 font-bold">
                      {t("leaderboard.youBadge", { defaultValue: "Tú" })}
                    </span>
                  )}
                </div>
                <p className="text-2xl font-black font-mono text-amber-500">
                  {Number(top3[2].points || 0).toLocaleString()}{" "}
                  <span className="text-xs font-normal text-gray-400">
                    {t("leaderboard.pts", { defaultValue: "pts" })}
                  </span>
                </p>
              </div>
              <div className="flex items-center justify-between text-[11px] text-gray-400 border-t border-gray-800/80 pt-3">
                <span>
                  {top3[2].mints_count || 0} {t("leaderboard.mintsUnit", { defaultValue: "minteos" })}
                </span>
                <span>
                  {top3[2].purchases_count || 0} {t("leaderboard.purchasesUnit", { defaultValue: "compras" })}
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 3. TABLA DEL RANKING GLOBAL */}
      <div className="rounded-2xl bg-gray-900/70 border border-gray-800 shadow-xl overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-gray-800 flex items-center justify-between">
          <h3 className="text-sm font-bold uppercase tracking-wider text-gray-300 flex items-center gap-2">
            <Award className="w-4 h-4 text-indigo-400" />
            <span>
              {t("leaderboard.overallRanking", { defaultValue: "CLASIFICACIÓN GENERAL (TOP 100)" })}
            </span>
          </h3>
          <span className="text-xs text-gray-500">
            {t("leaderboard.participantsCount", {
              count: leaderboardData.length,
              defaultValue: `${leaderboardData.length} participantes registrados`,
            })}
          </span>
        </div>

        {loading ? (
          <div className="py-16 text-center space-y-3">
            <RefreshCw className="w-6 h-6 animate-spin text-indigo-400 mx-auto" />
            <p className="text-xs text-gray-400">
              {t("leaderboard.loading", { defaultValue: "Cargando puntuaciones de Supabase..." })}
            </p>
          </div>
        ) : error ? (
          <div className="p-6 max-w-xl mx-auto my-6 rounded-2xl bg-rose-950/20 border border-rose-500/30 text-center space-y-3">
            <ShieldAlert className="w-10 h-10 text-rose-400 mx-auto" />
            <div className="space-y-1">
              <p className="text-base font-bold text-rose-300">
                {error.message || t("leaderboard.errorTitle", { defaultValue: "No se pudo cargar el leaderboard" })}
              </p>
              {error.code && (
                <div className="inline-block px-2.5 py-0.5 rounded-full bg-rose-500/10 border border-rose-500/30 font-mono text-xs text-rose-300 font-semibold">
                  Código: {error.code}
                </div>
              )}
            </div>

            {error.details && (
              <div className="p-3 rounded-xl bg-gray-950/80 border border-gray-800 text-left font-mono text-[11px] text-gray-300 space-y-1">
                <span className="text-gray-500 block uppercase font-bold text-[10px]">Detalles técnicos:</span>
                <p className="break-all whitespace-pre-wrap">{error.details}</p>
              </div>
            )}

            {error.code === "42501" && (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-left text-xs text-amber-200 space-y-1">
                <span className="font-bold text-amber-300">💡 Sugerencia RLS (Row Level Security):</span>
                <p>
                  Supabase bloquea la lectura anónima por defecto. Ejecutá en el <strong>SQL Editor</strong> de Supabase:
                </p>
                <code className="block p-2 rounded bg-gray-900 font-mono text-[11px] text-amber-300 select-all">
                  CREATE POLICY "Allow public read" ON leaderboard FOR SELECT USING (true);
                </code>
              </div>
            )}

            <button
              type="button"
              onClick={fetchLeaderboard}
              className="mt-2 px-4 py-2 rounded-xl bg-gray-800 hover:bg-gray-750 text-white text-xs font-semibold transition"
            >
              {t("leaderboard.retryQuery", { defaultValue: "Reintentar Consulta" })}
            </button>
          </div>
        ) : leaderboardData.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <Trophy className="w-10 h-10 text-gray-600 mx-auto" />
            <h4 className="text-sm font-bold text-gray-300">
              {t("leaderboard.emptyTitle", { defaultValue: "Aún no hay wallets registradas" })}
            </h4>
            <p className="text-xs text-gray-500 max-w-md mx-auto">
              {t("leaderboard.emptySubtitle", {
                defaultValue:
                  "Sé el primero en mintear un modelo (+100 pts), comprar una licencia (+50 pts) o completar las misiones en tu perfil para figurar en el podio.",
              })}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-gray-800 text-[11px] uppercase tracking-wider text-gray-400 bg-gray-950/40">
                  <th className="py-3 px-4 font-semibold">
                    {t("leaderboard.thRank", { defaultValue: "# Posición" })}
                  </th>
                  <th className="py-3 px-4 font-semibold">
                    {t("leaderboard.thWallet", { defaultValue: "Wallet" })}
                  </th>
                  <th className="py-3 px-4 font-semibold text-center">
                    {t("leaderboard.thMints", { defaultValue: "Minteos" })}
                  </th>
                  <th className="py-3 px-4 font-semibold text-center">
                    {t("leaderboard.thPurchases", { defaultValue: "Compras" })}
                  </th>
                  <th className="py-3 px-4 font-semibold text-center">
                    {t("leaderboard.thQuests", { defaultValue: "Misiones" })}
                  </th>
                  <th className="py-3 px-4 font-semibold text-right">
                    {t("leaderboard.thPoints", { defaultValue: "Puntos Totales" })}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-800/60 text-xs">
                {leaderboardData.map((row, index) => {
                  const isUser = Boolean(
                    (connectedAddress &&
                      row.wallet_address?.toLowerCase() === connectedAddress) ||
                      (currentAuthUserId && row.auth_user_id === currentAuthUserId)
                  );
                  const questsCount = Array.isArray(row.completed_quests)
                    ? row.completed_quests.length
                    : 0;

                  return (
                    <tr
                      key={row.id || row.wallet_address || row.auth_user_id || index}
                      className={`transition-colors duration-150 ${
                        isUser
                          ? "bg-indigo-950/40 hover:bg-indigo-950/60"
                          : "hover:bg-gray-800/40"
                      }`}
                    >
                      {/* Posición */}
                      <td className="py-3.5 px-4 font-mono font-bold">
                        {index === 0 ? (
                          <span className="text-amber-400 flex items-center gap-1">
                            🥇 #1
                          </span>
                        ) : index === 1 ? (
                          <span className="text-slate-300 flex items-center gap-1">
                            🥈 #2
                          </span>
                        ) : index === 2 ? (
                          <span className="text-amber-600 flex items-center gap-1">
                            🥉 #3
                          </span>
                        ) : (
                          <span className="text-gray-400">#{index + 1}</span>
                        )}
                      </td>

                      {/* Wallet / Cuenta híbrida (anónima para Web2) */}
                      <td className="py-3.5 px-4 font-mono">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-gray-200 font-mono">
                            {formatLeaderboardIdentity(row)}
                          </span>

                          {row.wallet_address ? (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-[10px] font-sans font-semibold text-emerald-300">
                              {t("auth.walletLinkedBadge")}
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full bg-cyan-500/10 border border-cyan-500/25 text-[10px] font-sans font-semibold text-cyan-300">
                              {t("auth.googleNoWalletBadge")}
                            </span>
                          )}

                          {isUser && (
                            <span className="px-2 py-0.5 rounded bg-indigo-500/20 border border-indigo-500/40 text-[10px] text-indigo-300 font-bold">
                              {t("leaderboard.youBadge", { defaultValue: "Tú" })}
                            </span>
                          )}

                          {row.wallet_address && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleCopy(row.wallet_address)}
                                className="p-1 rounded text-gray-500 hover:text-gray-300 transition"
                                title={t("leaderboard.copyTooltip", { defaultValue: "Copiar wallet" })}
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>

                              <a
                                href={`https://soneium-minato.blockscout.com/address/${row.wallet_address}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="p-1 rounded text-gray-500 hover:text-indigo-400 transition"
                                title={t("leaderboard.blockscoutTooltip", { defaultValue: "Ver en Blockscout" })}
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            </>
                          )}
                        </div>
                      </td>

                      {/* Minteos */}
                      <td className="py-3.5 px-4 text-center font-mono text-gray-300">
                        {row.mints_count || 0}
                      </td>

                      {/* Compras */}
                      <td className="py-3.5 px-4 text-center font-mono text-gray-300">
                        {row.purchases_count || 0}
                      </td>

                      {/* Misiones */}
                      <td className="py-3.5 px-4 text-center font-mono text-gray-300">
                        <span className="px-2 py-0.5 rounded-full bg-gray-800 text-[11px] text-indigo-300">
                          {questsCount}
                        </span>
                      </td>

                      {/* Puntos Totales */}
                      <td className="py-3.5 px-4 text-right font-mono font-bold text-amber-400">
                        <span className="text-sm">
                          {Number(row.points || 0).toLocaleString()}
                        </span>{" "}
                        <span className="text-[10px] text-gray-500">
                          {t("leaderboard.pts", { defaultValue: "pts" })}
                        </span>
                        {!row.wallet_address && Number(row.points_pending || 0) > 0 && (
                          <span className="block text-[10px] text-cyan-400/90 font-normal">
                            +{Number(row.points_pending).toLocaleString()} pend.
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
