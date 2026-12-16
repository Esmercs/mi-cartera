# App nueva, paso 0 y parte 1: plan de construcción

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que Lalo y Ale puedan registrar, pagar y saldar cuentas a diario desde una app nueva, sobre la misma base que la actual.

**Architecture:** Toda la lógica que decide dinero vive en funciones de Postgres (migración 034), cada una en una transacción y con registro de efectos para deshacer. La app (`nueva/`) solo llama esas funciones por un único punto, `llamar()`, y suma y agrupa con funciones puras. En pruebas, `llamar()` habla con un Postgres local.

**Tech Stack:** Next.js 16, React 19, TypeScript, Tailwind 4, `@supabase/ssr`, Vitest, Playwright, `pg`, PostgreSQL 16 local.

**Spec:** `docs/superpowers/specs/2026-12-16-app-nueva-design.md`

Las partes 2 y 3 (Tarjetas, Más) llevan su propio plan.

## Global Constraints

- **Nunca** se lee ni escribe la base real salvo en las tareas 3 y 14, y solo con permiso explícito de Eduardo para ese paso. Las pruebas usan Postgres local.
- `period_payments` guarda mi parte; `card_expenses` y sus cuotas guardan el total.
- La app vieja no se modifica, salvo excluir `nueva/` de su compilación.
- No usar `DROP VIEW` sobre las vistas existentes.
- A toda función nueva: `REVOKE ALL … FROM PUBLIC, anon`; `GRANT EXECUTE … TO authenticated` solo a las públicas.
- "Hoy" es la fecha en `America/Mexico_City`, en SQL y en TypeScript.
- Textos en español, segunda persona, frases cortas. No usar "desembolso", "recabar", "MSI" ni "proyección".
- Texto base 16 px; zonas de toque ≥ 44 px; contraste ≥ 4.5:1; claro y oscuro según el teléfono; el color nunca es la única señal.
- Un porcentaje de reparto: Lalo = `ROUND(monto × lalo_pct / 100, 2)`, Ale = el resto.
- Commits en español, en la rama `app-nueva`. No se sube a `main` hasta la tarea 14.

## Review Focus

1. **Doble toque o reintento con mala señal** en Guardar, Pagar o "Ya me pagó": queda un solo registro (tareas 5 y 7).
2. **Los dos actúan a la vez** desde dos teléfonos sobre el mismo pago o la misma deuda: el segundo ve "ya estaba" y nada se duplica (tareas 7 y 8).
3. **Registrar de noche**, después de las 6 p. m. del 14 o del último día del mes: cae en la quincena correcta (tareas 5 y 9).
4. **Una compra que se llama igual que un fijo** ("Gas"): no marca el fijo como pagado (tarea 6).
5. **Montos escritos con coma**: "1,250.50" es 1250.50; "12,5" se rechaza, no se vuelve 125 (tarea 9).

## Estructura de archivos

```
supabase/migrations/034_app_nueva.sql   tablas, permisos y funciones (crece de la tarea 4 a la 8)
nueva/
  app/(auth)/entrar/page.tsx            acceso
  app/(app)/layout.tsx                  menú y botón +
  app/(app)/page.tsx                    Inicio
  app/(app)/nosotros/page.tsx           Nosotros y diversión
  app/(app)/movimientos/page.tsx        Movimientos
  app/(app)/mas/page.tsx                Más e ingreso
  app/acciones.ts                       acciones de servidor; única entrada de escritura
  app/api/keep-alive/route.ts           copia de la vieja
  app/manifest.ts                       instalación
  componentes/                          un archivo por pieza de pantalla
  lib/datos/llamar.ts                   llamar<T>(fn, args)
  lib/datos/local.ts                    misma firma, contra Postgres local
  lib/datos/tipos.ts                    tipos compartidos
  lib/fechas.ts  lib/dinero.ts          quincenas y montos
  lib/inicio.ts  lib/nosotros.ts        sumas y agrupación
  lib/registro.ts                       borrador, validación, frase y categoría
  pruebas/base/                         pruebas de SQL
  pruebas/pantallas/                    Playwright
```

En SQL, las funciones que llama la app van en `public`. Las internas van en el esquema `nq`, que la API no expone.

## Escenario de pruebas

Lo usan todas las pruebas. Hoy = `2026-12-16` (quincena del 15 al 30 de diciembre; la siguiente termina el `2027-01-14`). Ingreso mensual: Lalo 76,000 y Ale 24,000, o sea 76 % / 24 % y 38,000 / 12,000 por quincena. Lalo es administrador.

| Clave | Qué es |
|---|---|
| `bbva` | Tarjeta de crédito de Lalo |
| `debito` | Tarjeta de débito de Lalo |
| `renta` | Fijo compartido, mensual, día 15, $6,000, paga Lalo |
| `gas` | Fijo compartido, mensual, día 15, $426.32, paga Ale |
| `internet` | Fijo de Lalo, mensual, día 15, $700, sin tarjeta |
| `luz` | Fijo compartido, bimestral, $500, paga Lalo, próximo pago `2026-12-20` |
| `secreto` | Fijo personal de Ale, mensual, día 15, $999 |

**Escenario de cuentas** (tareas 8, 9, 11 y 13): lo anterior sin `luz`, más un "Súper" de $850 en efectivo, de los dos, que registró Lalo.

---

### Task 1: Carpeta `nueva/` sin afectar a la app vieja

**Files:**
- Create: `nueva/` con `create-next-app` (TypeScript, Tailwind, App Router, ESLint, sin `src/`, alias `@/*`)
- Create: `nueva/vitest.config.ts`, `nueva/vercel.json`
- Modify: `tsconfig.json` (raíz, `exclude`), `vercel.json` (raíz, `ignoreCommand`)

**Interfaces:**
- Produces: scripts `npm run dev` (puerto 3100), `build`, `lint`, `prueba` (Vitest), `prueba:pantallas` (Playwright), `tipos` (`tsc --noEmit`).

- [ ] **Step 1:** Crear la app con las versiones que instale `create-next-app@latest`; no forzar otra versión de TypeScript. Agregar `@supabase/ssr`, `@supabase/supabase-js`, `date-fns`, `lucide-react`; en desarrollo `vitest`, `pg`, `@types/pg`, `@playwright/test`.
- [ ] **Step 2:** En `tsconfig.json` de la raíz, `"exclude": ["node_modules", "nueva"]`.
- [ ] **Step 3:** `ignoreCommand` en ambos `vercel.json`, para publicar solo si cambió su carpeta:
  - raíz: `git diff --quiet "$VERCEL_GIT_PREVIOUS_SHA" "$VERCEL_GIT_COMMIT_SHA" -- . ':(exclude)nueva' ':(exclude)docs'`
  - `nueva/`: `git diff --quiet "$VERCEL_GIT_PREVIOUS_SHA" "$VERCEL_GIT_COMMIT_SHA" -- .`
