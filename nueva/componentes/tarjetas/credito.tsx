"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { abonarCreditoAccion, guardarCreditoAccion } from "@/app/acciones";
import { proyectar } from "@/lib/creditos";
import type { Credito, DatosCredito } from "@/lib/datos/tipos";
import { centavos, leerMonto, leerSaldo, pesos } from "@/lib/dinero";
import { Boton, Campo } from "../controles";
import { BotonQuitar, DINERO, Formulario, MAL_MONTO, useFormulario } from "../formulario";
import { Hoja } from "../hoja";
import { useOpciones } from "../marco";
import { Fichas } from "../registrar/opciones";

function HojaCredito({ c, onCerrar }: { c?: Credito; onCerrar: () => void }) {
  const router = useRouter();
  const { pareja } = useOpciones();
  const form = useFormulario({
    nombre: c?.nombre ?? "",
    saldo: c ? String(c.saldo) : "",
    cuota: c ? String(c.cuota) : "",
    tasa: c?.tasa ? String(c.tasa) : "",
    dia: c?.dia_pago === 30 ? "30" : "15",
    de: c?.de ?? ("mio" as Credito["de"]),
    paga: c?.de === "dos" ? c.paga : ("yo" as Credito["paga"]),
  });
  const { v, campo, cambiar } = form;

  function leer(): DatosCredito | { campo: keyof typeof v; mensaje: string } {
    const saldo = c ? leerSaldo(v.saldo) : leerMonto(v.saldo);
    const cuota = leerMonto(v.cuota);
    const tasa = v.tasa.trim() ? Number(v.tasa.replace("%", "")) : 0;
    if (!v.nombre.trim()) return { campo: "nombre", mensaje: "Escribe el nombre." };
    if (saldo === null) return { campo: "saldo", mensaje: v.saldo.trim() ? MAL_MONTO : "Escribe cuánto debes." };
    if (cuota === null) return { campo: "cuota", mensaje: v.cuota.trim() ? MAL_MONTO : "Escribe cuánto pagas." };
    if (!(tasa >= 0 && tasa <= 300)) return { campo: "tasa", mensaje: "Escribe la tasa así: 24.5" };
    return {
      id: c?.id,
      nombre: v.nombre.trim(),
      saldo,
      tasa,
      cuota,
      dia_pago: v.dia === "30" ? 30 : 15,
      de: v.de,
      ...(v.de === "dos" && { paga: v.paga }),
    };
  }

  return (
    <Hoja titulo={c ? `Cambiar ${c.nombre}` : "Agregar crédito"} onCerrar={onCerrar} completa>
      <Formulario
        form={form}
        leer={leer}
        accion={guardarCreditoAccion}
        onListo={() => {
          onCerrar();
          // Terminado, o con otro dueño u otra persona que lo paga, este ya se cerró.
          if (c && (leerSaldo(v.saldo) === 0 || v.de !== c.de || (v.de === "dos" && v.paga !== c.paga))) router.push("/tarjetas");
        }}
      >
        <Campo etiqueta="Nombre" data-foco={c ? undefined : true} autoComplete="off" maxLength={60} {...campo("nombre")} />
        <Campo etiqueta="¿Cuánto debes hoy?" {...DINERO} {...campo("saldo")} />
        <Campo etiqueta="¿Cuánto pagas al mes?" {...DINERO} {...campo("cuota")} />
        <Fichas
          titulo="¿Qué día se paga?"
          valor={v.dia}
          opciones={[
            ["15", "El 15"],
            ["30", "Fin de mes"],
          ]}
          onElegir={(d) => cambiar({ dia: d })}
        />
        <Campo
          etiqueta="Tasa de interés al año (%)"
          ayuda="Sin IVA, como la dice el banco. Déjala vacía si no cobra intereses."
          inputMode="decimal"
          autoComplete="off"
          {...campo("tasa")}
        />
        <Fichas
          titulo="¿De quién es?"
          valor={v.de}
          opciones={[
            ["mio", "Mío"],
            ["dos", "De los dos"],
          ]}
          onElegir={(de) => cambiar({ de })}
        />
        {v.de === "dos" && (
          <Fichas
            titulo="¿Quién lo paga?"
            valor={v.paga}
            opciones={[
              ["yo", "Yo"],
              ["otro", pareja.nombre],
              ["cada_quien", "Cada quien"],
            ]}
            onElegir={(paga) => cambiar({ paga })}
          />
        )}
      </Formulario>
      {c && (
        <BotonQuitar
          quitar={{ que: "credito", id: c.id }}
          className="mt-4 w-full"
          onListo={() => {
            onCerrar();
            router.push("/tarjetas");
          }}
        >
          Quitar este crédito
        </BotonQuitar>
      )}
    </Hoja>
  );
}

