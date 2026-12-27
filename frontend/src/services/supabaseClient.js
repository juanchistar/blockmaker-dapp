import { createClient } from "@supabase/supabase-js";

/**
 * Fallback por defecto si no está definida en .env o Vercel
 */
const DEFAULT_SUPABASE_URL = "https://nuzegscjkucmvfguiadt.supabase.co";

/**
 * Limpia y normaliza la URL de Supabase, eliminando espacios accidentales
 * y corrigiendo automáticamente errores tipográficos comunes (.supabase.cc -> .supabase.co).
 */
export const cleanSupabaseUrl = (url) => {
  if (!url || typeof url !== "string") return DEFAULT_SUPABASE_URL;
  let cleaned = url.trim();
  if (cleaned.includes(".supabase.cc")) {
    cleaned = cleaned.replace(".supabase.cc", ".supabase.co");
  }
  return cleaned.replace(/\/+$/, "") || DEFAULT_SUPABASE_URL;
};

/**
 * Limpia la clave de API (Anon Key) eliminando espacios accidentales.
 */
export const cleanSupabaseKey = (key) => {
  if (!key || typeof key !== "string") return "";
  return key.trim();
};

const rawUrl = import.meta.env.VITE_SUPABASE_URL;
const rawAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const supabaseUrl = cleanSupabaseUrl(rawUrl);
export const supabaseAnonKey = cleanSupabaseKey(rawAnonKey);

export const isSupabaseConfigured = () => {
  return Boolean(
    supabaseUrl &&
      supabaseAnonKey &&
      supabaseAnonKey !== "pega_aqui_tu_supabase_anon_key" &&
      supabaseAnonKey !== "tu-anon-key"
  );
};

export const supabase = isSupabaseConfigured()
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;
