"use client";

import { ChevronRight } from "lucide-react";
import { useState } from "react";
import { pesos } from "@/lib/dinero";
import type { Fila } from "@/lib/inicio";
import { Circulo } from "./circulo";
import { DetallePago } from "./detalle-pago";
import { usePagarTodo } from "./usar-pagar";

interface Props {
  fila: Fila;
  periodo: string;
  pareja: string;
}

export function FilaPago({ fila, periodo, pareja }: Props) {
  const { marcado, pagar } = usePagarTodo({ fila, periodo });
  const [abierta, setAbierta] = useState(false);
  return (
    <li className="flex items-start">
      <Circulo nombre={`Pagar ${fila.titulo}, ${pesos(fila.monto)}`} marcado={marcado} onClick={pagar} />
      <div className={`relative ml-1 flex flex-1 items-start gap-2 py-3 ${marcado ? "text-suave" : ""}`}>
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
          {fila.parteOtro > 0 && (
            <p className="text-suave">
              incluye {pesos(fila.parteOtro)} de {pareja}
            </p>
          )}
        </div>
        <span className="text-lg whitespace-nowrap">{pesos(fila.monto)}</span>
        <ChevronRight aria-hidden className={`mt-0.5 size-5 shrink-0 ${fila.tarjeta ? "text-suave" : "invisible"}`} />
      </div>
      {abierta && (
        <DetallePago fila={fila} periodo={periodo} pareja={pareja} onCerrar={() => setAbierta(false)} />
      )}
    </li>
  );
}
