// Base simulada en memoria para los scripts verify-*: el cliente real de Supabase
// habla con un PostgREST mínimo (filtros, orden, límite, PATCH, DELETE, POST y GET).
import { createClient } from '@supabase/supabase-js'

const compare = {
  eq:  (a, b) => String(a) === b,
  is:  (a, b) => String(a) === b,
  gt:  (a, b) => a != null && String(a) > b,
  gte: (a, b) => a != null && String(a) >= b,
  lte: (a, b) => a != null && String(a) <= b,
}

// `locked` imita a RLS: la escritura no falla, simplemente toca 0 filas.
// `broken` responde 500 a cualquier escritura de esa tabla.
export function fakeDb(tables, { locked = [], broken = [] } = {}) {
  const supabase = createClient('http://localhost:1', 'anon', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (input, init = {}) => {
        const url = new URL(String(input))
        const table = url.pathname.split('/').pop()
        const method = init.method ?? 'GET'
        const reply = (status, body) =>
          new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
        if (method !== 'GET' && broken.includes(table)) return reply(500, { message: 'boom' })
        if (method === 'POST') {
          tables[table].push({ id: `new-${tables[table].length}`, ...JSON.parse(init.body) })
          return reply(201, [])
        }
        // 'credits.name' filtra por la tabla embebida, unida por credit_id
        const read = (row, key) => {
          const [parent, col] = key.split('.')
          if (!col) return row[key]
          return tables[parent].find(p => p.id === row[`${parent.replace(/s$/, '')}_id`])?.[col]
        }
        const filters = [...url.searchParams]
          .map(([key, v]) => [key, ...(v.match(/^(eq|is|gt|gte|lte)\.(.*)$/)?.slice(1) ?? [])])
          .filter(([, op]) => op)
        let hit = tables[table].filter(r => filters.every(([key, op, v]) => compare[op](read(r, key), v)))
        const [orderBy, dir] = (url.searchParams.get('order') ?? '').split('.')
        if (orderBy) hit.sort((a, b) => String(a[orderBy]).localeCompare(String(b[orderBy])) * (dir === 'desc' ? -1 : 1))
        if (url.searchParams.has('limit')) hit = hit.slice(0, Number(url.searchParams.get('limit')))
        if (method !== 'GET' && locked.includes(table)) hit = []
        if (method === 'PATCH') hit.forEach(r => Object.assign(r, JSON.parse(init.body)))
        if (method === 'DELETE') tables[table] = tables[table].filter(r => !hit.includes(r))
        const single = new Headers(init.headers).get('Accept')?.includes('vnd.pgrst.object')
        return reply(200, single ? hit[0] : hit)
      },
    },
  })
  return { supabase, tables }
}
