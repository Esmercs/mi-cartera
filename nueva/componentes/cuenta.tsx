"use client";

import Link from "next/link";
import { useState } from "react";
import { confirmarAccion } from "@/app/acciones";
import type { Confirmacion, Cuenta } from "@/lib/datos/tipos";
import { pesos } from "@/lib/dinero";
import { nombreDeCuenta } from "@/lib/nosotros";
import { useAviso } from "./aviso";
import { Circulo } from "./circulo";
import { Boton } from "./controles";
import { CREDITO, dibujoDe, Icono } from "./icono";
import { useOpciones } from "./marco";
import { useAccion } from "./usar-accion";

function useConfirmar(datos: Confirmacion) {
  const avisar = useAviso();
  const { correr, ocupado } = useAccion(confirmarAccion);
  const confirmar = (alFallar?: () => void) =>
    correr(datos, (r) => {
      avisar(r.ok ? { texto: r.resumen, deshacer: r.op } : { texto: r.mensaje, error: true });
      if (!r.ok) alFallar?.();
    });
  return { confirmar, ocupado };
}

/** Lo que me deben por algo que registré se puede corregir: el nombre lleva allá. */
export function NombreDeCuenta({ c, pareja }: { c: Cuenta; pareja: string }) {
  const nombre = nombreDeCuenta(c, pareja, useOpciones().hoy);
  if (c.tipo !== "deuda" || c.acreedor !== "yo" || c.estado === "saldada") return <span>{nombre}</span>;
  return (
    <Link href={`/nosotros/deuda/${c.id}`} className="-my-2.5 py-2.5 underline decoration-campo decoration-1 underline-offset-4">
      {nombre}
    </Link>
  );
}

/** Salda todo lo de la quincena, en las dos direcciones. */
export function YaMePago({ periodo, neto }: { periodo: string; neto: number }) {
  const { confirmar, ocupado } = useConfirmar({ periodo, neto, lineas: null });
  return (
    <Boton className="mt-5 w-full text-lg" ocupado={ocupado} onClick={() => confirmar()}>
      {ocupado ? "Guardando…" : neto === 0 ? "Marcar todo como saldado" : "Ya me pagó"}
    </Boton>
  );
}

/** Una línea del desglose. Si es a mi favor, se puede confirmar sola. */
export function LineaDeCuenta({ c, periodo, pareja }: { c: Cuenta; periodo: string; pareja: string }) {
  const { confirmar } = useConfirmar({ periodo, neto: c.monto, lineas: [{ tipo: c.tipo, id: c.id }] });
  const [marcado, setMarcado] = useState(false);
  const mia = c.acreedor === "yo";
  return (
    <li className="flex items-center gap-1">
      <Icono de={c.tipo === "credito" ? CREDITO : dibujoDe(c.categoria, c.concepto)} grupo={c.grupo} className="mr-2" />
      <p className={`flex min-h-16 min-w-0 flex-1 items-center justify-between gap-3 py-2.5 text-lg ${marcado ? "text-suave" : ""}`}>
        <NombreDeCuenta c={c} pareja={pareja} />
        <span className="font-medium whitespace-nowrap">{pesos(mia ? c.monto : -c.monto)}</span>
      </p>
      {mia ? (
        <Circulo
          nombre={`${pareja} ya me ${c.tipo === "devolucion" ? "dio" : "pagó"} ${c.concepto}, ${pesos(c.monto)}`}
          marcado={marcado}
          onClick={() => {
            setMarcado(true);
            confirmar(() => setMarcado(false));
          }}
        />
      ) : (
        <span className="-mr-2.5 size-12 shrink-0" />
      )}
    </li>
  );
}
