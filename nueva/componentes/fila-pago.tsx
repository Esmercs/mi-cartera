"use client";

import { useState } from "react";
import { pesos } from "@/lib/dinero";
import type { Fila } from "@/lib/inicio";
import { Circulo } from "./circulo";
import { DetallePago } from "./detalle-pago";
import { CREDITO, dibujoDe, Icono, TARJETA } from "./icono";
import { usePagarTodo } from "./usar-pagar";

interface Props {
  fila: Fila;
  periodo: string;
  pareja: string;
}

export function FilaPago({ fila, periodo, pareja }: Props) {
  const { marcado, pagar } = usePagarTodo({ fila, periodo });
  const [abierta, setAbierta] = useState(false);
  const [p] = fila.pendientes;
  return (
    <li className="flex items-center gap-1">
      <div className={`relative flex min-h-16 min-w-0 flex-1 items-center gap-3 py-2.5 ${marcado ? "text-suave" : ""}`}>
        {fila.tarjeta ? (
          <Icono de={TARJETA} />
        ) : (
          <Icono de={p.tipo === "credito" ? CREDITO : dibujoDe(p.categoria, p.concepto)} grupo={p.grupo} />
        )}
        <div className="min-w-0 flex-1">
          {/* El toque vale en toda la línea; el nombre es lo que lee el lector de pantalla. */}
          <button
            type="button"
            onClick={() => setAbierta(true)}
            className="cursor-pointer text-left text-lg font-medium after:absolute after:inset-0"
          >
            {fila.titulo}
          </button>
          {fila.vencido && <p className="font-semibold text-alerta">Vencido</p>}
          {fila.tarjeta && fila.pendientes.length > 1 && <p className="text-suave">{fila.pendientes.length} pagos juntos</p>}
          {fila.parteOtro > 0 && (
            <p className="text-suave">
              incluye {pesos(fila.parteOtro)} de {pareja}
            </p>
          )}
        </div>
        <span className="text-lg font-medium whitespace-nowrap">{pesos(fila.monto)}</span>
      </div>
      <Circulo nombre={`Pagar ${fila.titulo}, ${pesos(fila.monto)}`} marcado={marcado} onClick={pagar} />
      {abierta && (
        <DetallePago fila={fila} periodo={periodo} pareja={pareja} onCerrar={() => setAbierta(false)} />
      )}
    </li>
  );
}
