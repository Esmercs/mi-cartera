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
CREATE FUNCTION nq.ahora() RETURNS timestamptz LANGUAGE sql STABLE AS $$
  SELECT COALESCE(
    (nullif(current_setting('nq.hoy', true), '')::date + time '12:00') AT TIME ZONE 'America/Mexico_City',
    nullif(current_setting('nq.ahora', true), '')::timestamptz,
    now())
$$;

CREATE FUNCTION nq.hoy() RETURNS date LANGUAGE sql STABLE AS $$
  SELECT (nq.ahora() AT TIME ZONE 'America/Mexico_City')::date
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

-- La primera vez que cae entre dos días algo que empieza en `fecha` y se repite. NULL si no cae.
CREATE FUNCTION nq.cae_en(fecha date, intervalo text, desde date, hasta date) RETURNS date LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
  WHILE fecha < desde LOOP fecha := nq.siguiente_fecha(fecha, intervalo); END LOOP;
  RETURN CASE WHEN fecha <= hasta THEN fecha END;
END $$;

-- Algo que se creó en febrero no se debe desde enero.
CREATE FUNCTION nq.ya_existia(creado timestamptz, fin date) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT creado IS NULL OR public.quincena_end((creado AT TIME ZONE 'America/Mexico_City')::date) <= fin
$$;

-- Nota de las liquidaciones hechas aquí, para distinguirlas de las de la app vieja.
CREATE FUNCTION nq.marca() RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT 'Confirmado en Nuestra Quincena' $$;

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
      'category', categoria, 'created_at', nq.ahora()));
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
-- 6. Leer la quincena
-- ═════════════════════════════════════════════════════════════════════════════
-- Todas filtran por persona de forma explícita, además de las reglas de acceso, porque
-- confirmar_recibido() las usa con permisos propios.

-- Los fijos y créditos que tocan en una quincena según su día de pago o su fecha.
CREATE FUNCTION nq.tocan(p_fin date)
RETURNS TABLE (tipo text, id uuid, concepto text, de_los_dos boolean, paga text, card_id uuid,
               total numeric, vence date, por_fecha boolean, cobra_tarjeta boolean)
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT 'fijo', r.id, r.concept, r.ownership = 'shared', r.paid_by, r.card_id, r.total_amount,
         CASE WHEN nq.mensual(r.interval_type) THEN nq.inicio(p_fin) ELSE r.next_payment_date END,
         NOT nq.mensual(r.interval_type),
         r.card_id IS NOT NULL AND r.next_charge_date IS NOT NULL
    FROM recurring_expenses r
   WHERE r.is_active AND r.ownership IN ('shared', nq.yo())
     AND CASE WHEN nq.mensual(r.interval_type)
              THEN COALESCE(r.payment_day, 0) IN (0, nq.dia_pago(p_fin)) AND nq.ya_existia(r.created_at, p_fin)
              ELSE r.next_payment_date BETWEEN nq.inicio(p_fin) AND p_fin END
  UNION ALL
  SELECT 'credito', c.id, c.name, c.ownership = 'shared', c.paid_by, NULL, c.monthly_payment,
         nq.inicio(p_fin), FALSE, FALSE
    FROM credits c
   WHERE c.is_active AND c.ownership IN ('shared', nq.yo())
     AND c.payment_day = nq.dia_pago(p_fin) AND nq.ya_existia(c.created_at, p_fin)
$$;

CREATE FUNCTION nq.saldo_credito(p_id uuid) RETURNS numeric LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT COALESCE(sum(CASE kind WHEN 'payment' THEN -amount ELSE amount END), 0)
    FROM credit_movements WHERE credit_id = p_id
$$;

