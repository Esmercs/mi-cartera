"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { modoDePrueba } from "@/lib/datos/modo";
import { COOKIE_DE_PRUEBA, esPersona } from "@/lib/datos/personas";
import { mensajeDeAcceso } from "@/lib/errores-acceso";
import { clienteServidor } from "@/lib/supabase/servidor";

export interface EstadoEntrar {
  correo: string;
  mensaje: string;
}

export async function entrar(_: EstadoEntrar, datos: FormData): Promise<EstadoEntrar> {
  const correo = String(datos.get("correo") ?? "").trim();
  const contrasena = String(datos.get("contrasena") ?? "");
  if (!correo || !contrasena) return { correo, mensaje: "Escribe tu correo y tu contraseña." };
  if (modoDePrueba()) return { correo, mensaje: "Es una prueba: entra con los botones de abajo." };

  const supabase = await clienteServidor();
  const { error } = await supabase.auth.signInWithPassword({ email: correo, password: contrasena });
  if (error) return { correo, mensaje: mensajeDeAcceso(error) };
  redirect("/");
}

export async function salir() {
  if (modoDePrueba()) (await cookies()).delete(COOKIE_DE_PRUEBA);
  else await (await clienteServidor()).auth.signOut({ scope: "local" });
  redirect("/entrar");
}

/** Solo con la base de prueba: entra como una de las personas inventadas. */
export async function entrarDePrueba(datos: FormData) {
  const quien = datos.get("quien");
  if (!modoDePrueba() || !esPersona(quien)) throw new Error("Solo en modo de prueba.");
  (await cookies()).set(COOKIE_DE_PRUEBA, quien, { httpOnly: true, sameSite: "lax", path: "/" });
  redirect("/");
}
