/**
 * Utilidad de Moderación para el Marketplace de BlockMaker
 * Lee la variable de entorno `VITE_HIDDEN_TOKENS` (lista de Token IDs separados por comas)
 * para ocultar modelos específicos de todas las vistas de catálogo y bloquear su acceso directo.
 */

/**
 * Obtiene el conjunto (Set) de Token IDs ocultos configurados en `VITE_HIDDEN_TOKENS`.
 * @returns {Set<string>} Conjunto de IDs como strings limpios
 */
export function getHiddenTokenIdsSet() {
  const raw = import.meta.env.VITE_HIDDEN_TOKENS;
  if (!raw || typeof raw !== "string" || raw.trim() === "") {
    return new Set();
  }

  const ids = raw
    .split(",")
    .map((id) => id.trim())
    .filter((id) => id.length > 0);

  return new Set(ids);
}

/**
 * Verifica si un `tokenId` se encuentra en la lista de moderación `VITE_HIDDEN_TOKENS`.
 * Limpia espacios y compara siempre los IDs como strings.
 * @param {string | number | bigint} tokenId
 * @returns {boolean} `true` si el token debe ocultarse, `false` en caso contrario
 */
export function isTokenHidden(tokenId) {
  if (tokenId === null || tokenId === undefined) return false;
  const normalizedId = String(tokenId).trim();
  if (!normalizedId) return false;

  const hiddenSet = getHiddenTokenIdsSet();
  if (hiddenSet.size === 0) return false;

  return hiddenSet.has(normalizedId);
}