export function BotonCredito({ c }: { c?: Credito }) {
  const [abierta, setAbierta] = useState(false);
  return (
    <>
      <Boton variante="borde" onClick={() => setAbierta(true)}>
        {c ? "Cambiar" : "Agregar crédito"}
      </Boton>
      {abierta && <HojaCredito c={c} onCerrar={() => setAbierta(false)} />}
    </>
  );
}

const cuantosMeses = (n: number) => `${n} ${n === 1 ? "mes" : "meses"}`;

/** Qué cambia con ese abono. */
function Efecto({ c, monto }: { c: Credito; monto: number }) {
  const { pareja, pct_pareja } = useOpciones();
  const abono = Math.min(monto, c.saldo);
  const antes = proyectar(c);
  const despues = proyectar({ ...c, saldo: centavos(c.saldo - abono) });
  const menos = antes && despues ? { meses: antes.meses - despues.meses, pesos: centavos(antes.intereses - despues.intereses) } : null;
  const deOtro = c.de === "dos" && c.paga !== "cada_quien" ? centavos((abono * pct_pareja) / 100) : 0;
  return (
    <div aria-live="polite" className="min-h-12">
      {abono === c.saldo ? (
        <p>Con {pesos(abono)} lo terminas.</p>
      ) : (
        menos &&
        (menos.meses > 0 || menos.pesos > 0) && (
          <p>
            {menos.meses > 0 && `Terminas ${cuantosMeses(menos.meses)} antes`}
            {menos.meses > 0 && menos.pesos > 0 && " y te ahorras "}
            {menos.meses === 0 && "Te ahorras "}
            {menos.pesos > 0 && `${pesos(menos.pesos)} de intereses`}.
          </p>
        )
      )}
      {deOtro > 0 && (
        <p className="text-suave">
          {pareja.nombre} te debe {pesos(deOtro)} de este abono.
        </p>
      )}
    </div>
  );
}

function HojaAbono({ c, onCerrar }: { c: Credito; onCerrar: () => void }) {
  const form = useFormulario({ monto: "" });
  const monto = leerMonto(form.v.monto);
  return (
    <Hoja titulo={`Abonar a ${c.nombre}`} onCerrar={onCerrar}>
      <Formulario
        form={form}
        accion={abonarCreditoAccion}
        onListo={onCerrar}
        leer={() =>
          monto === null
            ? { campo: "monto", mensaje: form.v.monto.trim() ? MAL_MONTO : "Escribe cuánto abonaste." }
            : { id: c.id, monto }
        }
      >
        <Campo
          etiqueta="¿Cuánto abonaste?"
          ayuda={`Es aparte de los ${pesos(c.cuota)} de cada mes.`}
          data-foco
          {...DINERO}
          {...form.campo("monto")}
        />
        {monto !== null && <Efecto c={c} monto={monto} />}
      </Formulario>
    </Hoja>
  );
}

export function AbonarCredito({ c }: { c: Credito }) {
  const [abierta, setAbierta] = useState(false);
  return (
    <>
      <Boton variante="borde" onClick={() => setAbierta(true)}>
        Abonar de más
      </Boton>
      {abierta && <HojaAbono c={c} onCerrar={() => setAbierta(false)} />}
    </>
  );
}
