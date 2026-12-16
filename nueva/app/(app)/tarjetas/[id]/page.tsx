import { ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Detalles } from "@/componentes/detalles";
import { FilaPago } from "@/componentes/fila-pago";
import { dibujoDe, Icono } from "@/componentes/icono";
import { Portada } from "@/componentes/portada";
import { AjustarSaldo } from "@/componentes/tarjetas/ajustar-saldo";
import { LineaCompra } from "@/componentes/tarjetas/compra";
import { BotonTarjeta } from "@/componentes/tarjetas/hoja-tarjeta";
import { UsoDelLimite } from "@/componentes/tarjetas/uso";
import { Volver, YaNoEsta } from "@/componentes/volver";
import { leerQuincena, leerUno } from "@/lib/datos/leer";
import type { TarjetaCompleta } from "@/lib/datos/tipos";
import { pesos } from "@/lib/dinero";
import { resumenInicio } from "@/lib/inicio";

export const metadata: Metadata = { title: "Tarjeta" };
const TODAS = { href: "/tarjetas", a: "Tarjetas" };

export default async function UnaTarjeta({ params }: PageProps<"/tarjetas/[id]">) {
  const { id } = await params;
  const q = await leerQuincena();
  const t = await leerUno<TarjetaCompleta>("tarjeta", id === "sin-tarjeta" ? null : id);
  if (!t) return <YaNoEsta {...TODAS} />;

  const pareja = q.pareja.nombre;
  const filas = resumenInicio(q).filas.filter((f) =>
    f.pendientes.some((p) => p.card_id === t.id && (t.id !== null || p.tipo === "cuota")),
  );
  return (
    <>
      <Portada>
        <Volver {...TODAS} />
        <h1 className="mt-1 text-titulo leading-tight font-semibold">
          {t.nombre} {t.ultimos && <span className="font-normal text-suave">{t.ultimos}</span>}
        </h1>
        <p className="mt-5 text-lg text-suave">Debes</p>
        <p className="mt-1 text-cifra">{pesos(t.saldo)}</p>
        {t.activa && t.limite > 0 && t.tipo === "credito" && <UsoDelLimite t={t} />}
        {t.id && t.activa && (
          <div className="mt-5 flex flex-wrap gap-3">
            <AjustarSaldo id={t.id} saldo={t.saldo} />
            <BotonTarjeta t={t} />
          </div>
        )}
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

      <section aria-labelledby="debes" className="mt-9">
        <h2 id="debes" className="text-xl font-semibold">
          Lo que debes
        </h2>
        {t.compras.length + t.sueltas.length > 0 ? (
          <ul className="mt-2 divide-y divide-linea">
            {t.compras.map((c) => (
              <LineaCompra key={c.id} c={c} hoy={q.hoy} />
            ))}
            {t.sueltas.map((s) => (
              <li key={s.id}>
                <Link href={`/nosotros/deuda/${s.id}`} className="flex items-start gap-3 py-3">
                  <Icono de={dibujoDe(null, s.concepto)} grupo="deudas" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-lg font-medium">{s.concepto}</span>
                    <span className="block text-suave">Lo debe {pareja}, con tu tarjeta.</span>
                  </span>
                  <span className="text-lg whitespace-nowrap">{pesos(s.resta)}</span>
                  <ChevronRight aria-hidden className="mt-0.5 size-5 shrink-0 text-suave" />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-suave">No debes nada en esta tarjeta.</p>
        )}
      </section>

      {t.pagadas.length > 0 && (
        <Detalles titulo="Ya pagadas">
          <ul className="divide-y divide-linea">
            {t.pagadas.map((c) => (
              <LineaCompra key={c.id} c={{ ...c, mia: false }} hoy={q.hoy} />
            ))}
          </ul>
        </Detalles>
      )}
    </>
  );
}
