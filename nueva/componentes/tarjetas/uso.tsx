import type { Tarjeta } from "@/lib/datos/tipos";
import { pesos } from "@/lib/dinero";
import { Barra } from "../barra";

/** Qué tanto del límite está usado. Cerca de llenarse, en ocre. */
export function UsoDelLimite({ t: { nombre, saldo, limite } }: { t: Pick<Tarjeta, "nombre" | "saldo" | "limite"> }) {
  const pct = Math.min(100, Math.max(0, Math.round((saldo / limite) * 100)));
  return (
    <span className="mt-2.5 block">
      <Barra nombre={`Uso de ${nombre}`} pct={pct} alerta={pct >= 80} color="bg-deudas" />
      <span className="mt-1.5 block text-suave">
        {saldo > limite ? `Te pasaste ${pesos(saldo - limite)} del límite` : `Te quedan ${pesos(limite - saldo)} de ${pesos(limite)}`}
      </span>
    </span>
  );
}
