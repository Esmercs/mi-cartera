-- App nueva (Nuestra Quincena): tablas, reglas de acceso y funciones.
-- Diseño: docs/superpowers/specs/2026-12-16-app-nueva-design.md, secciones 6 y 7.
--
-- No borra ni cambia datos. Para regresar las reglas de acceso y cerrar las funciones sin
-- perder nada: supabase/regresar-034.sql.
--
-- Regla central: period_payments guarda MI parte; card_expenses y sus cuotas, el total.
--
-- Las funciones que llama la app están en public. Las internas están en el esquema nq, que la
-- API no expone. Corren con los permisos de quien llama, salvo las que dicen SECURITY DEFINER.

-- ═════════════════════════════════════════════════════════════════════════════
-- 1. Tablas y columnas
-- ═════════════════════════════════════════════════════════════════════════════

CREATE SCHEMA IF NOT EXISTS nq;
REVOKE ALL ON SCHEMA nq FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA nq TO authenticated;

-- La 015 figura como aplicada en la base real, pero la tabla no existe.
CREATE TABLE IF NOT EXISTS projections (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id       UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  concept        TEXT NOT NULL,
  amount         DECIMAL(12,2) NOT NULL,
  projected_date DATE NOT NULL,
  card_id        UUID REFERENCES cards(id),
  notes          TEXT,
  is_paid        BOOLEAN NOT NULL DEFAULT FALSE,
  paid_at        DATE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE projections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON projections FROM anon;

-- Cada acción hecha en la app nueva, con lo que cambió, para poder deshacerla exactamente.
-- El identificador lo crea el teléfono: si la misma acción llega dos veces, solo cuenta una.
CREATE TABLE app_operations (
  id         UUID PRIMARY KEY,
  owner_id   UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN ('registrar', 'pagar', 'confirmar', 'cerrar_vencido')),
  summary    TEXT NOT NULL,
  amount     NUMERIC(12,2) NOT NULL,
  payload    JSONB NOT NULL,
  result     JSONB,
  effects    JSONB NOT NULL DEFAULT '[]',   -- [{tabla, antes, despues}], en el orden en que pasó
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  undone_at  TIMESTAMPTZ
);
CREATE INDEX app_operations_owner_idx ON app_operations (owner_id, created_at DESC);
ALTER TABLE app_operations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app_operations FROM anon;

CREATE TABLE app_config (
  clave TEXT PRIMARY KEY,
  valor TEXT NOT NULL
);
ALTER TABLE app_config ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app_config FROM anon;