-- Cuánto llevo pagado de un fijo o crédito en una quincena. La app vieja no guardó de qué fijo
-- era cada pago, así que los suyos se reconocen por concepto y tarjeta. Los que traen una
-- cuota son de esa compra, aunque se llame igual que el fijo.
CREATE FUNCTION nq.pagado_de(p_tipo text, p_id uuid, p_concepto text, p_tarjeta uuid, p_cubre date,
                             OUT suma numeric, OUT cerrado boolean)
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT COALESCE(sum(pp.amount), 0), COALESCE(bool_or(pp.closes_item), FALSE)
    FROM period_payments pp JOIN periods p ON p.id = pp.period_id
   WHERE p.owner_id = auth.uid() AND pp.installment_id IS NULL
     AND CASE WHEN pp.operation_id IS NULL
              THEN p.period_date = p_cubre AND pp.concept = p_concepto AND pp.card_id IS NOT DISTINCT FROM p_tarjeta
              ELSE pp.covers_period_date = p_cubre
                   AND p_id = CASE p_tipo WHEN 'fijo' THEN pp.recurring_expense_id ELSE pp.credit_id END END
$$;

-- Las quincenas que la app nueva da por vigiladas: de la primera a la anterior a p_fin.
CREATE FUNCTION nq.quincenas_antes_de(p_fin date) RETURNS SETOF date LANGUAGE sql STABLE SET search_path = public AS $$
  WITH RECURSIVE q AS (
    SELECT valor::date AS fin FROM app_config WHERE clave = 'primera_quincena' AND valor::date < p_fin
    UNION ALL
    SELECT nq.siguiente_quincena(fin) FROM q WHERE nq.siguiente_quincena(fin) < p_fin
  )
  SELECT fin FROM q
$$;

-- Lo que sale de mi cuenta y sigue sin pagar. Lo atrasado solo se ve en la quincena actual.
CREATE FUNCTION nq.pendientes(p_fin date)
RETURNS TABLE (tipo text, id uuid, concepto text, cubre date, vence date, vencido boolean,
               monto numeric, mi_parte numeric, parte_otro numeric,
               card_id uuid, tarjeta text, tarjeta_credito boolean, cuota int, cuotas int)
