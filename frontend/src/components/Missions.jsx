import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { useAccount } from "wagmi";
import toast from "react-hot-toast";
import {
  Trophy,
  Sparkles,
  Zap,
  CheckCircle2,
  Clock,
  Loader2,
  Users,
  Copy,
  Check,
} from "lucide-react";
import { useMissions, getCategoryBadge } from "../hooks/useMissions";
import { CONTRACT_ADDRESS } from "../config/contract";
import { useAuth } from "../context/AuthContext";

// Quests on-chain que requieren wallet vinculada (pendientes de wallet para usuarios solo-Google)
const ONCHAIN_WALLET_QUEST_IDS = new Set([1, 3, 4, 9, 11]);

/**
 * Componente: Missions ('Active Tasks & Quests')
 * Panel de misiones y gamificación 100% bilingüe con react-i18next.
 * Mantiene la estética original de Tailwind CSS con tarjetas oscuras,
 * tags clasificados y puntajes en amarillo.
 */
export default function Missions({
  creatorModels = [],
  allModels = [],
  contractAddress = CONTRACT_ADDRESS,
  walletAddress = "",
}) {
  const { t } = useTranslation();
  const { address: connectedAddress } = useAccount();
  const { isGoogleAuthenticated, hybridProfile } = useAuth();
  const isGoogleOnlyNoWallet = Boolean(isGoogleAuthenticated && !connectedAddress && !walletAddress);
  const effectiveAddress = walletAddress || connectedAddress || "";
  const referralLink = effectiveAddress
    ? `https://app.blockmaker.xyz/?ref=${effectiveAddress.toLowerCase()}`
    : "";
  const [copied, setCopied] = useState(false);

  const handleCopyReferral = () => {
    if (!referralLink) return;
    try {
      navigator.clipboard.writeText(referralLink);
      setCopied(true);
      toast.success(
        t("profile.referrals.toastCopied", {
          defaultValue: "Enlace de referido copiado al portapapeles.",
        })
      );
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error(
        t("profile.referrals.toastCopyError", {
          defaultValue: "Error copying link.",
        })
      );
    }
  };

  const {
    missions,
    totalPoints,
    pendingPoints,
    completedMissionsCount,
    progressPercentage,
    handleClaim,
    verifyingMissionId,
    isLoadingServerData,
    referralsCount,
    referredBy,
  } = useMissions({
    creatorModels,
    allModels,
    contractAddress,
    walletAddress,
  });

  const displayedPendingPoints = Math.max(
    Number(pendingPoints || 0),
    Number(hybridProfile?.points_pending || 0)
  );

  return (
    <section className="space-y-6">
      {/* 1. TARJETA HERO DE GAMIFICACIÓN (TEMPORADA 1 - AIRDROP DE REPUTACIÓN) */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-gray-900 via-indigo-950/40 to-gray-900 border border-indigo-500/20 p-6 shadow-xl">
        {/* Glow decorativo de fondo */}
        <div className="absolute -top-16 -right-16 w-56 h-56 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-16 -left-16 w-56 h-56 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <span className="p-1.5 rounded-lg bg-amber-400/10 text-amber-400 border border-amber-400/20 shadow-sm">
                <Trophy className="w-4 h-4 text-amber-400" />
              </span>
              <span className="text-[11px] font-bold uppercase tracking-wider text-amber-400">
                {t("profile.seasonBadge", { defaultValue: "TEMPORADA 1" })}
              </span>
            </div>

            <div className="flex items-baseline gap-3">
              <h3 className="text-4xl sm:text-5xl font-black text-transparent bg-clip-text bg-gradient-to-r from-amber-400 via-yellow-300 to-amber-500 font-mono tracking-tight">
                {isGoogleOnlyNoWallet
                  ? isLoadingServerData
                    ? "—"
                    : displayedPendingPoints.toLocaleString()
                  : isLoadingServerData
                  ? "—"
                  : totalPoints.toLocaleString()}
              </h3>
              <span className="text-sm sm:text-base font-bold text-gray-300">
                {isGoogleOnlyNoWallet
                  ? t("auth.pendingPointsLabel")
                  : t("profile.pointsLabel", { defaultValue: "Puntos de Reputación" })}
              </span>
            </div>
            {isGoogleOnlyNoWallet && (
              <p className="text-[11px] text-cyan-300/90 font-medium">
                {t("auth.airdropRequiresWallet")}
              </p>
            )}

            <p className="text-xs sm:text-sm text-gray-400 max-w-lg leading-relaxed">
              {t("profile.missionsSubtitle", {
                defaultValue:
                  "Completa misiones, acumula reputación y desbloquea beneficios exclusivos en el ecosistema Soneium.",
              })}
            </p>
          </div>

          {/* Badge llamativo de Airdrop */}
          <div className="md:text-right shrink-0">
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-amber-500/20 via-purple-500/20 to-indigo-500/20 border border-amber-400/40 text-amber-300 shadow-lg shadow-amber-500/10">
              <Sparkles className="w-4 h-4 text-amber-300 animate-pulse" />
              <span className="text-xs sm:text-sm font-bold tracking-wide">
                {t("profile.airdropBadge", { defaultValue: "AIRDROP DE REPUTACIÓN" })}
              </span>
            </div>
            <p className="text-[11px] text-gray-400 mt-1.5">
              {t("profile.snapshotNote", {
                defaultValue: "Snapshot mensual on-chain en Soneium Minato",
              })}
            </p>
          </div>
        </div>

        {/* Barra de Progreso estilizada */}
        <div className="relative z-10 mt-6 pt-6 border-t border-gray-800/80 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-gray-300 font-medium">
              {t("profile.progressLabel", { defaultValue: "Progreso:" })}{" "}
              <strong className="text-white">{completedMissionsCount}</strong>{" "}
              {t("profile.progressOf", {
                total: missions.length,
                defaultValue: `de ${missions.length} completadas`,
              })}
            </span>
            <span className="font-mono font-bold text-indigo-300">
              {t("profile.percentCompleted", {
                percent: progressPercentage,
                defaultValue: `${progressPercentage}% Completado`,
              })}
            </span>
          </div>

          <div className="w-full h-3 rounded-full bg-gray-950 overflow-hidden p-0.5 border border-gray-800">
            <div
              className="h-full rounded-full bg-gradient-to-r from-indigo-500 via-cyan-400 to-emerald-400 transition-all duration-500 ease-out shadow-sm"
              style={{ width: `${progressPercentage}%` }}
            />
          </div>
        </div>
      </div>

      {/* 2. PROGRAMA DE REFERIDOS (+150 PTS / +75 PTS) */}
      <div className="rounded-2xl bg-gradient-to-br from-indigo-950/60 via-gray-900 to-gray-950 border border-indigo-500/25 p-5 sm:p-6 shadow-xl space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3">
            <span className="p-2.5 rounded-xl bg-indigo-500/10 text-indigo-400 border border-indigo-500/20 shadow-sm shrink-0">
              <Users className="w-5 h-5 text-indigo-400" />
            </span>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base sm:text-lg font-bold text-white">
                  {t("profile.referrals.title", { defaultValue: "Programa de Referidos" })}
                </h3>
                <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/25">
                  {t("profile.referrals.badge", { defaultValue: "+150 pts por primer Mint (Máx. 15)" })}
                </span>
              </div>
              <p className="text-xs sm:text-sm text-gray-400 mt-1 leading-relaxed max-w-2xl">
                {t("profile.referrals.desc", {
                  defaultValue:
                    "Invita a otros creadores compartiendo tu enlace único. Ganas +150 pts cuando tu invitado complete su primer Mint 3D en BlockMaker, y él recibe un bono de bienvenida de +75 pts.",
                })}
              </p>
            </div>
          </div>

          {/* Contador de referidos validados con tope 15 */}
          <div className="sm:text-right shrink-0 bg-gray-900/90 border border-gray-800 rounded-xl p-3 sm:px-4 sm:py-2.5">
            <span className="text-[11px] uppercase tracking-wider text-gray-400 font-semibold block">
              {t("profile.referrals.validatedCount", { defaultValue: "Referidos Validados (Máx. 15):" })}
            </span>
            <div className="flex items-baseline sm:justify-end gap-1">
              <span className="text-xl sm:text-2xl font-black font-mono text-emerald-400">
                {Math.min(referralsCount || 0, 15)}
              </span>
              <span className="text-xs font-mono text-gray-500 font-bold">/ 15</span>
            </div>
            {referralsCount >= 15 && (
              <span className="text-[10px] text-amber-400 font-medium block mt-0.5">
                {t("profile.referrals.maxReachedNotice", { defaultValue: "Límite máximo alcanzado (15)" })}
              </span>
            )}
          </div>
        </div>

        {/* Input del enlace de referido y botón de copiar */}
        <div className="pt-2 border-t border-gray-800/80">
          <label className="block text-xs font-medium text-gray-400 mb-1.5">
            {t("profile.referrals.yourLink", { defaultValue: "Tu Enlace Único de Referido:" })}
          </label>
          {effectiveAddress ? (
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <div className="flex-1 px-3.5 py-2.5 rounded-xl bg-gray-950 border border-gray-800 text-xs sm:text-sm font-mono text-indigo-300 truncate select-all">
                {referralLink}
              </div>
              <button
                type="button"
                onClick={handleCopyReferral}
                className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs sm:text-sm shadow-md shadow-indigo-600/20 transition flex items-center justify-center gap-2 shrink-0"
              >
                {copied ? (
                  <>
                    <Check className="w-4 h-4 text-emerald-300" />
                    <span>{t("profile.referrals.copied", { defaultValue: "¡Copiado!" })}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" />
                    <span>{t("profile.referrals.copyLink", { defaultValue: "Copiar Enlace" })}</span>
                  </>
                )}
              </button>
            </div>
          ) : (
            <p className="text-xs text-amber-300/90 italic">
              {t("profile.referrals.noWallet", {
                defaultValue: "Conecta tu wallet para generar tu enlace de referido.",
              })}
            </p>
          )}

          {referredBy && (
            <p className="text-[11px] text-gray-500 mt-2 font-mono">
              {t("profile.referrals.referredBy", {
                address: `${referredBy.slice(0, 6)}...${referredBy.slice(-4)}`,
                defaultValue: `Invitado por: ${referredBy.slice(0, 6)}...${referredBy.slice(-4)}`,
              })}
            </p>
          )}
        </div>
      </div>

      {/* 3. LISTA / GRID DE TARJETAS DE MISIONES ('Active Tasks & Quests') */}
      <div className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <h3 className="text-sm font-bold uppercase tracking-wider text-gray-400 flex items-center gap-2">
            <Zap className="w-4 h-4 text-indigo-400" />
            <span>
              {t("profile.activeQuestsTitle", { defaultValue: "Tareas y Misiones Activas" })}
            </span>
          </h3>
          <span className="text-xs text-gray-500 font-medium">
            {t("profile.earnImmediatePoints", {
              defaultValue: "Gana puntos inmediatos completando cada acción",
            })}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {missions.map((mission) => {
            const isDone = mission.isCompleted;
            const isVerifying = verifyingMissionId === mission.id;
            const isComingSoon =
              mission.status === "Próximamente" || mission.status === "Coming Soon";
            const isLockedForWeb2 =
              isGoogleOnlyNoWallet && ONCHAIN_WALLET_QUEST_IDS.has(mission.id);

            // Resolución dinámica de textos vía i18n
            const categoryText = mission.categoryKey
              ? t(mission.categoryKey, { defaultValue: mission.category })
              : t(`profile.missions.categories.${mission.category}`, {
                  defaultValue: mission.category,
                });

            const titleText = mission.titleKey
              ? t(mission.titleKey, { defaultValue: mission.title })
              : t(`profile.missions.titles.${mission.id}`, {
                  defaultValue: mission.title,
                });

            return (
              <div
                key={mission.id}
                className={`rounded-2xl p-5 flex flex-col justify-between transition-all duration-200 border shadow-md ${
                  isDone
                    ? "bg-gray-900/60 border-emerald-500/25 shadow-emerald-950/20"
                    : "bg-gray-900/90 hover:bg-gray-900 border-gray-800 hover:border-gray-700"
                }`}
              >
                <div className="space-y-3">
                  {/* Categoría, Progreso Dinámico y Puntaje en Amarillo */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full border ${getCategoryBadge(
                          mission.categoryKey || mission.category
                        )}`}
                      >
                        {categoryText}
                      </span>

                      {mission.progress && (
                        <span
                          className={`text-[11px] font-mono font-bold px-2 py-0.5 rounded-md border ${
                            mission.isCompleted
                              ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                              : mission.progress.current >= mission.progress.target
                              ? "bg-cyan-500/20 text-cyan-300 border-cyan-500/40 animate-pulse"
                              : "bg-indigo-500/10 text-indigo-300 border-indigo-500/20"
                          }`}
                        >
                          {mission.progress.label}
                        </span>
                      )}
                    </div>

                    <span className="text-xs sm:text-sm font-bold font-mono text-amber-400 bg-amber-400/10 border border-amber-400/20 px-2 py-0.5 rounded-lg flex items-center gap-1 shadow-sm">
                      +{mission.points} pts
                    </span>
                  </div>

                  {/* Título de la misión */}
                  <h4 className="text-sm font-semibold text-white leading-snug">
                    {titleText}
                  </h4>

                  {mission.description && (
                    <p className="text-xs text-gray-400 leading-snug">
                      {t(`profile.missions.descriptions.${mission.id}`, {
                        defaultValue: mission.description,
                      })}
                    </p>
                  )}
                </div>

                {/* Botón de Estado / Acción interactiva */}
                <div className="pt-4 mt-2">
                  {isDone ? (
                    <button
                      type="button"
                      disabled={true}
                      className="w-full py-2 px-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-not-allowed select-none opacity-90"
                    >
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                      <span>
                        {t("profile.missions.status.completed", {
                          defaultValue: "Completada",
                        })}
                      </span>
                    </button>
                  ) : isLockedForWeb2 ? (
                    <button
                      type="button"
                      disabled={true}
                      className="w-full py-2 px-3 rounded-xl bg-gray-800/80 border border-cyan-500/25 text-cyan-300/80 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-not-allowed select-none"
                    >
                      <Clock className="w-3.5 h-3.5 text-cyan-400" />
                      <span>{t("auth.walletRequiredQuest")}</span>
                    </button>
                  ) : isVerifying ? (
                    <button
                      type="button"
                      disabled={true}
                      className="w-full py-2 px-3 rounded-xl bg-indigo-600/50 border border-indigo-500/40 text-indigo-200 text-xs font-semibold flex items-center justify-center gap-2 cursor-wait select-none shadow-md shadow-indigo-600/20"
                    >
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-300" />
                      <span>
                        {t("profile.missions.status.verifying", {
                          defaultValue: "Verifying...",
                        })}
                      </span>
                    </button>
                  ) : isComingSoon ? (
                    <button
                      type="button"
                      disabled={true}
                      className="w-full py-2 px-3 rounded-xl bg-gray-950/60 border border-gray-800 text-gray-500 text-xs font-medium flex items-center justify-center gap-1.5 cursor-not-allowed select-none opacity-60"
                    >
                      <Clock className="w-3.5 h-3.5 text-gray-500" />
                      <span>
                        {t("profile.missions.status.coming_soon", {
                          defaultValue: "Próximamente",
                        })}
                      </span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleClaim(mission.id)}
                      className={`w-full py-2 px-3 rounded-xl active:scale-[0.98] text-white text-xs font-semibold shadow-md transition flex items-center justify-center gap-1.5 ${
                        (mission.id === 8 || mission.id === 11) &&
                        (mission.status === "Reclamar" || mission.status === "Claim" || !mission.isCompleted)
                          ? "bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 shadow-amber-500/25"
                          : mission.progress &&
                            mission.progress.current >= mission.progress.target
                          ? "bg-gradient-to-r from-emerald-500 to-cyan-500 hover:from-emerald-400 hover:to-cyan-400 shadow-emerald-500/25 animate-pulse"
                          : "bg-indigo-600 hover:bg-indigo-500 shadow-indigo-600/25"
                      }`}
                    >
                      <Zap className="w-3.5 h-3.5" />
                      <span>
                        {mission.id === 8 || mission.id === 11
                          ? mission.status === "Reclamar" || mission.status === "Claim" || !mission.isCompleted
                            ? mission.id === 11
                              ? t("profile.missions.status.signAndClaim", {
                                  defaultValue: "Firmar y Reclamar",
                                })
                              : t("profile.missions.status.claim", {
                                  defaultValue: "Reclamar",
                                })
                            : t("profile.missions.status.completed", {
                                defaultValue: "Completada",
                              })
                          : mission.progress &&
                            mission.progress.current >= mission.progress.target
                          ? t("profile.missions.status.claim", {
                              defaultValue: "Reclamar",
                            })
                          : t("profile.missions.status.verify_action", {
                              defaultValue: "Verificar Acción",
                            })}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
