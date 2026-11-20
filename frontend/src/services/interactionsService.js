/**
 * interactionsService.js
 * Servicio modular para la gestión, reactividad y persistencia de:
 * 1. "Me gusta" (Likes) con contador interactivo por modelo y wallet.
 * 2. "Guardar / Recopilar" (Save / Collect) para modelos favoritos por wallet.
 */

const LIKES_STORAGE_KEY = "blockmaker_model_likes";
const SAVED_PREFIX = "blockmaker_saved_models_";

// ============================================================================
// 1. GESTIÓN DE LIKES (ME GUSTA)
// ============================================================================

/**
 * Obtiene el mapa global de likes por modelo { [modelId]: count }
 */
function getGlobalLikesMap() {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(LIKES_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

/**
 * Clave de almacenamiento de likes dados por una wallet específica
 */
function getWalletLikesKey(walletAddress) {
  return `blockmaker_user_liked_${(walletAddress || "guest").toLowerCase()}`;
}

/**
 * Obtiene el array de modelIds que la wallet ha marcado con like
 */
export function getWalletLikedModelIds(walletAddress) {
  if (typeof window === "undefined" || !walletAddress) return [];
  try {
    const raw = localStorage.getItem(getWalletLikesKey(walletAddress));
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

/**
 * Retorna el contador total de likes para un modelo específico
 */
export function getLikesCount(modelId) {
  if (modelId === null || modelId === undefined) return 0;
  const strId = String(modelId);
  const globalLikes = getGlobalLikesMap();
  return Number(globalLikes[strId] || 0);
}

/**
 * Comprueba si la wallet actual ya le dio like a este modelo
 */
export function hasUserLiked(modelId, walletAddress) {
  if (!walletAddress || modelId === null || modelId === undefined) return false;
  const strId = String(modelId);
  const userLikes = getWalletLikedModelIds(walletAddress);
  return userLikes.includes(strId);
}

/**
 * Alterna el like de un modelo (Like / Unlike)
 * Retorna { isLiked: boolean, count: number }
 */
export function toggleLike(modelId, walletAddress) {
  if (modelId === null || modelId === undefined) {
    return { isLiked: false, count: 0 };
  }
  const strId = String(modelId);
  const user = (walletAddress || "guest").toLowerCase();

  const globalLikes = getGlobalLikesMap();
  const userLikesKey = getWalletLikesKey(user);
  let userLikes = getWalletLikedModelIds(user);

  const alreadyLiked = userLikes.includes(strId);
  let currentCount = Number(globalLikes[strId] || 0);

  let newLikedState = false;
  if (alreadyLiked) {
    // Quitar like (-1)
    userLikes = userLikes.filter((id) => id !== strId);
    currentCount = Math.max(0, currentCount - 1);
    newLikedState = false;
  } else {
    // Agregar like (+1)
    userLikes.push(strId);
    currentCount += 1;
    newLikedState = true;
  }

  // Persistir estado global y de wallet
  try {
    globalLikes[strId] = currentCount;
    localStorage.setItem(LIKES_STORAGE_KEY, JSON.stringify(globalLikes));
    localStorage.setItem(userLikesKey, JSON.stringify(userLikes));
  } catch (err) {
    console.warn("[interactionsService] Error al guardar like:", err);
  }

  // Notificar a toda la aplicación
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("blockmaker_like_updated", {
        detail: {
          modelId: strId,
          count: currentCount,
          isLiked: newLikedState,
          walletAddress: user,
        },
      })
    );
  }

  return { isLiked: newLikedState, count: currentCount };
}

// ============================================================================
// 2. GUARDAR / RECOPILAR (SAVE / COLLECT / FAVORITOS)
// ============================================================================

/**
 * Clave de almacenamiento de modelos guardados para una wallet
 */
function getSavedKey(walletAddress) {
  return `${SAVED_PREFIX}${(walletAddress || "guest").toLowerCase()}`;
}

/**
 * Obtiene la lista de IDs de modelos guardados por la wallet
 */
export function getSavedModels(walletAddress) {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(getSavedKey(walletAddress));
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

/**
 * Comprueba si un modelo está en la lista de guardados/favoritos de la wallet
 */
export function isModelSaved(modelId, walletAddress) {
  if (modelId === null || modelId === undefined) return false;
  const strId = String(modelId);
  const savedList = getSavedModels(walletAddress);
  return savedList.includes(strId);
}

/**
 * Alterna el guardado de un modelo (Save / Unsave)
 * Retorna { isSaved: boolean, totalSaved: number }
 */
export function toggleSaveModel(modelId, walletAddress) {
  if (modelId === null || modelId === undefined) {
    return { isSaved: false, totalSaved: 0 };
  }
  const strId = String(modelId);
  const user = (walletAddress || "guest").toLowerCase();
  const key = getSavedKey(user);

  let savedList = getSavedModels(user);
  const alreadySaved = savedList.includes(strId);

  let newSavedState = false;
  if (alreadySaved) {
    savedList = savedList.filter((id) => id !== strId);
    newSavedState = false;
  } else {
    savedList.push(strId);
    newSavedState = true;
  }

  try {
    localStorage.setItem(key, JSON.stringify(savedList));
  } catch (err) {
    console.warn("[interactionsService] Error al guardar modelo:", err);
  }

  // Notificar cambio de favoritos para UI y auto-verificación de misiones
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("blockmaker_favorites_updated", {
        detail: {
          modelId: strId,
          isSaved: newSavedState,
          totalSaved: savedList.length,
          walletAddress: user,
        },
      })
    );
  }

  return { isSaved: newSavedState, totalSaved: savedList.length };
}
