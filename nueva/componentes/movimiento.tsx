"use client";

import { useState } from "react";
import { deshacerAccion } from "@/app/acciones";
import type { Movimiento } from "@/lib/datos/tipos";
import { pesos } from "@/lib/dinero";
import { dia } from "@/lib/fechas";
import { useRegistrar } from "./marco";
import { useAccion } from "./usar-accion";

const ENLACE =
  "-mx-2 min-h-11 cursor-pointer px-2 font-medium text-acento underline decoration-1 underline-offset-4 aria-disabled:opacity-70";

/** Un registro se corrige o se borra. Un pago o una confirmación se deshace. */
export function FilaMovimiento({ m }: { m: Movimiento }) {
  const registrar = useRegistrar();
  const [preguntando, setPreguntando] = useState(false);
  const { correr, ocupado, error } = useAccion((_, op: string) => deshacerAccion(op));
  const deshacer = () => correr(m.op, () => setPreguntando(false));
  const { registro } = m;

  return (
    <li className="py-3">
      <p className={`flex justify-between gap-3 text-lg ${m.deshecho ? "text-suave" : ""}`}>
        <span className={m.deshecho ? "line-through" : "font-medium"}>{m.resumen}</span>
        {m.monto > 0 && <span className={m.deshecho ? "line-through" : ""}>{pesos(m.monto)}</span>}
      </p>
      <p className="text-suave">
        {dia(m.fecha)}
        {m.deshecho && (registro ? ". Borrado" : ". Deshecho")}
      </p>
      {!m.deshecho && (
        <div className="flex items-center gap-6">
          {!registro ? (
            <button
              type="button"
              aria-label={`Deshacer ${m.resumen}`}
              aria-disabled={ocupado || undefined}
              onClick={deshacer}
              className={ENLACE}
            >
              Deshacer
            </button>
          ) : preguntando ? (
            <>
              <span>¿Borrarlo?</span>
              <button type="button" aria-disabled={ocupado || undefined} onClick={deshacer} className={ENLACE}>
                Sí, borrar
              </button>
              <button type="button" onClick={() => setPreguntando(false)} className={ENLACE}>
                No
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                aria-label={`Corregir ${m.resumen}`}
                onClick={() => registrar({ inicial: registro, corrige: m.op })}
                className={ENLACE}
              >
                Corregir
              </button>
              <button
                type="button"
                aria-label={`Borrar ${m.resumen}`}
                onClick={() => setPreguntando(true)}
                className={ENLACE}
              >
                Borrar
              </button>
            </>
          )}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </li>
  );
}
