"use client";

import type { Fijo } from "@/lib/datos/tipos";
import { pesos } from "@/lib/dinero";
import { cuandoToca } from "@/lib/fijos";
import { Boton } from "./controles";
import { dibujoDe, Icono } from "./icono";
import { useRegistrar } from "./marco";

export function LineaFijo({ f, pareja }: { f: Fijo; pareja: string }) {
  const registrar = useRegistrar();
  const paga = { yo: "Lo pagas tú.", otro: `Lo paga ${pareja}.`, cada_quien: "Cada quien paga su parte." }[f.paga];
  return (
    <li className="relative flex items-center gap-3 py-3">
      <Icono de={dibujoDe(f.categoria, f.concepto)} grupo={f.categoria === "inversiones" ? "ahorro" : "fijos"} />
      <div className="min-w-0 flex-1">
        <p className="flex justify-between gap-3 text-lg">
          {f.editable ? (
            <button
              type="button"
              onClick={() => registrar({ fijo: f })}
              className="cursor-pointer text-left font-medium after:absolute after:inset-0"
            >
              {f.concepto}
            </button>
          ) : (
            <span className="font-medium">{f.concepto}</span>
          )}
          <span className="font-medium whitespace-nowrap">{pesos(f.monto)}</span>
        </p>
        <p className="text-suave">
          {cuandoToca(f)}.{f.de === "dos" && ` ${paga} Tu parte: ${pesos(f.mi_parte)}.`}
          {f.tarjeta && !f.fecha_cargo && ` Con ${f.tarjeta}.`}
        </p>
      </div>
    </li>
  );
}

export function AgregarFijo() {
  const registrar = useRegistrar();
  return (
    <Boton variante="borde" onClick={() => registrar({ seRepite: true })}>
      Agregar un gasto fijo
    </Boton>
  );
}
