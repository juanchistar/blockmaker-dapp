/**
 * Calcula el hash criptográfico SHA-256 (hexadecimal en minúsculas) de un archivo File/Blob
 * utilizando Web Crypto API (nativo en navegadores modernos).
 */
export async function computeFileSha256(file) {
  if (!file || typeof file.arrayBuffer !== "function") {
    throw new Error("Archivo inválido para cálculo SHA-256.");
  }
  const buffer = await file.arrayBuffer();
  const hashBuffer = await crypto.subtle.digest("SHA-256", buffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}
