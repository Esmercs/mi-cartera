// Guarda y enseña los comprobantes de las pruebas en una carpeta temporal. Fuera de ellas no existe.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { modoDePrueba } from "@/lib/datos/modo";

const CARPETA = join(tmpdir(), "nq-comprobantes");
const TIPOS: Record<string, string> = { pdf: "application/pdf", jpg: "image/jpeg", png: "image/png", webp: "image/webp" };
const NO_ESTA = () => new Response(null, { status: 404 });

function nombreDe(request: Request) {
  const nombre = new URL(request.url).searchParams.get("nombre") ?? "";
  return process.env.NODE_ENV !== "production" && modoDePrueba() && /^[\w-]+\.\w+$/.test(nombre) ? nombre : null;
}

export async function PUT(request: Request) {
  const nombre = nombreDe(request);
  if (!nombre) return NO_ESTA();
  await mkdir(CARPETA, { recursive: true });
  await writeFile(join(CARPETA, nombre), Buffer.from(await request.arrayBuffer()));
  return new Response(null, { status: 200 });
}

export async function GET(request: Request) {
  const nombre = nombreDe(request);
  const archivo = nombre && (await readFile(join(CARPETA, nombre)).catch(() => null));
  if (!archivo) return NO_ESTA();
  return new Response(new Uint8Array(archivo), { headers: { "content-type": TIPOS[nombre.split(".")[1]] ?? "application/octet-stream" } });
}