LANGUAGE sql STABLE SET search_path = public AS $$
  WITH desde AS (
    SELECT CASE WHEN p_fin = nq.quincena_actual() THEN '-infinity'::date ELSE nq.inicio(p_fin) END AS dia
  ),
  -- Qué quincenas revisar, y en cada una si interesan los que van por mes o los que van por fecha.
  quincenas AS (
    SELECT p_fin AS fin, TRUE AS por_mes, TRUE AS por_fecha
    UNION ALL
    SELECT q, TRUE, FALSE FROM nq.quincenas_antes_de(p_fin) q WHERE p_fin = nq.quincena_actual()
    UNION ALL
    SELECT DISTINCT quincena_end(r.next_payment_date), FALSE, TRUE
      FROM recurring_expenses r, desde
     WHERE r.next_payment_date >= desde.dia AND r.next_payment_date < nq.inicio(p_fin)
  ),
  -- total: lo que sale de mi cuenta. mio: la parte que me toca a mí.
  repetidos AS (
    SELECT t.tipo, t.id, t.concepto, q.fin AS cubre, t.vence, t.card_id,
           CASE WHEN t.de_los_dos AND t.paga = 'each' THEN nq.parte(t.total, nq.yo()) ELSE t.total END AS total,
           CASE WHEN t.de_los_dos THEN nq.parte(t.total, nq.yo()) ELSE t.total END AS mio
      FROM quincenas q CROSS JOIN LATERAL nq.tocan(q.fin) t
     WHERE CASE WHEN t.por_fecha THEN q.por_fecha ELSE q.por_mes END
       AND NOT t.cobra_tarjeta AND (NOT t.de_los_dos OR t.paga IN ('each', nq.yo()))
    UNION ALL
    -- Los que cobra la tarjeta tocan cuando los cobra. Hecho el cargo, lo que se paga es su cuota.
    SELECT 'fijo', r.id, r.concept, p_fin, cargo.dia, r.card_id,
           CASE WHEN r.ownership = 'shared' AND r.paid_by = 'each' THEN nq.parte(r.total_amount, nq.yo()) ELSE r.total_amount END,
           CASE WHEN r.ownership = 'shared' THEN nq.parte(r.total_amount, nq.yo()) ELSE r.total_amount END
      FROM recurring_expenses r
      CROSS JOIN LATERAL nq.cae_en(r.next_charge_date, r.interval_type, nq.inicio(p_fin), p_fin) AS cargo(dia)
     WHERE r.is_active AND r.card_id IS NOT NULL AND cargo.dia IS NOT NULL
       AND (r.ownership = nq.yo() OR (r.ownership = 'shared' AND r.paid_by IN ('each', nq.yo())))
  ),
  todo AS (
    SELECT 'cuota' AS tipo, i.id, e.concept AS concepto, i.due_period_date AS cubre, nq.inicio(i.due_period_date) AS vence,
           e.card_id, i.amount AS total,
           CASE WHEN e.is_shared THEN i.amount - round(i.amount * COALESCE(e.shared_pct, 0) / 100, 2)
                WHEN r.ownership = 'shared' THEN nq.parte(i.amount, nq.yo())
                ELSE i.amount END AS mio,
           COALESCE(pago.suma, 0) AS pagado, COALESCE(pago.cerrado, FALSE) AS cerrado, NULL::numeric AS tope,
           CASE WHEN e.months > 1 THEN i.number END AS cuota, CASE WHEN e.months > 1 THEN e.months END AS cuotas
      FROM desde, card_expense_installments i
      JOIN card_expenses e ON e.id = i.expense_id
      LEFT JOIN recurring_expenses r ON r.id = e.source_id AND e.source LIKE 'recurring-%'
      -- Si el fijo se pagó antes de que la tarjeta lo cobrara, el cargo ya no se vuelve a pedir.
      LEFT JOIN LATERAL nq.pagado_de('fijo', r.id, e.concept, e.card_id, i.due_period_date) pago ON r.id IS NOT NULL
     WHERE e.owner_id = auth.uid() AND e.expense_type = 'compra' AND NOT i.is_paid
       AND i.due_period_date BETWEEN desde.dia AND p_fin
    UNION ALL
    SELECT t.tipo, t.id, t.concepto, t.cubre, t.vence, t.card_id, t.total, t.mio, pago.suma, pago.cerrado,
           CASE t.tipo WHEN 'credito' THEN nq.saldo_credito(t.id) END, NULL, NULL
      FROM repetidos t
      CROSS JOIN LATERAL nq.pagado_de(t.tipo, t.id, t.concepto, t.card_id, t.cubre) pago
     WHERE t.tipo <> 'fijo' OR NOT EXISTS (
       SELECT 1 FROM card_expense_installments i JOIN card_expenses e ON e.id = i.expense_id
        WHERE e.owner_id = auth.uid() AND e.source_id = t.id AND e.source LIKE 'recurring-%' AND i.due_period_date = t.cubre)
    UNION ALL
    SELECT 'futuro', p.id, p.concept, quincena_end(p.projected_date), p.projected_date, p.card_id, p.amount, p.amount,
           0, FALSE, NULL, NULL, NULL
      FROM desde, projections p
     WHERE p.owner_id = auth.uid() AND NOT p.is_paid AND p.projected_date BETWEEN desde.dia AND p_fin
  ),
  -- Después de un pago parcial baja lo mío, y lo que sale de mi cuenta baja en la misma proporción.
  resta AS (
    SELECT t.*, CASE WHEN t.pagado = 0 THEN t.total
                     ELSE round(t.total * (t.mio - t.pagado) / NULLIF(t.mio, 0), 2) END AS falta
      FROM todo t
     WHERE NOT t.cerrado AND (t.pagado = 0 OR t.mio - t.pagado >= 0.01) AND COALESCE(t.tope, 1) > 0
  ),
  -- El último pago de un crédito no puede pedir más que su saldo.
  final AS (
    SELECT r.*, LEAST(r.falta, r.tope) AS sale,
           CASE WHEN r.falta > r.tope THEN round(r.tope * r.mio / NULLIF(r.total, 0), 2) ELSE r.mio - r.pagado END AS mia
      FROM resta r
  )
  SELECT f.tipo, f.id, f.concepto, f.cubre, f.vence, f.cubre < p_fin, f.sale, f.mia, f.sale - f.mia,
         f.card_id, c.name, COALESCE(c.card_type = 'credit', FALSE), f.cuota, f.cuotas
    FROM final f LEFT JOIN cards c ON c.id = f.card_id
