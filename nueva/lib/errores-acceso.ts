// Copiado de lib/utils/login-error.ts, en la app anterior.
// Solo se culpa a la contraseña cuando Supabase lo confirma con su código.
// Todo lo demás cae en "no disponible": auth-js no reconoce todos los errores
// de infraestructura (un 526 llega sin status ni código), así que listarlos no basta.
export function mensajeDeAcceso(error: { code?: string }): string {
  switch (error.code) {
    case "invalid_credentials":
      return "Correo o contraseña incorrectos.";
    case "email_not_confirmed":
      return "Falta confirmar tu correo. Busca el mensaje de confirmación en tu bandeja de entrada.";
    default:
      return "El servicio no está disponible en este momento. Espera unos minutos y vuelve a intentar.";
  }
}
