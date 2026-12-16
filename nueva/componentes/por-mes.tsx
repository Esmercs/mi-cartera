"use client";

import { useState } from "react";
import type { DatosAnalisis } from "@/lib/datos/tipos";
import { pesos } from "@/lib/dinero";
import { mesYAnio } from "@/lib/fechas";
import { GRUPOS, NOMBRES_GRUPO } from "@/lib/grupos";
import { FONDO } from "./icono";

const nombreDe = (mes: string) => {
  const t = mesYAnio(`${mes}-01`);
  return t[0].toUpperCase() + t.slice(1);
};

/** Una columna por mes, con los mismos colores que la gráfica de Inicio. Tocar un mes dice sus cantidades. */
export function PorMes({ meses }: { meses: DatosAnalisis["por_mes"] }) {
  const enOrden = [...meses].reverse();
  const [elegido, setElegido] = useState(meses[0].mes);
  const visto = meses.find((m) => m.mes === elegido) ?? meses[0];
  const mayor = Math.max(...meses.map((m) => m.monto), 1);
  return (
    <>
      <div className="mt-4 flex items-end justify-between gap-1 border-b border-linea">
        {enOrden.map((m) => (
          <button
            key={m.mes}
            type="button"
            aria-pressed={m.mes === visto.mes}
            aria-label={`${nombreDe(m.mes)}, ${pesos(m.monto)}`}
            onClick={() => setElegido(m.mes)}
            className="group flex h-48 flex-1 cursor-pointer flex-col items-center justify-end gap-2"
          >
            <span
              aria-hidden
              className="flex w-full max-w-9 flex-col-reverse gap-0.5 overflow-hidden rounded-t-lg opacity-45 transition-opacity group-hover:opacity-80 group-aria-pressed:opacity-100"
              style={{ height: `${(m.monto / mayor) * 100}%` }}
            >
              {GRUPOS.map((g) => m.grupos[g] > 0 && <span key={g} className={`min-h-0.5 ${FONDO[g]}`} style={{ flexGrow: m.grupos[g] }} />)}
            </span>
          </button>
        ))}
      </div>
      <div aria-hidden className="flex justify-between gap-1">
        {enOrden.map((m) => (
          <span
            key={m.mes}
            className={`flex-1 pt-1.5 text-center text-menu ${m.mes === visto.mes ? "font-semibold" : "text-suave"}`}
          >
            {nombreDe(m.mes).slice(0, meses.length > 6 ? 1 : 3)}
          </span>
        ))}
      </div>

      <div aria-live="polite" className="mt-4">
        <p className="flex justify-between gap-3 text-lg font-semibold">
          <span>{nombreDe(visto.mes)}</span>
          <span className="whitespace-nowrap">{pesos(visto.monto)}</span>
        </p>
        <ul className="mt-1.5">
          {GRUPOS.map((g) => (
            <li key={g} className="flex items-center gap-3 py-1">
              <span aria-hidden className={`size-3.5 shrink-0 rounded-sm ${FONDO[g]}`} />
              <span className="flex-1">{NOMBRES_GRUPO[g]}</span>
              <span className="whitespace-nowrap">{pesos(visto.grupos[g])}</span>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
