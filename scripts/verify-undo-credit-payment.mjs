// Verificación de lib/utils/undo-credit-payment.ts — sin red.
// Correr: node --experimental-strip-types scripts/verify-undo-credit-payment.mjs
import { fakeDb } from './fake-supabase.mjs'
import {
  lastOwnPayment, undoCreditPayment, undoCreditOfPeriodPayment,
} from '../lib/utils/undo-credit-payment.ts'

let fails = 0
function check(label, actual, expected) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected)
  const ok = a === e
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${label}${ok ? '' : `\n         salió    ${a}\n         esperado ${e}`}`)
  if (!ok) fails++
}

const T = '2026-12-16T18:00:00.500000+00:00'
const abono = (extra = {}) => ({
  id: 'm1', credit_id: 'c1', kind: 'payment', amount: 1000, effective_date: '2026-12-16',
  accrual_month: null, created_by: 'yo', created_at: T, ...extra,
})
const interes = (id, month, extra = {}) => ({
  id, credit_id: 'c1', kind: 'interest', amount: 50, effective_date: `${month}-28`,
  accrual_month: `${month}-01`, created_by: null, created_at: `${month}-01T00:00:00+00:00`, ...extra,
})
const pago = (id, created_at, extra = {}) =>
  ({ id, concept: 'Préstamo', card_id: null, amount: 1000, created_at, ...extra })
const PAR = '2026-12-16T18:00:00.900000+00:00'
const base = (over = {}) => ({
  credits: [{ id: 'c1', name: 'Préstamo', is_active: true }],
  credit_movements: [abono()],
  period_payments: [pago('p1', PAR)],
  ...over,
})
const ids = rows => rows.map(r => r.id)

// ── ¿Cuál es mi último abono? ──
check('sin abonos', lastOwnPayment([interes('i', '2026-12')], 'c1', 'yo'), null)
check('el más reciente mío; ni el del otro, ni intereses, ni otro crédito', lastOwnPayment([
  abono({ id: 'viejo', created_at: '2026-11-15T00:00:00+00:00' }),
  abono({ id: 'mio' }),
  abono({ id: 'suyo', created_by: 'otro', created_at: '2026-12-17T00:00:00+00:00' }),
  abono({ id: 'ajeno', credit_id: 'c2', created_at: '2026-12-18T00:00:00+00:00' }),
  interes('i', '2026-12', { created_at: '2026-12-19T00:00:00+00:00' }),
], 'c1', 'yo')?.id, 'mio')

// ── Deshacer desde Tarjetas ──
{
  const { supabase, tables } = fakeDb(base({
    credit_movements: [abono(), abono({ id: 'm0', created_at: '2026-11-15T00:00:00+00:00' })],
    period_payments: [
      pago('p1', PAR),
      pago('mes-pasado', '2026-11-15T00:00:01+00:00'),
      pago('otro-concepto', PAR, { concept: 'Luz' }),
    ],
  }))
  check('responde ok', await undoCreditPayment(supabase, abono(), 'Préstamo'), { status: 'ok', interestStale: false, payment: 'removed' })
  check('solo se quita ese abono', ids(tables.credit_movements), ['m0'])
  check('y solo su pago en Inicio', ids(tables.period_payments), ['mes-pasado', 'otro-concepto'])
}
{
  const { supabase, tables } = fakeDb(base({
    credit_movements: [
      abono({ effective_date: '2026-10-15' }),
      interes('sep', '2026-09'), interes('oct', '2026-10'), interes('nov', '2026-11'), interes('dic', '2026-12'),
      interes('otro', '2026-12', { credit_id: 'c2' }),
    ],
  }))
  await undoCreditPayment(supabase, abono({ effective_date: '2026-10-15' }), 'Préstamo')
  check('se rehacen solo los intereses posteriores al mes del abono', ids(tables.credit_movements), ['sep', 'oct', 'otro'])
}
{
  const { supabase, tables } = fakeDb(base({ credits: [{ id: 'c1', name: 'Préstamo', is_active: false }] }))
  await undoCreditPayment(supabase, abono(), 'Préstamo')
  check('un crédito liquidado vuelve a quedar activo', tables.credits[0].is_active, true)
}
{
  const { supabase } = fakeDb(base({ period_payments: [pago('tarde', '2026-12-16T18:05:00+00:00')] }))
  check('sin pago que coincida lo dice en vez de adivinar',
    (await undoCreditPayment(supabase, abono(), 'Préstamo')).payment, 'not-found')
}

// ── Fallas ──
{
  const { supabase, tables } = fakeDb(
    base({ credits: [{ id: 'c1', name: 'Préstamo', is_active: false }] }), { locked: ['credit_movements'] })
  check('abono bloqueado', await undoCreditPayment(supabase, abono(), 'Préstamo'), { status: 'blocked' })
  check('el crédito liquidado se queda como estaba', tables.credits[0].is_active, false)
  check('y el pago de Inicio no se toca', ids(tables.period_payments), ['p1'])
}
{
  const { supabase, tables } = fakeDb(base(), { broken: ['credits'] })
  check('si no se puede reactivar, no se borra nada', await undoCreditPayment(supabase, abono(), 'Préstamo'), { status: 'blocked' })
  check('el abono sigue', ids(tables.credit_movements), ['m1'])
}
{
  const { supabase } = fakeDb(base(), { broken: ['period_payments'] })
  check('el pago de Inicio no se pudo quitar',
    (await undoCreditPayment(supabase, abono(), 'Préstamo')).payment, 'failed')
}

// ── Deshacer desde Inicio (la ✕ del pago) ──
{
  const { supabase, tables } = fakeDb(base({ credits: [{ id: 'c1', name: 'Préstamo', is_active: false }] }))
  check('la ✕ también regresa el saldo del crédito', await undoCreditOfPeriodPayment(supabase, pago('p1', PAR)), 'ok')
  check('abono fuera', ids(tables.credit_movements), [])
  check('crédito activo', tables.credits[0].is_active, true)
}
{
  const { supabase, tables } = fakeDb(base())
  check('un pago normal no toca ningún crédito', await undoCreditOfPeriodPayment(supabase, pago('x', PAR, { concept: 'Luz' })), 'none')
  check('ni uno con tarjeta', await undoCreditOfPeriodPayment(supabase, pago('x', PAR, { card_id: 't' })), 'none')
  check('ni uno del mismo nombre a otra hora', await undoCreditOfPeriodPayment(supabase, pago('x', '2026-12-16T20:00:00+00:00')), 'none')
  check('el abono sigue', ids(tables.credit_movements), ['m1'])
}
{
  const { supabase } = fakeDb(base(), { locked: ['credit_movements'] })
  check('si el crédito no se deja, avisa', await undoCreditOfPeriodPayment(supabase, pago('p1', PAR)), 'blocked')
}

console.log(fails === 0 ? '\nTODO PASA' : `\n${fails} FALLAS`)
process.exit(fails ? 1 : 0)
