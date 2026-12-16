import { ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { BotonCredito } from "@/componentes/tarjetas/credito";
import { BotonTarjeta } from "@/componentes/tarjetas/hoja-tarjeta";
import { ponerAlDia } from "@/lib/datos/leer";
import { llamar } from "@/lib/datos/llamar";
import type { Credito, Tarjeta } from "@/lib/datos/tipos";
import { centavos, pesos, suma } from "@/lib/dinero";

export const metadata: Metadata = { title: "Tarjetas" };

const RENGLON = "flex items-start gap-2 py-3.5";
const FLECHA = <ChevronRight aria-hidden className="mt-0.5 size-5 shrink-0 text-suave" />;

function LineaTarjeta({ t }: { t: Tarjeta }) {
  const aparte = centavos(t.toca - t.vencido);
  return (
    <li>
      <Link href={`/tarjetas/${t.id ?? "sin-tarjeta"}`} className={RENGLON}>
        <span className="min-w-0 flex-1">
          <span className="flex justify-between gap-3 text-lg">
            <span className="font-medium">
              {t.nombre} {t.ultimos && <span className="font-normal text-suave">{t.ultimos}</span>}
            </span>
            {(t.tipo === "credito" || t.saldo !== 0) && <span className="whitespace-nowrap">{pesos(t.saldo)}</span>}
          </span>
          {t.vencido > 0 && <span className="block font-semibold text-alerta">{pesos(t.vencido)} vencidos</span>}
          {aparte > 0 && <span className="block">Toca pagar {pesos(aparte)} en esta quincena</span>}
          {!t.activa && t.id && <span className="block text-suave">La quitaste, pero todavía debes esto.</span>}
          {t.activa && t.tipo === "credito" && t.limite > 0 && (
            <span className="block text-suave">
              {t.saldo > t.limite
                ? `Te pasaste ${pesos(t.saldo - t.limite)} del límite`
                : `Te quedan ${pesos(t.limite - t.saldo)} de ${pesos(t.limite)}`}
            </span>
          )}
        </span>
        {FLECHA}
      </Link>
    </li>
  );
}

export default async function Tarjetas() {
  await ponerAlDia();
  const { tarjetas, creditos } = await llamar<{ tarjetas: Tarjeta[]; creditos: Credito[] }>("tarjetas");
  const conDeuda = tarjetas.filter((t) => t.tipo === "credito" || t.saldo !== 0);
  const demas = tarjetas.filter((t) => !conDeuda.includes(t));

  return (
    <>
      <h1 className="text-titulo leading-tight font-semibold">Tarjetas</h1>
      {conDeuda.length > 0 ? (
        <>
          <p className="mt-6 text-lg text-suave">Debes en tarjetas</p>
          <p className="mt-1 text-cifra">{pesos(suma(conDeuda.map((t) => t.saldo)))}</p>
          <ul className="mt-6 divide-y divide-linea border-y border-linea">
            {conDeuda.map((t) => (
              <LineaTarjeta key={t.id} t={t} />
            ))}
          </ul>
        </>
      ) : (
        <p className="mt-4">Agrega tu tarjeta de crédito para ver cuánto debes y cuándo toca pagar.</p>
      )}
      {demas.length > 0 && (
        <ul aria-label="Débito" className="divide-y divide-linea border-b border-linea">
          {demas.map((t) => (
            <LineaTarjeta key={t.id} t={t} />
          ))}
        </ul>
      )}
      <div className="mt-5">
        <BotonTarjeta />
      </div>

      <section aria-labelledby="creditos" className="mt-11">
        <h2 id="creditos" className="text-xl font-semibold">
          Créditos
        </h2>
        {creditos.length > 0 ? (
          <ul className="mt-2 divide-y divide-linea border-y border-linea">
            {creditos.map((c) => (
              <li key={c.id}>
                <Link href={`/tarjetas/credito/${c.id}`} className={RENGLON}>
                  <span className="min-w-0 flex-1">
                    <span className="block text-lg font-medium">{c.nombre}</span>
                    <span className="block text-suave">
                      {pesos(c.cuota)} al mes, {c.dia_pago === 30 ? "a fin de mes" : "el 15"}
                      {c.de === "dos" && ". De los dos"}
                    </span>
                  </span>
                  <span className="text-lg whitespace-nowrap">{pesos(c.saldo)}</span>
                  {FLECHA}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-suave">El del coche, un préstamo: lo que se paga cada mes hasta terminar.</p>
        )}
        <div className="mt-5">
          <BotonCredito />
        </div>
      </section>
    </>
  );
}
