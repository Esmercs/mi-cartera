// Verificación de lib/utils/login-error.ts — sin red: el cliente real de
// Supabase recibe respuestas simuladas, para probar los errores tal como llegan.
// Correr: node --experimental-strip-types scripts/verify-login-error.mjs
import { createClient } from '@supabase/supabase-js'
import { loginErrorMessage } from '../lib/utils/login-error.ts'

const WRONG_PASSWORD = 'Correo o contraseña incorrectos.'
const NOT_CONFIRMED = 'Falta confirmar tu correo. Busca el mensaje de confirmación en tu bandeja de entrada.'
const UNAVAILABLE = 'El servicio no está disponible en este momento. Espera unos minutos y vuelve a intentar.'

let fails = 0
async function check(label, respond, expected) {
  const supabase = createClient('http://localhost:1', 'anon', {
    global: { fetch: async () => respond() },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { error } = await supabase.auth.signInWithPassword({ email: 'a@example.com', password: 'x' })
  const actual = loginErrorMessage(error)
  const ok = actual === expected
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${label}  →  ${error.name} ${error.status ?? '-'} ${error.code ?? '-'}  →  ${actual}${ok ? '' : ` (esperado: ${expected})`}`)
  if (!ok) fails++
}

const json = (status, body) => () =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const html = status => () =>
  new Response(`<html>error code: ${status}</html>`, { status, headers: { 'Content-Type': 'text/html' } })

await check('contraseña incorrecta', json(400, { error_code: 'invalid_credentials', msg: 'Invalid login credentials' }), WRONG_PASSWORD)
await check('correo sin confirmar', json(400, { error_code: 'email_not_confirmed', msg: 'Email not confirmed' }), NOT_CONFIRMED)
// 526 es lo que respondió Supabase al arrancar el 2026-12-15; auth-js no lo trata como error de red.
await check('526 con HTML', html(526), UNAVAILABLE)
await check('526 con JSON', json(526, { message: 'Invalid SSL certificate' }), UNAVAILABLE)
await check('503', html(503), UNAVAILABLE)
await check('demasiados intentos', json(429, { error_code: 'over_request_rate_limit', msg: 'Request rate limit reached' }), UNAVAILABLE)
console.error = () => {} // auth-js imprime el fallo de fetch; aquí es esperado
await check('sin conexión', () => { throw new TypeError('Failed to fetch') }, UNAVAILABLE)

console.log(fails === 0 ? '\nTODO PASA' : `\n${fails} FALLAS`)
process.exit(fails ? 1 : 0)
