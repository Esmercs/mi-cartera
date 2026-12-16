import type { SupabaseClient } from '@supabase/supabase-js'

// Paga `paid` contra una cuota del ledger de tarjetas.
// Pago completo → se marca pagada. Pago parcial → la cuota se parte en dos:
// lo pagado queda como cuota pagada y el resto queda pendiente en la misma
// quincena, de modo que la suma de cuotas siempre iguala el total del gasto.
// Regresa false si la escritura fue bloqueada (RLS no lanza error, regresa 0 filas).
export async function payInstallment(
  supabase: SupabaseClient,
  installmentId: string,
  paid: number,
): Promise<boolean> {
  const { data: inst } = await supabase
    .from('card_expense_installments')
    .select('id, expense_id, number, amount, due_period_date')
    .eq('id', installmentId)
    .single()
  if (!inst) return false

  if (paid >= (inst as any).amount - 0.005) {
    const { data } = await supabase
      .from('card_expense_installments')
      .update({ is_paid: true, paid_at: new Date().toISOString() })
      .eq('id', installmentId)
      .select('id')
    return !!data?.length
  }

  const rest = Math.round(((inst as any).amount - paid) * 100) / 100
  const { data } = await supabase
    .from('card_expense_installments')
    .update({ amount: paid, is_paid: true, paid_at: new Date().toISOString() })
    .eq('id', installmentId)
    .select('id')
  if (!data?.length) return false

  await supabase.from('card_expense_installments').insert({
    expense_id:      (inst as any).expense_id,
    number:          (inst as any).number,
    amount:          rest,
    due_period_date: (inst as any).due_period_date,
    is_paid:         false,
  })
  return true
}

// La última cuota que se marcó como pagada: la que se deshace si fue un error.
// Manda la fecha en que se marcó, no el número — desde Inicio se pueden pagar
// fuera de orden. Las migradas comparten fecha (o no tienen): ahí desempata el número.
export function lastPaidInstallment<T extends { number: number; is_paid: boolean; paid_at: string | null }>(
  installments: T[],
): T | null {
  return installments
    .filter(i => i.is_paid)
    .sort((a, b) => (b.paid_at ?? '').localeCompare(a.paid_at ?? '') || b.number - a.number)[0] ?? null
}

// Inverso de pagar una cuota: vuelve a pendiente. Su quincena no cambió al pagarla,
// así que reaparece donde estaba. Si se pagó desde Inicio, también quita ese pago de
// la quincena; si no, quedaría contado como pagado y pendiente a la vez.
//   'ok'           → deshecho
//   'blocked'      → no se tocó nada (RLS regresa 0 filas, o ya estaba deshecha)
//   'payment-left' → la cuota volvió a pendiente, pero el pago de Inicio sigue ahí
export async function undoInstallment(
  supabase: SupabaseClient,
  installmentId: string,
): Promise<'ok' | 'blocked' | 'payment-left'> {
  const { data } = await supabase
    .from('card_expense_installments')
    .update({ is_paid: false, paid_at: null })
    .eq('id', installmentId)
    .eq('is_paid', true)
    .select('id')
  if (!data?.length) return 'blocked'

  const { error } = await supabase
    .from('period_payments').delete().eq('installment_id', installmentId)
  return error ? 'payment-left' : 'ok'
}
