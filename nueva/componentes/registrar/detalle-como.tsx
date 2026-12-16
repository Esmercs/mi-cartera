"use client";

import { useState } from "react";
import type { Intervalo } from "@/lib/datos/tipos";
import { dia } from "@/lib/fechas";
import { fechaPagoInicial, type Borrador } from "@/lib/registro";
import { Campo, Lista } from "../controles";
import { Fichas } from "./opciones";

const INTERVALOS: [Intervalo, string][] = [
  ["quincenal", "Cada quincena"],
  ["mensual", "Cada mes"],
  ["bimestral", "Cada dos meses"],
  ["trimestral", "Cada tres meses"],
  ["anual", "Cada año"],
];
const DE_ANTES: Partial<Record<Intervalo, string>> = { "c/15 dias": "Cada 15 días", "c/21 dias": "Cada 21 días" };

interface Props {
  b: Borrador;
  hoy: string;
  pareja: string;
  tarjeta: string | undefined;
  cambiar: (cambios: Partial<Borrador>) => void;
  errorDe: (campo: keyof Borrador) => string | undefined;
}

/** Lo que falta preguntar según "¿Cómo?". */
export function DetalleComo({ b, hoy, pareja, tarjeta, cambiar, errorDe }: Props) {
  const [otraFecha, setOtraFecha] = useState(b.fechaPago !== "" && b.fechaPago !== fechaPagoInicial(b));
  const fecha = (campo: "fechaPago" | "proximaFecha" | "fechaCargo", etiqueta: string, inicial = "") => (
    <Campo
      etiqueta={etiqueta}
      type="date"
      min={campo === "fechaPago" ? b.fecha : hoy}
      data-campo={campo}
      value={b[campo] || inicial}
      error={errorDe(campo)}
      onChange={(e) => cambiar({ [campo]: e.target.value })}
    />
  );

  // Sin el día de la compra no se sabe cuándo se paga.
  if (b.de === "diversion" || !b.fecha) return null;

  if (b.como === "mas_adelante") return fecha("fechaPago", "¿Para cuándo?");

  if (b.como === "se_repite") {
    return (
      <>
        <Lista
          etiqueta="¿Cada cuándo?"
          value={b.intervalo}
          onChange={(e) => cambiar({ intervalo: e.target.value as Intervalo })}
          // Los de antes que ya no se ofrecen siguen en la lista mientras sea el que tiene.
          opciones={INTERVALOS.some(([i]) => i === b.intervalo) ? INTERVALOS : [...INTERVALOS, [b.intervalo, DE_ANTES[b.intervalo]!]]}
        />
        {tarjeta ? (
          fecha("fechaCargo", `¿Qué día lo cobra ${tarjeta}?`)
        ) : b.intervalo === "mensual" ? (
          <Fichas
            titulo="¿Qué día se paga?"
            valor={String(b.diaPago)}
            opciones={[
              ["15", "El 15"],
              ["30", "Fin de mes"],
            ]}
            onElegir={(d) => cambiar({ diaPago: d === "30" ? 30 : 15 })}
          />
        ) : b.intervalo === "quincenal" ? null : (
          fecha("proximaFecha", "¿Cuándo toca la próxima vez?")
        )}
        {b.de === "dos" && !tarjeta && (
          <Fichas
            titulo="¿Quién lo paga?"
            valor={b.paga}
            opciones={[
              ["yo", "Yo"],
              ["otro", pareja],
              ["cada_quien", "Cada quien"],
            ]}
            onElegir={(paga) => cambiar({ paga })}
          />
        )}
      </>
    );
  }

  if (!tarjeta) return null;

  if (b.como === "a_meses") {
    return (
      <div className="grid grid-cols-2 items-start gap-4">
        <Campo
          etiqueta="¿En cuántos pagos?"
          inputMode="numeric"
          autoComplete="off"
          data-campo="meses"
          value={b.meses}
          error={errorDe("meses")}
          onFocus={(e) => e.target.select()}
          onChange={(e) => cambiar({ meses: e.target.value })}
        />
        {fecha("fechaPago", "¿Desde cuándo?", fechaPagoInicial(b))}
      </div>
    );
  }

  if (otraFecha) return fecha("fechaPago", "¿Cuándo se paga?", fechaPagoInicial(b));
  return (
    <p className="flex flex-wrap items-center gap-x-2 text-suave">
      <span>Se paga el {dia(fechaPagoInicial(b))}.</span>
      <button
        type="button"
        aria-label="Cambiar la fecha de pago"
        onClick={() => setOtraFecha(true)}
        className="-my-2 min-h-11 cursor-pointer px-1 font-medium text-acento underline decoration-1 underline-offset-4"
      >
        Cambiar
      </button>
    </p>
  );
}