- [ ] **Step 4:** Verificar las dos. Run: `npm run build` en la raíz y en `nueva/`. Expected: ambas terminan sin errores, y la lista de rutas de la raíz es la misma de antes.
- [ ] **Step 5:** Commit: `Crear la carpeta de la app nueva`.

### Task 2: Base de datos de pruebas

**Files:**
- Create: `nueva/pruebas/base/arnes.ts`, `nueva/pruebas/base/supabase-falso.sql`, `nueva/pruebas/base/escenario.sql`
- Create: `supabase/inventario.sql`
- Test: `nueva/pruebas/base/arnes.test.ts`

**Interfaces:**
- Produces:
  ```ts
  type Persona = 'lalo' | 'ale' | 'anon'
  interface Base {
    como<T>(quien: Persona, sql: string, args?: unknown[]): Promise<T[]>   // SET ROLE + auth.uid()
    rpc<T>(quien: Persona, fn: string, args?: Record<string, unknown>): Promise<T>
    admin<T>(sql: string, args?: unknown[]): Promise<T[]>                   // sin RLS
    hoy(fecha: string): Promise<void>                                       // fija nq.hoy
    foto(): Promise<Record<string, unknown[]>>   // todas las tablas de public, menos app_operations y periods
    ids: Record<'lalo'|'ale'|'bbva'|'debito'|'renta'|'gas'|'internet'|'luz'|'secreto', string>
    cerrar(): Promise<void>                                                 // dropdb
  }
  function crearBase(opciones?: { hasta?: number }): Promise<Base>           // hasta = última migración a aplicar
  ```

- [ ] **Step 1: Prueba que falla**
  ```ts
  test('aplica las 33 migraciones y respeta los permisos', async () => {
    const b = await crearBase({ hasta: 33 })
    expect(await b.como('lalo', 'select lalo_pct::int, ale_pct::int from get_split_percentages()'))
      .toEqual([{ lalo_pct: 76, ale_pct: 24 }])
    await expect(b.como('anon', 'select * from recurring_expenses_split')).rejects.toThrow(/permission denied/)
  })
  test('documenta los dos problemas actuales de acceso', async () => {
    const b = await crearBase({ hasta: 33 })
    expect(await b.como('ale', 'select id from profiles where id <> auth.uid()')).toEqual([])
    expect(await b.como('lalo', 'select id from recurring_expenses where id = $1', [b.ids.secreto])).toHaveLength(1)
  })
  ```
- [ ] **Step 2:** Run: `npm run prueba -- arnes`. Expected: FAIL, `crearBase` no existe.
- [ ] **Step 3:** Escribir `supabase-falso.sql`: esquemas `auth` (`users` con `raw_user_meta_data jsonb`; `auth.uid()` lee `request.jwt.claim.sub`) y `storage` (`buckets`, `objects`, `foldername()`); roles `anon` y `authenticated` si no existen; y los permisos por defecto de Supabase sobre tablas **y funciones** para `anon` y `authenticated`. Sin esto último, probar un `REVOKE` no demuestra nada.
- [ ] **Step 4:** Escribir `crearBase`: base temporal `nq_prueba_<aleatorio>`, aplica las migraciones en orden. La 013 y la 017 fallan a medias en una base limpia (cambian columnas de una vista); correr esas dos sentencia por sentencia e ignorar solo el error de la vista. Las demás se detienen al primer error.
- [ ] **Step 5:** Run: `npm run prueba -- arnes`. Expected: PASS.
- [ ] **Step 6:** Escribir `supabase/inventario.sql`, solo `SELECT`, con una fila por objeto (`clase`, `nombre`, `detalle`) para: tablas y columnas con tipo; vistas con `security_invoker`; políticas con su expresión; funciones con `md5(prosrc)`; índices únicos; permisos de `anon`. Al final, cuatro conteos sin montos ni conceptos: fijos compartidos `each` con tarjeta de crédito; fijos personales, tarjetas y créditos sin `owner_id`.
- [ ] **Step 7:** Commit: `Agregar base de pruebas local e inventario del esquema`.

### Task 3: Paso 0, comparar con la base real

**Requiere permiso de Eduardo.** Es una sola consulta de solo lectura.

**Files:**
- Create: `docs/superpowers/plans/2026-12-16-diferencias-esquema.md`

- [ ] **Step 1:** Pedir permiso para correr exactamente: `npx supabase db query --remote --read-only --file supabase/inventario.sql`. Sin un sí, no seguir con la tarea 4.
- [ ] **Step 2:** Correr el mismo archivo en `crearBase({ hasta: 33 })` y comparar. Expected: la única diferencia conocida es que falta `projections`.
- [ ] **Step 3:** Anotar cada diferencia y qué cambia en la 034. Si una diferencia altera un contrato de este plan, detenerse y consultarla.
- [ ] **Step 4:** Si hay fijos `each` con tarjeta de crédito, preguntar a Eduardo cómo tratarlos. Mientras no conteste, la app nueva los muestra como hoy: cada quien su parte.
- [ ] **Step 5:** Commit: `Documentar las diferencias entre el repositorio y la base real`.

### Task 4: Migración 034, tablas y privacidad

**Files:**
- Create: `supabase/migrations/034_app_nueva.sql`
- Test: `nueva/pruebas/base/privacidad.test.ts`

**Interfaces:**
- Produces:
  - `projections`: definición de la 015 con `IF NOT EXISTS`; política con `is_approved()`.
  - `period_payments` + `recurring_expense_id`, `credit_id`, `projection_id` (`ON DELETE SET NULL`), `covers_period_date DATE`, `closes_item BOOLEAN NOT NULL DEFAULT FALSE`, `operation_id UUID`.
  - `app_operations(id UUID PK, owner_id, kind, summary, amount, payload JSONB, result JSONB, effects JSONB, created_at, undone_at)`, `kind IN ('registrar','pagar','confirmar','cerrar_vencido')`.
  - `app_config(clave PK, valor)`, con `primera_quincena = quincena_end(quincena_end(hoy) + 1)`; lectura para aprobados, escritura para nadie.
  - `nq.hoy() → date` (usa el ajuste `nq.hoy` si existe), `nq.yo() → 'lalo'|'ale'`, `nq.inicio(fin date) → date`, `nq.dia_pago(fin date) → 15|30`, `nq.siguiente_fecha(date, intervalo text) → date`, `nq.mensual(intervalo) → boolean` (cierto en `quincenal` y `mensual`).
  - `public.pareja() → jsonb {id, nombre}`.

