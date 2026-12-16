import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { modoDePrueba } from "./lib/datos/modo";
import { COOKIE_DE_PRUEBA, esPersona } from "./lib/datos/personas";

// Renueva la sesión y manda a /entrar a quien no la tiene. Qué puede ver cada quien lo decide
// la base, no esto.
export async function proxy(request: NextRequest) {
  let respuesta = NextResponse.next({ request });

  async function haySesion() {
    if (modoDePrueba()) return esPersona(request.cookies.get(COOKIE_DE_PRUEBA)?.value);
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll: () => request.cookies.getAll(),
          setAll(nuevas, encabezados) {
            for (const { name, value } of nuevas) request.cookies.set(name, value);
            respuesta = NextResponse.next({ request });
            for (const { name, value, options } of nuevas) respuesta.cookies.set(name, value, options);
            for (const [k, v] of Object.entries(encabezados)) respuesta.headers.set(k, v);
          },
        },
      },
    );
    const { data } = await supabase.auth.getClaims();
    return Boolean(data?.claims);
  }

  const dentro = await haySesion();
  const enEntrar = request.nextUrl.pathname === "/entrar";
  if (dentro !== enEntrar) return respuesta;

  const ida = NextResponse.redirect(new URL(dentro ? "/" : "/entrar", request.url));
  for (const galleta of respuesta.cookies.getAll()) ida.cookies.set(galleta);
  return ida;
}

export const config = {
  // Todo menos los archivos (llevan punto), lo de Next y el aviso diario.
  matcher: ["/((?!_next/|api/keep-alive|.*\\.).*)"],
};
