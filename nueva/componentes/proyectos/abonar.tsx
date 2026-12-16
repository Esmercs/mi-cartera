"use client";

import { useRef, useState } from "react";
import { abonarProyectoAccion, prepararComprobanteAccion, type Respuesta } from "@/app/acciones";
import type { DatosAbono, Proyecto } from "@/lib/datos/tipos";
import { leerMonto } from "@/lib/dinero";
import { Boton, Campo } from "../controles";
import { DINERO, Formulario, MAL_MONTO, useFormulario } from "../formulario";
import { Hoja } from "../hoja";
import { useOpciones } from "../marco";

const MAXIMO = 10 * 1024 * 1024;
const sirve = (f: File) => (f.type.startsWith("image/") || f.type === "application/pdf") && f.size <= MAXIMO;
const NO_SUBIO: Respuesta = { ok: false, mensaje: "No se pudo mandar el comprobante, así que no se guardó. Vuelve a intentar, o guarda sin él." };

async function subir(archivo: File): Promise<string | null> {
  const destino = await prepararComprobanteAccion(archivo.type);
  if (!destino) return null;
  const r = await fetch(destino.url, { method: "PUT", body: archivo, headers: { "content-type": archivo.type } });
  return r.ok ? destino.ruta : null;
}

function HojaAbono({ p, onCerrar }: { p: Proyecto; onCerrar: () => void }) {
  const { hoy } = useOpciones();
  const [archivo, setArchivo] = useState<File | null>(null);
  // Si ya subió pero no se pudo guardar, al reintentar no se manda otra vez.
  const subido = useRef<{ archivo: File; ruta: string } | null>(null);
  const form = useFormulario({ monto: "", fecha: hoy, nota: "", comprobante: "" });
  const { v, campo } = form;

  async function guardar(op: string, datos: DatosAbono): Promise<Respuesta> {
    if (archivo && subido.current?.archivo !== archivo) {
      const ruta = await subir(archivo);
      if (!ruta) return NO_SUBIO;
      subido.current = { archivo, ruta };
    }
    return abonarProyectoAccion(op, { ...datos, comprobante: archivo ? subido.current!.ruta : null });
  }
  function leer(): DatosAbono | { campo: keyof typeof v; mensaje: string } {
    const monto = leerMonto(v.monto);
    if (monto === null) return { campo: "monto", mensaje: v.monto.trim() ? MAL_MONTO : "Escribe cuánto fue." };
    if (!v.fecha || v.fecha > hoy) return { campo: "fecha", mensaje: "Elige hoy o un día que ya pasó." };
    if (archivo && !sirve(archivo)) return { campo: "comprobante", mensaje: "Elige una foto o un PDF de hasta 10 MB." };
    return { id: p.id, monto, fecha: v.fecha, nota: v.nota.trim() || null, comprobante: null };
  }

  return (
    <Hoja titulo={`Abonar a ${p.nombre}`} onCerrar={onCerrar} completa>
      <Formulario form={form} leer={leer} accion={guardar} onListo={onCerrar}>
        <Campo etiqueta="¿Cuánto?" ayuda="Sale de lo que te queda libre en esa quincena." data-foco {...DINERO} {...campo("monto")} />
        <Campo etiqueta="¿Cuándo?" type="date" max={hoy} {...campo("fecha")} />
        <Campo etiqueta="Nota" autoComplete="off" maxLength={500} {...campo("nota")} />
        <Campo
          etiqueta="Comprobante"
          ayuda="Si quieres, una foto o un PDF."
          type="file"
          accept="image/*,application/pdf"
          {...campo("comprobante")}
          value={undefined}
          className="[&_input]:py-2.5"
          onChange={(e) => {
            setArchivo(e.target.files?.[0] ?? null);
            form.setFalta(null);
          }}
        />
      </Formulario>
    </Hoja>
  );
}

export function Abonar({ p }: { p: Proyecto }) {
  const [abierta, setAbierta] = useState(false);
  return (
    <>
      <Boton onClick={() => setAbierta(true)}>Abonar</Boton>
      {abierta && <HojaAbono p={p} onCerrar={() => setAbierta(false)} />}
    </>
  );
}
