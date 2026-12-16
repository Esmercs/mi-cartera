import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'

// Supabase pausa los proyectos gratuitos tras 7 días con poca actividad de base
// de datos. El cron de vercel.json llama aquí a diario para que eso no pase.
// Usa la anon key: RLS devuelve cero filas, pero la consulta sí llega a Postgres.
export const dynamic = 'force-dynamic'

export async function GET() {
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      auth: { persistSession: false, autoRefreshToken: false },
      // Sin esto Next cachea la respuesta (aun con force-dynamic) y el cron
      // contesta ok sin tocar la base.
      global: { fetch: (url, init) => fetch(url, { ...init, cache: 'no-store' }) },
    },
  )

  const { error } = await supabase.from('profiles').select('id').limit(1)

  if (error) {
    console.error('keep-alive:', error.message)
    return NextResponse.json({ ok: false }, { status: 500 })
  }
  return NextResponse.json({ ok: true })
}