- [ ] **Step 1: Pruebas que fallan**, una por regla:
  ```ts
  test('Lalo ya no lee lo personal de Ale, aunque sea administrador')   // secreto, su tarjeta, su periodo y sus pagos: 0 filas
  test('Lalo conserva sus filas sin owner_id')                          // tarjeta con owner_id null y ownership 'lalo': visible y editable
  test('Ale crea y borra un fijo compartido')                           // insert con owner_id null, ownership 'shared': 1 fila
  test('Ale no crea un fijo a nombre de Lalo')                          // ownership 'lalo': rechazado
  test('Ale cambia el presupuesto de diversión')
  test('pareja() le da a Ale el nombre de Lalo y nada más')             // { id, nombre: 'Lalo' }
  test('nadie escribe a mano un movimiento de tipo confirmar')          // insert y update directos: rechazados
  test('anon no ejecuta ninguna función de la 034')                     // recorre pg_proc de public y nq
  test('nq.inicio y nq.dia_pago')  // 2026-12-30→12-15/15, 2027-01-14→2026-12-31/30, 2027-02-27→02-15/15, 2027-03-14→02-28/30
  ```
- [ ] **Step 2:** Run: `npm run prueba -- privacidad`. Expected: FAIL en todas.
- [ ] **Step 3:** Escribir tablas, columnas y funciones auxiliares.
- [ ] **Step 4:** Reemplazar las políticas de `periods`, `period_payments`, `recurring_expenses`, `cards`, `credits`, `credit_movements`, `installment_plans` e `installment_payments`. "Mío" es `owner_id = auth.uid() OR ownership = nq.yo()` donde exista `ownership`; además, lo `shared`. Sin `is_admin()`. No tocar `profiles` ni `income_config`.
- [ ] **Step 5:** Políticas de `app_operations`: el dueño lee todo lo suyo, e inserta y actualiza solo si `kind <> 'confirmar'`. Los de tipo `confirmar` los escribe únicamente una función con permisos propios, porque deshacerlos toca filas de la otra persona y sus efectos no deben poder falsificarse.
- [ ] **Step 6:** Run: `npm run prueba`. Expected: PASS. Commit: `Cerrar lo personal de cada quien y preparar tablas de la app nueva`.

### Task 5: `registrar` y `deshacer`

**Files:**
- Modify: `supabase/migrations/034_app_nueva.sql`
- Test: `nueva/pruebas/base/registrar.test.ts`

**Interfaces:**
- Consumes: auxiliares de la tarea 4.
- Produces:
  - `public.registrar(p_op uuid, p_datos jsonb) → jsonb {op, resumen}`
  - `public.deshacer(p_op uuid) → jsonb {op}`
  - `public.asegurar_periodo(p_fecha date) → uuid`; `nq.periodo_de(p_owner uuid, p_fecha date) → uuid` (interna, sin permiso para `authenticated`)
  - `nq.efecto(tabla text, antes jsonb, despues jsonb) → jsonb`; `nq.deshacer_efectos(efectos jsonb) → void`
  - Forma de `p_datos`:
    ```ts
    interface Registro {
      monto: number; concepto: string; categoria: ExpenseCategory
      medio: { tipo: 'credito' | 'debito' | 'efectivo'; card_id: string | null }
      de: 'mio' | 'dos' | 'otro' | 'diversion'
      como: 'una_vez' | 'a_meses' | 'se_repite' | 'mas_adelante'
      fecha_pago?: string          // una_vez con crédito; primer pago en a_meses; fecha en mas_adelante
      meses?: number               // 2 a 60
      intervalo?: 'quincenal' | 'mensual' | 'bimestral' | 'trimestral' | 'anual'
      dia_pago?: 0 | 15 | 30       // quincenal = 0
      proxima_fecha?: string       // bimestral, trimestral, anual
      paga?: 'yo' | 'otro' | 'cada_quien'
      fecha_cargo?: string         // se_repite con crédito
    }
    ```

Reglas de guardado: las tablas de la sección 6 del diseño. Además:
- La deuda ligada a una compra lleva `card_id` **y** se enlaza en `card_expenses.inter_person_debt_id`; sin el enlace, la app vieja la suma otra vez al saldo de la tarjeta.
- `period_payments` creados aquí: `payment_type = 'extra'`, `covers_period_date` = quincena actual, `closes_item = true`, `operation_id = p_op`.
- `fecha_pago` por defecto: inicio de la próxima quincena; en `a_meses`, hoy más un mes.
- Cuotas: `ROUND(total / n, 2)` y la última absorbe la diferencia. Deuda por cuota: `ROUND(total × pct / 100 / n, 2)`.

Errores, con `RAISE EXCEPTION` y este texto como mensaje: `NQ_MONTO`, `NQ_CONCEPTO`, `NQ_MESES`, `NQ_FECHA`, `NQ_TARJETA` (no existe, no es mía o `a_meses` sin crédito), `NQ_COMBINACION` (por ejemplo, `otro` con `se_repite`), `NQ_DEPENDE:<resumen>`, `NQ_NO_EXISTE`.

- [ ] **Step 1: Pruebas de registro que fallan** (concepto "Súper", $850, salvo que se indique):

  | Prueba | Resultado exacto |
  |---|---|
  | crédito, dos, una vez | cuota 850 sin pagar, vence `2027-01-14`; deuda de Ale 204, `due_date 2026-12-31`, enlazada; sin `period_payments` |
  | efectivo, dos | cuota pagada; `period_payments` 646; deuda 204, `due_date 2026-12-16` |
  | débito, mío | `period_payments` 850 con `card_id` de `debito` |
  | efectivo, otro | deuda 850; sin `period_payments` |
  | crédito, dos, 3 meses, $1,000 | cuotas 333.33, 333.33, 333.34 en `2027-01-30`, `2027-02-27`, `2027-03-30`; deuda 80 × 3 |
  | diversión | una fila en `fun_expenses`; crea el periodo con el último presupuesto; nada más |
  | se repite, dos, mensual, 15, paga yo, crédito | `ownership shared`, `owner_id` null, `paid_by lalo`, `next_charge_date` |
  | se repite, efectivo o débito | `card_id` null |
  | más adelante, mío | una fila en `projections` |
  | Ale registra "dos" en efectivo | `period_payments` 204; deuda de Lalo 646 |
  | más adelante con "dos"; a meses en efectivo; monto 0 | `NQ_COMBINACION`, `NQ_TARJETA`, `NQ_MONTO`; la base queda igual |

- [ ] **Step 2: Pruebas de repetición y deshacer que fallan:**
  ```ts
  test('el mismo identificador dos veces deja un solo registro')         // en serie y en paralelo con Promise.all
  test.each(todosLosCasosValidos)('deshacer deja la base idéntica: %s')  // foto() antes === foto() después
  test('deshacer dos veces no falla ni cambia nada')
  test('no se deshace una compra con una cuota ya pagada')               // NQ_DEPENDE:Pagaste BBVA
  test('Ale no deshace un movimiento de Lalo')                           // NQ_NO_EXISTE
  test('a las 18:30 del 14 de enero en México sigue siendo esa quincena') // sin nq.hoy, con un instante fijo: 2027-01-15T00:30Z → 2027-01-14
  ```
  Para la última, `nq.hoy()` acepta también el ajuste `nq.ahora` (instante), y de ahí calcula la fecha.
