"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { guardarTarjetaAccion } from "@/app/acciones";
import type { DatosTarjeta, Tarjeta } from "@/lib/datos/tipos";
import { leerSaldo } from "@/lib/dinero";
import { Boton, Campo } from "../controles";
import { BotonQuitar, DINERO, Formulario, MAL_MONTO, useFormulario } from "../formulario";
import { Hoja } from "../hoja";
import { Fichas } from "../registrar/opciones";

function HojaTarjeta({ t, onCerrar }: { t?: Tarjeta; onCerrar: () => void }) {
  const router = useRouter();
  const form = useFormulario({
    nombre: t?.nombre ?? "",
    tipo: t?.tipo ?? ("credito" as Tarjeta["tipo"]),
    ultimos: t?.ultimos ?? "",
    limite: t?.limite ? String(t.limite) : "",
  });
  const { v, campo, cambiar } = form;

  function leer(): DatosTarjeta | { campo: keyof typeof v; mensaje: string } {
    const limite = v.limite.trim() ? leerSaldo(v.limite) : 0;
    if (!v.nombre.trim()) return { campo: "nombre", mensaje: "Escribe el nombre." };
    if (v.ultimos.trim() && !/^\d{4}$/.test(v.ultimos.trim())) return { campo: "ultimos", mensaje: "Son 4 números." };
    if (limite === null) return { campo: "limite", mensaje: MAL_MONTO };
    return { id: t?.id ?? undefined, nombre: v.nombre.trim(), tipo: v.tipo, ultimos: v.ultimos.trim() || null, limite };
  }

  return (
    <Hoja titulo={t ? `Cambiar ${t.nombre}` : "Agregar tarjeta"} onCerrar={onCerrar} completa>
      <Formulario form={form} leer={leer} accion={guardarTarjetaAccion} onListo={onCerrar}>
        <Campo etiqueta="Nombre" data-foco={t ? undefined : true} autoComplete="off" maxLength={60} {...campo("nombre")} />
        <Fichas
          titulo="¿De qué tipo es?"
          valor={v.tipo}
          opciones={[
            ["credito", "Crédito"],
            ["debito", "Débito"],
            ...(t?.tipo === "efectivo" ? ([["efectivo", "Efectivo"]] as [Tarjeta["tipo"], string][]) : []),
          ]}
          onElegir={(tipo) => cambiar({ tipo })}
        />
        <Campo etiqueta="Últimos 4 números" ayuda="Si quieres, para distinguirla." inputMode="numeric" autoComplete="off" maxLength={4} {...campo("ultimos")} />
        {v.tipo === "credito" && (
          <Campo etiqueta="Límite de crédito" ayuda="Si quieres, para ver cuánto te queda." {...DINERO} {...campo("limite")} />
        )}
      </Formulario>
      {t?.id && t.activa && (
        <BotonQuitar
          quitar={{ que: "tarjeta", id: t.id }}
          className="mt-4 w-full"
          onListo={() => {
            onCerrar();
            router.push("/tarjetas");
          }}
        >
          Quitar esta tarjeta
        </BotonQuitar>
      )}
    </Hoja>
  );
}

export function BotonTarjeta({ t }: { t?: Tarjeta }) {
  const [abierta, setAbierta] = useState(false);
  return (
    <>
      <Boton variante="borde" onClick={() => setAbierta(true)}>
        {t ? "Cambiar" : "Agregar tarjeta"}
      </Boton>
      {abierta && <HojaTarjeta t={t} onCerrar={() => setAbierta(false)} />}
    </>
  );
}
