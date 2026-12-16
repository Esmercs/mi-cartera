import type { SupabaseClient } from '@supabase/supabase-js'

// Deshacer un abono a un crédito: el inverso de RegisterCreditPaymentButton, que en
// un solo clic escribe el abono en el ledger, mi parte en la quincena y, si el saldo
// llegó a cero, da el crédito por liquidado.

export interface CreditPayment {
  id: string
  credit_id: string
  effective_date: string
  created_at: string
}

interface PeriodPaymentRow {
  concept: string
  card_id: string | null
  created_at: string
}

// El abono y su pago de la quincena no guardan un vínculo entre sí. Se emparejan por
// el nombre del crédito y porque nacen del mismo clic: el pago, justo después.
const PAIR_WINDOW_MS = 60_000
const shift = (iso: string, ms: number) => new Date(new Date(iso).getTime() + ms).toISOString()

// Solo los míos: la política de borrado exige created_by = auth.uid().
export function lastOwnPayment<T extends { credit_id: string; kind: string; created_by: string | null; created_at: string }>(
  movements: T[], creditId: string, userId: string,
): T | null {
  return movements
    .filter(m => m.credit_id === creditId && m.kind === 'payment' && m.created_by === userId)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))[0] ?? null
}

// Quita el abono del ledger. 'blocked' = no cambió nada.
async function reverseMovement(
  supabase: SupabaseClient, payment: CreditPayment,
): Promise<'ok' | 'interest-stale' | 'blocked'> {
  // Reactivar va primero: un crédito liquidado no se ve en ninguna lista, y si esto
  // fallara después de borrar el abono quedaría con saldo y escondido.
  const { data: reactivated, error: creditError } = await supabase
    .from('credits').update({ is_active: true })
    .eq('id', payment.credit_id).eq('is_active', false).select('id')
  if (creditError) return 'blocked'

  const { data: deleted } = await supabase
    .from('credit_movements').delete()
    .eq('id', payment.id).eq('kind', 'payment').select('id')
  if (!deleted?.length) {
    if (reactivated?.length) {
      await supabase.from('credits').update({ is_active: false }).eq('id', payment.credit_id)
    }
    return 'blocked'
  }

  // El interés de cada mes sale del saldo con que abrió: el abono solo afectó a los
  // meses siguientes al suyo. Se borran esos y accrueCreditInterest los rehace al
  // cargar Tarjetas.
  const { error: interestError } = await supabase
    .from('credit_movements').delete()
    .eq('credit_id', payment.credit_id).eq('kind', 'interest')
    .gt('accrual_month', payment.effective_date)
  return interestError ? 'interest-stale' : 'ok'
}

// Desde Tarjetas: quita el abono y también su pago de la quincena.
export async function undoCreditPayment(
  supabase: SupabaseClient, payment: CreditPayment, creditName: string,
): Promise<
  | { status: 'blocked' }
  | { status: 'ok'; interestStale: boolean; payment: 'removed' | 'not-found' | 'failed' }
> {
  const reversed = await reverseMovement(supabase, payment)
  if (reversed === 'blocked') return { status: 'blocked' }
  const interestStale = reversed === 'interest-stale'

  const { data: pair, error } = await supabase
    .from('period_payments').select('id')
    .eq('concept', creditName)
    .is('card_id', null)
    .gte('created_at', payment.created_at)
    .lte('created_at', shift(payment.created_at, PAIR_WINDOW_MS))
    .order('created_at', { ascending: true })
    .limit(1)
  if (error) return { status: 'ok', interestStale, payment: 'failed' }
  if (!pair?.length) return { status: 'ok', interestStale, payment: 'not-found' }

  const { data: removed } = await supabase
    .from('period_payments').delete().eq('id', (pair[0] as any).id).select('id')
  return { status: 'ok', interestStale, payment: removed?.length ? 'removed' : 'failed' }
}

// Desde Inicio: ya se quitó el pago de la quincena; si era de un crédito, quita su
// abono. Si no, el crédito seguiría bajado y volver a pagarlo lo abonaría dos veces.
//   'none' → el pago no era de un crédito
export async function undoCreditOfPeriodPayment(
  supabase: SupabaseClient, paid: PeriodPaymentRow,
): Promise<'none' | 'ok' | 'blocked'> {
  if (paid.card_id) return 'none'

  const { data: match, error } = await supabase
    .from('credit_movements')
    .select('id, credit_id, effective_date, created_at, credits!inner(name)')
    .eq('kind', 'payment')
    .eq('credits.name', paid.concept)
    .gte('created_at', shift(paid.created_at, -PAIR_WINDOW_MS))
    .lte('created_at', paid.created_at)
    .order('created_at', { ascending: false })
    .limit(1)
  if (error) return 'blocked'
  if (!match?.length) return 'none'

  // Los intereses que no se hayan podido rehacer se arreglan con "Recalcular" en Tarjetas
  return (await reverseMovement(supabase, match[0] as any)) === 'blocked' ? 'blocked' : 'ok'
}
