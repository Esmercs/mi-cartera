"use client";

import { useState } from "react";
import { ajustarSaldoAccion } from "@/app/acciones";
import { leerSaldo } from "@/lib/dinero";
import { Boton, Campo } from "../controles";
import { DINERO, Formulario, MAL_MONTO, useFormulario } from "../formulario";
import { Hoja } from "../hoja";

function HojaAjuste({ id, saldo, onCerrar }: { id: string; saldo: number; onCerrar: () => void }) {
  const form = useFormulario({ saldo: String(saldo) });
  return (
    <Hoja titulo="Ajustar lo que debes" onCerrar={onCerrar}>
      <Formulario
        form={form}
        accion={ajustarSaldoAccion}
        onListo={onCerrar}
        leer={() => {
          const n = leerSaldo(form.v.saldo);
          return n === null ? { campo: "saldo", mensaje: MAL_MONTO } : { id, saldo: n };
        }}
      >
        <Campo
          etiqueta="¿Cuánto debes según el banco?"
          ayuda="La diferencia se apunta aparte. No cambia lo que toca pagar en la quincena."
          data-foco
          onFocus={(e) => e.target.select()}
          {...DINERO}
          {...form.campo("saldo")}
        />
      </Formulario>
    </Hoja>
  );
}

export function AjustarSaldo(props: { id: string; saldo: number }) {
  const [abierta, setAbierta] = useState(false);
  return (
    <>
      <Boton variante="borde" onClick={() => setAbierta(true)}>
        El banco dice otra cantidad
      </Boton>
      {abierta && <HojaAjuste {...props} onCerrar={() => setAbierta(false)} />}
    </>
  );
}