$$;

-- Lo que ya salió de mi dinero en una quincena: mis pagos y lo que le di a la otra persona.
CREATE FUNCTION nq.pagado(p_fin date)
RETURNS TABLE (id uuid, concepto text, tarjeta text, mi_parte numeric, fecha date, op uuid, origen text, creado timestamptz)
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT pp.id, pp.concept, c.name,
         -- La vieja guardó completa la cuota de una compra de los dos.
         CASE WHEN pp.operation_id IS NULL AND e.is_shared
              THEN pp.amount - round(pp.amount * COALESCE(e.shared_pct, 0) / 100, 2) ELSE pp.amount END,
         pp.paid_at, o.id,
         CASE WHEN o.id IS NOT NULL THEN 'yo' WHEN pp.operation_id IS NOT NULL THEN 'otro' ELSE 'anterior' END,
         pp.created_at
    FROM period_payments pp
    JOIN periods p ON p.id = pp.period_id
    LEFT JOIN cards c ON c.id = pp.card_id
    LEFT JOIN card_expense_installments i ON i.id = pp.installment_id
    LEFT JOIN card_expenses e ON e.id = i.expense_id
    LEFT JOIN app_operations o ON o.id = pp.operation_id AND o.owner_id = auth.uid()
   WHERE p.owner_id = auth.uid() AND p.period_date = p_fin
  UNION ALL
  SELECT s.id, s.concepto, NULL, s.amount, s.paid_at, o.id,
         CASE WHEN o.id IS NOT NULL THEN 'yo' WHEN s.notes = nq.marca() THEN 'otro' ELSE 'anterior' END,
         s.created_at
    FROM (SELECT x.id, r.concept AS concepto, x.amount, x.paid_at, x.notes, x.created_at
            FROM internal_debt_settlements x JOIN recurring_expenses r ON r.id = x.recurring_expense_id
           WHERE x.payer = nq.yo() AND x.period_date = p_fin AND x.amount > 0
          UNION ALL
          SELECT x.id, c.name, x.amount, x.paid_at, x.notes, x.created_at
            FROM credit_settlements x JOIN credits c ON c.id = x.credit_id
           WHERE x.payer = nq.yo() AND x.period_date = p_fin AND x.amount > 0) s
    LEFT JOIN app_operations o ON o.owner_id = auth.uid() AND o.undone_at IS NULL
         AND o.effects @> jsonb_build_array(jsonb_build_object('despues', jsonb_build_object('id', s.id)))
$$;

-- Lo que nos debemos en una quincena. Las mismas cuentas que hace la app vieja, para que el neto
-- coincida: fijos y créditos que adelanta una persona, más las deudas que ya vencieron.
CREATE FUNCTION nq.cuentas(p_fin date)
RETURNS TABLE (tipo text, id uuid, concepto text, monto numeric, acreedor text, estado text)
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT t.tipo, t.id, t.concepto, COALESCE(s.amount, nq.parte(t.total, d.deudor)),
         CASE t.paga WHEN nq.yo() THEN 'yo' ELSE 'otro' END,
         CASE WHEN s.amount IS NULL THEN 'pendiente' ELSE 'saldada' END
    FROM nq.tocan(p_fin) t
    CROSS JOIN LATERAL (SELECT CASE t.paga WHEN 'lalo' THEN 'ale' ELSE 'lalo' END AS deudor) d
    LEFT JOIN LATERAL (
      SELECT x.amount FROM internal_debt_settlements x
       WHERE t.tipo = 'fijo' AND x.recurring_expense_id = t.id AND x.period_date = p_fin AND x.payer = d.deudor
      UNION ALL
      SELECT x.amount FROM credit_settlements x
       WHERE t.tipo = 'credito' AND x.credit_id = t.id AND x.period_date = p_fin AND x.payer = d.deudor) s ON TRUE
   WHERE t.de_los_dos AND t.paga IN ('lalo', 'ale')
     -- Una liquidación de $0 quiere decir que esa parte se convirtió en deuda; sale abajo.
     AND s.amount IS DISTINCT FROM 0
  UNION ALL
  SELECT 'deuda', d.id, d.concept, d.amount,
         CASE d.creditor_id WHEN auth.uid() THEN 'yo' ELSE 'otro' END,
         CASE WHEN d.due_date > p_fin THEN 'proxima' ELSE 'pendiente' END
    FROM inter_person_debts d
   WHERE auth.uid() IN (d.debtor_id, d.creditor_id) AND NOT d.is_paid
     AND (d.due_date IS NULL OR d.due_date <= nq.siguiente_quincena(p_fin))
