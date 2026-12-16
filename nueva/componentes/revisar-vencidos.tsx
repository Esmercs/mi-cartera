"use client";

import { useState, useSyncExternalStore } from "react";
import { cerrarVencidoAccion } from "@/app/acciones";
import type { Pendiente } from "@/lib/datos/tipos";
import { pesos } from "@/lib/dinero";
import { dia } from "@/lib/fechas";
import { Boton } from "./controles";
import { Hoja } from "./hoja";
import { useAccion } from "./usar-accion";

const claveDe = (p: Pendiente) => `${p.tipo}-${p.id}-${p.cubre}`;

function leer(clave: string) {
  try {
    return localStorage.getItem(clave) !== null;
  } catch {
    return true; // Sin memoria en el teléfono, mejor no preguntar cada vez.
  }
}

function Pregunta({ p, onListo }: { p: Pendiente; onListo: () => void }) {
  const { correr, ocupado, error } = useAccion(cerrarVencidoAccion);
  return (
    <li className="py-4">
      <p className="flex justify-between gap-3 text-lg font-medium">
        <span>{p.concepto}</span>
        <span className="whitespace-nowrap">{pesos(p.monto)}</span>
      </p>
      <p className="text-suave">
        {p.tarjeta ? `${p.tarjeta}, vencía` : "Vencía"} el {dia(p.vence)}
      </p>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <Boton
          variante="borde"
          className="px-2"
          ocupado={ocupado}
          aria-label={`${p.concepto}: ya lo había pagado`}
          onClick={() => correr({ tipo: p.tipo, id: p.id, cubre: p.cubre }, (r) => r.ok && onListo())}
        >
          Ya lo había pagado
        </Boton>
        <Boton variante="borde" className="px-2" aria-label={`${p.concepto}: sigue pendiente`} onClick={onListo}>
          Sigue pendiente
        </Boton>
      </div>
      {error && (
        <p role="alert" className="mt-2">
          {error}
        </p>
      )}
    </li>
  );
}

/** La primera vez en este teléfono pregunta por lo que quedó sin marcar de antes. */
export function RevisarVencidos({ yo, vencidos }: { yo: string; vencidos: Pendiente[] }) {
  const clave = `nq-vencidos-${yo}`;
  // En el servidor no se sabe; ahí se da por respondido y no se pinta nada.
  const yaRespondio = useSyncExternalStore(() => () => {}, () => leer(clave), () => true);
  const [respondidos, setRespondidos] = useState<string[]>([]);
  const [cerrada, setCerrada] = useState(false);

  const quedan = vencidos.filter((p) => !respondidos.includes(claveDe(p)));
  if (yaRespondio || cerrada || !quedan.length) return null;

  function listo(p: Pendiente) {
    if (quedan.length === 1) localStorage.setItem(clave, "si");
    setRespondidos((r) => [...r, claveDe(p)]);
  }
  return (
    <Hoja titulo="¿Esto ya lo habías pagado?" onCerrar={() => setCerrada(true)}>
      <p className="text-suave">
        Estos pagos quedaron sin marcar. Los que ya habías hecho se cierran sin descontarlos de esta quincena.
      </p>
      <ul className="mt-2 divide-y divide-linea">
        {quedan.map((p) => (
          <Pregunta key={claveDe(p)} p={p} onListo={() => listo(p)} />
        ))}
      </ul>
    </Hoja>
  );
}