- [ ] **Step 3:** Run: `npm run prueba -- registrar`. Expected: FAIL.
- [ ] **Step 4:** Implementar. Toda función que escribe empieza reservando su renglón con `INSERT INTO app_operations … ON CONFLICT (id) DO NOTHING`; si no insertó, devuelve el `result` guardado. Así la segunda llamada simultánea espera a la primera.
- [ ] **Step 5:** Implementar `deshacer`: recorre `effects` al revés. Fila insertada: se borra. Fila actualizada: se restaura `antes`. En ambos casos, solo si la fila actual es igual a `despues`; si no, busca el movimiento posterior que la tocó y lanza `NQ_DEPENDE`. Lista cerrada de tablas permitidas.
- [ ] **Step 6:** Run: `npm run prueba`. Expected: PASS. Commit: `Registrar y deshacer en una sola transacción`.

### Task 6: Leer la quincena

**Files:**
- Modify: `supabase/migrations/034_app_nueva.sql`
- Create: `nueva/lib/datos/tipos.ts`
- Test: `nueva/pruebas/base/quincena.test.ts`, `nueva/pruebas/base/automaticos.test.ts`

**Interfaces:**
- Produces:
  - `public.preparar_quincena() → void`: asegura mi periodo y el de diversión, materializa cargos y devenga intereses. Se llama al abrir Inicio y Nosotros.
  - `nq.pendientes(p_fin date)`, `nq.pagado(p_fin date)`, `nq.cuentas(p_fin date)`; las usan también las tareas 7 y 8.
  - `public.quincena(p_fin date) → jsonb`, con esta forma en `tipos.ts`:
    ```ts
    interface Pendiente {
      tipo: 'cuota' | 'fijo' | 'credito' | 'futuro'; id: string; concepto: string
      cubre: string; vence: string; vencido: boolean
      monto: number; mi_parte: number; parte_otro: number   // monto = lo que sale de mi cuenta
      card_id: string | null; tarjeta: string | null; tarjeta_credito: boolean
      cuota: number | null; cuotas: number | null
    }
    interface Pagado { id: string; concepto: string; tarjeta: string | null; mi_parte: number; fecha: string; op: string | null }
    interface Cuenta {
      tipo: 'fijo' | 'credito' | 'deuda'; id: string; concepto: string; monto: number
      acreedor: 'yo' | 'otro'; estado: 'pendiente' | 'saldada' | 'proxima'
    }
    interface Quincena {
      hoy: string; inicio: string; fin: string; es_actual: boolean; ingreso: number
      yo: 'lalo' | 'ale'; pareja: { id: string; nombre: string }
      pendientes: Pendiente[]; pagado: Pagado[]; cuentas: Cuenta[]
      anteriores: { fin: string; neto: number } | null
      diversion: { presupuesto: number; gastado: number; gastos: { concepto: string; monto: number; fecha: string; quien: string }[] }
    }
    ```

Reglas que no se deducen de los tipos:
- **Fijo en la quincena**: `quincenal`/`mensual` si `payment_day` es el día de pago, 0 o nulo; los demás, si `next_payment_date` cae en ella.
- **Fijo pagado**: hay un pago con `closes_item` para ese fijo y esa quincena, o la suma alcanza mi parte. Cuentan los pagos con `recurring_expense_id` y `covers_period_date`. Un pago de la app vieja (`operation_id` nulo) cuenta si coinciden concepto, tarjeta y periodo.
- **Fijo con cargo en tarjeta**: si ya existe su cuota de esa quincena, pagada o no, se muestra la cuota y no el fijo.
- **Fijo compartido**: si paga la otra persona, no va en `pendientes`, solo en `cuentas`. Con `each`, `monto` y `mi_parte` son mi parte.
- **Vencidos**: solo al ver la quincena actual. Cuotas, fijos por fecha y futuros con fecha anterior; `quincenal`/`mensual` desde `primera_quincena` y desde que se creó el fijo. Los ajustes sin fecha nunca aparecen.
- **Pagado**: los pagos del periodo más las liquidaciones donde pago yo. Si `operation_id` es nulo y la cuota es de una compra compartida, `mi_parte = amount − ROUND(amount × shared_pct / 100, 2)`.
- **Cuentas**: fijos y créditos compartidos con `paid_by` lalo/ale, más `inter_person_debts` sin pagar con vencimiento nulo o hasta `p_fin` (una cuota cada una). Una liquidación de $0 significa "convertida en deuda" y no se muestra. `proxima` = deudas que vencen en la quincena siguiente. Filtrar por participantes de forma explícita: la tarea 8 la llama sin RLS.
- **Anteriores**: neto de fijos y créditos sin saldar desde `primera_quincena`, sin deudas entre personas; `fin` es la más antigua.
- **Materializar** e **intereses**: mismas claves, topes y fórmula que `lib/utils/materialize-charges.ts` y `lib/utils/accrue-credit-interest.ts` (IVA incluido, saldo de apertura). Si otra carga ya lo hizo, seguir sin error.

- [ ] **Step 1: Pruebas que fallan:**
  ```ts
  test('Lalo: pendientes del escenario')   // renta 6000/4560/1440, internet 700/700/0, luz 500/380/120; gas no aparece
  test('Ale: pendientes')                  // gas 426.32/102.32/324 y secreto 999; renta y luz no
  test('cuentas: Ale debe renta 1440 y luz 120; Lalo debe gas 324')
  test('una compra llamada "Gas" no marca el fijo Gas como pagado')           // Ale, efectivo
  test('pagar en la app vieja sí lo marca')                                   // insert con operation_id nulo
  test('una cuota compartida pagada en la app vieja cuenta solo mi parte')    // 850 → 646
  test('súper compartido con BBVA: "proxima" hoy, "pendiente" en enero')
  test('un fijo mensual sin pagar es vencido solo desde primera_quincena')
  test('una cuota vencida de octubre aparece como vencida')
  test('quincena() de Ale no contiene nada personal de Lalo')                 // JSON sin "Internet"
  test('materializar dos veces, o a la vez, crea un solo cargo')
  test('materializar después de la app vieja no duplica')                     // misma clave source/source_id
  test('interés de 10,000 al 24 % sin abonos: 232.00 el primer mes')
  ```
