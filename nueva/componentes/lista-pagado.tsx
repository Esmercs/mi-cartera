"use client";

import { ChevronDown } from "lucide-react";
import Link from "next/link";
import type { Pagado } from "@/lib/datos/tipos";
import { pesos, suma } from "@/lib/dinero";
import { dia } from "@/lib/fechas";
import { useDeshacer } from "./aviso";
import { dibujoDe, Icono, PROYECTO } from "./icono";

export function ListaPagado({ pagado, pareja }: { pagado: Pagado[]; pareja: string }) {
  const { deshacer, ocupado } = useDeshacer();
  if (!pagado.length) return null;
  return (
    <details className="group mt-8 border-t border-linea">
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-2 text-lg [&::-webkit-details-marker]:hidden">
        <span className="flex-1 font-semibold">Pagado</span>
        <span className="whitespace-nowrap">{pesos(suma(pagado.map((p) => p.mi_parte)))}</span>
        <ChevronDown aria-hidden className="size-5 text-suave transition-transform group-open:rotate-180" />
      </summary>
      <p className="text-suave">Aquí se cuenta solo tu parte.</p>
      <ul className="mt-2 divide-y divide-linea">
        {pagado.map((p) => (
          <li key={p.id} className="flex items-start gap-3 py-3">
            <Icono de={p.origen === "proyecto" ? PROYECTO : dibujoDe(p.categoria, p.concepto)} grupo={p.grupo} />
            <div className="min-w-0 flex-1">
              <p className="font-medium">{p.concepto}</p>
              <p className="text-suave">
                {dia(p.fecha)}
                {p.tarjeta && p.tarjeta !== p.concepto && `, con ${p.tarjeta}`}
              </p>
              {p.origen === "antes" && <p className="text-suave">Es de antes y no se puede deshacer</p>}
              {p.origen === "proyecto" && (
                <Link href="/proyectos" className="flex min-h-11 items-center font-medium text-acento underline underline-offset-4">
                  Ver en Proyectos
                </Link>
              )}
              {p.origen === "otro" && <p className="text-suave">Lo confirmó {pareja}</p>}
              {p.op && (
                <button
                  type="button"
                  aria-label={`Deshacer ${p.concepto}`}
                  aria-disabled={ocupado || undefined}
                  onClick={() => deshacer(p.op!)}
                  className="-mx-2 min-h-11 cursor-pointer px-2 font-medium text-acento underline decoration-1 underline-offset-4"
                >
                  Deshacer
                </button>
              )}
            </div>
            <span className="font-medium whitespace-nowrap">{pesos(p.mi_parte)}</span>
          </li>
        ))}
      </ul>
      <Link href="/movimientos" className="flex min-h-12 items-center font-medium text-acento underline underline-offset-4">
        Ver todos los movimientos
      </Link>
    </details>
  );
}
