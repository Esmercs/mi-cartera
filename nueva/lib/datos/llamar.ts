import "server-only";
import { cookies } from "next/headers";
import { clienteServidor } from "@/lib/supabase/servidor";
import { modoDePrueba } from "./modo";
import { COOKIE_DE_PRUEBA, esPersona } from "./personas";

/** Única vía a los datos: una función de la base, con la sesión de quien pregunta. */
export async function llamar<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const prueba = modoDePrueba();
  if (process.env.NODE_ENV !== "production" && prueba) {
    const { llamarLocal } = await import("./local");
    const quien = (await cookies()).get(COOKIE_DE_PRUEBA)?.value;
    return llamarLocal<T>(prueba, esPersona(quien) ? quien : undefined, fn, args);
  }
  const { data, error } = await (await clienteServidor()).rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}