- [ ] **Step 2:** Run: `npm run prueba -- quincena automaticos`. Expected: FAIL.
- [ ] **Step 3:** Implementar. Run: `npm run prueba`. Expected: PASS.
- [ ] **Step 4:** Commit: `Leer la quincena completa en una sola consulta`.

### Task 7: `pagar` y `cerrar_vencido`

**Files:**
- Modify: `supabase/migrations/034_app_nueva.sql`
- Test: `nueva/pruebas/base/pagar.test.ts`

**Interfaces:**
- Consumes: `nq.pendientes`, `nq.efecto`, `asegurar_periodo`.
- Produces:
  - `public.pagar(p_op uuid, p_datos jsonb) → jsonb {op, resumen}`, con
    ```ts
    interface Pago {
      periodo: string                       // fin de la quincena que se está viendo
      pagos: { tipo: Pendiente['tipo']; id: string; cubre: string; monto: number; es_total: boolean }[]
      extra?: { card_id: string; monto: number }
    }
    ```
  - `public.cerrar_vencido(p_op uuid, p_datos jsonb {tipo, id, cubre}) → jsonb {op, resumen}`

Reglas, además de la tabla "Pagar" del diseño:
- El pago se registra en la quincena vista si es pasada; si es la actual o futura, en la actual. `covers_period_date` siempre es `cubre`.
- Cada pago debe estar en `nq.pendientes`; si no, `NQ_YA_PAGADO` y no se guarda ninguno. Bloquear la fila (`FOR UPDATE`) antes de comprobarlo.
- `es_total` con otro monto: en un fijo, cierra el concepto; si hay cuota de ese cargo, la cuota y el gasto toman el monto real. Sin `es_total`, queda pendiente el resto y `next_payment_date` **no** avanza. Una cuota de compra no acepta más de su monto (`NQ_MONTO`).
- Al avanzar `next_payment_date`, repetir el intervalo hasta pasar de `cubre`.
- **Convertir la parte del otro** cuando pago un fijo compartido por fecha o con otro monto, o cuando un crédito compartido queda liquidado: crea `inter_person_debts` por su parte real, `due_date = nq.inicio(cubre)`, **`card_id` nulo** (con tarjeta, la app vieja la sumaría al saldo), y una liquidación de $0. Si ya había liquidación por A, la deuda es por lo que falte y solo si es mayor a cero.
- `extra`: `period_payments` "Abono extra {tarjeta}" y un ajuste negativo en la tarjeta.
- `cerrar_vencido` no crea `period_payments`, salvo en fijos `quincenal`/`mensual`, donde lo crea en la quincena que cubre.

- [ ] **Step 1: Pruebas que fallan:**

  | Prueba | Resultado exacto |
  |---|---|
  | renta, 6,000 | `period_payments` 4,560; sigue la cuenta de Ale por 1,440 |
  | luz, 620, es total | pago 471.20; próximo pago `2027-02-20`; deuda de Ale 148.80 sin tarjeta; liquidación 0; `cuentas` muestra Luz una sola vez |
  | luz, 620, con 120 ya saldados | deuda de Ale 28.80 |
  | luz, 200, falta una parte | pago 152; sigue pendiente 300; la fecha no cambia |
  | cuota de 850 compartida, completa | cuota pagada; pago 646 |
  | cuota de 850, pago de 500 | cuotas 500 pagada y 350 pendiente; suman 850 |
  | fijo con tarjeta sin cargo itemizado, 300 | el saldo de la tarjeta baja 300 |
  | extra de 200 en `bbva` | el saldo baja 200 |
  | renta de enero pagada hoy | pago en el periodo de diciembre, `cubre 2027-01-14`; en enero ya no está pendiente |
  | vencido cerrado con "ya lo había pagado" | desaparece; "pagado" de esta quincena no cambia |
  | crédito compartido liquidado con su último pago | crédito inactivo; la parte de Ale sigue en `cuentas` |

  ```ts
  test('dos teléfonos pagan la misma renta a la vez')   // identificadores distintos: uno gana, el otro NQ_YA_PAGADO; un solo pago
  test('si un pago de la lista falla, no se guarda ninguno')
  test.each(todosLosPagos)('deshacer deja la base idéntica: %s')
  test('pagar no cambia lo libre')  // ingreso − pagado − pendiente − lo que debo es igual antes y después, con monto igual al registrado
  ```
- [ ] **Step 2:** Run: `npm run prueba -- pagar`. Expected: FAIL.
- [ ] **Step 3:** Implementar. Run: `npm run prueba`. Expected: PASS.
- [ ] **Step 4:** Commit: `Pagar con un solo movimiento reversible`.

### Task 8: Saldar cuentas, corregir y lo demás de la base

**Files:**
- Modify: `supabase/migrations/034_app_nueva.sql`
- Create: `supabase/regresar-034.sql`
- Test: `nueva/pruebas/base/saldar.test.ts`, `nueva/pruebas/base/convivencia.test.ts`, `nueva/pruebas/base/varios.test.ts`

**Interfaces:**
- Produces:
  - `public.confirmar_recibido(p_op uuid, p_datos jsonb) → jsonb {op, resumen}` con `{ periodo: string; neto: number; lineas: { tipo, id }[] | null }`; `null` = todo. `SECURITY DEFINER`, `search_path` fijo.
  - `public.corregir(p_viejo uuid, p_op uuid, p_datos jsonb) → jsonb`: deshace y registra en una transacción; solo para movimientos `registrar`.
  - `public.movimientos(p_limite int) → jsonb` `{ op, tipo, resumen, monto, fecha, registro: Registro | null, deshecho: boolean }[]`, lo más reciente primero.
  - `public.opciones_registro() → jsonb` `{ tarjetas: {id, nombre, tipo: 'credito'|'debito'}[], pareja, pct_pareja: number, conceptos: {concepto, categoria}[], diversion: {presupuesto, gastado} }`; solo tarjetas mías o compartidas, conceptos míos, sin repetir, máximo 200.
  - `public.guardar_ingreso(p_mensual numeric) → void`: actualiza también el ingreso de la quincena actual.
  - `public.cambiar_presupuesto(p_monto numeric) → void`: quincena actual.

Reglas de `confirmar_recibido`:
- Todo: el neto debe ser a favor de quien llama, o cero con líneas pendientes (`NQ_NO_TE_TOCA` si no). Una línea: debe ser a su favor.
- Si el neto o la suma de las líneas ya no es `neto`, lanzar `NQ_CAMBIO`.
- Fijo y crédito: liquidación con `payer` = deudor. Deuda: avanza una cuota o se cierra, igual que `components/shared/mark-debt-paid-button.tsx`; y crea en la quincena actual del **deudor** un `period_payments` "Pago a {acreedor}: {concepto}".
- `deshacer` de un `confirmar` pasa por una función con permisos propios que exige `owner_id = auth.uid()`.

