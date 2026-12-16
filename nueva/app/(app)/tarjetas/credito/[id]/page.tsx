import type { Metadata } from "next";
import { Detalles } from "@/componentes/detalles";
import { FilaPago } from "@/componentes/fila-pago";
import { Portada } from "@/componentes/portada";
import { AbonarCredito, BotonCredito } from "@/componentes/tarjetas/credito";
import { Volver, YaNoEsta } from "@/componentes/volver";
import { proyectar } from "@/lib/creditos";
import { leerQuincena, leerUno } from "@/lib/datos/leer";
import type { CreditoCompleto } from "@/lib/datos/tipos";
import { pesos } from "@/lib/dinero";
import { dia, mesYAnio, sumarMeses } from "@/lib/fechas";
import { resumenInicio } from "@/lib/inicio";

export const metadata: Metadata = { title: "Crédito" };
const TODAS = { href: "/tarjetas", a: "Tarjetas" };
const QUE_FUE: Record<CreditoCompleto["movimientos"][number]["tipo"], string> = {
  inicial: "Lo que debías al empezar",
  interes: "Intereses",
  abono: "Pago",
  ajuste: "Ajuste",
};

export default async function UnCredito({ params }: PageProps<"/tarjetas/credito/[id]">) {
  const q = await leerQuincena();
  const c = await leerUno<CreditoCompleto>("credito", (await params).id);
  if (!c) return <YaNoEsta {...TODAS} />;

  const pareja = q.pareja.nombre;
  const filas = resumenInicio(q).filas.filter((f) => f.pendientes.some((p) => p.tipo === "credito" && p.id === c.id));
  const plan = proyectar(c);
  // Si el de este mes ya pasó o ya se pagó, el primero es el del mes que entra.
  const primero = filas.length > 0 || q.hoy < `${q.hoy.slice(0, 7)}-${c.dia_pago}` ? 0 : 1;
  const paga = { yo: "Lo pagas tú.", otro: `Lo paga ${pareja}.`, cada_quien: "Cada quien paga su parte." }[c.paga];

  return (
    <>
      <Portada>
        <Volver {...TODAS} />
        <h1 className="mt-1 text-titulo leading-tight font-semibold">{c.nombre}</h1>
        <p className="mt-5 text-lg text-suave">{c.de === "dos" ? "Deben" : "Debes"}</p>
        <p className="mt-1 text-cifra">{pesos(c.saldo)}</p>
        {c.de === "dos" && (
          <p className="mt-3 text-suave">
            <span>Tu parte es {pesos(c.mi_saldo)}.</span> {paga}
          </p>
        )}
        <p className="mt-3">
          {plan
            ? `Pagando ${pesos(c.cuota)} al mes terminas en ${plan.meses} ${plan.meses === 1 ? "mes" : "meses"}, en ${mesYAnio(sumarMeses(q.hoy, plan.meses - 1 + primero))}${plan.intereses > 0 ? `, y pagas ${pesos(plan.intereses)} de intereses` : ""}.`
            : `Con ${pesos(c.cuota)} al mes no baja: los intereses son más que lo que pagas.`}
        </p>
        <div className="mt-5 flex flex-wrap gap-3">
          <AbonarCredito c={c} />
          {c.paga !== "otro" && <BotonCredito c={c} />}
        </div>
      </Portada>

      {filas.length > 0 && (
        <section aria-labelledby="toca" className="mt-9">
          <h2 id="toca" className="text-xl font-semibold">
            Toca pagar en esta quincena
          </h2>
          <ul className="mt-2 divide-y divide-linea">
            {filas.map((f) => (
              <FilaPago key={`${f.clave}-${f.monto}`} fila={f} periodo={q.fin} pareja={pareja} />
            ))}
          </ul>
        </section>
      )}

      <Detalles titulo="Pagos e intereses">
        <ul className="divide-y divide-linea">
          {c.movimientos.map((m) => (
            <li key={m.id} className="flex justify-between gap-3 py-3">
              <span>
                <span className="block font-medium">{m.tipo === "abono" && !m.mio && c.de === "dos" ? `Pago de ${pareja}` : QUE_FUE[m.tipo]}</span>
                <span className="text-suave">{dia(m.fecha)}</span>
              </span>
              <span className="whitespace-nowrap">{pesos(m.baja ? -m.monto : m.monto)}</span>
            </li>
          ))}
        </ul>
      </Detalles>
    </>
  );
}
