// A dónde se va el ingreso de una quincena, para la gráfica de Inicio. El grupo de cada cosa lo
// decide la base (nq.grupo); aquí se suma. Los cuatro grupos más lo que queda libre dan el ingreso.
import type { Categoria, GrupoGasto, Quincena } from "./datos/tipos";
import { suma } from "./dinero";

/** El orden no cambia con las cantidades: así cada color está siempre en el mismo lugar. */
export const GRUPOS: GrupoGasto[] = ["fijos", "gastos", "deudas", "ahorro"];
export const NOMBRES_GRUPO: Record<GrupoGasto, string> = {
  fijos: "Fijos",
  gastos: "Gastos",
  deudas: "Meses y créditos",
  ahorro: "Ahorro e inversión",
};

export interface Cosa {
  clave: string;
  concepto: string;
  categoria: Categoria | null;
  monto: number;
  estado: "pagado" | "por_pagar" | "se_debe";
}
export interface ParteDelIngreso {
  grupo: GrupoGasto;
  monto: number;
  /** Del ingreso, en por ciento. null si no hay ingreso. */
  pct: number | null;
  cosas: Cosa[];
}

/** Solo cuenta mi parte: lo que ya pagué, lo que me falta y lo que le debo a la otra persona. */
export function repartir(q: Quincena): ParteDelIngreso[] {
  const todo = [
    ...q.pendientes.map((p) => ({ ...p, clave: `${p.id}-${p.cubre}`, monto: p.mi_parte, estado: "por_pagar" as const })),
    ...q.cuentas
      .filter((c) => c.acreedor === "otro" && c.estado === "pendiente")
      .map((c) => ({ ...c, clave: c.id, estado: "se_debe" as const })),
    ...q.pagado.map((p) => ({ ...p, clave: p.id, monto: p.mi_parte, estado: "pagado" as const })),
  ];
  return GRUPOS.map((grupo) => {
    const cosas = todo
      .filter((x) => x.grupo === grupo)
      .map(({ clave, concepto, categoria, monto, estado }) => ({ clave, concepto, categoria, monto, estado }))
      .sort((a, b) => b.monto - a.monto);
    const monto = suma(cosas.map((c) => c.monto));
    const pct = q.ingreso > 0 ? (monto / q.ingreso) * 100 : null;
    return { grupo, monto, pct: pct === null ? null : pct > 0 && pct < 1 ? 1 : Math.round(pct), cosas };
  });
}

const MINIMO = 0.02;
const sumar = (n: number[]) => n.reduce((a, x) => a + x, 0);

/** Qué pedazo de la vuelta le toca a cada monto, de 0 a 1. Lo muy chico se agranda para que se vea. */
export function arcos(montos: number[], total: number): ({ desde: number; hasta: number } | null)[] {
  const reales = montos.map((m) => (total > 0 && m > 0 ? m / total : 0));
  const partes = reales.map((p) => (p > 0 ? Math.max(p, MINIMO) : 0));
  // Lo que se agrandó se les quita a las demás, en proporción.
  const agrandado = sumar(partes) - sumar(reales);
  const grandes = sumar(partes.filter((p) => p > MINIMO));
  let va = 0;
  return partes.map((p) => {
    if (p === 0) return null;
    const desde = va;
    va = Math.min(1, va + (p > MINIMO ? p - (agrandado * p) / grandes : p));
    return { desde, hasta: va };
  });
}