- [ ] **Step 1: Pruebas que fallan**, con el escenario de cuentas:
  ```ts
  test('neto 1320 a favor de Lalo')                             // 1440 + 204 − 324
  test('Ale no puede confirmar el neto')                        // NQ_NO_TE_TOCA
  test('Ale sí confirma sola la línea de gas')
  test('saldar todo deja cuentas sin pendientes para los dos')
  test('saldar no cambia lo libre de ninguno')                  // Lalo 31,770.00 y Ale 9,254.68, antes y después
  test('los dos a la vez: una sola liquidación por concepto')
  test('con un neto viejo lanza NQ_CAMBIO')
  test('deuda a 3 meses: avanza a 1/3 y el vencimiento un mes')
  test('deshacer deja la base idéntica')
  test('Ale no deshace lo que confirmó Lalo')
  ```
  Lalo: 38,000 − 4,560 (renta) − 700 (internet) − 646 (súper) − 324 (gas) = 31,770. Ale: 12,000 − 1,440 − 204 − 102.32 − 999 = 9,254.68.
- [ ] **Step 2: Pruebas de convivencia que fallan.** `netoVieja(quien, fin)` y `saldoTarjetaVieja(card)` reproducen en la prueba las consultas de `app/(app)/dashboard/page.tsx:187-263,444-459` y `app/(app)/tarjetas/page.tsx:141-184`. Tras cada caso válido de las tareas 5, 7 y 8, el neto y el saldo de cada tarjeta coinciden con los de la app nueva.
- [ ] **Step 3: Pruebas de `varios` que fallan:** corregir de 850 a 580 deja solo el de 580; si el nuevo falla, queda el viejo; Ale ve a Lalo en `opciones_registro` y no ve la tarjeta `bbva`; guardar ingreso cambia el reparto y el ingreso de la quincena.
- [ ] **Step 4:** Run: `npm run prueba -- saldar convivencia varios`. Expected: FAIL.
- [ ] **Step 5:** Implementar. Run: `npm run prueba`. Expected: PASS, incluida `anon no ejecuta ninguna función de la 034`.
- [ ] **Step 6:** Escribir `supabase/regresar-034.sql`: repone las políticas anteriores y quita los permisos de las funciones nuevas, sin borrar tablas ni datos. Prueba: tras la 034 y este archivo, las políticas de `supabase/inventario.sql` son iguales a las de la base con 33 migraciones.
- [ ] **Step 7:** Commit: `Saldar cuentas en las dos direcciones y corregir movimientos`.

### Task 9: Cálculos y textos

**Files:**
- Create: `nueva/lib/fechas.ts`, `nueva/lib/dinero.ts`, `nueva/lib/inicio.ts`, `nueva/lib/nosotros.ts`, `nueva/lib/registro.ts`, `nueva/lib/errores.ts`
- Test: un `*.test.ts` junto a cada uno

**Interfaces:**
- Consumes: `tipos.ts`.
- Produces:
  ```ts
  // fechas.ts (cadenas yyyy-MM-dd)
  hoyEnMexico(ahora?: Date): string
  finDeQuincena(fecha: string): string;  inicioDeQuincena(fin: string): string
  moverQuincena(fin: string, n: number): string
  etiquetaQuincena(fin: string): string
  // dinero.ts
  leerMonto(texto: string): number | null;  pesos(n: number): string
  // inicio.ts
  interface Fila { clave: string; titulo: string; monto: number; parteOtro: number; vencido: boolean; tarjeta: boolean; pendientes: Pendiente[] }
  resumenInicio(q: Quincena): { libre: number; falta: number; neto: number; filas: Fila[] }
  repartirPago(fila: Fila, monto: number, esTotal: boolean): Pick<Pago, 'pagos' | 'extra'>
  // nosotros.ts
  resumenNosotros(q: Quincena): { neto: number; pendientes: Cuenta[]; proximas: Cuenta[]; saldadas: Cuenta[] }   // neto > 0: me deben
  // registro.ts
  validar(b: Borrador): { registro: Registro } | { campo: string; mensaje: string }
  frase(r: Registro, o: OpcionesRegistro): string
  categoriaSugerida(concepto: string, conocidos: {concepto, categoria}[]): ExpenseCategory
  // errores.ts
  mensajeDeError(e: unknown): string
  ```

- [ ] **Step 1: Pruebas que fallan:**
  - `hoyEnMexico(new Date('2027-01-15T00:30:00Z')) === '2027-01-14'`; `finDeQuincena('2026-12-31') === '2027-01-14'`; `finDeQuincena('2027-02-28') === '2027-03-14'`; `moverQuincena('2026-12-30', 1) === '2027-01-14'` y `-1 → '2026-12-14'`; `etiquetaQuincena('2026-12-30') === '15 – 30 de diciembre'`; `etiquetaQuincena('2027-01-14') === '31 de diciembre – 14 de enero'`.
  - `leerMonto`: `'850'→850`, `'1,250.50'→1250.5`, `'$ 850'→850`, `'12,5'→null`, `'0'→null`, `'-5'→null`, `'1.234'→null`, `''→null`. `pesos(850)→'$850'`, `pesos(70.5)→'$70.50'`, `pesos(-324)→'−$324'`.
  - `resumenInicio` con el escenario de cuentas, como Lalo: `libre 31770`, `falta 6700`, `neto 1320`; filas Renta e Internet en ese orden. Los vencidos van primero y luego por monto. Todas las cuotas y fijos de `bbva` son una sola fila; una tarjeta de débito no agrupa.
  - `repartirPago`: en una tarjeta con cuota 300, cuota 200 y fijo 100, pagar 400 → 300 completo y 100 parcial; pagar 650 → los tres completos y `extra` 50. En la fila de un solo fijo, 620 con `esTotal` → un pago de 620 total.
  - `categoriaSugerida('Super', …)` usa el último conocido, sin distinguir mayúsculas ni acentos; si no hay, las palabras clave de las migraciones 027 y 028; si no, `'otros'`. "Gasolina" es transporte, no servicios.
- [ ] **Step 2: Prueba de `frase`**, con textos exactos (BBVA, pareja Ale, 24 %, $850):

  | Elección | Texto |
  |---|---|
  | crédito, dos | `Se suma a BBVA. Ale te debe $204, su 24%.` |
  | crédito, mío | `Se suma a BBVA. Solo lo ves tú.` |
  | efectivo, dos | `Sale de tu efectivo. Ale te debe $204, su 24%.` |
  | efectivo, otro | `Sale de tu efectivo. Ale te debe todo: $850.` |
  | crédito, dos, 12 meses | `Se suma a BBVA en 12 pagos de $70.83. Ale te debe $17 en cada uno.` |
  | diversión, 2,250 gastados de 4,000 | `Se descuenta de Diversión. Quedarían $900 de $4,000.` |
  | se repite, dos, mensual, 15, paga yo | `Se repite cada mes, el 15. Lo pagas tú y Ale te debe $204 cada vez.` |
  | más adelante, `2027-02-05` | `Aparecerá en la quincena del 31 de enero.` |

