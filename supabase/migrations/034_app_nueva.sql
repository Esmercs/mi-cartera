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
-- 4. Escribir y deshacer
-- ═════════════════════════════════════════════════════════════════════════════
-- Toda acción sigue el mismo camino: aparta su renglón en app_operations, escribe con
-- nq.insertar / nq.actualizar (que devuelven el antes y el después de la fila) y cierra el
-- renglón. Deshacer recorre esos efectos al revés. Los errores que la app traduce a un mensaje
-- empiezan con NQ_.

CREATE FUNCTION nq.exigir_tabla(tabla text) RETURNS void LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
  IF tabla IS NULL OR tabla <> ALL (ARRAY[
    'card_expenses', 'card_expense_installments', 'inter_person_debts', 'period_payments',
    'fun_expenses', 'projections', 'recurring_expenses', 'internal_debt_settlements',
    'credit_settlements', 'credit_movements', 'credits'
  ]) THEN
    RAISE EXCEPTION 'NQ_NO_EXISTE';
  END IF;
END $$;

-- Inserta solo las columnas que vienen en `fila`; las demás toman su valor por defecto.
-- La zona horaria va fija para que el antes y el después se escriban siempre igual.
CREATE FUNCTION nq.insertar(tabla text, fila jsonb) RETURNS jsonb LANGUAGE plpgsql SET search_path = public SET timezone = 'UTC' AS $$
DECLARE
  columnas text := (SELECT string_agg(quote_ident(k), ', ') FROM jsonb_object_keys(fila) k);
  despues jsonb;
