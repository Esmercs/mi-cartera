'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Undo2 } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { formatMXN } from '@/lib/utils/currency'
import { undoInstallment } from '@/lib/utils/pay-installment'
import ConfirmDialog from '@/components/shared/confirm-dialog'

interface Props {
  installmentId: string
  concept: string
  amount: number
  cuota?: { number: number; months: number } | null   // null = pago en una exhibición
  isDomiciliado?: boolean
}

// Deshace la última cuota pagada de un gasto de tarjeta: el inverso de
// PayInstallmentButton, para cuando se marcó un pago que no se hizo.
export default function UndoInstallmentButton({ installmentId, concept, amount, cuota, isDomiciliado }: Props) {
  const router = useRouter()
  const supabase = createClient()
  const [loading, setLoading] = useState(false)
  const [open, setOpen] = useState(false)

  async function handleUndo() {
    setLoading(true)
    const result = await undoInstallment(supabase as any, installmentId)
    setLoading(false)
    setOpen(false)
    if (result === 'blocked') {
      alert('No se pudo deshacer el pago. Recarga la página y vuelve a intentar.')
      return
    }
    if (result === 'payment-left') {
      alert('La cuota volvió a pendiente, pero el pago sigue registrado en Inicio. Quítalo ahí con la ✕.')
    }
    router.refresh()
  }

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        disabled={loading}
        className="inline-flex items-center gap-1 text-xs text-gray-400 underline underline-offset-2
                   hover:text-red-500 transition-colors disabled:opacity-50 shrink-0"
      >
        <Undo2 size={11} />
        {cuota ? `Deshacer cuota ${cuota.number}` : 'Deshacer pago'}
      </button>

      <ConfirmDialog
        open={open}
        title={cuota ? `Deshacer el pago de la cuota ${cuota.number} de ${cuota.months}` : 'Deshacer el pago'}
        confirmLabel="Sí, deshacer"
        tone="danger"
        loading={loading}
        onConfirm={handleUndo}
        onCancel={() => setOpen(false)}
        message={isDomiciliado
          // Los domiciliados pagados desde Inicio no guardan a qué cuota pertenecen
          ? 'Vuelve a quedar pendiente y el saldo de la tarjeta sube. Si lo pagaste desde Inicio, quita también ese pago ahí.'
          : 'Vuelve a quedar pendiente y el saldo de la tarjeta sube. Si lo pagaste desde Inicio, ese pago también se quita.'}
      >
        <div className="flex items-center justify-between bg-gray-50 rounded-lg px-3 py-2">
          <span className="text-sm text-gray-600 truncate mr-2">{concept}</span>
          <span className="text-sm font-semibold text-gray-800 shrink-0">{formatMXN(amount)}</span>
        </div>
      </ConfirmDialog>
    </>
  )
}