-- Los pagos de la app vieja se reconocen por concepto y tarjeta; los nuevos, por identificador.
ALTER TABLE period_payments
  ADD COLUMN IF NOT EXISTS recurring_expense_id UUID REFERENCES recurring_expenses(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS credit_id            UUID REFERENCES credits(id)            ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS projection_id        UUID REFERENCES projections(id)        ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS covers_period_date   DATE,                           -- quincena que cubre
  ADD COLUMN IF NOT EXISTS closes_item          BOOLEAN NOT NULL DEFAULT FALSE, -- ya no queda nada pendiente
  ADD COLUMN IF NOT EXISTS operation_id         UUID;                           -- NULL = app vieja

-- ═════════════════════════════════════════════════════════════════════════════
-- 2. Auxiliares: hoy, quién soy y las quincenas
-- ═════════════════════════════════════════════════════════════════════════════

-- Hoy en la Ciudad de México. El servidor usa UTC, que cambia de día seis horas antes.
-- Los ajustes nq.hoy y nq.ahora existen solo para las pruebas; la API no puede fijarlos.
CREATE FUNCTION nq.hoy() RETURNS date LANGUAGE sql STABLE AS $$
  SELECT COALESCE(
    nullif(current_setting('nq.hoy', true), '')::date,
    (COALESCE(nullif(current_setting('nq.ahora', true), '')::timestamptz, now())
      AT TIME ZONE 'America/Mexico_City')::date)
$$;

-- 'lalo' o 'ale'. Con permisos propios porque las reglas de acceso la usan en cada fila.
CREATE FUNCTION nq.yo() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT lower(display_name) FROM profiles
   WHERE id = auth.uid() AND status = 'approved' AND lower(display_name) IN ('lalo', 'ale')
$$;

CREATE FUNCTION nq.otro() RETURNS text LANGUAGE sql STABLE AS $$
  SELECT CASE nq.yo() WHEN 'lalo' THEN 'ale' WHEN 'ale' THEN 'lalo' END
$$;

-- Las quincenas se identifican por su último día (día 14 o penúltimo del mes), como en la vieja.
-- Esta da el primero, que también es el día de pago.
CREATE FUNCTION nq.inicio(fin date) RETURNS date LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN extract(day FROM fin) = 14
              THEN date_trunc('month', fin)::date - 1
              ELSE date_trunc('month', fin)::date + 14 END
$$;

CREATE FUNCTION nq.dia_pago(fin date) RETURNS smallint LANGUAGE sql IMMUTABLE AS $$
  SELECT (CASE WHEN extract(day FROM fin) = 14 THEN 30 ELSE 15 END)::smallint
$$;

CREATE FUNCTION nq.siguiente_quincena(fin date) RETURNS date LANGUAGE sql IMMUTABLE AS $$
  SELECT public.quincena_end(fin + 1)
$$;

CREATE FUNCTION nq.quincena_actual() RETURNS date LANGUAGE sql STABLE AS $$
  SELECT public.quincena_end(nq.hoy())
$$;

-- Gemela de nextPaymentDate() en lib/utils/date-utils.ts.
CREATE FUNCTION nq.siguiente_fecha(fecha date, intervalo text) RETURNS date LANGUAGE sql IMMUTABLE AS $$
  SELECT (fecha + CASE intervalo
    WHEN 'quincenal'  THEN interval '15 days'
    WHEN 'c/15 dias'  THEN interval '15 days'
    WHEN 'c/21 dias'  THEN interval '21 days'
    WHEN 'bimestral'  THEN interval '2 months'
    WHEN 'trimestral' THEN interval '3 months'
    WHEN 'anual'      THEN interval '12 months'
    ELSE interval '1 month' END)::date
$$;

-- Los que tocan por día de pago. Los demás tocan por fecha (next_payment_date).
CREATE FUNCTION nq.mensual(intervalo text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT intervalo IN ('quincenal', 'mensual')
$$;

INSERT INTO app_config (clave, valor)
VALUES ('primera_quincena', nq.siguiente_quincena(nq.quincena_actual())::text);

-- Solo identificador y nombre: es lo único que una persona necesita de la otra.
CREATE FUNCTION public.pareja() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('id', p.id, 'nombre', p.display_name)
    FROM profiles p
   WHERE p.status = 'approved' AND lower(p.display_name) = nq.otro()
   LIMIT 1
$$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 3. Reglas de acceso: cada quien lo suyo y lo de los dos, también el administrador
-- ═════════════════════════════════════════════════════════════════════════════
-- "Lo mío" es owner_id = yo, o mi nombre en ownership (hubo tarjetas sin owner_id).
-- Al escribir, además, la fila tiene que quedar mía o de los dos.

CREATE FUNCTION nq.lo_veo(dueno uuid, de_quien text) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT public.is_approved() AND (de_quien = 'shared' OR dueno = auth.uid() OR de_quien = nq.yo())
$$;

CREATE FUNCTION nq.lo_puedo_guardar(dueno uuid, de_quien text) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT public.is_approved()
     AND de_quien IN ('shared', nq.yo())
     AND (dueno IS NULL OR dueno = auth.uid())
$$;

DROP POLICY IF EXISTS projections_all ON projections;
CREATE POLICY projections_all ON projections FOR ALL TO authenticated
  USING      (is_approved() AND owner_id = auth.uid())
  WITH CHECK (is_approved() AND owner_id = auth.uid());

-- Los de tipo 'confirmar' tocan filas de las dos personas al deshacerse. Los escribe solo
-- confirmar_recibido(), para que nadie pueda inventar sus efectos.
CREATE POLICY app_operations_select ON app_operations FOR SELECT TO authenticated
  USING (is_approved() AND owner_id = auth.uid());
CREATE POLICY app_operations_insert ON app_operations FOR INSERT TO authenticated
  WITH CHECK (is_approved() AND owner_id = auth.uid() AND kind <> 'confirmar');
CREATE POLICY app_operations_update ON app_operations FOR UPDATE TO authenticated
  USING      (is_approved() AND owner_id = auth.uid() AND kind <> 'confirmar')
  WITH CHECK (is_approved() AND owner_id = auth.uid() AND kind <> 'confirmar');

CREATE POLICY app_config_select ON app_config FOR SELECT TO authenticated
  USING (is_approved());

DROP POLICY "cards_select" ON cards;
CREATE POLICY "cards_select" ON cards FOR SELECT TO authenticated
  USING (nq.lo_veo(owner_id, ownership));
DROP POLICY "cards_insert_approved" ON cards;
CREATE POLICY "cards_insert_approved" ON cards FOR INSERT TO authenticated
  WITH CHECK (nq.lo_puedo_guardar(owner_id, ownership));
DROP POLICY "cards_update_own" ON cards;
CREATE POLICY "cards_update_own" ON cards FOR UPDATE TO authenticated
  USING (nq.lo_veo(owner_id, ownership)) WITH CHECK (nq.lo_puedo_guardar(owner_id, ownership));

DROP POLICY "recurring_select" ON recurring_expenses;
CREATE POLICY "recurring_select" ON recurring_expenses FOR SELECT TO authenticated
  USING (nq.lo_veo(owner_id, ownership));
DROP POLICY "recurring_insert" ON recurring_expenses;
CREATE POLICY "recurring_insert" ON recurring_expenses FOR INSERT TO authenticated
  WITH CHECK (nq.lo_puedo_guardar(owner_id, ownership));
DROP POLICY "recurring_update" ON recurring_expenses;
CREATE POLICY "recurring_update" ON recurring_expenses FOR UPDATE TO authenticated
  USING (nq.lo_veo(owner_id, ownership)) WITH CHECK (nq.lo_puedo_guardar(owner_id, ownership));
DROP POLICY "recurring_delete" ON recurring_expenses;
CREATE POLICY "recurring_delete" ON recurring_expenses FOR DELETE TO authenticated
  USING (nq.lo_veo(owner_id, ownership));

DROP POLICY "credits_select" ON credits;
CREATE POLICY "credits_select" ON credits FOR SELECT TO authenticated
  USING (nq.lo_veo(owner_id, ownership));
DROP POLICY "credits_insert" ON credits;
CREATE POLICY "credits_insert" ON credits FOR INSERT TO authenticated
  WITH CHECK (nq.lo_puedo_guardar(owner_id, ownership));
DROP POLICY "credits_update" ON credits;
CREATE POLICY "credits_update" ON credits FOR UPDATE TO authenticated
  USING (nq.lo_veo(owner_id, ownership)) WITH CHECK (nq.lo_puedo_guardar(owner_id, ownership));
DROP POLICY "credits_delete" ON credits;
CREATE POLICY "credits_delete" ON credits FOR DELETE TO authenticated
  USING (nq.lo_veo(owner_id, ownership));

-- Basta con ver el crédito: la consulta interna ya pasa por credits_select.
DROP POLICY "cm_select" ON credit_movements;
CREATE POLICY "cm_select" ON credit_movements FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM credits c WHERE c.id = credit_movements.credit_id));
DROP POLICY "cm_insert" ON credit_movements;
CREATE POLICY "cm_insert" ON credit_movements FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM credits c WHERE c.id = credit_movements.credit_id));
DROP POLICY "cm_delete" ON credit_movements;
CREATE POLICY "cm_delete" ON credit_movements FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM credits c WHERE c.id = credit_movements.credit_id)
         AND (kind = 'interest' OR created_by = auth.uid()));

