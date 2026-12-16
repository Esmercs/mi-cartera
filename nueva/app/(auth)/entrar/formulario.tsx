"use client";

import { useActionState } from "react";
import { Boton, Campo } from "@/componentes/controles";
import { entrar } from "../acciones";

export function Formulario() {
  const [estado, accion, enviando] = useActionState(entrar, { correo: "", mensaje: "" });
  return (
    <form action={accion} className="flex flex-col gap-5">
      <Campo
        etiqueta="Correo"
        name="correo"
        type="email"
        autoComplete="username"
        autoCapitalize="none"
        required
        defaultValue={estado.correo}
      />
      <Campo etiqueta="Contraseña" name="contrasena" type="password" autoComplete="current-password" required />
      <p role="alert" className="empty:hidden">
        {estado.mensaje}
      </p>
      <Boton type="submit" ocupado={enviando}>
        {enviando ? "Entrando…" : "Entrar"}
      </Boton>
    </form>
  );
}
