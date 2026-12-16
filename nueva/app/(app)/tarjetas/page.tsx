import { Banknote, ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { CREDITO, Icono, TARJETA } from "@/componentes/icono";
import { Portada, Titulo } from "@/componentes/portada";
import { BotonCredito } from "@/componentes/tarjetas/credito";
import { BotonTarjeta } from "@/componentes/tarjetas/hoja-tarjeta";
import { UsoDelLimite } from "@/componentes/tarjetas/uso";
import { ponerAlDia } from "@/lib/datos/leer";
import { llamar } from "@/lib/datos/llamar";
import type { Credito, Tarjeta } from "@/lib/datos/tipos";
import { centavos, pesos, suma } from "@/lib/dinero";

export const metadata: Metadata = { title: "Tarjetas" };

const RENGLON = "flex items-start gap-3 py-4";
const FLECHA = <ChevronRight aria-hidden className="-mr-1 mt-0.5 size-5 shrink-0 text-suave" />;

function LineaTarjeta({ t }: { t: Tarjeta }) {
  const aparte = centavos(t.toca - t.vencido);
  return (
    <li>
      <Link href={`/tarjetas/${t.id ?? "sin-tarjeta"}`} className={RENGLON}>
        <Icono de={t.tipo === "efectivo" || !t.id ? Banknote : TARJETA} grupo={t.saldo > 0 ? "deudas" : undefined} />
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
          {t.activa && t.tipo === "credito" && t.limite > 0 && <UsoDelLimite t={t} />}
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
  const toca = suma(tarjetas.map((t) => t.toca));

  return (
    <>
      <Portada>
        <Titulo>Tarjetas</Titulo>
        {conDeuda.length > 0 ? (
          <>
            <p className="mt-5 text-lg text-suave">Debes en tarjetas</p>
            <p className="mt-1 text-cifra">{pesos(suma(conDeuda.map((t) => t.saldo)))}</p>
            {toca > 0 && <p className="mt-3 text-lg">{pesos(toca)} tocan en esta quincena.</p>}
          </>
        ) : (
          <p className="mt-4">Agrega tu tarjeta de crédito para ver cuánto debes y cuándo toca pagar.</p>
        )}
      </Portada>
      {conDeuda.length > 0 && (
        <ul aria-label="Con deuda" className="divide-y divide-linea">
          {conDeuda.map((t) => (
            <LineaTarjeta key={t.id} t={t} />
          ))}
        </ul>
      )}
      {demas.length > 0 && (
        <ul aria-label="Débito" className="divide-y divide-linea border-t border-linea">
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
          <ul className="mt-1 divide-y divide-linea">
            {creditos.map((c) => (
              <li key={c.id}>
                <Link href={`/tarjetas/credito/${c.id}`} className={RENGLON}>
                  <Icono de={CREDITO} grupo="deudas" />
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
