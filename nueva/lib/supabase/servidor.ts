import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

/** Uno por petición: lleva la sesión de quien la hizo. */
export async function clienteServidor() {
  const galletas = await cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => galletas.getAll(),
      setAll(nuevas) {
        try {
          for (const { name, value, options } of nuevas) galletas.set(name, value, options);
        } catch {
          // Una página no puede escribir cookies. proxy.ts ya renovó la sesión antes.
        }
      },
    },
  });
}