$$;

-- Lo que hay que hacer al abrir la app, por si nadie la había abierto: crear la quincena,
-- los cargos que ya hizo la tarjeta y los intereses de los créditos.
CREATE FUNCTION nq.materializar_cargos() RETURNS void LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  r recurring_expenses;
  dia date;
  gasto uuid;
BEGIN
  -- Los crea quien los paga. FOR UPDATE: si dos pantallas abren a la vez, la segunda espera y
  -- encuentra la fecha ya recorrida.
  FOR r IN
    SELECT re.* FROM recurring_expenses re LEFT JOIN cards c ON c.id = re.card_id
     WHERE re.is_active AND re.card_id IS NOT NULL AND re.next_charge_date <= nq.hoy()
       AND nq.yo() = CASE WHEN re.ownership <> 'shared' THEN re.ownership
                          WHEN re.paid_by <> 'each' THEN re.paid_by
                          WHEN c.id IS NULL THEN nq.otro()     -- no la veo: es de la otra persona
                          WHEN c.ownership = 'ale' THEN 'ale' ELSE 'lalo' END
     ORDER BY re.id FOR UPDATE OF re
  LOOP
    dia := r.next_charge_date;
    FOR i IN 1..12 LOOP
      EXIT WHEN dia > nq.hoy();
      -- Mismas claves que lib/utils/materialize-charges.ts: si la vieja ya lo creó, no se repite.
      INSERT INTO card_expenses (owner_id, card_id, concept, total_amount, purchase_date, months, expense_type, source, source_id, notes)
      VALUES (auth.uid(), r.card_id, r.concept, r.total_amount, dia, 1, 'compra', 'recurring-' || dia, r.id, 'Cargo domiciliado automático')
      ON CONFLICT (source, source_id) WHERE source_id IS NOT NULL DO NOTHING
      RETURNING id INTO gasto;
      IF gasto IS NOT NULL THEN
        INSERT INTO card_expense_installments (expense_id, number, amount, due_period_date)
        VALUES (gasto, 1, r.total_amount, quincena_end(dia));
      END IF;
      dia := nq.siguiente_fecha(dia, r.interval_type);
    END LOOP;
    UPDATE recurring_expenses SET next_charge_date = dia WHERE id = r.id;
  END LOOP;
END $$;

-- Gemela de lib/utils/accrue-credit-interest.ts: cada mes, sobre el saldo con que abre y con IVA.
CREATE FUNCTION nq.devengar_intereses() RETURNS void LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  c credits;
  mes date;
  interes numeric;
BEGIN
  FOR c IN
    SELECT * FROM credits WHERE is_active AND annual_rate > 0 AND ownership IN ('shared', nq.yo()) ORDER BY id FOR UPDATE
  LOOP
    SELECT (COALESCE(max(accrual_month), date_trunc('month', c.started_at)) + interval '1 month')::date INTO mes
      FROM credit_movements WHERE credit_id = c.id AND kind = 'interest';
    FOR i IN 1..12 LOOP
      EXIT WHEN mes > nq.hoy();
      SELECT round(COALESCE(sum(CASE kind WHEN 'payment' THEN -amount ELSE amount END), 0) * c.annual_rate * 1.16 / 1200, 2)
        INTO interes FROM credit_movements WHERE credit_id = c.id AND effective_date < mes;
      IF interes >= 0.01 THEN
        INSERT INTO credit_movements (credit_id, kind, amount, accrual_month, effective_date)
        VALUES (c.id, 'interest', interes, mes, (mes + interval '1 month - 1 day')::date)
        ON CONFLICT (credit_id, accrual_month) WHERE kind = 'interest' DO NOTHING;
      END IF;
      mes := (mes + interval '1 month')::date;
    END LOOP;
  END LOOP;
