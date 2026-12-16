import type { SupabaseClient } from '@supabase/supabase-js'
import { undoCreditOfPeriodPayment } from './undo-credit-payment'

// Quita un pago registrado en la quincena y deshace lo que ese pago movió: la cuota
// de tarjeta vuelve a pendiente, o el abono sale del crédito.
// Regresa null si todo salió bien, o el aviso para la persona.
export async function removePeriodPayment(
  supabase: SupabaseClient, paymentId: string, installmentId?: string | null,
): Promise<string | null> {
  const { data } = await supabase
    .from('period_payments').delete().eq('id', paymentId)
    .select('id, concept, card_id, created_at')
  if (!data?.length) return 'No se pudo eliminar el pago (bloqueado por permisos).'

  if (installmentId) {
    await supabase.from('card_expense_installments')
      .update({ is_paid: false, paid_at: null })
      .eq('id', installmentId)
    return null
  }

  const credit = await undoCreditOfPeriodPayment(supabase, data[0] as any)
  return credit === 'blocked'
    ? 'El pago se quitó de Inicio, pero su abono sigue en el crédito. Deshazlo desde Tarjetas.'
    : null
}