- [ ] **Step 3: Prueba de `mensajeDeError`**, con textos exactos:

  | Código | Texto |
  |---|---|
  | `NQ_YA_PAGADO` | `Eso ya estaba pagado. Actualicé la lista.` |
  | `NQ_CAMBIO` | `Las cuentas cambiaron mientras las veías. Revísalas y vuelve a intentar.` |
  | `NQ_NO_TE_TOCA` | `Solo quien recibe el dinero puede marcarlo.` |
  | `NQ_DEPENDE:X` | `Primero deshaz este movimiento: X.` |
  | `NQ_TARJETA` | `Esa tarjeta no sirve para este gasto. Elige otra.` |
  | sin conexión | `No hay conexión. No se guardó; lo que escribiste sigue aquí.` |
  | cualquier otro | `No se guardó. Vuelve a intentar en unos minutos.` |

- [ ] **Step 4:** Run: `npm run prueba -- lib`. Expected: FAIL. Implementar. Expected: PASS.
- [ ] **Step 5:** Commit: `Agregar cálculos, frases y mensajes de la app nueva`.

### Task 10: Entrar, menú y modo de prueba

**Files:**
- Create: `nueva/lib/datos/llamar.ts`, `nueva/lib/datos/local.ts`, `nueva/proxy.ts`, `nueva/app/(auth)/entrar/page.tsx`, `nueva/app/(app)/layout.tsx`, `nueva/componentes/menu.tsx`, `nueva/app/manifest.ts`, íconos en `nueva/public/`, `nueva/app/api/keep-alive/route.ts`, `nueva/playwright.config.ts`, `nueva/pruebas/pantallas/servidor.ts`
- Modify: `nueva/app/layout.tsx`, `nueva/app/globals.css`, `nueva/vercel.json` (cron diario `0 12 * * *`)
- Test: `nueva/lib/datos/llamar.test.ts`, `nueva/pruebas/pantallas/entrar.spec.ts`

**Interfaces:**
- Produces: `llamar<T>(fn: string, args?: Record<string, unknown>): Promise<T>`, solo en servidor. Única vía a los datos.
- **Modo de prueba**: `llamar` usa `local.ts` solo si `NQ_PRUEBA_DB` empieza con `postgres://localhost` o `postgres://127.0.0.1`, no existe `VERCEL` y `NODE_ENV !== 'production'`. La persona sale de la cookie `nq_persona`. Si la variable existe y falta otra condición, la app no arranca.

- [ ] **Step 1: Prueba que falla:** las cuatro combinaciones del modo de prueba; con `VERCEL=1` lanza error.
- [ ] **Step 2:** Leer la guía de la versión instalada en `node_modules/next/dist/docs/` sobre `proxy`, cookies y acciones de servidor antes de escribir. Next 16 cambió estos nombres.
- [ ] **Step 3:** Invocar el skill `frontend-design:frontend-design` y fijar en `globals.css` los colores, la tipografía y los espacios de la sección 5 del diseño, en claro y oscuro. Las demás tareas solo usan esas variables.
- [ ] **Step 4:** Acceso con correo y contraseña; los mensajes salen de `lib/utils/login-error.ts`, copiado. Sin registro. Un perfil no aprobado ve "Tu cuenta todavía no tiene acceso."
- [ ] **Step 5:** Menú: Inicio, Nosotros, +, Tarjetas, Más. En esta parte, Tarjetas abre la app vieja en otra pestaña y lo dice: "Tarjetas (app anterior)".
- [ ] **Step 6: Pantallas.** Playwright levanta una base con `crearBase`, la app en modo de prueba y un teléfono de 390 × 844. `entrar.spec.ts`: sin sesión manda a `/entrar`; el menú se ve completo; el manifiesto responde 200 con ícono.
- [ ] **Step 7:** Run: `npm run prueba && npm run prueba:pantallas && npm run build`. Expected: PASS. Commit: `Agregar acceso, menú e instalación`.

### Task 11: Inicio

**Files:**
- Create: `nueva/app/(app)/page.tsx`, `nueva/app/acciones.ts`, `nueva/componentes/fila-pago.tsx`, `nueva/componentes/detalle-pago.tsx`, `nueva/componentes/lista-pagado.tsx`, `nueva/componentes/aviso.tsx`, `nueva/componentes/revisar-vencidos.tsx`, `nueva/componentes/selector-quincena.tsx`
- Test: `nueva/pruebas/pantallas/inicio.spec.ts`

**Interfaces:**
- Consumes: `resumenInicio`, `repartirPago`, `llamar`.
- Produces:
  ```ts
  // acciones.ts: todas devuelven { ok: true; op: string; resumen: string } | { ok: false; mensaje: string }
  pagarAccion(op: string, datos: Pago);  deshacerAccion(op: string)
  registrarAccion(op: string, datos: Registro);  corregirAccion(viejo: string, op: string, datos: Registro)
  confirmarAccion(op: string, datos: Confirmacion);  cerrarVencidoAccion(op: string, datos)
  ```
  `<Aviso>`: `avisar({ texto, deshacer?: string /* op */ })`, visible 8 s, anunciado a lectores de pantalla.

El identificador `op` se crea en el teléfono al abrir la acción, no al tocar, y se reutiliza si se reintenta.

- [ ] **Step 1: Pruebas de pantalla que fallan**, con el escenario de cuentas; la de Luz agrega `luz`:
  ```ts
  test('muestra lo libre, lo que falta y el neto')            // '$31,770', '$6,700', 'Ale te debe $1,320'
  test('un toque paga y Deshacer lo regresa')                 // "Pagado · Deshacer"; falta 700 → 6,700
  test('doble toque rápido: un solo pago')
  test('si el servidor falla, el círculo regresa y avisa')
  test('pagar otra cantidad en Luz: "Este fue el total"')     // 620 → Nosotros muestra Luz $148.80
  test('la fila BBVA se abre y deja pagar una sola compra')
  test('la primera vez pregunta por los vencidos')            // "Ya lo había pagado" y "Sigue pendiente"; no vuelve a preguntar
  test('cambiar de quincena conserva la elegida al recargar') // ?q=2027-01-14
  test('lo registrado en la app vieja sale sin deshacer')     // "Se registró en la app anterior"
  ```
- [ ] **Step 2:** Run: `npm run prueba:pantallas -- inicio`. Expected: FAIL.
- [ ] **Step 3:** Implementar según la sección 4.1. "Primera vez" se recuerda en el teléfono. Sin pendientes: "No queda nada por pagar en esta quincena."
- [ ] **Step 4:** Run: igual. Expected: PASS. Commit: `Agregar Inicio`.

