import type { Metadata } from "next";
import { AgregarFijo, LineaFijo } from "@/componentes/fijo";
import { Portada, Titulo } from "@/componentes/portada";
import { leerOpciones, ponerAlDia } from "@/lib/datos/leer";
import { llamar } from "@/lib/datos/llamar";
import type { Fijo } from "@/lib/datos/tipos";
import { pesos, suma } from "@/lib/dinero";
import { alMes } from "@/lib/fijos";

export const metadata: Metadata = { title: "Gastos fijos" };

export default async function Fijos() {
  await ponerAlDia();
  const [fijos, { pareja }] = await Promise.all([llamar<Fijo[]>("fijos"), leerOpciones()]);
  const porMonto = [...fijos].sort((a, b) => b.monto - a.monto);
  const grupos = [
    ["De los dos", porMonto.filter((f) => f.de === "dos")],
    ["Tuyos", porMonto.filter((f) => f.de === "mio")],
  ] as const;

  return (
    <>
      <Portada>
        <Titulo>Gastos fijos</Titulo>
        {fijos.length > 0 ? (
          <>
            <p className="mt-6 text-lg text-suave">Te cuestan al mes</p>
            <p className="mt-1 text-cifra">{pesos(suma(fijos.map((f) => alMes(f, f.mi_parte))))}</p>
            <p className="mt-3 text-suave">Aquí se cuenta solo tu parte.</p>
          </>
        ) : (
          <p className="mt-4">Agrega la renta, la luz o lo que se repita, y saldrá solo cada quincena que toque.</p>
        )}
      </Portada>
      {grupos.map(
        ([titulo, lista]) =>
          lista.length > 0 && (
            <section key={titulo} aria-label={titulo} className="mt-9">
              <h2 className="text-xl font-semibold">
                {titulo}
              </h2>
              <ul className="mt-2 divide-y divide-linea">
                {lista.map((f) => (
                  <LineaFijo key={f.id} f={f} pareja={pareja.nombre} />
                ))}
              </ul>
            </section>
          ),
      )}
      <div className="mt-6">
        <AgregarFijo />
      </div>
    </>
  );
}