BEGIN
  PERFORM nq.exigir_tabla(tabla);
  EXECUTE format('INSERT INTO %1$I AS t (%2$s) SELECT %2$s FROM jsonb_populate_record(NULL::%1$I, $1)
                  RETURNING to_jsonb(t)', tabla, columnas)
     INTO despues USING fila;
  RETURN jsonb_build_object('tabla', tabla, 'antes', NULL, 'despues', despues);
END $$;

CREATE FUNCTION nq.actualizar(tabla text, p_id uuid, cambios jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path = public SET timezone = 'UTC' AS $$
DECLARE
  columnas text := (SELECT string_agg(quote_ident(k), ', ') FROM jsonb_object_keys(cambios) k);
  antes jsonb;
  despues jsonb;
BEGIN
  PERFORM nq.exigir_tabla(tabla);
  EXECUTE format('SELECT to_jsonb(t) FROM %I t WHERE id = $1 FOR UPDATE', tabla) INTO antes USING p_id;
  EXECUTE format('UPDATE %1$I AS t SET (%2$s) = (SELECT %2$s FROM jsonb_populate_record(NULL::%1$I, $1))
                  WHERE id = $2 RETURNING to_jsonb(t)',
                 tabla, columnas)
     INTO despues USING cambios, p_id;
  -- Si una regla de acceso lo impide, UPDATE no falla: simplemente no toca nada.
  IF despues IS NULL THEN RAISE EXCEPTION 'NQ_NO_EXISTE'; END IF;
  RETURN jsonb_build_object('tabla', tabla, 'antes', antes, 'despues', despues);
END $$;

-- Aparta el identificador. Devuelve NULL si es nuevo, o el resultado anterior si ya se usó. Si
-- la misma acción llega dos veces a la vez, la segunda espera aquí a que termine la primera.
CREATE FUNCTION nq.apartar(p_op uuid, p_tipo text, p_datos jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  previo jsonb;
BEGIN
  INSERT INTO app_operations (id, owner_id, kind, summary, amount, payload)
  VALUES (p_op, auth.uid(), p_tipo, '', 0, p_datos)
  ON CONFLICT (id) DO NOTHING;
  IF FOUND THEN RETURN NULL; END IF;

  SELECT result INTO previo FROM app_operations
   WHERE id = p_op AND owner_id = auth.uid() AND kind = p_tipo;
  IF previo IS NULL THEN RAISE EXCEPTION 'NQ_NO_EXISTE'; END IF;
  RETURN previo;
END $$;

CREATE FUNCTION nq.concluir(p_op uuid, p_resumen text, p_monto numeric, p_efectos jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  r jsonb := jsonb_build_object('op', p_op, 'resumen', p_resumen);
BEGIN
  UPDATE app_operations SET summary = p_resumen, amount = p_monto, effects = p_efectos, result = r
   WHERE id = p_op AND owner_id = auth.uid();
  RETURN r;
END $$;

-- ¿Hay algo que cuelga de un fijo que se quiere borrar?
CREATE FUNCTION nq.fijo_en_uso(p_id uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM period_payments WHERE recurring_expense_id = p_id)
      OR EXISTS (SELECT 1 FROM internal_debt_settlements WHERE recurring_expense_id = p_id)
      OR EXISTS (SELECT 1 FROM card_expenses WHERE source_id = p_id)
$$;

CREATE FUNCTION nq.deshacer_efectos(p_op uuid, efectos jsonb) RETURNS void
LANGUAGE plpgsql SET search_path = public SET timezone = 'UTC' AS $$
DECLARE
  e jsonb;
  tabla text;
  fila uuid;
  actual jsonb;
  columnas text;
  tocadas int;
  posterior text;
BEGIN
  FOR e IN SELECT x.v FROM jsonb_array_elements(efectos) WITH ORDINALITY AS x(v, n) ORDER BY x.n DESC LOOP
    tabla := e ->> 'tabla';
    PERFORM nq.exigir_tabla(tabla);
    fila := (e -> 'despues' ->> 'id')::uuid;
    EXECUTE format('SELECT to_jsonb(t) FROM %I t WHERE id = $1', tabla) INTO actual USING fila;

    -- Solo si la fila sigue como la dejó este movimiento.
    IF actual IS NULL OR NOT actual @> (e -> 'despues')
       OR (tabla = 'recurring_expenses' AND e -> 'antes' = 'null' AND nq.fijo_en_uso(fila)) THEN
      SELECT o.summary INTO posterior FROM app_operations o
       WHERE o.owner_id = auth.uid() AND o.id <> p_op AND o.undone_at IS NULL
         AND position(fila::text IN o.effects::text) > 0
       ORDER BY o.created_at DESC LIMIT 1;
      RAISE EXCEPTION 'NQ_DEPENDE:%', COALESCE(posterior, '');
    END IF;

    IF e -> 'antes' = 'null' THEN
      EXECUTE format('DELETE FROM %I WHERE id = $1', tabla) USING fila;
    ELSE
      columnas := (SELECT string_agg(quote_ident(k), ', ') FROM jsonb_object_keys(e -> 'antes') k);
      EXECUTE format('UPDATE %1$I SET (%2$s) = (SELECT %2$s FROM jsonb_populate_record(NULL::%1$I, $1))
                      WHERE id = $2', tabla, columnas) USING e -> 'antes', fila;
    END IF;
    GET DIAGNOSTICS tocadas = ROW_COUNT;
    IF tocadas <> 1 THEN RAISE EXCEPTION 'NQ_DEPENDE:'; END IF;
  END LOOP;
END $$;

CREATE FUNCTION public.deshacer(p_op uuid) RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  o app_operations;
BEGIN
  SELECT * INTO o FROM app_operations WHERE id = p_op AND owner_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NQ_NO_EXISTE'; END IF;
  IF o.undone_at IS NULL THEN
    PERFORM nq.deshacer_efectos(p_op, o.effects);
    UPDATE app_operations SET undone_at = now() WHERE id = p_op;
  END IF;
  RETURN jsonb_build_object('op', p_op);
END $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 5. Registrar
-- ═════════════════════════════════════════════════════════════════════════════

CREATE FUNCTION nq.leer_fecha(t text) RETURNS date LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
  IF t IS NULL OR t = '' THEN RETURN NULL; END IF;
  IF t !~ '^\d{4}-\d{2}-\d{2}$' THEN RAISE EXCEPTION 'NQ_FECHA'; END IF;
  RETURN t::date;
EXCEPTION WHEN datetime_field_overflow OR invalid_datetime_format THEN
  RAISE EXCEPTION 'NQ_FECHA';
END $$;

CREATE FUNCTION nq.leer_monto(t text) RETURNS numeric LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  n numeric;
BEGIN
  n := round(t::numeric, 2);
  IF n IS NULL OR n = 'NaN' OR n <= 0 OR n > 9999999999.99 THEN RAISE EXCEPTION 'NQ_MONTO'; END IF;
  RETURN n;
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN
  RAISE EXCEPTION 'NQ_MONTO';
END $$;

-- Lo que le toca a cada quien de un monto: Lalo su porcentaje redondeado y Ale el resto, para
-- que siempre sumen el total (igual que recurring_expenses_split).
CREATE FUNCTION nq.parte(monto numeric, quien text) RETURNS numeric LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT CASE quien WHEN 'lalo' THEN round(monto * lalo_pct / 100, 2)
                    ELSE monto - round(monto * lalo_pct / 100, 2) END
    FROM get_split_percentages()
$$;

CREATE FUNCTION nq.porcentaje(quien text) RETURNS numeric LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT CASE quien WHEN 'lalo' THEN lalo_pct ELSE ale_pct END FROM get_split_percentages()
$$;

CREATE FUNCTION nq.ingreso_quincenal(p_owner uuid) RETURNS numeric LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT COALESCE((SELECT round(amount / 2, 2) FROM income_config
                    WHERE owner_id = p_owner ORDER BY valid_from DESC LIMIT 1), 0)
$$;

-- La quincena de una persona que contiene una fecha. La crea si falta, como hace la vieja.
CREATE FUNCTION nq.periodo_de(p_owner uuid, p_fecha date) RETURNS uuid LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  fin date := quincena_end(p_fecha);
  ingreso numeric := nq.ingreso_quincenal(p_owner);
  r uuid;
BEGIN
  INSERT INTO periods (owner_id, period_date, label, income, budget_fijos, budget_extra)
  VALUES (p_owner, fin, to_char(nq.inicio(fin), 'DD/MM/YYYY') || ' – ' || to_char(fin, 'DD/MM/YYYY'), ingreso, ingreso, 0)
  ON CONFLICT (owner_id, period_date) DO NOTHING;
  SELECT id INTO r FROM periods WHERE owner_id = p_owner AND period_date = fin;
  RETURN r;
END $$;

CREATE FUNCTION public.asegurar_periodo(p_fecha date) RETURNS uuid LANGUAGE sql SET search_path = public AS $$
  SELECT nq.periodo_de(auth.uid(), p_fecha)
$$;

-- El presupuesto de diversión de la quincena. Si falta, lo crea con el último que hubo.
CREATE FUNCTION nq.presupuesto_de(p_fecha date) RETURNS uuid LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  fin date := quincena_end(p_fecha);
  r uuid;
BEGIN
  INSERT INTO fun_budget_periods (period_start, period_end, base_budget)
  VALUES (nq.inicio(fin), fin, COALESCE(
    (SELECT base_budget FROM fun_budget_periods WHERE period_start < nq.inicio(fin) ORDER BY period_start DESC LIMIT 1),
    4000))
  ON CONFLICT (period_start) DO NOTHING;
  SELECT id INTO r FROM fun_budget_periods WHERE period_start = nq.inicio(fin);
  RETURN r;
END $$;

CREATE FUNCTION public.registrar(p_op uuid, p_datos jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  previo    jsonb := nq.apartar(p_op, 'registrar', p_datos);
  efectos   jsonb := '[]';
  e         jsonb;

  monto     numeric := nq.leer_monto(p_datos ->> 'monto');
  concepto  text := btrim(COALESCE(p_datos ->> 'concepto', ''));
  categoria text := p_datos ->> 'categoria';
  medio     text := p_datos -> 'medio' ->> 'tipo';
  tarjeta   uuid := (p_datos -> 'medio' ->> 'card_id')::uuid;
  de        text := p_datos ->> 'de';
  como      text := p_datos ->> 'como';
  dia       date := COALESCE(nq.leer_fecha(p_datos ->> 'fecha'), nq.hoy());
  fecha     date := nq.leer_fecha(p_datos ->> 'fecha_pago');
  meses     int := 1;
  credito   boolean := medio = 'credito';

  intervalo text := p_datos ->> 'intervalo';
  paga      text := p_datos ->> 'paga';
  cargo     date := nq.leer_fecha(p_datos ->> 'fecha_cargo');
  proxima   date := nq.leer_fecha(p_datos ->> 'proxima_fecha');
  dia_pago  int := (p_datos ->> 'dia_pago')::int;

  pct       numeric := 0;       -- de la otra persona
  cuota     numeric;
  mi_parte  numeric;
  deuda     uuid;
  gasto     uuid;
  i         int;
BEGIN
  IF previo IS NOT NULL THEN RETURN previo; END IF;

  -- ── Lo que no se puede combinar ──
  IF concepto = '' OR length(concepto) > 200 THEN RAISE EXCEPTION 'NQ_CONCEPTO'; END IF;
  IF de IS NULL OR como IS NULL
     OR de <> ALL (ARRAY['mio', 'dos', 'otro', 'diversion'])
     OR como <> ALL (ARRAY['una_vez', 'a_meses', 'se_repite', 'mas_adelante'])
     OR (de = 'diversion' AND como <> 'una_vez')
     OR (de = 'otro' AND como IN ('se_repite', 'mas_adelante'))
     OR (de = 'dos' AND como = 'mas_adelante') THEN
    RAISE EXCEPTION 'NQ_COMBINACION';
  END IF;
  IF dia > nq.hoy() THEN RAISE EXCEPTION 'NQ_FECHA'; END IF;
  IF categoria IS NULL OR categoria <> ALL (ARRAY['vivienda', 'servicios', 'alimentacion', 'transporte',
       'suscripciones', 'salud', 'mascotas', 'ropa', 'hogar', 'diversion', 'otros']) THEN
    categoria := 'otros';
  END IF;

  IF de = 'diversion' THEN
    efectos := efectos || nq.insertar('fun_expenses', jsonb_build_object(
      'budget_period_id', nq.presupuesto_de(dia), 'concept', concepto, 'amount', monto,
      'expense_date', dia, 'registered_by', auth.uid()));
    RETURN nq.concluir(p_op, concepto, monto, efectos);
  END IF;

  -- ── La tarjeta: que exista, que la pueda usar y que sea del tipo que dice ──
  IF medio = 'efectivo' THEN
    tarjeta := NULL;
  ELSIF medio IS NULL OR medio <> ALL (ARRAY['credito', 'debito']) OR NOT EXISTS (
    SELECT 1 FROM cards c WHERE c.id = tarjeta AND c.is_active
       AND c.card_type = CASE medio WHEN 'credito' THEN 'credit' ELSE 'debit' END) THEN
    RAISE EXCEPTION 'NQ_TARJETA';
  END IF;

  IF como = 'mas_adelante' THEN
    IF fecha IS NULL OR fecha < nq.hoy() THEN RAISE EXCEPTION 'NQ_FECHA'; END IF;
    efectos := efectos || nq.insertar('projections', jsonb_build_object(
      'owner_id', auth.uid(), 'concept', concepto, 'amount', monto, 'projected_date', fecha, 'card_id', tarjeta));
    RETURN nq.concluir(p_op, concepto, monto, efectos);
  END IF;

  IF como = 'se_repite' THEN
    IF intervalo IS NULL
       OR intervalo <> ALL (ARRAY['quincenal', 'mensual', 'bimestral', 'trimestral', 'anual']) THEN
      RAISE EXCEPTION 'NQ_COMBINACION';
    END IF;
    IF de = 'dos' THEN
      -- El banco le cobra todo al dueño de la tarjeta; ahí no hay "cada quien".
      IF paga IS NULL OR paga <> ALL (ARRAY['yo', 'otro', 'cada_quien'])
         OR (credito AND paga = 'cada_quien')
         OR (credito AND paga = 'otro'
             AND NOT EXISTS (SELECT 1 FROM cards c WHERE c.id = tarjeta AND c.ownership = 'shared')) THEN
        RAISE EXCEPTION 'NQ_COMBINACION';
      END IF;
    ELSE
      paga := 'cada_quien';
    END IF;

    IF credito THEN
      -- Con crédito toca cuando la tarjeta lo cobra.
      IF cargo IS NULL OR cargo < nq.hoy() THEN RAISE EXCEPTION 'NQ_FECHA'; END IF;
      dia_pago := nq.dia_pago(quincena_end(cargo));
      proxima := cargo;
    ELSE
      cargo := NULL;
    END IF;
    IF intervalo = 'quincenal' THEN
      dia_pago := 0;
    ELSIF intervalo = 'mensual' THEN
      IF dia_pago IS NULL OR dia_pago <> ALL (ARRAY[15, 30]) THEN RAISE EXCEPTION 'NQ_FECHA'; END IF;
    ELSE
      IF proxima IS NULL OR proxima < nq.hoy() THEN RAISE EXCEPTION 'NQ_FECHA'; END IF;
      dia_pago := nq.dia_pago(quincena_end(proxima));
    END IF;

    efectos := efectos || nq.insertar('recurring_expenses', jsonb_build_object(
      'owner_id', CASE WHEN de = 'mio' THEN auth.uid() END,
      'ownership', CASE WHEN de = 'mio' THEN nq.yo() ELSE 'shared' END,
      'concept', concepto, 'total_amount', monto, 'interval_type', intervalo, 'payment_day', dia_pago,
      'next_payment_date', CASE WHEN NOT nq.mensual(intervalo) THEN proxima END,
      -- Solo el crédito tiene un saldo que mover al pagarlo.
      'card_id', CASE WHEN credito THEN tarjeta END, 'next_charge_date', cargo,
      'paid_by', CASE paga WHEN 'yo' THEN nq.yo() WHEN 'otro' THEN nq.otro() ELSE 'each' END,
      'category', categoria));
    RETURN nq.concluir(p_op, concepto, monto, efectos);
  END IF;

  -- ── Una compra: de contado o a meses ──
  IF como = 'a_meses' THEN
    IF NOT credito THEN RAISE EXCEPTION 'NQ_TARJETA'; END IF;
    meses := (p_datos ->> 'meses')::int;
    IF meses IS NULL OR meses < 2 OR meses > 60 THEN RAISE EXCEPTION 'NQ_MESES'; END IF;
    fecha := COALESCE(fecha, (dia + interval '1 month')::date);
  ELSIF credito THEN
    fecha := COALESCE(fecha, nq.inicio(nq.siguiente_quincena(quincena_end(dia))));
  ELSE
    fecha := dia;
  END IF;
  IF fecha < dia THEN RAISE EXCEPTION 'NQ_FECHA'; END IF;

  IF de <> 'mio' THEN
    pct := CASE de WHEN 'otro' THEN 100 ELSE nq.porcentaje(nq.otro()) END;
    e := nq.insertar('inter_person_debts', jsonb_build_object(
      'creditor_id', auth.uid(), 'debtor_id', pareja() ->> 'id', 'concept', concepto,
      'amount', round(monto * pct / 100 / meses, 2), 'due_date', fecha, 'card_id', tarjeta,
      'total_installments', CASE WHEN meses > 1 THEN meses END, 'paid_installments', 0));
    deuda := (e -> 'despues' ->> 'id')::uuid;
    efectos := efectos || e;
  END IF;

  -- Sin el enlace a la deuda, la vieja la sumaría otra vez al saldo de la tarjeta.
  e := nq.insertar('card_expenses', jsonb_build_object(
    'owner_id', auth.uid(), 'card_id', tarjeta, 'concept', concepto, 'total_amount', monto,
    'purchase_date', dia, 'months', meses, 'expense_type', 'compra', 'is_shared', de <> 'mio',
    'shared_pct', CASE WHEN de <> 'mio' THEN pct END, 'inter_person_debt_id', deuda, 'category', categoria));
  gasto := (e -> 'despues' ->> 'id')::uuid;
  efectos := efectos || e;

  cuota := round(monto / meses, 2);
  FOR i IN 1..meses LOOP
    e := nq.insertar('card_expense_installments', jsonb_build_object(
      'expense_id', gasto, 'number', i,
      'amount', CASE WHEN i = meses THEN monto - cuota * (meses - 1) ELSE cuota END,
      'due_period_date', quincena_end((fecha + make_interval(months => i - 1))::date),
      'is_paid', NOT credito, 'paid_at', CASE WHEN NOT credito THEN now() END));
    efectos := efectos || e;
  END LOOP;

  -- Con débito o efectivo el dinero ya salió: cuenta mi parte.
  mi_parte := monto - round(monto * pct / 100, 2);
  IF NOT credito AND mi_parte > 0 THEN
    efectos := efectos || nq.insertar('period_payments', jsonb_build_object(
      'period_id', asegurar_periodo(dia), 'concept', concepto, 'card_id', tarjeta, 'amount', mi_parte,
      'payment_type', 'extra', 'paid_at', dia, 'installment_id', e -> 'despues' -> 'id',
      'covers_period_date', quincena_end(dia), 'closes_item', TRUE, 'operation_id', p_op));
  END IF;

  RETURN nq.concluir(p_op, concepto, monto, efectos);
END $$;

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
        OR (n.nspname = 'public' AND p.proname = ANY (ARRAY['pareja', 'registrar', 'deshacer', 'asegurar_periodo']))
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f.firma);
    IF f.nspname = 'nq' AND f.proname = ANY (cerradas) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM authenticated', f.firma);
    ELSE
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f.firma);
    END IF;
  END LOOP;
END $$;
