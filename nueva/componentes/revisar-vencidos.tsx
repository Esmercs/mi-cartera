"use client";

import { startTransition, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { cerrarVencidoAccion, type Respuesta } from "@/app/acciones";
import type { Pendiente } from "@/lib/datos/tipos";
import { pesos } from "@/lib/dinero";
import { mensajeDeError } from "@/lib/errores";
import { dia } from "@/lib/fechas";
import { Boton } from "./controles";
import { Hoja } from "./hoja";

const claveDe = (p: Pendiente) => `${p.tipo}-${p.id}-${p.cubre}`;

function leer(clave: string) {
  try {
    return localStorage.getItem(clave) !== null;
  } catch {
    return true; // Sin memoria en el teléfono, mejor no preguntar cada vez.
  }
}

interface Props {
  p: Pendiente;
  error?: string;
  onPagado: () => void;
  onPendiente: () => void;
}

function Pregunta({ p, error, onPagado, onPendiente }: Props) {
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
        <Boton variante="borde" className="px-2" aria-label={`${p.concepto}: ya lo había pagado`} onClick={onPagado}>
          Ya lo había pagado
        </Boton>
        <Boton variante="borde" className="px-2" aria-label={`${p.concepto}: sigue pendiente`} onClick={onPendiente}>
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

/**
 * La primera vez en este teléfono pregunta por lo que quedó sin marcar de antes. Puede ser una lista
 * larga: cada respuesta se quita al tocarla y se guarda por detrás. Si no se pudo guardar, vuelve.
 */
export function RevisarVencidos({ yo, vencidos }: { yo: string; vencidos: Pendiente[] }) {
  const clave = `nq-vencidos-${yo}`;
  // En el servidor no se sabe; ahí se da por respondido y no se pinta nada.
  const yaRespondio = useSyncExternalStore(() => () => {}, () => leer(clave), () => true);
  const [respondidos, setRespondidos] = useState<string[]>([]);
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [guardando, setGuardando] = useState(0);
  const [cerrada, setCerrada] = useState(false);
  // El mismo identificador al repetir: si sí se había guardado, no se duplica.
  const ops = useRef(new Map<string, string>());

  const quedan = vencidos.filter((p) => !respondidos.includes(claveDe(p)));
  const termino = respondidos.length > 0 && !quedan.length && !guardando;
  useEffect(() => {
    if (termino) localStorage.setItem(clave, "si");
  }, [termino, clave]);

  const responder = (k: string) => setRespondidos((r) => [...r, k]);

  function cerrar(p: Pendiente) {
    const k = claveDe(p);
    const op = ops.current.get(k) ?? crypto.randomUUID();
    ops.current.set(k, op);
    responder(k);
    setGuardando((n) => n + 1);
    startTransition(async () => {
      let r: Respuesta;
      try {
        r = await cerrarVencidoAccion(op, { tipo: p.tipo, id: p.id, cubre: p.cubre });
      } catch (e) {
        r = { ok: false, mensaje: mensajeDeError(e) };
      }
      setGuardando((n) => n - 1);
      if (r.ok) return;
      const { mensaje } = r;
      setErrores((e) => ({ ...e, [k]: mensaje }));
      setRespondidos((x) => x.filter((y) => y !== k));
      setCerrada(false);
    });
  }

  if (yaRespondio || cerrada || !quedan.length) return null;
  return (
    <Hoja titulo="¿Esto ya lo habías pagado?" onCerrar={() => setCerrada(true)}>
      <p className="text-suave">
        Estos pagos quedaron sin marcar. Los que ya habías hecho se cierran sin descontarlos de esta quincena.
      </p>
      <ul className="mt-2 divide-y divide-linea">
        {quedan.map((p) => (
          <Pregunta
            key={claveDe(p)}
            p={p}
            error={errores[claveDe(p)]}
            onPagado={() => cerrar(p)}
            onPendiente={() => responder(claveDe(p))}
          />
        ))}
      </ul>
    </Hoja>
  );
}
