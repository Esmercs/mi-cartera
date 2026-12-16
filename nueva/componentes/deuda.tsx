"use client";

import { useRouter } from "next/navigation";
import { cambiarDeudaAccion } from "@/app/acciones";
import type { Deuda } from "@/lib/datos/tipos";
import { leerMonto } from "@/lib/dinero";
import { Campo } from "./controles";
import { BotonQuitar, DINERO, Formulario, MAL_MONTO, useFormulario } from "./formulario";

export function CambiarDeuda({ d, pareja }: { d: Deuda; pareja: string }) {
  const router = useRouter();
  const regresar = () => router.push("/nosotros");
  const form = useFormulario({ concepto: d.concepto, monto: String(d.monto), fecha: d.fecha ?? "" });
  const { v, campo } = form;
  return (
    <>
      <Formulario
        form={form}
        accion={cambiarDeudaAccion}
        onListo={regresar}
        leer={() => {
          const monto = leerMonto(v.monto);
          if (!v.concepto.trim()) return { campo: "concepto", mensaje: "Escribe en qué fue." };
          if (monto === null) return { campo: "monto", mensaje: MAL_MONTO };
          return { id: d.id, concepto: v.concepto.trim(), monto, fecha: v.fecha || null };
        }}
      >
        <Campo etiqueta="¿En qué?" autoComplete="off" maxLength={80} {...campo("concepto")} />
        <Campo etiqueta={d.cuotas ? "¿Cuánto te debe en cada pago?" : "¿Cuánto te debe?"} {...DINERO} {...campo("monto")} />
        <Campo etiqueta="¿Desde cuándo lo debe?" ayuda={`A ${pareja} le sale en esa quincena.`} type="date" {...campo("fecha")} />
      </Formulario>
      <BotonQuitar quitar={{ que: "deuda", id: d.id }} onListo={regresar} className="mt-4 w-full">
        Quitar esta deuda
      </BotonQuitar>
    </>
  );
}
