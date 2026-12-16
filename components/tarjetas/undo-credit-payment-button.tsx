'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Undo2 } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { formatMXN } from '@/lib/utils/currency'
import { formatShortDate } from '@/lib/utils/date-utils'
import { undoCreditPayment, type CreditPayment } from '@/lib/utils/undo-credit-payment'
import ConfirmDialog from '@/components/shared/confirm-dialog'

interface Props {
  creditName: string
  payment: CreditPayment & { amount: number }   // mi último abono a este crédito
  interestAfter: boolean   // ya se devengaron intereses que contaban con este abono
  settled?: boolean        // el crédito está liquidado: deshacer lo reactiva
}

// Deshace mi último abono a un crédito, para cuando se registró por error.
export default function UndoCreditPaymentButton({ creditName, payment, interestAfter, settled }: Props) {
  const router = useRouter()
  const supabase = createClient()
  const [loading, setLoading] = useState(false)
  const [open, setOpen] = useState(false)

  async function handleUndo() {
    setLoading(true)
    const result = await undoCreditPayment(supabase as any, payment, creditName)
    setLoading(false)
    setOpen(false)
    if (result.status === 'blocked') {
      alert('No se pudo deshacer el abono. Recarga la página y vuelve a intentar.')
      return
    }
    const warnings = [
      result.payment !== 'removed' &&
        'El abono se quitó del crédito, pero no su pago en Inicio. Si todavía aparece ahí, quítalo con la ✕.',
      result.interestStale && 'Toca "Recalcular" en el crédito para corregir los intereses.',
    ].filter(Boolean)
    if (warnings.length) alert(warnings.join('\n\n'))
    router.refresh()
  }

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        disabled={loading}
        className="text-xs px-2.5 py-1.5 border border-gray-200 text-gray-500 rounded-lg
                   hover:bg-gray-50 flex items-center gap-1 disabled:opacity-50 shrink-0"
      >
        <Undo2 size={12} /> Deshacer abono
      </button>

      <ConfirmDialog
        open={open}
        title={`Deshacer el abono del ${formatShortDate(payment.effective_date)}`}
        confirmLabel="Sí, deshacer"
        tone="danger"
        loading={loading}
        onConfirm={handleUndo}
        onCancel={() => setOpen(false)}
        message={[
          settled
            ? 'El crédito vuelve a quedar activo con ese saldo pendiente, y el pago se quita de Inicio.'
            : 'El saldo del crédito sube otra vez y el pago se quita de Inicio.',
          interestAfter && 'Los intereses que se sumaron después se vuelven a calcular.',
        ].filter(Boolean).join(' ')}
      >
        <div className="flex items-center justify-between bg-gray-50 rounded-lg px-3 py-2">
          <span className="text-sm text-gray-600 truncate mr-2">{creditName}</span>
          <span className="text-sm font-semibold text-gray-800 shrink-0">{formatMXN(payment.amount)}</span>
        </div>
      </ConfirmDialog>
    </>
  )
}
