import "server-only";
import { clienteServidor } from "@/lib/supabase/servidor";
import { modoDePrueba } from "./modo";

const ALMACEN = "comprobantes";
const EXTENSIONES: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "image/heif": "heif",
};

/** Dónde guardar un archivo nuevo, y una dirección que sirve una vez para mandarlo. */
export async function prepararSubida(tipo: string): Promise<{ ruta: string; url: string } | null> {
  const extension = EXTENSIONES[tipo];
  if (!extension) return null;
  const nombre = `${crypto.randomUUID()}.${extension}`;
  if (process.env.NODE_ENV !== "production" && modoDePrueba()) {
    return { ruta: nombre, url: `/comprobante/prueba?nombre=${nombre}` };
  }
  const supabase = await clienteServidor();
  const { data: sesion } = await supabase.auth.getClaims();
  if (!sesion) return null;
  // Cada quien solo puede escribir en la carpeta con su identificador.
  const ruta = `${sesion.claims.sub}/${nombre}`;
  const { data, error } = await supabase.storage.from(ALMACEN).createSignedUploadUrl(ruta);
  if (error) throw error;
  return { ruta, url: data.signedUrl };
}

/** Una dirección que dura un minuto. Si no es mío ni de un proyecto de los dos, el almacén la niega. */
export async function direccionDe(ruta: string): Promise<string | null> {
  if (process.env.NODE_ENV !== "production" && modoDePrueba()) return `/comprobante/prueba?nombre=${ruta}`;
  const supabase = await clienteServidor();
  const { data } = await supabase.storage.from(ALMACEN).createSignedUrl(ruta, 60);
  return data?.signedUrl ?? null;
}
