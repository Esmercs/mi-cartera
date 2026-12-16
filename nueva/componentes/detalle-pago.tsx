"use client";

import { usePathname } from "next/navigation";
import Link from "next/link";
import { useState } from "react";
import { cerrarVencidoAccion, pagarAccion } from "@/app/acciones";
import type { Pendiente } from "@/lib/datos/tipos";
import { centavos, leerMonto, pesos } from "@/lib/dinero";
import { dia } from "@/lib/fechas";
import { filaDe, repartirPago, type Fila } from "@/lib/inicio";
import { useAviso } from "./aviso";
import { Circulo } from "./circulo";
import { Boton, Campo, Opcion } from "./controles";
import { Hoja } from "./hoja";
import { dibujoDe, Icono } from "./icono";
import { useAccion } from "./usar-accion";
import { usePagarTodo } from "./usar-pagar";

const QUE_ES: Record<Pendiente["tipo"], string> = {
  cuota: "Compra",
  fijo: "Se repite",
  credito: "Crédito",
  futuro: "Lo apuntaste para estas fechas",
};
const deQueEs = (p: Pendiente) =>
  p.cuotas ? `Pago ${p.cuota} de ${p.cuotas}` : p.tipo === "fijo" && p.tarjeta ? `Se repite, con ${p.tarjeta}` : QUE_ES[p.tipo];

function Parte({ p, pareja }: { p: Pendiente; pareja: string }) {
  return (
    <p className="text-suave">
      {deQueEs(p)}.{" "}
      {p.vencido ? (
        <strong className="font-semibold text-alerta">Vencido desde el {dia(p.vence)}.</strong>
      ) : (
        `Toca el ${dia(p.vence)}.`
      )}
      {p.parte_otro > 0 && ` Incluye ${pesos(p.parte_otro)} de ${pareja}.`}
    </p>
  );
}

/** Para ver o cambiar de dónde sale, si no es la pantalla en la que ya está. */
function VerMas({ fila }: { fila: Fila }) {
  const aqui = usePathname();
  const [p] = fila.pendientes;
  const [href, texto] = fila.tarjeta
    ? [`/tarjetas/${p.card_id}`, `Ver todo lo de ${fila.titulo}`]
    : p.tipo === "credito"
      ? [`/tarjetas/credito/${p.id}`, "Ver el crédito"]
      : p.tipo === "fijo"
        ? ["/fijos", "Ver en Gastos fijos"]
        : ["", ""];
  if (!href || href === aqui) return null;
  return (
    <Link href={href} className="mt-3 flex min-h-12 items-center justify-center font-medium text-acento underline underline-offset-4">
      {texto}
    </Link>
  );
}

function YaPagado({ p, onListo }: { p: Pendiente; onListo: () => void }) {
  const avisar = useAviso();
  const { correr, error, ocupado } = useAccion(cerrarVencidoAccion);
  return (
    <>
      <Boton
        variante="texto"
        className="w-full"
        ocupado={ocupado}
        onClick={() =>
          correr({ tipo: p.tipo, id: p.id, cubre: p.cubre }, (r) => {
            if (!r.ok) return;
            avisar({ texto: `Cerrado: ${p.concepto}`, deshacer: r.op });
            onListo();
          })
        }
      >
        Ya lo había pagado
      </Boton>
      {error && <p role="alert">{error}</p>}
    </>
  );
}

function UnaDeLaTarjeta({ p, periodo, pareja, onListo }: { p: Pendiente; periodo: string; pareja: string; onListo: () => void }) {
  const fila = filaDe(p);
  const { marcado, pagar } = usePagarTodo({ fila, periodo }, onListo);
  return (
    <li className="flex items-center gap-1">
      <Icono de={dibujoDe(p.categoria, p.concepto)} grupo={p.grupo} className="mr-2 self-start mt-3" />
      <div className="min-w-0 flex-1 py-3">
        <p className="flex justify-between gap-3 font-medium">
          <span className="min-w-0">{p.concepto}</span>
          <span className="whitespace-nowrap">{pesos(p.monto)}</span>
        </p>
        <Parte p={p} pareja={pareja} />
      </div>
      <Circulo nombre={`Pagar ${p.concepto}, ${pesos(p.monto)}`} marcado={marcado} onClick={pagar} />
    </li>
  );
}