### Task 12: Botón +

**Files:**
- Create: `nueva/componentes/registrar/hoja.tsx`, `nueva/componentes/registrar/opciones.tsx`, `nueva/componentes/registrar/detalle-como.tsx`
- Modify: `nueva/app/(app)/layout.tsx`
- Test: `nueva/pruebas/pantallas/registrar.spec.ts`

**Interfaces:**
- Consumes: `validar`, `frase`, `categoriaSugerida`, `registrarAccion`, `corregirAccion`, `opciones_registro`.
- Produces: `<HojaRegistro abierta inicial?: Registro corrige?: string /* op */ onCerrar>`; la tarea 13 la usa para corregir.

- [ ] **Step 1: Pruebas de pantalla que fallan:**
  ```ts
  test('súper compartido con lo recordado: escribir, + y Guardar')     // ≤ 4 toques además de escribir; los cuenta la prueba
  test('la frase cambia con cada elección')
  test('Efectivo quita "A meses"; "De Ale" quita "Se repite" y "Más adelante"; Diversión quita "¿Con qué?"')
  test('se repite, de los dos, con BBVA: no ofrece "cada quien"')
  test('"12,5" pide escribirlo como 1,250.50')
  test('sin conexión: avisa, conserva todo y al reintentar guarda uno') // context.setOffline
  test('doble toque en Guardar: un solo registro')
  test('Ale ve "De Lalo" y "De los dos"')
  test('recuerda la última tarjeta y de quién fue')
  test('"Súper" sugiere Alimentación y se puede cambiar')
  ```
- [ ] **Step 2:** Run: `npm run prueba:pantallas -- registrar`. Expected: FAIL.
- [ ] **Step 3:** Implementar según la sección 4.2, con `inputmode="decimal"` y el foco en el monto. Si una elección vuelve imposible otra, la otra regresa a su valor inicial; la frase ya refleja el cambio.
- [ ] **Step 4:** Run: igual. Expected: PASS. Commit: `Agregar el botón para registrar cualquier gasto`.

### Task 13: Nosotros, Movimientos y Más

**Files:**
- Create: `nueva/app/(app)/nosotros/page.tsx`, `nueva/app/(app)/movimientos/page.tsx`, `nueva/app/(app)/mas/page.tsx`, `nueva/componentes/cuenta.tsx`, `nueva/componentes/diversion.tsx`, `nueva/componentes/ingreso.tsx`
- Test: `nueva/pruebas/pantallas/nosotros.spec.ts`, `nueva/pruebas/pantallas/movimientos.spec.ts`

**Interfaces:**
- Consumes: `resumenNosotros`, `confirmarAccion`, `deshacerAccion`, `HojaRegistro`.

- [ ] **Step 1: Pruebas de pantalla que fallan:**
  ```ts
  test('Lalo ve "Ale te debe $1,320" y el desglose con −$324')
  test('"Ya me pagó" deja "Están a mano"; Deshacer lo regresa')
  test('Ale ve "Le debes $1,320 a Lalo" y no ve el botón para saldar todo')
  test('Ale confirma solo la línea de Gas')
  test('lo de BBVA sale en "Para la próxima quincena" y no suma')
  test('una renta de enero sin saldar avisa en febrero y lleva a esa quincena')
  test('Diversión: "Quedan $2,600 de $4,000"; Ale cambia el presupuesto')
  test('Movimientos: corregir 850 a 580 abre el + con los datos y deja uno')
  test('borrar una compra ya pagada dice qué deshacer primero')
  test('cambiar el ingreso actualiza lo libre')
  ```
- [ ] **Step 2:** Run: `npm run prueba:pantallas -- nosotros movimientos`. Expected: FAIL.
- [ ] **Step 3:** Implementar según las secciones 4.3, 4.4 y 4.6. Los pagos y confirmaciones tienen "Deshacer"; solo los registros tienen "Corregir" y "Borrar". "Más" enlaza a la app vieja en Gastos fijos, Proyectos y Análisis, con "(app anterior)".
- [ ] **Step 4:** Run: `npm run prueba && npm run prueba:pantallas && npm run build`. Expected: PASS.
- [ ] **Step 5:** Recorrer las pantallas en el navegador integrado, como Lalo y como Ale, a 390 px y en escritorio, en claro y oscuro. Corregir lo que no cumpla la sección 5.
- [ ] **Step 6:** Commit: `Agregar Nosotros, Movimientos y Más`.

### Task 14: Publicar

**Cada paso marcado con (permiso) espera un sí de Eduardo para ese paso.**

- [ ] **Step 0 (aprobación):** Pedido por Eduardo el 2026-12-16: mostrarle el rediseño en pantalla, con la app corriendo y datos inventados, y esperar su visto bueno. Sin él no se toca la base real ni se publica.
- [ ] **Step 1:** Revisión completa de la rama con superpowers:requesting-code-review. Corregir lo que bloquee.
- [ ] **Step 2 (permiso):** Respaldar la base real con `npx supabase db dump --linked`, esquema y datos, en una carpeta fuera del repositorio que elija Eduardo. Comprobar que los archivos no están vacíos y que el respaldo se restaura en una base local temporal; borrar esa base al terminar.
- [ ] **Step 3:** En esa restauración, antes de borrarla: aplicar la 034 y comparar `netoVieja` y `saldoTarjetaVieja` antes y después, para Lalo y Ale. Expected: idénticos. Reportar solo si coinciden, sin montos. La comprobación usa datos reales, así que va incluida en el permiso del paso 2.
- [ ] **Step 4:** `npx supabase db push --linked --dry-run`. Expected: lista solo `034_app_nueva.sql`.
- [ ] **Step 5 (permiso):** `npx supabase db push --linked`. Incluye comprobar después, con la llave pública y sin sesión, que `quincena`, `registrar` y las cinco vistas responden `permission denied`.
- [ ] **Step 6:** Eduardo abre la app vieja y confirma que Inicio y Tarjetas se ven igual. Si algo falla, correr `supabase/regresar-034.sql` (permiso); para volver a encenderla, `supabase/encender-034.sql`.
- [ ] **Step 7 (permiso):** Crear el proyecto `nuestra-quincena` en Vercel con carpeta raíz `nueva/` y las dos variables públicas de Supabase. Si el nombre está ocupado, consultar otro. Unir `app-nueva` a `main` y subir.
- [ ] **Step 8:** En la dirección publicada: `/entrar` responde, `/api/keep-alive` devuelve `{ ok: true }` y el manifiesto carga. Eduardo y Ale entran, la instalan y registran su primer gasto real.
- [ ] **Step 9:** Anotar en la memoria del proyecto la dirección nueva y que `period_payments` guarda mi parte.
