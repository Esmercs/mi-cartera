"use client";

import { useId, useRef, useState } from "react";
import { corregirAccion, guardarFijoAccion, registrarAccion } from "@/app/acciones";
import { NOMBRES } from "@/lib/categorias";
import { CATEGORIAS, type Categoria, type Fijo, type Opciones, type Registro } from "@/lib/datos/tipos";
import { pesos } from "@/lib/dinero";
import {
  borradorDe,
  borradorDeFijo,
  borradorNuevo,
  categoriaSugerida,
  comosPosibles,
  EFECTIVO,
  frase,
  normalizar,
  simple,
  validar,
  type Borrador,
  type Recordado,
} from "@/lib/registro";
import { useAviso } from "../aviso";
import { Boton, Campo, Lista } from "../controles";
import { BotonQuitar } from "../formulario";
import { Hoja } from "../hoja";
import { useAccion } from "../usar-accion";
import { DetalleComo } from "./detalle-como";
import { Fichas } from "./opciones";

const COMOS: Record<Registro["como"], string> = {
  una_vez: "Una vez",
  a_meses: "A meses",
  se_repite: "Se repite",
  mas_adelante: "Más adelante",
};

// Cada persona tiene su propia memoria, aunque compartan teléfono.
const claveDe = (o: Opciones) => `nq-ultimo-con-${o.pareja.id}`;

function recordado(o: Opciones): Recordado {
  const tarjeta = o.tarjetas.find((t) => t.tipo === "credito");
  const inicial: Recordado = { medio: tarjeta ? { tipo: "credito", card_id: tarjeta.id } : EFECTIVO, de: "dos" };
  try {
    return { ...inicial, ...JSON.parse(localStorage.getItem(claveDe(o)) ?? "{}") };
  } catch {
    return inicial;
  }
}
function recordar(o: Opciones, { medio, de }: Recordado) {
  try {
    localStorage.setItem(claveDe(o), JSON.stringify({ medio, de }));
  } catch {
    // Sin memoria en el teléfono se guarda igual; solo no recuerda.
  }
}

interface Props {
  opciones: Opciones;
  /** Con qué empieza, al corregir. */
  inicial?: Registro;
  /** El movimiento que se corrige. */
  corrige?: string;
  /** El gasto fijo que se cambia. */
  fijo?: Fijo;
  /** Empieza en "Se repite". */
  seRepite?: boolean;
  onCerrar: () => void;
}