export function DetallePago({
  fila,
  periodo,
  pareja,
  onCerrar,
}: {
  fila: Fila;
  periodo: string;
  pareja: string;
  onCerrar: () => void;
}) {
  const avisar = useAviso();
  const { correr, ocupado, error } = useAccion(pagarAccion);
  const [texto, setTexto] = useState(String(fila.monto));
  const [pct] = useState(() => fila.parteOtro / fila.monto);
  const [unico] = fila.pendientes;
  const esUno = !fila.tarjeta || fila.pendientes.length === 1;
  const puedeVariar = esUno && (unico.variable || !unico.card_id);
  const [esTotal, setEsTotal] = useState(unico.tipo !== "credito");
  const [faltaMonto, setFaltaMonto] = useState("");

  const monto = leerMonto(texto);
  const menos = monto !== null && monto < fila.monto;
  const mas = monto !== null && monto > fila.monto;
  const deOtro = monto !== null && fila.parteOtro > 0 ? ` A ${pareja} le tocan ${pesos(centavos(monto * pct))}.` : "";

  function pagar() {
    if (monto === null) return setFaltaMonto(texto.trim() ? "Escribe el monto así: 1,250.50" : "Escribe cuánto pagaste.");
    correr({ periodo, ...repartirPago(fila, monto, esTotal) }, (r) => {
      if (!r.ok) return;
      avisar({ texto: `Pagado: ${fila.titulo}`, deshacer: r.op });
      onCerrar();
    });
  }

  return (
    <Hoja titulo={fila.titulo} onCerrar={onCerrar}>
      {fila.tarjeta ? (
        <ul className="mt-2 divide-y divide-linea border-y border-linea">
          {fila.pendientes.map((p) => (
            <UnaDeLaTarjeta key={`${p.id}-${p.cubre}`} p={p} periodo={periodo} pareja={pareja} onListo={onCerrar} />
          ))}
        </ul>
      ) : (
        <Parte p={unico} pareja={pareja} />
      )}

      <form
        noValidate
        className="mt-5 flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          pagar();
        }}
      >
        <Campo
          etiqueta="¿Cuánto pagaste?"
          inputMode="decimal"
          autoComplete="off"
          value={texto}
          error={faltaMonto || undefined}
          onFocus={(e) => e.target.select()}
          onChange={(e) => {
            setTexto(e.target.value);
            setFaltaMonto("");
          }}
        />

        {puedeVariar && menos && (
          <fieldset className="flex flex-col gap-2">
            <legend className="sr-only">¿Quedó pagado?</legend>
            <Opcion name="total" checked={esTotal} onChange={() => setEsTotal(true)} nota={deOtro.trim()}>
              Este fue el total
            </Opcion>
            <Opcion
              name="total"
              checked={!esTotal}
              onChange={() => setEsTotal(false)}
              nota={`Quedan ${pesos(centavos(fila.monto - monto))} por pagar.`}
            >
              Falta una parte
            </Opcion>
          </fieldset>
        )}
        {puedeVariar && mas && <p>Este fue el total.{deOtro}</p>}
        {!puedeVariar && menos && <p>Quedan {pesos(centavos(fila.monto - monto))} por pagar.</p>}
        {!puedeVariar && mas && (
          <p>
            Los {pesos(centavos(monto - fila.monto))} de más se abonan a {unico.tarjeta}.
          </p>
        )}

        {error && <p role="alert">{error}</p>}
        <Boton type="submit" ocupado={ocupado}>
          {ocupado ? "Guardando…" : monto === null ? "Pagar" : `Pagar ${pesos(monto)}`}
        </Boton>
      </form>
      {esUno && unico.vencido && (
        <div className="mt-2">
          <YaPagado p={unico} onListo={onCerrar} />
        </div>
      )}
      <VerMas fila={fila} />
    </Hoja>
  );
}
