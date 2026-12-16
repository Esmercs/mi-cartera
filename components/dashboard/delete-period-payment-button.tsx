'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { X, Loader2 } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { removePeriodPayment } from '@/lib/utils/remove-period-payment'

export default function DeletePeriodPaymentButton({
  paymentId,
  installmentId,
}: {
  paymentId: string
  installmentId?: string | null
}) {
  const router = useRouter()
  const supabase = createClient()
  const [loading, setLoading] = useState(false)

  async function handleClick() {
    setLoading(true)
    const warning = await removePeriodPayment(supabase as any, paymentId, installmentId)
    setLoading(false)
    if (warning) alert(warning)
    router.refresh()
  }

  return (
    <button
      onClick={handleClick}
      disabled={loading}
      className="text-gray-300 hover:text-red-500 transition-colors shrink-0"
      title="Eliminar pago"
    >
      {loading ? <Loader2 size={12} className="animate-spin" /> : <X size={12} />}
    </button>
  )
}
