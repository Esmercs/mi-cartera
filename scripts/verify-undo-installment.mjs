// Verificación de lastPaidInstallment/undoInstallment (lib/utils/pay-installment.ts) —
// sin red: el cliente real de Supabase habla con una base simulada en memoria.
// Correr: node --experimental-strip-types scripts/verify-undo-installment.mjs
import { fakeDb } from './fake-supabase.mjs'
import { payInstallment, lastPaidInstallment, undoInstallment } from '../lib/utils/pay-installment.ts'

let fails = 0
function check(label, actual, expected) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected)
  const ok = a === e
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${label}${ok ? '' : `\n         salió    ${a}\n         esperado ${e}`}`)
  if (!ok) fails++
}

const inst = (id, number, paid_at, extra = {}) => ({
  id, expense_id: 'e1', number, amount: 500, due_period_date: `2026-${String(number).padStart(2, '0')}-15`,
  is_paid: paid_at !== null, paid_at, ...extra,
})

// ── ¿Cuál es la última pagada? ──
check('sin cuotas pagadas no hay qué deshacer', lastPaidInstallment([inst('a', 1, null)]), null)
check('gana la pagada más reciente, no la de número mayor',
  lastPaidInstallment([inst('a', 1, '2026-12-16T10:00:00Z'), inst('b', 2, '2026-12-01T10:00:00Z'), inst('c', 3, null)])?.id, 'a')
check('misma fecha (cuotas migradas en bloque): la de número mayor',
  lastPaidInstallment([inst('a', 1, '2026-07-15T00:00:00Z'), inst('b', 2, '2026-07-15T00:00:00Z')])?.id, 'b')
check('una pagada sin fecha va después de las que sí tienen',
  lastPaidInstallment([inst('a', 1, '2026-07-15T00:00:00Z'), inst('b', 2, null, { is_paid: true })])?.id, 'a')

// ── El caso de Ale: adelantar una mensualidad y deshacerla deja todo como estaba ──
{
  const before = [inst('a', 1, '2026-11-15T00:00:00Z'), inst('b', 2, null), inst('c', 3, null)]
  const { supabase, tables } = fakeDb({ card_expense_installments: structuredClone(before), period_payments: [] })
  await payInstallment(supabase, 'b', 500)
  check('pagar marca la cuota', tables.card_expense_installments[1].is_paid, true)
  const last = lastPaidInstallment(tables.card_expense_installments)
  check('la última pagada es la adelantada', last?.id, 'b')
  check('deshacer responde ok', await undoInstallment(supabase, last.id), 'ok')
  check('las cuotas quedan idénticas a antes de pagar', tables.card_expense_installments, before)
}

// ── Pagada desde Inicio: también se va el pago de la quincena, y solo ese ──
{
  const { supabase, tables } = fakeDb({
    card_expense_installments: [inst('a', 1, '2026-12-16T10:00:00Z')],
    period_payments: [{ id: 'p1', installment_id: 'a' }, { id: 'p2', installment_id: 'otra' }, { id: 'p3', installment_id: null }],
  })
  check('deshacer responde ok', await undoInstallment(supabase, 'a'), 'ok')
  check('solo se quita el pago ligado', tables.period_payments.map(p => p.id), ['p2', 'p3'])
}

// ── Fallas: nunca decir que se deshizo si no ──
{
  const { supabase, tables } = fakeDb({
    card_expense_installments: [inst('a', 1, '2026-12-16T10:00:00Z')],
    period_payments: [{ id: 'p1', installment_id: 'a' }],
  }, { locked: ['card_expense_installments'] })
  check('bloqueado por permisos', await undoInstallment(supabase, 'a'), 'blocked')
  check('y el pago de la quincena no se toca', tables.period_payments.length, 1)
}
{
  const { supabase } = fakeDb({
    card_expense_installments: [inst('a', 1, '2026-12-16T10:00:00Z')],
    period_payments: [{ id: 'p1', installment_id: 'a' }],
  }, { broken: ['period_payments'] })
  check('la cuota volvió pero el pago no se pudo quitar', await undoInstallment(supabase, 'a'), 'payment-left')
}
{
  const { supabase } = fakeDb({ card_expense_installments: [inst('a', 1, null)], period_payments: [] })
  check('ya estaba deshecha en otra pestaña', await undoInstallment(supabase, 'a'), 'blocked')
}

console.log(fails === 0 ? '\nTODO PASA' : `\n${fails} FALLAS`)
process.exit(fails ? 1 : 0)
