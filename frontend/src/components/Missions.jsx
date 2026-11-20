import React from "react";
import { useTranslation } from "react-i18next";
import { Trophy, Sparkles, Zap, CheckCircle2, Clock, Loader2 } from "lucide-react";
import { useMissions, getCategoryBadge } from "../hooks/useMissions";
import { CONTRACT_ADDRESS } from "../config/contract";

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
  const {
    missions,
    totalPoints,
    completedMissionsCount,
    progressPercentage,
    handleClaim,
    verifyingMissionId,
  } = useMissions({
    creatorModels,
    allModels,
    contractAddress,
    walletAddress,
  });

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
                {totalPoints.toLocaleString()}
              </h3>
              <span className="text-sm sm:text-base font-bold text-gray-300">
                {t("profile.pointsLabel", { defaultValue: "Puntos de Reputación" })}
              </span>
            </div>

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

      {/* 2. LISTA / GRID DE TARJETAS DE MISIONES ('Active Tasks & Quests') */}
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