END $$;

CREATE FUNCTION public.preparar_quincena() RETURNS void LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF nq.yo() IS NULL THEN RAISE EXCEPTION 'NQ_SIN_ACCESO'; END IF;
  PERFORM nq.periodo_de(auth.uid(), nq.hoy());
  PERFORM nq.presupuesto_de(nq.hoy());
  PERFORM nq.materializar_cargos();
  PERFORM nq.devengar_intereses();
END $$;

CREATE FUNCTION nq.diversion(p_fin date) RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT jsonb_build_object(
    'presupuesto', COALESCE(
      (SELECT base_budget FROM fun_budget_periods WHERE period_start <= nq.inicio(p_fin) ORDER BY period_start DESC LIMIT 1), 4000),
    'gastado', COALESCE(sum(g.amount), 0),
    'gastos', COALESCE(jsonb_agg(jsonb_build_object(
        'concepto', g.concept, 'monto', g.amount, 'fecha', g.expense_date,
        'quien', CASE WHEN g.registered_by = auth.uid() THEN initcap(nq.yo()) ELSE initcap(nq.otro()) END)
      ORDER BY g.expense_date DESC, g.created_at DESC), '[]'))
    FROM fun_expenses g JOIN fun_budget_periods p ON p.id = g.budget_period_id
   WHERE p.period_start = nq.inicio(p_fin)
$$;

-- Todo lo que necesitan Inicio y Nosotros, en una sola consulta. No escribe nada.
CREATE FUNCTION public.quincena(p_fin date) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE
  -- "fecha" puede ser cualquier día de la quincena.
  termina date := quincena_end(p_fin);
BEGIN
  IF nq.yo() IS NULL THEN RAISE EXCEPTION 'NQ_SIN_ACCESO'; END IF;
  RETURN jsonb_build_object(
    'hoy', nq.hoy(),
    'inicio', nq.inicio(termina),
    'fin', termina,
    'es_actual', termina = nq.quincena_actual(),
    'ingreso', COALESCE((SELECT income FROM periods WHERE owner_id = auth.uid() AND period_date = termina),
                        nq.ingreso_quincenal(auth.uid())),
    'yo', nq.yo(),
    'pareja', pareja(),
    'pendientes', (SELECT COALESCE(jsonb_agg(to_jsonb(p) ORDER BY p.vencido DESC, p.vence, p.monto DESC, p.concepto), '[]')
                     FROM nq.pendientes(termina) p),
    'pagado', (SELECT COALESCE(jsonb_agg(to_jsonb(p) - 'creado' ORDER BY p.fecha DESC, p.creado DESC), '[]')
                 FROM nq.pagado(termina) p),
    'cuentas', (SELECT COALESCE(jsonb_agg(to_jsonb(c) ORDER BY c.acreedor DESC, c.monto DESC, c.concepto), '[]')
                  FROM nq.cuentas(termina) c),
    'anteriores', (SELECT CASE WHEN count(*) > 0 THEN jsonb_build_object('fin', min(q),
                            'neto', sum(CASE c.acreedor WHEN 'yo' THEN c.monto ELSE -c.monto END)) END
                     FROM nq.quincenas_antes_de(LEAST(termina, nq.quincena_actual())) q
                     CROSS JOIN LATERAL nq.cuentas(q) c
                    WHERE c.tipo <> 'deuda' AND c.estado = 'pendiente'),
    'diversion', nq.diversion(termina));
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
        OR (n.nspname = 'public' AND p.proname = ANY (ARRAY[
          'pareja', 'registrar', 'deshacer', 'asegurar_periodo', 'preparar_quincena', 'quincena']))
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f.firma);
    IF f.nspname = 'nq' AND f.proname = ANY (cerradas) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM authenticated', f.firma);
    ELSE
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f.firma);
    END IF;
  END LOOP;
END $$;
