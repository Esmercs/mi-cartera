"use client";

import { ChevronRight } from "lucide-react";
import { useState } from "react";
import { cambiarCompraAccion } from "@/app/acciones";
import { NOMBRES } from "@/lib/categorias";
import { CATEGORIAS, type Categoria, type Compra, type DatosCompra } from "@/lib/datos/tipos";
import { leerMonto, pesos } from "@/lib/dinero";
import { dia, finDeQuincena, inicioDeQuincena } from "@/lib/fechas";
import { Campo, Lista } from "../controles";
import { BotonQuitar, DINERO, Formulario, MAL_MONTO, useFormulario } from "../formulario";
import { Hoja } from "../hoja";
import { dibujoDe, Icono } from "../icono";
import { useOpciones } from "../marco";

function HojaCompra({ c, onCerrar }: { c: Compra; onCerrar: () => void }) {
  const { tarjetas } = useOpciones();
  // Se guarda la quincena, no el día. Si no se toca, no se mueve nada.
  const inicial = c.siguiente ? inicioDeQuincena(c.siguiente.fin) : "";
  const form = useFormulario({
    concepto: c.concepto,
    categoria: c.categoria,
    total: String(c.total),
    card_id: c.card_id ?? "",
    fecha: inicial,
  });
  const { v, campo, cambiar } = form;
  const credito = tarjetas.filter((t) => t.tipo === "credito");
  const actual = credito.some((t) => t.id === c.card_id);

  function leer(): DatosCompra | { campo: keyof typeof v; mensaje: string } {
    const total = leerMonto(v.total);
    if (!v.concepto.trim()) return { campo: "concepto", mensaje: "Escribe en qué fue." };
    if (total === null) return { campo: "total", mensaje: MAL_MONTO };
    if (c.siguiente && !v.fecha) return { campo: "fecha", mensaje: "Elige la fecha." };
    if (v.fecha !== inicial && v.fecha < c.fecha) return { campo: "fecha", mensaje: `Tiene que ser después de la compra, el ${dia(c.fecha)}.` };
    return {
      id: c.id,
      concepto: v.concepto.trim(),
      categoria: v.categoria,
      total,
      card_id: v.card_id || null,
      fecha: v.fecha === inicial ? null : v.fecha,
    };
  }

  return (
    <Hoja titulo={c.concepto} onCerrar={onCerrar} completa>
      <p className="text-suave">
        Compraste el {dia(c.fecha)}. Fue {pesos(c.total)} en total{c.meses > 1 && `, en ${c.meses} pagos`}.
      </p>
      <Formulario form={form} leer={leer} accion={cambiarCompraAccion} onListo={onCerrar}>
        <Campo etiqueta="¿En qué?" autoComplete="off" maxLength={80} {...campo("concepto")} />
        {c.pagados > 0 || c.resta < c.total ? (
          <p className="text-suave">Ya tiene pagos, así que el total no se puede cambiar.</p>
        ) : (
          <Campo etiqueta="¿Cuánto fue en total?" onFocus={(e) => e.target.select()} {...DINERO} {...campo("total")} />
        )}
        {c.siguiente && (
          <Campo
            etiqueta="¿Cuándo toca el siguiente pago?"
            ayuda={c.meses - c.pagados > 1 ? "Los demás se recorren igual, uno cada mes." : undefined}
            type="date"
            {...campo("fecha")}
          />
        )}
        <Lista
          etiqueta="Categoría"
          value={v.categoria}
          onChange={(e) => cambiar({ categoria: e.target.value as Categoria })}
          opciones={CATEGORIAS.map((k) => [k, NOMBRES[k]])}
        />
        {(credito.length > 1 || !actual) && (
          <Lista
            etiqueta="Tarjeta"
            value={v.card_id}
            onChange={(e) => cambiar({ card_id: e.target.value })}
            opciones={[
              ...(actual ? [] : ([[c.card_id ?? "", "La que tiene ahora"]] as [string, string][])),
              ...credito.map((t): [string, string] => [t.id, t.nombre]),
            ]}
          />
        )}
      </Formulario>
      <BotonQuitar quitar={{ que: "compra", id: c.id }} onListo={onCerrar} className="mt-4 w-full">
        {c.pagados > 0 || c.resta < c.total ? "Quitar lo que falta" : "Quitar esta compra"}
      </BotonQuitar>
    </Hoja>
  );
}

export function LineaCompra({ c, hoy }: { c: Compra; hoy: string }) {
  const { pareja } = useOpciones();
  const [abierta, setAbierta] = useState(false);
  const faltan = c.meses - c.pagados;
  const sigue = c.siguiente && { ...c.siguiente, dia: dia(inicioDeQuincena(c.siguiente.fin)) };
  const vencido = c.siguiente && c.siguiente.fin < finDeQuincena(hoy);

  if (c.tipo === "ajuste") {
    return (
      <li className="py-3">
        <p className="flex justify-between gap-3 text-lg">
          <span className="font-medium">{c.concepto}</span>
          <span className="whitespace-nowrap">{pesos(c.resta)}</span>
        </p>
        <p className="text-suave">Para que coincida con el banco, del {dia(c.fecha)}.</p>
        {c.mia && <BotonQuitar quitar={{ que: "ajuste", id: c.id }}>Quitar</BotonQuitar>}
      </li>
    );
  }
  return (
    <li className="relative flex items-start gap-3 py-3">
      <Icono
        de={dibujoDe(c.categoria, c.concepto)}
        grupo={c.automatica ? "fijos" : c.categoria === "inversiones" ? "ahorro" : c.meses > 1 ? "deudas" : "gastos"}
      />
      <div className="min-w-0 flex-1">
        <p className="flex justify-between gap-3 text-lg">
          {c.mia ? (
            <button
              type="button"
              onClick={() => setAbierta(true)}
              className="cursor-pointer text-left font-medium after:absolute after:inset-0"
            >
              {c.concepto}
            </button>
          ) : (
            <span className="font-medium">{c.concepto}</span>
          )}
          <span className="whitespace-nowrap">{pesos(c.resta === 0 ? c.total : c.resta)}</span>
        </p>
        {c.resta === 0 ? (
          <p className="text-suave">Del {dia(c.fecha)}.</p>
        ) : (
          <p className="text-suave">
            {c.meses > 1 && `Falta${faltan === 1 ? "" : "n"} ${faltan} de ${c.meses} pagos. `}
            {sigue &&
              (vencido ? (
                <strong className="font-semibold text-alerta">
                  {pesos(sigue.monto)} vencidos desde el {sigue.dia}.
                </strong>
              ) : c.meses > 1 ? (
                `Siguen ${pesos(sigue.monto)} el ${sigue.dia}.`
              ) : (
                `Se paga el ${sigue.dia}.`
              ))}
          </p>
        )}
        {c.falta_otro > 0 && (
          <p className="text-suave">
            {pareja.nombre} te debe {pesos(c.falta_otro)} de esto.
          </p>
        )}
        {!c.mia && <p className="text-suave">La registró {pareja.nombre}.</p>}
      </div>
      <ChevronRight aria-hidden className={`-mr-1 mt-0.5 size-5 shrink-0 text-suave ${c.mia ? "" : "invisible"}`} />
      {abierta && <HojaCompra c={c} onCerrar={() => setAbierta(false)} />}
    </li>
  );
}
