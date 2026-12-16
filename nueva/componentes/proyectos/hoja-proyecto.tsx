"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { guardarProyectoAccion } from "@/app/acciones";
import type { DatosProyecto, Proyecto } from "@/lib/datos/tipos";
import { leerMonto } from "@/lib/dinero";
import { Boton, Campo } from "../controles";
import { BotonQuitar, DINERO, Formulario, MAL_MONTO, useFormulario } from "../formulario";
import { Hoja } from "../hoja";
import { Fichas } from "../registrar/opciones";

function HojaProyecto({ p, onCerrar }: { p?: Proyecto; onCerrar: () => void }) {
  const router = useRouter();
  const form = useFormulario({
    nombre: p?.nombre ?? "",
    costo: p ? String(p.costo) : "",
    fecha: p?.fecha ?? "",
    notas: p?.notas ?? "",
    de: p?.compartido ? "dos" : "mio",
  });
  const { v, campo, cambiar } = form;

  function leer(): DatosProyecto | { campo: keyof typeof v; mensaje: string } {
    const costo = leerMonto(v.costo);
    if (!v.nombre.trim()) return { campo: "nombre", mensaje: "Escribe para qué es." };
    if (costo === null) return { campo: "costo", mensaje: v.costo.trim() ? MAL_MONTO : "Escribe cuánto cuesta." };
    return {
      id: p?.id,
      nombre: v.nombre.trim(),
      costo,
      fecha: v.fecha || null,
      notas: v.notas.trim() || null,
      compartido: v.de === "dos",
    };
  }

  return (
    <Hoja titulo={p ? `Cambiar ${p.nombre}` : "Agregar proyecto"} onCerrar={onCerrar} completa>
      <Formulario form={form} leer={leer} accion={guardarProyectoAccion} onListo={onCerrar}>
        <Campo etiqueta="¿Para qué?" data-foco={p ? undefined : true} autoComplete="off" maxLength={80} {...campo("nombre")} />
        <Campo etiqueta="¿Cuánto cuesta?" {...DINERO} {...campo("costo")} />
        <Campo etiqueta="¿Para cuándo?" ayuda="Si quieres, para saber cuánto apartar cada mes." type="date" {...campo("fecha")} />
        <Campo etiqueta="Notas" autoComplete="off" maxLength={500} {...campo("notas")} />
        <Fichas
          titulo="¿De quién es?"
          valor={v.de}
          opciones={[
            ["mio", "Mío"],
            ["dos", "De los dos"],
          ]}
          onElegir={(de) => cambiar({ de })}
        />
        <p className="-mt-3 text-suave">{v.de === "dos" ? "Los dos lo ven y los dos pueden abonar." : "Solo lo ves tú."}</p>
      </Formulario>
      {p && (
        <BotonQuitar
          quitar={{ que: "proyecto", id: p.id }}
          className="mt-4 w-full"
          onListo={() => {
            onCerrar();
            router.push("/proyectos");
          }}
        >
          Quitar este proyecto
        </BotonQuitar>
      )}
    </Hoja>
  );
}

export function BotonProyecto({ p }: { p?: Proyecto }) {
  const [abierta, setAbierta] = useState(false);
  return (
    <>
      <Boton variante="borde" onClick={() => setAbierta(true)}>
        {p ? "Cambiar" : "Agregar proyecto"}
      </Boton>
      {abierta && <HojaProyecto p={p} onCerrar={() => setAbierta(false)} />}
    </>
  );
}
