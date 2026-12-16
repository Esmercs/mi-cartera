import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { CambiarDeuda } from "@/componentes/deuda";
import { Volver, YaNoEsta } from "@/componentes/volver";
import { leerOpciones, leerUno } from "@/lib/datos/leer";
import type { Deuda } from "@/lib/datos/tipos";

export const metadata: Metadata = { title: "Deuda" };
const NOSOTROS = { href: "/nosotros", a: "Nosotros" };

export default async function UnaDeuda({ params }: PageProps<"/nosotros/deuda/[id]">) {
  const [d, { pareja }] = await Promise.all([leerUno<Deuda>("deuda", (await params).id), leerOpciones()]);
  if (!d) return <YaNoEsta {...NOSOTROS} />;
  // Si viene de una compra, se cambia la compra y la deuda la sigue.
  if (d.compra) redirect(`/tarjetas/${d.compra.card_id ?? "sin-tarjeta"}`);
  return (
    <>
      <Volver {...NOSOTROS} />
      <h1 className="mt-1 text-titulo leading-tight font-semibold">{d.concepto}</h1>
      <p className="mt-1 text-suave">
        {pareja.nombre} te lo debe
        {d.cuotas ? `, en ${d.cuotas} pagos. Lleva ${d.pagadas}.` : "."}
      </p>
      <CambiarDeuda d={d} pareja={pareja.nombre} />
    </>
  );
}
