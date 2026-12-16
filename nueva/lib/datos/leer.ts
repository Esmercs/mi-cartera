import "server-only";
import { llamar } from "./llamar";
import type { Quincena } from "./tipos";

/** La fecha de ?q=, si de verdad es una fecha. */
function fechaDe(q: string | string[] | undefined): string | null {
  if (typeof q !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(q)) return null;
  const d = new Date(`${q}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(q) ? q : null;
}

/** La quincena de ?q=; sin ella, la de hoy. */
export async function leerQuincena(q: string | string[] | undefined): Promise<Quincena> {
  // Crea la quincena si es nueva, los cargos que ya cobró la tarjeta y los intereses.
  await llamar("preparar_quincena");
  return llamar<Quincena>("quincena", { p_fin: fechaDe(q) });
}
