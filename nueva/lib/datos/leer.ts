import "server-only";
import { cache } from "react";
import { llamar } from "./llamar";
import type { Opciones, Quincena } from "./tipos";

/** La fecha de ?q=, si de verdad es una fecha. */
function fechaDe(q: string | string[] | undefined): string | null {
  if (typeof q !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(q)) return null;
  const d = new Date(`${q}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(q) ? q : null;
}

/** Crea la quincena si es nueva, los cargos que ya cobró la tarjeta y los intereses. */
export const ponerAlDia = cache(() => llamar("preparar_quincena"));

/** Una sola vez por pantalla, aunque la pidan varios. */
export const leerOpciones = cache(() => llamar<Opciones>("opciones_registro"));

/** Algo que se abre por su dirección: puede ya no existir, o no ser de quien lo pide. */
export async function leerUno<T>(fn: string, id: string | null): Promise<T | null> {
  if (id !== null && !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return null;
  try {
    return await llamar<T>(fn, { p_id: id });
  } catch (e) {
    if (e instanceof Error && e.message === "NQ_NO_EXISTE") return null;
    throw e;
  }
}

/** La quincena de ?q=; sin ella, la de hoy. */
export async function leerQuincena(q?: string | string[]): Promise<Quincena> {
  await ponerAlDia();
  return llamar<Quincena>("quincena", { p_fin: fechaDe(q) });
}
