"use client";

import { ChevronRight, Eye, EyeOff } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import type { Proyecto } from "@/lib/datos/tipos";
import { pesos } from "@/lib/dinero";
import { dia } from "@/lib/fechas";
import { Barra } from "../barra";
import { Detalles } from "../detalles";
import { Icono, PROYECTO } from "../icono";

function Linea({ p, tapado }: { p: Proyecto; tapado: boolean }) {
  return (
    <li>
      <Link href={`/proyectos/${p.id}`} className="flex items-start gap-3 py-4">
        <Icono de={PROYECTO} grupo="ahorro" />
        <span className="min-w-0 flex-1">
          <span className="block text-lg font-medium">{p.nombre}</span>
          <span className="block text-suave">
            {tapado ? "Solo lo ves tú" : `${pesos(p.abonado)} de ${pesos(p.costo)}`}
            {p.fecha && `. Para el ${dia(p.fecha)}`}
          </span>
          {!tapado && (
            <span className="mt-2.5 block">
              <Barra nombre={p.nombre} pct={Math.min(100, Math.floor((p.abonado / p.costo) * 100))} color="bg-ahorro" />
            </span>
          )}
        </span>
        <ChevronRight aria-hidden className="mt-0.5 size-5 shrink-0 text-suave" />
      </Link>
    </li>
  );
}

/** Los que son solo míos salen tapados, por si alguien más está viendo la pantalla. */
export function ListaProyectos({ proyectos }: { proyectos: Proyecto[] }) {
  const [aLaVista, setALaVista] = useState(false);
  const lineas = (lista: Proyecto[]) => (
    <ul className="divide-y divide-linea">
      {lista.map((p) => (
        <Linea key={p.id} p={p} tapado={!p.compartido && !aLaVista} />
      ))}
    </ul>
  );
  const listos = proyectos.filter((p) => p.abonado >= p.costo);
  const enCurso = proyectos.filter((p) => !listos.includes(p));
  const Ojo = aLaVista ? EyeOff : Eye;
  return (
    <>
      {proyectos.some((p) => !p.compartido) && (
        <button
          type="button"
          onClick={() => setALaVista(!aLaVista)}
          className="flex min-h-11 cursor-pointer items-center gap-2 font-medium text-acento"
        >
          <Ojo aria-hidden className="size-5" />
          <span className="underline underline-offset-4">{aLaVista ? "Tapar cantidades" : "Mostrar cantidades"}</span>
        </button>
      )}
      <div className="mt-2">{lineas(enCurso)}</div>
      {listos.length > 0 && <Detalles titulo="Ya completos">{lineas(listos)}</Detalles>}
    </>
  );
}
