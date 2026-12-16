/**
 * La dirección de la base de prueba, o null si la app usa la real.
 * Solo vale en esta computadora y mientras se desarrolla; en cualquier otro caso, falla.
 */
export function modoDePrueba(env: Record<string, string | undefined> = process.env): string | null {
  const url = env.NQ_PRUEBA_DB;
  if (!url) return null;
  const local = /^postgres:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(url);
  if (!local || env.VERCEL || env.NODE_ENV === "production") {
    throw new Error("NQ_PRUEBA_DB solo sirve con una base en esta computadora y nunca en producción.");
  }
  return url;
}