export function HojaRegistro({ opciones: o, inicial, corrige, fijo, seRepite, onCerrar }: Props) {
  const avisar = useAviso();
  const form = useRef<HTMLFormElement>(null);
  const idMonto = useId();
  const [guardado, setBorrador] = useState<Borrador>(() =>
    normalizar(
      fijo
        ? borradorDeFijo(fijo, o.hoy)
        : inicial
          ? borradorDe(inicial, o.hoy)
          : { ...borradorNuevo(recordado(o), o.hoy), ...(seRepite && { como: "se_repite" as const }) },
      o,
    ),
  );
  // Si la app se quedó abierta desde ayer, lo nuevo es de hoy.
  const b = corrige ? guardado : { ...guardado, fecha: o.hoy };
  const [falta, setFalta] = useState<{ campo: keyof Borrador; mensaje: string } | null>(null);
  const { correr, ocupado, error } = useAccion((op, datos: Registro) =>
    fijo
      ? guardarFijoAccion(op, { ...datos, id: fijo.id })
      : corrige
        ? corregirAccion(corrige, op, datos)
        : registrarAccion(op, datos),
  );

  const categoria = b.categoria ?? categoriaSugerida(b.concepto, o.conceptos);
  const tarjeta = o.tarjetas.find((t) => t.id === b.medio.card_id);
  const errorDe = (campo: keyof Borrador) => (falta?.campo === campo ? falta.mensaje : undefined);

  function cambiar(cambios: Partial<Borrador>) {
    setBorrador((x) => normalizar({ ...x, ...cambios }, o));
    setFalta(null);
  }

  const escrito = simple(b.concepto);
  const sugeridos = o.conceptos
    .filter((c) => simple(c.concepto).includes(escrito) && c.concepto !== b.concepto.trim())
    .slice(0, 4);

  // La frase no depende del concepto; así aparece desde que hay monto.
  const listo = validar({ ...b, categoria, concepto: b.concepto || "x" }, o.hoy, fijo);

  function guardar() {
    const r = validar({ ...b, categoria }, o.hoy, fijo);
    if ("campo" in r) {
      setFalta(r);
      form.current?.querySelector<HTMLElement>(`[data-campo="${r.campo}"]`)?.focus();
      return;
    }
    correr(r.registro, (respuesta) => {
      if (!respuesta.ok) return;
      if (fijo) {
        avisar({ texto: respuesta.resumen, deshacer: respuesta.op });
        return onCerrar();
      }
      if (!corrige) recordar(o, b);
      const que = `${r.registro.concepto}, ${pesos(r.registro.monto)}`;
      avisar(corrige ? { texto: `Corregido: ${que}` } : { texto: `Guardado: ${que}`, deshacer: respuesta.op });
      onCerrar();
    });
  }

  return (
    <Hoja titulo={fijo ? `Cambiar ${fijo.concepto}` : corrige ? "Corregir" : "Registrar un gasto"} onCerrar={onCerrar} completa>
      <form
        ref={form}
        noValidate
        className="mt-2 flex flex-col gap-6"
        onSubmit={(e) => {
          e.preventDefault();
          guardar();
        }}
      >
        <div>
          <label htmlFor={idMonto} className="font-medium">
            ¿Cuánto?
          </label>
          <div className="flex items-baseline border-b-2 border-campo text-cifra focus-within:border-acento">
            <span aria-hidden className="text-suave">
              $
            </span>
            <input
              id={idMonto}
              data-foco={fijo ? undefined : true}
              data-campo="monto"
              inputMode="decimal"
              autoComplete="off"
              enterKeyHint="next"
              placeholder="0"
              value={b.monto}
              onChange={(e) => cambiar({ monto: e.target.value })}
              aria-invalid={errorDe("monto") ? true : undefined}
              aria-describedby={errorDe("monto") ? `${idMonto}-e` : undefined}
              className="w-full min-w-0 bg-transparent py-1 outline-none placeholder:text-linea"
            />
          </div>
          {errorDe("monto") && (
            <p id={`${idMonto}-e`} className="mt-1.5 text-alerta">
              {errorDe("monto")}
            </p>
          )}
        </div>

        <div>
          <Campo
            etiqueta="¿En qué?"
            data-campo="concepto"
            autoComplete="off"
            autoCapitalize="sentences"
            enterKeyHint="done"
            maxLength={80}
            value={b.concepto}
            error={errorDe("concepto")}
            onChange={(e) => cambiar({ concepto: e.target.value })}
          />
          {sugeridos.length > 0 && (
            <div className="-mx-5 mt-2 flex gap-2 overflow-x-auto px-5 pb-1 [scrollbar-width:none]">
              {sugeridos.map((c) => (
                <button
                  key={c.concepto}
                  type="button"
                  onClick={() => cambiar({ concepto: c.concepto, categoria: null })}
                  className="min-h-11 shrink-0 cursor-pointer rounded-full bg-hundido px-4"
                >
                  {c.concepto}
                </button>
              ))}
            </div>
          )}
          {escrito && b.de !== "diversion" && (
            <Lista
              etiqueta="Categoría"
              enLinea
              value={categoria}
              onChange={(e) => cambiar({ categoria: e.target.value as Categoria })}
              opciones={CATEGORIAS.map((c) => [c, NOMBRES[c]])}
            />
          )}
        </div>

        {b.de !== "diversion" && (
          <Fichas
            titulo="¿Con qué?"
            valor={b.medio.card_id ?? "efectivo"}
            opciones={[...o.tarjetas.map((t): [string, string] => [t.id, t.nombre]), ["efectivo", "Efectivo"]]}
            onElegir={(id) => {
              const t = o.tarjetas.find((x) => x.id === id);
              cambiar({ medio: t ? { tipo: t.tipo, card_id: t.id } : EFECTIVO });
            }}
          />
        )}
        <Fichas
          titulo="¿De quién es?"
          valor={b.de}
          opciones={[
            ["dos", "De los dos"],
            ["mio", "Mío"],
            ...(fijo
              ? []
              : ([
                  ["otro", `De ${o.pareja.nombre}`],
                  ["diversion", "Diversión"],
                ] as [Borrador["de"], string][])),
          ]}
          onElegir={(de) => cambiar({ de })}
        />
        {!fijo && (
          <Fichas
            titulo="¿Cómo?"
            valor={b.como}
            opciones={comosPosibles(b).map((c) => [c, COMOS[c]])}
            // Cada forma tiene sus fechas; la de una no sirve para otra.
            onElegir={(como) => cambiar({ como, fechaPago: "" })}
          />
        )}
        <DetalleComo
          key={b.como}
          b={b}
          hoy={o.hoy}
          pareja={o.pareja.nombre}
          tarjeta={tarjeta?.tipo === "credito" ? tarjeta.nombre : undefined}
          cambiar={cambiar}
          errorDe={errorDe}
        />
        {fijo && (
          <BotonQuitar quitar={{ que: "fijo", id: fijo.id }} onListo={onCerrar} className="w-fit">
            Quitar este gasto
          </BotonQuitar>
        )}

        <div className="sticky bottom-0 -mx-5 flex flex-col gap-3 border-t border-linea bg-fondo px-5 pt-3 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
          <p aria-live="polite" className="min-h-12">
            {"registro" in listo && frase(listo.registro, o)}
          </p>
          {error && <p role="alert">{error}</p>}
          <Boton type="submit" ocupado={ocupado}>
            {ocupado ? "Guardando…" : "Guardar"}
          </Boton>
        </div>
      </form>
    </Hoja>
  );
}
