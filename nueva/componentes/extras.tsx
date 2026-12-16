"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { deshacerAccion } from "@/app/acciones";
import type { Extra } from "@/lib/datos/tipos";
import { pesos } from "@/lib/dinero";
import { dia } from "@/lib/fechas";
import { useAviso } from "./aviso";
import { Boton } from "./controles";
import { Hoja } from "./hoja";
import { dibujoDe, Icono } from "./icono";
import { useRegistrar } from "./marco";
import { useAccion } from "./usar-accion";

/** Para algo que no estaba en los planes de esa quincena, haya pasado ya o todavía no. */
export function AgregarExtra({ fin }: { fin: string }) {
  const registrar = useRegistrar();
  return (
    <button
      type="button"
      onClick={() => registrar({ quincena: fin })}
      className="flex min-h-16 cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-acento px-3 text-lg font-semibold text-acento active:opacity-80"
    >
      <Plus aria-hidden className="size-5 shrink-0" strokeWidth={2.6} />
      Gasto extra
    </button>
  );
}

function cuando(e: Extra) {
  const con = e.tarjeta ? `, con ${e.tarjeta}` : "";
  if (!e.se_paga) return `${dia(e.fecha)}${con}`;
  if (e.se_paga === e.fecha) return `Para el ${dia(e.fecha)}${con}`;
  return `${dia(e.fecha)}${con}. ${e.meses > 1 ? `En ${e.meses} pagos, sigue el` : "Se paga el"} ${dia(e.se_paga)}`;
}

function DetalleExtra({ e, op, onCerrar }: { e: Extra; op: string; onCerrar: () => void }) {
  const registrar = useRegistrar();
  const avisar = useAviso();
  const [preguntando, setPreguntando] = useState(false);
  const { correr, ocupado, error } = useAccion((_, o: string) => deshacerAccion(o));
  return (
    <Hoja titulo={e.concepto} onCerrar={onCerrar}>
      <p className="text-titulo leading-tight font-semibold">{pesos(e.monto)}</p>
      <p className="mt-1 text-suave">
        {cuando(e)}.{e.mi_parte !== e.monto && ` Tu parte son ${pesos(e.mi_parte)}.`}
      </p>
      {error && (
        <p role="alert" className="mt-4">
          {error}
        </p>
      )}
      <div className="mt-6 grid grid-cols-2 gap-3">
        {preguntando ? (
          <>
            <Boton
              ocupado={ocupado}
              onClick={() =>
                correr(op, (r) => {
                  if (!r.ok) return;
                  avisar({ texto: `Borrado: ${e.concepto}` });
                  onCerrar();
                })
              }
            >
              Sí, borrar
            </Boton>
            <Boton variante="borde" onClick={() => setPreguntando(false)}>
              No
            </Boton>
          </>
        ) : (
          <>
            <Boton
              variante="borde"
              onClick={() => {
                onCerrar();
                registrar({ inicial: e.registro!, corrige: op });
              }}
            >
              Corregir
            </Boton>
            <Boton variante="borde" onClick={() => setPreguntando(true)}>
              Borrar
            </Boton>
          </>
        )}
      </div>
    </Hoja>
  );
}

const TOQUE = "cursor-pointer text-left text-lg font-medium after:absolute after:inset-0";

function Linea({ e }: { e: Extra }) {
  const [abierta, setAbierta] = useState(false);
  const { op } = e;
  return (
    <li className="relative flex min-h-16 items-center gap-3 py-2.5">
      <Icono de={dibujoDe(e.categoria, e.concepto)} grupo={e.categoria === "inversiones" ? "ahorro" : e.meses > 1 ? "deudas" : "gastos"} />
      <div className="min-w-0 flex-1">
        {op && e.registro ? (
          <button type="button" onClick={() => setAbierta(true)} className={TOQUE}>
            {e.concepto}
          </button>
        ) : e.card_id ? (
          <Link href={`/tarjetas/${e.card_id}`} className={TOQUE}>
            {e.concepto}
          </Link>
        ) : (
          <p className="text-lg font-medium">{e.concepto}</p>
        )}
        <p className="text-suave">
          {cuando(e)}
          {e.mi_parte !== e.monto && <span className="block">Tu parte: {pesos(e.mi_parte)}</span>}
        </p>
      </div>
      <span className="self-start pt-0.5 text-lg font-medium whitespace-nowrap">{pesos(e.monto)}</span>
      {abierta && op && <DetalleExtra e={e} op={op} onCerrar={() => setAbierta(false)} />}
    </li>
  );
}

export function GastosExtra({ extras }: { extras: Extra[] }) {
  if (!extras.length) return null;
  return (
    <section aria-labelledby="extras" className="mt-9">
      <h2 id="extras" className="text-xl font-semibold">
        Gastos extra
      </h2>
      <ul className="mt-1 divide-y divide-linea">
        {extras.map((e) => (
          <Linea key={e.id} e={e} />
        ))}
      </ul>
    </section>
  );
}