DROP POLICY "periods_select_own" ON periods;
CREATE POLICY "periods_select_own" ON periods FOR SELECT TO authenticated
  USING (is_approved() AND owner_id = auth.uid());
DROP POLICY "period_payments_select" ON period_payments;
CREATE POLICY "period_payments_select" ON period_payments FOR SELECT TO authenticated
  USING (is_approved() AND EXISTS (
    SELECT 1 FROM periods p WHERE p.id = period_payments.period_id AND p.owner_id = auth.uid()));

-- Tablas archivadas de planes a meses.
DROP POLICY "installment_select" ON installment_plans;
CREATE POLICY "installment_select" ON installment_plans FOR SELECT TO authenticated
  USING (nq.lo_veo(owner_id, ownership));
DROP POLICY "installment_insert" ON installment_plans;
CREATE POLICY "installment_insert" ON installment_plans FOR INSERT TO authenticated
  WITH CHECK (nq.lo_puedo_guardar(owner_id, ownership));
DROP POLICY "installment_update" ON installment_plans;
CREATE POLICY "installment_update" ON installment_plans FOR UPDATE TO authenticated
  USING (nq.lo_veo(owner_id, ownership)) WITH CHECK (nq.lo_puedo_guardar(owner_id, ownership));
DROP POLICY installment_delete ON installment_plans;
CREATE POLICY installment_delete ON installment_plans FOR DELETE TO authenticated
  USING (nq.lo_veo(owner_id, ownership));
DROP POLICY "installment_payments_select" ON installment_payments;
CREATE POLICY "installment_payments_select" ON installment_payments FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM installment_plans ip WHERE ip.id = installment_payments.plan_id));
DROP POLICY "installment_payments_insert" ON installment_payments;
CREATE POLICY "installment_payments_insert" ON installment_payments FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM installment_plans ip WHERE ip.id = installment_payments.plan_id));

-- El presupuesto de diversión es de los dos.
DROP POLICY "fun_budget_update" ON fun_budget_periods;
CREATE POLICY "fun_budget_update" ON fun_budget_periods FOR UPDATE TO authenticated
  USING (is_approved());

-- ═════════════════════════════════════════════════════════════════════════════
-- Permisos. Va al final: una función nueva nace abierta para PUBLIC y para anon.
-- ═════════════════════════════════════════════════════════════════════════════
DO $$
DECLARE
  f record;
  -- Las que se saltan las reglas de acceso y solo llaman otras funciones con permisos propios.
  cerradas text[] := ARRAY[]::text[];
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS firma, p.proname, n.nspname
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'nq'
        OR (n.nspname = 'public' AND p.proname = ANY (ARRAY['pareja']))
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f.firma);
    IF f.nspname = 'nq' AND f.proname = ANY (cerradas) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM authenticated', f.firma);
    ELSE
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f.firma);
    END IF;
  END LOOP;
END $$;
