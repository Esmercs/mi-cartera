import { NextResponse } from "next/server";
import { direccionDe } from "@/lib/datos/comprobantes";
import { llamar } from "@/lib/datos/llamar";
import type { Proyecto } from "@/lib/datos/tipos";

/** El comprobante de un abono que puedo ver. */
export async function GET(request: Request, { params }: RouteContext<"/comprobante/[id]">) {
  const { id } = await params;
  const proyectos = await llamar<Proyecto[]>("proyectos");
  const abono = proyectos.flatMap((p) => p.abonos).find((a) => a.id === id);
  const url = abono?.comprobante && (await direccionDe(abono.comprobante));
  if (!url) return new Response("Ese comprobante ya no está.", { status: 404 });
  return NextResponse.redirect(new URL(url, request.url));
}
