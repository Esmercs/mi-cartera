"use client";

import { useState } from "react";
import { pagarAccion } from "@/app/acciones";
import { repartirPago, type Fila } from "@/lib/inicio";
import { useAviso } from "./aviso";
import { useAccion } from "./usar-accion";

/** Paga una línea completa de un toque. */
export function usePagarTodo({ fila, periodo }: { fila: Fila; periodo: string }, alPagar?: () => void) {
  const avisar = useAviso();
  const { correr } = useAccion(pagarAccion);
  const [marcado, setMarcado] = useState(false);
  function pagar() {
    setMarcado(true);
    correr({ periodo, ...repartirPago(fila, fila.monto, true) }, (r) => {
      if (r.ok) {
        avisar({ texto: `Pagado: ${fila.titulo}`, deshacer: r.op });
        alPagar?.();
      } else {
        setMarcado(false);
        avisar({ texto: r.mensaje, error: true });
      }
    });
  }
  return { marcado, pagar };
}
