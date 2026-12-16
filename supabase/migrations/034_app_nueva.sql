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
-- Lo apuntado para después también puede ser de los dos: la parte de la otra persona es una deuda
-- que vence ese día, como en cualquier compra.
ALTER TABLE projections
  ADD COLUMN IF NOT EXISTS category             TEXT,
  ADD COLUMN IF NOT EXISTS shared_pct           NUMERIC(5,2),
  ADD COLUMN IF NOT EXISTS inter_person_debt_id UUID REFERENCES inter_person_debts(id) ON DELETE SET NULL,
  -- Si se paga en partes, `amount` es lo que falta y esto, lo que ya se pagó.
  ADD COLUMN IF NOT EXISTS paid_before          NUMERIC(12,2) NOT NULL DEFAULT 0;

-- De qué quincena de qué fijo o crédito viene una deuda. Con eso se sabe cuánto se ha repartido ya de
-- ese gasto, y si cuesta otra cantidad solo se apunta la diferencia.
ALTER TABLE inter_person_debts
  ADD COLUMN IF NOT EXISTS item_id            UUID,
  ADD COLUMN IF NOT EXISTS covers_period_date DATE,
  ADD COLUMN IF NOT EXISTS is_refund          BOOLEAN NOT NULL DEFAULT FALSE,  -- se dio de más: regresarlo no es un gasto
  ADD COLUMN IF NOT EXISTS created_by         UUID REFERENCES profiles(id) ON DELETE SET NULL;  -- la apuntó quien la debe

-- Cada acción hecha en la app nueva, con lo que cambió, para poder deshacerla exactamente.
-- El identificador lo crea el teléfono: si la misma acción llega dos veces, solo cuenta una.
CREATE TABLE app_operations (
  id         UUID PRIMARY KEY,
  owner_id   UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN ('registrar', 'pagar', 'confirmar', 'cerrar_vencido', 'cambiar')),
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

-- Quién es quién se fija aquí, una vez: el nombre del perfil se puede cambiar, y con él las reglas de
-- acceso darían lo de la otra persona.
INSERT INTO app_config (clave, valor)
SELECT lower(display_name), id::text FROM profiles WHERE status = 'approved' AND lower(display_name) IN ('lalo', 'ale');

-- 'lalo' o 'ale'. Con permisos propios porque las reglas de acceso la usan en cada fila.
CREATE FUNCTION nq.yo() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT c.clave FROM app_config c JOIN profiles p ON p.id::text = c.valor
   WHERE p.id = auth.uid() AND p.status = 'approved' AND c.clave IN ('lalo', 'ale')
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
    FROM app_config c JOIN profiles p ON p.id::text = c.valor
   WHERE p.status = 'approved' AND c.clave = nq.otro()
$$;

CREATE FUNCTION nq.persona(quien text) RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT CASE quien WHEN nq.yo() THEN auth.uid() ELSE (public.pareja() ->> 'id')::uuid END
$$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 3. Reglas de acceso: cada quien lo suyo y lo de los dos, también el administrador
-- ═════════════════════════════════════════════════════════════════════════════
-- De quién es algo lo dice ownership. owner_id es quien lo capturó, o nadie: la app vieja deja poner un
-- fijo o un crédito a nombre de la otra persona, y quien lo hizo lo sigue viendo y puede corregirlo.

-- Mío o de los dos. Es lo que la app nueva muestra.
CREATE FUNCTION nq.me_toca(de_quien text) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT de_quien IN ('shared', nq.yo())
$$;

-- Lo que puedo leer y guardar.
CREATE FUNCTION nq.lo_veo(dueno uuid, de_quien text) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT public.is_approved() AND (dueno = auth.uid() OR nq.me_toca(de_quien))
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
  USING (nq.lo_veo(owner_id, ownership)
         -- La app vieja le enseña a Lalo con qué tarjeta de Ale es cada deuda entre los dos. Al dejarla, esto se quita.
         OR (is_admin() AND EXISTS (SELECT 1 FROM inter_person_debts d
                                     WHERE d.card_id = cards.id AND auth.uid() IN (d.creditor_id, d.debtor_id))));
DROP POLICY "cards_insert_approved" ON cards;
CREATE POLICY "cards_insert_approved" ON cards FOR INSERT TO authenticated
  WITH CHECK (nq.lo_veo(owner_id, ownership));
DROP POLICY "cards_update_own" ON cards;
CREATE POLICY "cards_update_own" ON cards FOR UPDATE TO authenticated
  USING (nq.lo_veo(owner_id, ownership)) WITH CHECK (nq.lo_veo(owner_id, ownership));

DROP POLICY "recurring_select" ON recurring_expenses;
CREATE POLICY "recurring_select" ON recurring_expenses FOR SELECT TO authenticated
  USING (nq.lo_veo(owner_id, ownership));
DROP POLICY "recurring_insert" ON recurring_expenses;
CREATE POLICY "recurring_insert" ON recurring_expenses FOR INSERT TO authenticated
  WITH CHECK (nq.lo_veo(owner_id, ownership));
DROP POLICY "recurring_update" ON recurring_expenses;
CREATE POLICY "recurring_update" ON recurring_expenses FOR UPDATE TO authenticated
  USING (nq.lo_veo(owner_id, ownership)) WITH CHECK (nq.lo_veo(owner_id, ownership));
DROP POLICY "recurring_delete" ON recurring_expenses;
CREATE POLICY "recurring_delete" ON recurring_expenses FOR DELETE TO authenticated
  USING (nq.lo_veo(owner_id, ownership));

DROP POLICY "credits_select" ON credits;
CREATE POLICY "credits_select" ON credits FOR SELECT TO authenticated
  USING (nq.lo_veo(owner_id, ownership));
DROP POLICY "credits_insert" ON credits;
CREATE POLICY "credits_insert" ON credits FOR INSERT TO authenticated
  WITH CHECK (nq.lo_veo(owner_id, ownership));
DROP POLICY "credits_update" ON credits;
CREATE POLICY "credits_update" ON credits FOR UPDATE TO authenticated
  USING (nq.lo_veo(owner_id, ownership)) WITH CHECK (nq.lo_veo(owner_id, ownership));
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
  WITH CHECK (nq.lo_veo(owner_id, ownership));
DROP POLICY "installment_update" ON installment_plans;
CREATE POLICY "installment_update" ON installment_plans FOR UPDATE TO authenticated
  USING (nq.lo_veo(owner_id, ownership)) WITH CHECK (nq.lo_veo(owner_id, ownership));
DROP POLICY installment_delete ON installment_plans;
CREATE POLICY installment_delete ON installment_plans FOR DELETE TO authenticated
  USING (nq.lo_veo(owner_id, ownership));
DROP POLICY "installment_payments_select" ON installment_payments;
CREATE POLICY "installment_payments_select" ON installment_payments FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM installment_plans ip WHERE ip.id = installment_payments.plan_id));
DROP POLICY "installment_payments_insert" ON installment_payments;
CREATE POLICY "installment_payments_insert" ON installment_payments FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM installment_plans ip WHERE ip.id = installment_payments.plan_id));

-- Hasta ahora una deuda solo la podía apuntar quien la cobra. Quien la debe también puede reconocerla, y
-- quitar la que reconoció mientras no se pague (al deshacer).
CREATE POLICY debts_insert_deudor ON inter_person_debts FOR INSERT TO authenticated
  WITH CHECK (is_approved() AND debtor_id = auth.uid() AND created_by = auth.uid() AND is_paid IS NOT TRUE
              AND creditor_id = nq.persona(nq.otro()));
CREATE POLICY debts_delete_deudor ON inter_person_debts FOR DELETE TO authenticated
  USING (is_approved() AND debtor_id = auth.uid() AND created_by = auth.uid() AND is_paid IS NOT TRUE);

-- La app vieja crea los cargos automáticos a nombre de quien los paga. En "cada quien" es el dueño de la
-- tarjeta, y si no la ve cree que es de Lalo: sin esto, Lalo se quedaría con los cargos de la tarjeta de Ale.
CREATE FUNCTION nq.me_lo_cobran(p_fijo uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((
    SELECT nq.yo() = CASE WHEN r.ownership <> 'shared' THEN r.ownership
                          WHEN r.paid_by <> 'each' THEN r.paid_by
                          WHEN c.ownership = 'ale' THEN 'ale' ELSE 'lalo' END
      FROM recurring_expenses r LEFT JOIN cards c ON c.id = r.card_id WHERE r.id = p_fijo), TRUE)
$$;
CREATE POLICY card_expenses_cargo ON card_expenses AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (source_id IS NULL OR source NOT LIKE 'recurring-%' OR nq.me_lo_cobran(source_id)
              OR EXISTS (SELECT 1 FROM cards c WHERE c.id = card_expenses.card_id));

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
    'credit_settlements', 'credit_movements', 'credits', 'cards', 'projects', 'project_payments'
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
  -- Solo se anota lo que cambió: así, otro cambio en la misma fila no impide deshacer este. Pero algo que
  -- después se pagó ya no puede regresar a otra cantidad, por eso va también si estaba pagado.
  anotar text[] := ARRAY(SELECT jsonb_object_keys(cambios)) || ARRAY['id'] || CASE
    WHEN tabla = 'inter_person_debts' AND cambios ? 'amount' THEN ARRAY['is_paid', 'paid_installments']
    WHEN tabla IN ('projections', 'card_expense_installments') THEN ARRAY['is_paid']
    ELSE '{}'::text[] END;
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
  RETURN jsonb_build_object('tabla', tabla,
    'antes',   (SELECT jsonb_object_agg(k, antes -> k)   FROM unnest(anotar) k),
    'despues', (SELECT jsonb_object_agg(k, despues -> k) FROM unnest(anotar) k));
END $$;

-- Guarda la fila completa, para poder reponerla. Lo que cuelga de ella se borra antes, por separado.
CREATE FUNCTION nq.borrar(tabla text, p_id uuid) RETURNS jsonb
LANGUAGE plpgsql SET search_path = public SET timezone = 'UTC' AS $$
DECLARE
  antes jsonb;
BEGIN
  PERFORM nq.exigir_tabla(tabla);
  EXECUTE format('DELETE FROM %I AS t WHERE id = $1 RETURNING to_jsonb(t)', tabla) INTO antes USING p_id;
  IF antes IS NULL THEN RAISE EXCEPTION 'NQ_NO_EXISTE'; END IF;
  RETURN jsonb_build_object('tabla', tabla, 'antes', antes, 'despues', NULL);
END $$;

-- Aparta el identificador. Devuelve NULL si es nuevo, o el resultado anterior si ya se usó. Si
-- la misma acción llega dos veces a la vez, la segunda espera aquí a que termine la primera.
CREATE FUNCTION nq.apartar(p_op uuid, p_tipo text, p_datos jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  previo  jsonb;
  mandado jsonb;
BEGIN
  INSERT INTO app_operations (id, owner_id, kind, summary, amount, payload)
  VALUES (p_op, auth.uid(), p_tipo, '', 0, p_datos)
  ON CONFLICT (id) DO NOTHING;
  IF FOUND THEN RETURN NULL; END IF;

  SELECT result, payload INTO previo, mandado FROM app_operations
   WHERE id = p_op AND owner_id = auth.uid() AND kind = p_tipo;
  IF previo IS NULL THEN RAISE EXCEPTION 'NQ_NO_EXISTE'; END IF;
  -- Se guardó, la respuesta no llegó y la persona cambió algo antes de reintentar.
  IF mandado IS DISTINCT FROM p_datos THEN RAISE EXCEPTION 'NQ_YA_GUARDADO'; END IF;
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

-- ¿Hay algo que cuelga de lo que se quiere borrar? Sin esto, la base lo borraría o lo soltaría sin
-- avisar. Con permisos propios: lo que la otra persona pagó no se ve, pero también cuenta.
CREATE FUNCTION nq.en_uso(tabla text, p_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE tabla
    WHEN 'recurring_expenses' THEN
         EXISTS (SELECT 1 FROM period_payments WHERE recurring_expense_id = p_id)
      OR EXISTS (SELECT 1 FROM internal_debt_settlements WHERE recurring_expense_id = p_id)
      OR EXISTS (SELECT 1 FROM card_expenses WHERE source_id = p_id)
    WHEN 'cards' THEN
         EXISTS (SELECT 1 FROM card_expenses WHERE card_id = p_id)
      OR EXISTS (SELECT 1 FROM recurring_expenses WHERE card_id = p_id)
      OR EXISTS (SELECT 1 FROM period_payments WHERE card_id = p_id)
      OR EXISTS (SELECT 1 FROM inter_person_debts WHERE card_id = p_id)
      OR EXISTS (SELECT 1 FROM projections WHERE card_id = p_id)
    WHEN 'credits' THEN
         EXISTS (SELECT 1 FROM credit_movements WHERE credit_id = p_id AND kind = 'payment')
      OR EXISTS (SELECT 1 FROM credit_settlements WHERE credit_id = p_id)
    WHEN 'projects' THEN EXISTS (SELECT 1 FROM project_payments WHERE project_id = p_id)
    ELSE FALSE END
$$;

CREATE FUNCTION nq.es_de_los_dos(p_id uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM recurring_expenses WHERE id = p_id AND ownership = 'shared')
      OR EXISTS (SELECT 1 FROM credits WHERE id = p_id AND ownership = 'shared')
$$;

-- ¿Alguien cambió después una de estas columnas de un fijo o crédito? Devuelve qué movimiento fue, o '' si lo
-- hizo la otra persona: con permisos propios, porque los suyos no se ven.
CREATE FUNCTION nq.cambio_despues(p_item uuid, p_columnas text[], p_cuando timestamptz) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE o.owner_id WHEN auth.uid() THEN o.summary ELSE '' END
    FROM app_operations o CROSS JOIN LATERAL jsonb_array_elements(o.effects) e
   WHERE o.undone_at IS NULL AND o.created_at > p_cuando AND nq.yo() IS NOT NULL
     AND e ->> 'tabla' IN ('recurring_expenses', 'credits') AND e -> 'antes' <> 'null'
     AND e -> 'despues' ->> 'id' = p_item::text
     AND EXISTS (SELECT 1 FROM unnest(p_columnas) k WHERE e -> 'antes' -> k IS DISTINCT FROM e -> 'despues' -> k)
   ORDER BY o.created_at DESC LIMIT 1
$$;

-- ¿Algo que pasó después cuenta con este cambio, aunque la fila siga igual? Un pago que completó a otro, un
-- pago con el precio nuevo, una deuda que se calculó a partir de él, o que ese gasto ya se cerró. Devuelve qué
-- hay que deshacer primero ('' si no es un movimiento mío), o NULL si no hay nada.
CREATE FUNCTION nq.posterior(p_op uuid, e jsonb) RETURNS text LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE
  tabla    text := e ->> 'tabla';
  nuevo    boolean := e -> 'antes' = 'null';
  a        jsonb := e -> 'antes';
  d        jsonb := e -> 'despues';
  cuando   timestamptz := (SELECT created_at FROM app_operations WHERE id = p_op);
  item     uuid := COALESCE(d ->> 'recurring_expense_id', d ->> 'credit_id', d ->> 'projection_id');
  columnas text[] := '{}';   -- del fijo o crédito: si una cambió después, ya no se puede
  pagos    boolean := FALSE; -- si importan los pagos que vinieron después
  dia      boolean := FALSE; -- si cambió cuándo toca
  cubre    date[];           -- de qué quincenas; NULL: de cualquiera
  otro     uuid;
  hallado  text;
BEGIN
  IF tabla = 'credit_movements' AND nuevo THEN
    columnas := ARRAY['is_active'];
  ELSIF tabla = 'period_payments' AND nuevo AND d ->> 'covers_period_date' IS NOT NULL THEN
    pagos := TRUE;
    cubre := ARRAY[(d ->> 'covers_period_date')::date, nq.quincena_de_cuenta(item, (d ->> 'covers_period_date')::date)];
    IF nq.es_de_los_dos(item) THEN columnas := ARRAY['is_active', 'payment_day', 'interval_type']; END IF;
  ELSIF tabla IN ('internal_debt_settlements', 'credit_settlements') AND nuevo THEN
    cubre := ARRAY[(d ->> 'period_date')::date];
    columnas := ARRAY['is_active', 'payment_day', 'interval_type', 'next_payment_date', 'total_amount', 'monthly_payment'];
  ELSIF tabla IN ('recurring_expenses', 'credits') AND NOT nuevo THEN
    -- Un pago también mueve la próxima fecha; ahí no cambió el trato.
    dia := d ? 'payment_day' AND (a -> 'payment_day', a -> 'interval_type', a -> 'next_payment_date')
             IS DISTINCT FROM (d -> 'payment_day', d -> 'interval_type', d -> 'next_payment_date');
    IF NOT dia AND (a -> 'total_amount', a -> 'monthly_payment') IS NOT DISTINCT FROM (d -> 'total_amount', d -> 'monthly_payment') THEN
      RETURN NULL;
    END IF;
    item := d ->> 'id';
    pagos := TRUE;
  ELSE
    RETURN NULL;
  END IF;
  IF item IS NULL THEN RETURN NULL; END IF;

  hallado := nq.cambio_despues(item, columnas, cuando);
  IF hallado IS NOT NULL THEN RETURN hallado; END IF;

  IF pagos THEN
    SELECT pp.operation_id INTO otro FROM period_payments pp JOIN periods p ON p.id = pp.period_id
     WHERE p.owner_id = auth.uid() AND pp.operation_id <> p_op AND pp.created_at > cuando
       AND item IN (pp.recurring_expense_id, pp.credit_id, pp.projection_id)
       AND pp.covers_period_date IS NOT NULL AND (cubre IS NULL OR pp.covers_period_date = cubre[1])
     ORDER BY pp.created_at DESC LIMIT 1;
  END IF;
  IF otro IS NULL AND tabla <> 'credit_movements' THEN
    SELECT x.id INTO otro FROM inter_person_debts x
     WHERE x.item_id = item AND x.created_at > cuando AND (cubre IS NULL OR x.covers_period_date = ANY (cubre))
     ORDER BY x.created_at DESC LIMIT 1;
    -- Si ya dio su parte de una quincena que solo toca por este cambio, deshacerlo la dejaría sin cuenta.
    IF otro IS NULL AND dia THEN
      SELECT x.id INTO otro FROM (
        SELECT id, created_at FROM internal_debt_settlements WHERE recurring_expense_id = item AND amount > 0
        UNION ALL SELECT id, created_at FROM credit_settlements WHERE credit_id = item AND amount > 0) x
       WHERE x.created_at > cuando ORDER BY x.created_at DESC LIMIT 1;
    END IF;
  END IF;
  IF otro IS NULL THEN RETURN NULL; END IF;
  RETURN COALESCE((SELECT o.summary FROM app_operations o
                    WHERE o.owner_id = auth.uid() AND o.undone_at IS NULL
                      AND (o.id = otro OR position(otro::text IN o.effects::text) > 0)
                    ORDER BY o.created_at DESC LIMIT 1), '');
END $$;

-- La tarjeta cobra sola lo que se repite. Si eso es lo único que pasó desde entonces y nadie lo ha pagado, el
-- cargo se quita para poder deshacer.
CREATE FUNCTION nq.regresar_cargos(p_op uuid, p_fijo uuid, p_cobro date) RETURNS void LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  cargos uuid[];
BEGIN
  SELECT array_agg(g.id) INTO cargos FROM card_expenses g
   WHERE g.owner_id = auth.uid() AND g.source_id = p_fijo AND g.source LIKE 'recurring-%'
     AND g.created_at > (SELECT created_at FROM app_operations WHERE id = p_op)
  HAVING min(g.purchase_date) = p_cobro
     AND NOT bool_or(EXISTS (SELECT 1 FROM card_expense_installments i WHERE i.expense_id = g.id AND i.is_paid));
  IF cargos IS NULL THEN RETURN; END IF;
  DELETE FROM card_expenses WHERE id = ANY (cargos);
  UPDATE recurring_expenses SET next_charge_date = p_cobro WHERE id = p_fijo;
END $$;

CREATE FUNCTION nq.deshacer_efectos(p_op uuid, efectos jsonb) RETURNS void
LANGUAGE plpgsql SET search_path = public SET timezone = 'UTC' AS $$
DECLARE
  e jsonb;
  tabla text;
  fila uuid;
  actual jsonb;
  columnas text;
  tocadas int;
  primero text;
BEGIN
  FOR e IN SELECT x.v FROM jsonb_array_elements(efectos) WITH ORDINALITY AS x(v, n) ORDER BY x.n DESC LOOP
    tabla := e ->> 'tabla';
    PERFORM nq.exigir_tabla(tabla);
    fila := COALESCE(e -> 'despues' ->> 'id', e -> 'antes' ->> 'id')::uuid;

    -- Se borró: se repone tal como estaba.
    IF e -> 'despues' = 'null' THEN
      BEGIN
        EXECUTE format('INSERT INTO %1$I SELECT * FROM jsonb_populate_record(NULL::%1$I, $1)', tabla) USING e -> 'antes';
      EXCEPTION WHEN unique_violation OR foreign_key_violation OR insufficient_privilege THEN
        RAISE EXCEPTION 'NQ_DEPENDE:';
      END;
      CONTINUE;
    END IF;

    IF tabla = 'recurring_expenses' THEN
      PERFORM nq.regresar_cargos(p_op, fila, (e -> 'despues' ->> 'next_charge_date')::date);
    END IF;
    EXECUTE format('SELECT to_jsonb(t) FROM %I t WHERE id = $1', tabla) INTO actual USING fila;

    primero := nq.posterior(p_op, e);
    -- Solo si la fila sigue como la dejó este movimiento.
    IF primero IS NULL AND (actual IS NULL OR NOT actual @> (e -> 'despues')
       OR (e -> 'antes' = 'null' AND nq.en_uso(tabla, fila))) THEN
      primero := COALESCE((
        SELECT o.summary FROM app_operations o
         WHERE o.owner_id = auth.uid() AND o.id <> p_op AND o.undone_at IS NULL
           AND position(fila::text IN o.effects::text) > 0
         ORDER BY o.created_at DESC LIMIT 1), '');
    END IF;
    IF primero IS NOT NULL THEN RAISE EXCEPTION 'NQ_DEPENDE:%', primero; END IF;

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
  IF EXISTS (SELECT 1 FROM app_operations WHERE id = p_op AND owner_id = auth.uid() AND kind = 'confirmar') THEN
    PERFORM nq.deshacer_confirmacion(p_op);
    RETURN jsonb_build_object('op', p_op);
  END IF;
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

CREATE FUNCTION nq.leer_concepto(t text) RETURNS text LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
  t := btrim(COALESCE(t, ''));
  IF t = '' OR length(t) > 200 THEN RAISE EXCEPTION 'NQ_CONCEPTO'; END IF;
  RETURN t;
END $$;

CREATE FUNCTION nq.leer_categoria(t text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN t = ANY (ARRAY['vivienda', 'servicios', 'alimentacion', 'transporte', 'suscripciones',
                                  'salud', 'mascotas', 'ropa', 'hogar', 'diversion', 'inversiones']) THEN t ELSE 'otros' END
$$;

-- De qué es un gasto en la gráfica de Inicio: lo que se repite, lo de una vez, lo que se debe
-- (créditos y compras a meses) y lo que se guarda.
CREATE FUNCTION nq.grupo(categoria text, fijo boolean, deuda boolean) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN categoria = 'inversiones' THEN 'ahorro' WHEN fijo THEN 'fijos' WHEN deuda THEN 'deudas' ELSE 'gastos' END
$$;

-- La tarjeta de {tipo, card_id}: que exista, que la pueda usar y que sea del tipo que dice. NULL es efectivo.
CREATE FUNCTION nq.leer_medio(m jsonb) RETURNS uuid LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE
  medio text := m ->> 'tipo';
BEGIN
  IF medio = 'efectivo' THEN RETURN NULL; END IF;
  IF medio IS NULL OR medio <> ALL (ARRAY['credito', 'debito']) OR NOT EXISTS (
    SELECT 1 FROM cards c WHERE c.id = (m ->> 'card_id')::uuid AND c.is_active AND nq.me_toca(c.ownership)
       AND c.card_type = CASE medio WHEN 'credito' THEN 'credit' ELSE 'debit' END) THEN
    RAISE EXCEPTION 'NQ_TARJETA';
  END IF;
  RETURN (m ->> 'card_id')::uuid;
END $$;

-- Las columnas de algo que se repite. `r` es el que se está cambiando, o NULL si es nuevo: lo que
-- ya tenía se acepta aunque hoy no se pueda elegir.
CREATE FUNCTION nq.fila_fijo(p_datos jsonb, r recurring_expenses) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE
  de        text := p_datos ->> 'de';
  tarjeta   uuid := nq.leer_medio(p_datos -> 'medio');
  credito   boolean := p_datos -> 'medio' ->> 'tipo' = 'credito';
  intervalo text := p_datos ->> 'intervalo';
  paga      text := p_datos ->> 'paga';
  cargo     date := nq.leer_fecha(p_datos ->> 'fecha_cargo');
  proxima   date := nq.leer_fecha(p_datos ->> 'proxima_fecha');
  dia_pago  int := (p_datos ->> 'dia_pago')::int;
BEGIN
  -- Uno de antes puede tener tarjeta sin que ella lo cobre sola: se sigue pagando por su día.
  IF cargo IS NULL AND tarjeta = r.card_id AND r.next_charge_date IS NULL THEN credito := FALSE; END IF;
  IF de IS NULL OR de <> ALL (ARRAY['mio', 'dos']) OR intervalo IS NULL
     OR (intervalo <> ALL (ARRAY['quincenal', 'mensual', 'bimestral', 'trimestral', 'anual'])
         AND intervalo IS DISTINCT FROM r.interval_type) THEN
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
    IF cargo IS NULL OR (cargo < nq.hoy() AND cargo IS DISTINCT FROM r.next_charge_date) THEN RAISE EXCEPTION 'NQ_FECHA'; END IF;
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
    IF proxima IS NULL OR (proxima < nq.hoy() AND proxima IS DISTINCT FROM r.next_payment_date AND NOT credito) THEN
      RAISE EXCEPTION 'NQ_FECHA';
    END IF;
    dia_pago := nq.dia_pago(quincena_end(proxima));
  END IF;

  RETURN jsonb_build_object(
    'owner_id', CASE WHEN de = 'mio' THEN auth.uid() END,
    'ownership', CASE WHEN de = 'mio' THEN nq.yo() ELSE 'shared' END,
    'concept', nq.leer_concepto(p_datos ->> 'concepto'), 'total_amount', nq.leer_monto(p_datos ->> 'monto'),
    'interval_type', intervalo, 'payment_day', dia_pago,
    'next_payment_date', CASE WHEN NOT nq.mensual(intervalo) THEN proxima
                              WHEN nq.mensual(r.interval_type) THEN r.next_payment_date END,
    -- Solo el crédito tiene un saldo que mover al pagarlo.
    'card_id', CASE WHEN credito OR tarjeta = r.card_id THEN tarjeta END, 'next_charge_date', cargo,
    'paid_by', CASE paga WHEN 'yo' THEN nq.yo() WHEN 'otro' THEN nq.otro() ELSE 'each' END,
    'category', nq.leer_categoria(p_datos ->> 'categoria'));
END $$;

CREATE FUNCTION public.registrar(p_op uuid, p_datos jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  previo    jsonb := nq.apartar(p_op, 'registrar', p_datos);
  efectos   jsonb := '[]';
  e         jsonb;

  monto     numeric := nq.leer_monto(p_datos ->> 'monto');
  concepto  text := nq.leer_concepto(p_datos ->> 'concepto');
  categoria text := nq.leer_categoria(p_datos ->> 'categoria');
  tarjeta   uuid;
  de        text := p_datos ->> 'de';
  como      text := p_datos ->> 'como';
  dia       date := COALESCE(nq.leer_fecha(p_datos ->> 'fecha'), nq.hoy());
  fecha     date := nq.leer_fecha(p_datos ->> 'fecha_pago');
  meses     int := 1;
  credito   boolean := p_datos -> 'medio' ->> 'tipo' = 'credito';

  pct       numeric := 0;       -- de la otra persona
  cuota     numeric;
  mi_parte  numeric;
  deuda     uuid;
  gasto     uuid;
  i         int;
BEGIN
  IF previo IS NOT NULL THEN RETURN previo; END IF;

  -- ── Lo que no se puede combinar ──
  IF de IS NULL OR como IS NULL
     OR de <> ALL (ARRAY['mio', 'dos', 'otro', 'diversion'])
     OR como <> ALL (ARRAY['una_vez', 'a_meses', 'se_repite', 'mas_adelante'])
     OR (de = 'diversion' AND como <> 'una_vez')
     OR (de = 'otro' AND como IN ('se_repite', 'mas_adelante')) THEN
    RAISE EXCEPTION 'NQ_COMBINACION';
  END IF;
  IF dia > nq.hoy() THEN RAISE EXCEPTION 'NQ_FECHA'; END IF;

  IF de = 'diversion' THEN
    efectos := efectos || nq.insertar('fun_expenses', jsonb_build_object(
      'budget_period_id', nq.presupuesto_de(dia), 'concept', concepto, 'amount', monto,
      'expense_date', dia, 'registered_by', auth.uid()));
    RETURN nq.concluir(p_op, concepto, monto, efectos);
  END IF;

  tarjeta := nq.leer_medio(p_datos -> 'medio');

  IF como = 'mas_adelante' THEN
    IF fecha IS NULL OR fecha < nq.hoy() THEN RAISE EXCEPTION 'NQ_FECHA'; END IF;
    IF de = 'dos' THEN
      pct := nq.porcentaje(nq.otro());
      -- Sin tarjeta: la vieja la sumaría a su saldo.
      e := nq.insertar('inter_person_debts', jsonb_build_object(
        'creditor_id', auth.uid(), 'debtor_id', pareja() ->> 'id', 'concept', concepto,
        'amount', round(monto * pct / 100, 2), 'due_date', fecha, 'paid_installments', 0));
      deuda := (e -> 'despues' ->> 'id')::uuid;
      efectos := efectos || e;
    END IF;
    efectos := efectos || nq.insertar('projections', jsonb_build_object(
      'owner_id', auth.uid(), 'concept', concepto, 'amount', monto, 'projected_date', fecha, 'card_id', tarjeta,
      'category', categoria, 'shared_pct', CASE WHEN de = 'dos' THEN pct END, 'inter_person_debt_id', deuda));
    RETURN nq.concluir(p_op, concepto, monto, efectos);
  END IF;

  IF como = 'se_repite' THEN
    efectos := efectos || nq.insertar('recurring_expenses',
      nq.fila_fijo(p_datos, NULL) || jsonb_build_object('created_at', nq.ahora()));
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
               total numeric, vence date, por_fecha boolean, cobra_tarjeta boolean, categoria text)
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT 'fijo', r.id, r.concept, r.ownership = 'shared', r.paid_by, r.card_id, r.total_amount,
         CASE WHEN nq.mensual(r.interval_type) THEN nq.inicio(p_fin) ELSE r.next_payment_date END,
         NOT nq.mensual(r.interval_type),
         r.card_id IS NOT NULL AND r.next_charge_date IS NOT NULL, r.category
    FROM recurring_expenses r
   WHERE r.is_active AND r.ownership IN ('shared', nq.yo())
     AND CASE WHEN nq.mensual(r.interval_type)
              THEN COALESCE(r.payment_day, 0) IN (0, nq.dia_pago(p_fin)) AND nq.ya_existia(r.created_at, p_fin)
              ELSE r.next_payment_date BETWEEN nq.inicio(p_fin) AND p_fin END
  UNION ALL
  SELECT 'credito', c.id, c.name, c.ownership = 'shared', c.paid_by, NULL, c.monthly_payment,
         nq.inicio(p_fin), FALSE, FALSE, NULL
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
               card_id uuid, tarjeta text, tarjeta_credito boolean, variable boolean, cuota int, cuotas int,
               categoria text, grupo text)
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
           CASE WHEN t.de_los_dos THEN nq.parte(t.total, nq.yo()) ELSE t.total END AS mio,
           t.categoria
      FROM quincenas q CROSS JOIN LATERAL nq.tocan(q.fin) t
     WHERE CASE WHEN t.por_fecha THEN q.por_fecha ELSE q.por_mes END
       AND NOT t.cobra_tarjeta AND (NOT t.de_los_dos OR t.paga IN ('each', nq.yo()))
    UNION ALL
    -- Los que cobra la tarjeta tocan cuando los cobra. Hecho el cargo, lo que se paga es su cuota.
    SELECT 'fijo', r.id, r.concept, p_fin, cargo.dia, r.card_id,
           CASE WHEN r.ownership = 'shared' AND r.paid_by = 'each' THEN nq.parte(r.total_amount, nq.yo()) ELSE r.total_amount END,
           CASE WHEN r.ownership = 'shared' THEN nq.parte(r.total_amount, nq.yo()) ELSE r.total_amount END,
           r.category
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
           r.id IS NOT NULL AS variable,
           CASE WHEN e.months > 1 THEN i.number END AS cuota, CASE WHEN e.months > 1 THEN e.months END AS cuotas,
           COALESCE(r.category, e.category) AS categoria, nq.grupo(COALESCE(r.category, e.category), r.id IS NOT NULL, e.months > 1) AS grupo
      FROM desde, card_expense_installments i
      JOIN card_expenses e ON e.id = i.expense_id
      LEFT JOIN recurring_expenses r ON r.id = e.source_id AND e.source LIKE 'recurring-%'
      -- Si el fijo se pagó antes de que la tarjeta lo cobrara, el cargo ya no se vuelve a pedir.
      LEFT JOIN LATERAL nq.pagado_de('fijo', r.id, e.concept, e.card_id, i.due_period_date) pago ON r.id IS NOT NULL
     WHERE e.owner_id = auth.uid() AND e.expense_type = 'compra' AND NOT i.is_paid
       AND i.due_period_date BETWEEN desde.dia AND p_fin
    UNION ALL
    SELECT t.tipo, t.id, t.concepto, t.cubre, t.vence, t.card_id, t.total, t.mio, pago.suma, pago.cerrado,
           CASE t.tipo WHEN 'credito' THEN nq.saldo_credito(t.id) END, TRUE, NULL, NULL,
           t.categoria, nq.grupo(t.categoria, t.tipo = 'fijo', t.tipo = 'credito')
      FROM repetidos t
      CROSS JOIN LATERAL nq.pagado_de(t.tipo, t.id, t.concepto, t.card_id, t.cubre) pago
     WHERE t.tipo <> 'fijo' OR NOT EXISTS (
       SELECT 1 FROM card_expense_installments i JOIN card_expenses e ON e.id = i.expense_id
        WHERE e.owner_id = auth.uid() AND e.source_id = t.id AND e.source LIKE 'recurring-%' AND i.due_period_date = t.cubre)
    UNION ALL
    SELECT 'futuro', p.id, p.concept, quincena_end(p.projected_date), p.projected_date, p.card_id, p.amount,
           p.amount - round(p.amount * COALESCE(p.shared_pct, 0) / 100, 2),
           0, FALSE, NULL, TRUE, NULL, NULL, p.category, nq.grupo(p.category, FALSE, FALSE)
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
         f.card_id, c.name, COALESCE(c.card_type = 'credit', FALSE), f.variable, f.cuota, f.cuotas, f.categoria, f.grupo
    FROM final f LEFT JOIN cards c ON c.id = f.card_id AND nq.me_toca(c.ownership)
$$;

-- Lo que ya salió de mi dinero en una quincena: mis pagos y lo que le di a la otra persona.
CREATE FUNCTION nq.pagado(p_fin date)
RETURNS TABLE (id uuid, concepto text, tarjeta text, mi_parte numeric, fecha date, op uuid, origen text, creado timestamptz,
               categoria text, grupo text)
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT pp.id, pp.concept, c.name,
         -- La vieja guarda completo lo que es de los dos.
         CASE WHEN pp.operation_id IS NULL AND (e.is_shared OR f.shared_pct > 0)
              THEN pp.amount - round(pp.amount * COALESCE(e.shared_pct, f.shared_pct, 0) / 100, 2) ELSE pp.amount END,
         pp.paid_at, o.id,
         CASE WHEN o.id IS NOT NULL THEN 'yo' WHEN pp.operation_id IS NOT NULL THEN 'otro' ELSE 'antes' END,
         pp.created_at, COALESCE(r.category, e.category, f.category),
         nq.grupo(COALESCE(r.category, e.category, f.category), r.id IS NOT NULL,
                  k.id IS NOT NULL OR e.months > 1 OR pp.concept = 'Abono extra ' || c.name OR EXISTS (
                    SELECT 1 FROM inter_person_debts d WHERE d.debtor_id = auth.uid() AND d.total_installments > 1
                       AND pp.concept = 'Pago a ' || initcap(nq.otro()) || ': ' || d.concept))
    FROM period_payments pp
    JOIN periods p ON p.id = pp.period_id
    LEFT JOIN cards c ON c.id = pp.card_id AND nq.me_toca(c.ownership)
    LEFT JOIN card_expense_installments i ON i.id = pp.installment_id
    LEFT JOIN card_expenses e ON e.id = i.expense_id
    LEFT JOIN LATERAL (
      SELECT x.category, x.shared_pct FROM projections x
       WHERE x.id = pp.projection_id
          OR (pp.operation_id IS NULL AND pp.installment_id IS NULL AND x.owner_id = p.owner_id AND x.is_paid
              AND x.concept = pp.concept AND x.card_id IS NOT DISTINCT FROM pp.card_id
              AND x.amount = pp.amount AND x.paid_at = pp.paid_at)
       ORDER BY x.id LIMIT 1) f ON TRUE
    -- La vieja no guardó de qué era cada pago: se reconoce por su nombre.
    LEFT JOIN LATERAL (
      SELECT x.id, x.category FROM recurring_expenses x
       WHERE x.id = pp.recurring_expense_id OR (e.source LIKE 'recurring-%' AND x.id = e.source_id)
          OR (pp.operation_id IS NULL AND pp.installment_id IS NULL AND x.concept = pp.concept)
       ORDER BY x.is_active DESC, x.id LIMIT 1) r ON TRUE
    LEFT JOIN LATERAL (
      SELECT x.id FROM credits x
       WHERE x.id = pp.credit_id OR (pp.operation_id IS NULL AND pp.installment_id IS NULL AND x.name = pp.concept)
       ORDER BY x.id LIMIT 1) k ON TRUE
    LEFT JOIN app_operations o ON o.id = pp.operation_id AND o.owner_id = auth.uid()
   WHERE p.owner_id = auth.uid() AND p.period_date = p_fin
  UNION ALL
  SELECT s.id, s.concepto, NULL, s.amount, s.paid_at, o.id,
         CASE WHEN o.id IS NOT NULL THEN 'yo' WHEN s.notes = nq.marca() THEN 'otro' ELSE s.origen END,
         s.created_at, s.categoria, s.grupo
    FROM (SELECT x.id, r.concept AS concepto, x.amount, x.paid_at, x.notes, x.created_at, 'antes' AS origen,
                 r.category AS categoria, nq.grupo(r.category, TRUE, FALSE) AS grupo
            FROM internal_debt_settlements x JOIN recurring_expenses r ON r.id = x.recurring_expense_id
           WHERE x.payer = nq.yo() AND x.period_date = p_fin AND x.amount > 0
          UNION ALL
          SELECT x.id, c.name, x.amount, x.paid_at, x.notes, x.created_at, 'antes', NULL, 'deudas'
            FROM credit_settlements x JOIN credits c ON c.id = x.credit_id
           WHERE x.payer = nq.yo() AND x.period_date = p_fin AND x.amount > 0
          UNION ALL
          -- Lo que aparté para un proyecto también salió.
          SELECT x.id, p.name, x.amount, x.paid_at, NULL, x.created_at, 'proyecto', NULL, 'ahorro'
            FROM project_payments x JOIN projects p ON p.id = x.project_id
           WHERE x.owner_id = auth.uid() AND x.paid_at BETWEEN nq.inicio(p_fin) AND p_fin) s
    LEFT JOIN app_operations o ON o.owner_id = auth.uid() AND o.undone_at IS NULL
         AND o.effects @> jsonb_build_array(jsonb_build_object('despues', jsonb_build_object('id', s.id)))
$$;

-- Lo que nos debemos en una quincena. Las mismas cuentas que hace la app vieja, para que el neto
-- coincida: fijos y créditos que adelanta una persona, más las deudas que ya vencieron.
CREATE FUNCTION nq.cuentas(p_fin date)
RETURNS TABLE (tipo text, id uuid, concepto text, monto numeric, acreedor text, estado text, vence date, categoria text, grupo text)
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT t.tipo, t.id, t.concepto, COALESCE(s.amount, nq.parte(t.total, d.deudor)),
         CASE t.paga WHEN nq.yo() THEN 'yo' ELSE 'otro' END,
         CASE WHEN s.amount IS NULL THEN 'pendiente' ELSE 'saldada' END,
         t.vence, t.categoria, nq.grupo(t.categoria, t.tipo = 'fijo', t.tipo = 'credito')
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
  SELECT CASE WHEN d.is_refund THEN 'devolucion' ELSE 'deuda' END, d.id, d.concept, d.amount,
         CASE d.creditor_id WHEN auth.uid() THEN 'yo' ELSE 'otro' END,
         CASE WHEN d.due_date > p_fin THEN 'proxima' ELSE 'pendiente' END,
         d.due_date, NULL, nq.grupo(NULL, FALSE, d.total_installments > 1)
    FROM inter_person_debts d
   WHERE auth.uid() IN (d.debtor_id, d.creditor_id) AND NOT d.is_paid
     AND (d.due_date IS NULL OR d.due_date <= nq.siguiente_quincena(p_fin))
$$;

-- Lo que no se repite: lo que compré en esa quincena y lo que apunté para ella. `se_paga` es el
-- día en que sale el dinero, si todavía no sale.
CREATE FUNCTION nq.extras(p_fin date)
RETURNS TABLE (id uuid, concepto text, categoria text, fecha date, monto numeric, mi_parte numeric,
               card_id uuid, tarjeta text, se_paga date, meses int, op uuid, registro jsonb, creado timestamptz)
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT x.id, x.concepto, nq.leer_categoria(x.categoria), x.fecha, x.monto, x.monto - round(x.monto * x.pct / 100, 2),
         x.card_id, c.name, x.se_paga, x.meses, o.id,
         jsonb_build_object('fecha', (o.created_at AT TIME ZONE 'America/Mexico_City')::date) || o.payload, x.creado
    FROM (SELECT e.id, e.concept AS concepto, e.category AS categoria, e.purchase_date AS fecha, e.total_amount AS monto,
                 CASE WHEN e.is_shared THEN COALESCE(e.shared_pct, 0) ELSE 0 END AS pct, e.card_id, e.months AS meses,
                 (SELECT nq.inicio(min(i.due_period_date)) FROM card_expense_installments i
                   WHERE i.expense_id = e.id AND NOT i.is_paid) AS se_paga, e.created_at AS creado
            FROM card_expenses e
           WHERE e.owner_id = auth.uid() AND e.expense_type = 'compra' AND e.source NOT LIKE 'recurring-%'
             AND e.purchase_date BETWEEN nq.inicio(p_fin) AND p_fin
          UNION ALL
          SELECT p.id, p.concept, p.category, p.projected_date, p.amount + p.paid_before, COALESCE(p.shared_pct, 0), p.card_id, 1,
                 CASE WHEN NOT p.is_paid THEN p.projected_date END, p.created_at
            FROM projections p
           WHERE p.owner_id = auth.uid() AND p.projected_date BETWEEN nq.inicio(p_fin) AND p_fin) x
    LEFT JOIN cards c ON c.id = x.card_id AND nq.me_toca(c.ownership)
    LEFT JOIN app_operations o ON o.owner_id = auth.uid() AND o.undone_at IS NULL AND o.kind = 'registrar'
         AND o.effects @> jsonb_build_array(jsonb_build_object('despues', jsonb_build_object('id', x.id)))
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
  -- Puede ser cualquier día de la quincena. Sin fecha, la de hoy.
  termina date := quincena_end(COALESCE(p_fin, nq.hoy()));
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
                    WHERE c.tipo IN ('fijo', 'credito') AND c.estado = 'pendiente'),
    'extras', (SELECT COALESCE(jsonb_agg(to_jsonb(x) - 'creado' ORDER BY x.fecha DESC, x.creado DESC), '[]') FROM nq.extras(termina) x),
    'diversion', nq.diversion(termina));
END $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 7. Pagar
-- ═════════════════════════════════════════════════════════════════════════════

-- Aparta lo que se va a pagar, para que dos teléfonos no paguen lo mismo a la vez.
CREATE FUNCTION nq.bloquear(p_tipo text, p_id uuid) RETURNS void LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  CASE p_tipo
    WHEN 'cuota'   THEN PERFORM 1 FROM card_expense_installments WHERE id = p_id FOR UPDATE;
    WHEN 'fijo'    THEN PERFORM 1 FROM recurring_expenses        WHERE id = p_id FOR UPDATE;
    WHEN 'credito' THEN PERFORM 1 FROM credits                   WHERE id = p_id FOR UPDATE;
    WHEN 'futuro'  THEN PERFORM 1 FROM projections               WHERE id = p_id FOR UPDATE;
    ELSE RAISE EXCEPTION 'NQ_NO_EXISTE';
  END CASE;
END $$;

-- Baja el saldo de una tarjeta sin tocar sus compras, como settleRecurringCardCharge().
CREATE FUNCTION nq.abonar(p_tarjeta uuid, p_concepto text, p_monto numeric) RETURNS jsonb
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  e jsonb := nq.insertar('card_expenses', jsonb_build_object(
    'owner_id', auth.uid(), 'card_id', p_tarjeta, 'concept', p_concepto, 'total_amount', -p_monto,
    'purchase_date', nq.hoy(), 'months', 1, 'expense_type', 'ajuste'));
BEGIN
  -- Sin quincena: cuenta en el saldo, pero nadie tiene que pagarla.
  RETURN jsonb_build_array(e, nq.insertar('card_expense_installments', jsonb_build_object(
    'expense_id', e -> 'despues' -> 'id', 'number', 1, 'amount', -p_monto, 'is_paid', FALSE)));
END $$;

-- En qué quincena nos debemos un fijo. Casi siempre es la misma en que se paga; puede ser la
-- siguiente si la tarjeta lo cobra en la otra mitad del mes.
CREATE FUNCTION nq.quincena_de_cuenta(p_id uuid, p_cubre date) RETURNS date LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT CASE WHEN NOT nq.mensual(interval_type) THEN quincena_end(COALESCE(next_payment_date, p_cubre))
              WHEN COALESCE(payment_day, 0) IN (0, nq.dia_pago(p_cubre)) THEN p_cubre
              ELSE nq.siguiente_quincena(p_cubre) END
    FROM recurring_expenses WHERE id = p_id
$$;

-- Qué ha pagado una persona de un fijo o crédito, por quincena de la cuenta: si quedó completo y cuánto
-- dinero salió. Con permisos propios porque los pagos de la otra persona no se ven; solo contesta de lo
-- mío o de lo que es de los dos.
CREATE FUNCTION nq.pagos_de(p_tipo text, p_id uuid, p_quien text) RETURNS TABLE (fin date, completa boolean, salio numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH item AS (
    SELECT r.concept AS concepto, r.card_id AS tarjeta, r.ownership AS de, nq.mensual(r.interval_type) AS por_mes, r.total_amount AS total
      FROM recurring_expenses r WHERE p_tipo = 'fijo' AND r.id = p_id
    UNION ALL
    SELECT c.name, NULL, c.ownership, TRUE, c.monthly_payment FROM credits c WHERE p_tipo = 'credito' AND c.id = p_id
  ),
  pagos AS (
    -- La app vieja no guarda de qué era cada pago, y siempre paga completo.
    SELECT CASE WHEN pp.operation_id IS NULL THEN p.period_date ELSE pp.covers_period_date END AS cubre,
           pp.operation_id IS NULL OR pp.closes_item AS completa, pp.amount
      FROM item i
      JOIN periods p ON p.owner_id = nq.persona(p_quien)
      JOIN period_payments pp ON pp.period_id = p.id AND pp.installment_id IS NULL
     WHERE CASE WHEN pp.operation_id IS NULL THEN pp.concept = i.concepto AND pp.card_id IS NOT DISTINCT FROM i.tarjeta
                ELSE pp.covers_period_date IS NOT NULL
                     AND p_id = CASE p_tipo WHEN 'fijo' THEN pp.recurring_expense_id ELSE pp.credit_id END END
    UNION ALL
    -- Lo que la tarjeta ya cobró: se debe, aunque la tarjeta no se haya pagado.
    SELECT quincena_end(e.purchase_date), TRUE, NULL
      FROM card_expenses e
     WHERE p_tipo = 'fijo' AND e.owner_id = nq.persona(p_quien) AND e.source_id = p_id AND e.source LIKE 'recurring-%'
  )
  SELECT CASE WHEN p_tipo = 'fijo' AND i.por_mes THEN nq.quincena_de_cuenta(p_id, g.cubre) ELSE g.cubre END,
         bool_or(g.completa),
         COALESCE(round(sum(g.amount) * i.total
           / NULLIF(CASE i.de WHEN 'shared' THEN nq.parte(i.total, p_quien) ELSE i.total END, 0), 2), 0)
    FROM item i CROSS JOIN pagos g
   WHERE i.de = 'shared' OR (i.de = nq.yo() AND p_quien = nq.yo())
   GROUP BY 1, i.total, i.de
$$;

-- Lo que una persona ya dio de su parte de un fijo o crédito, por quincena. Cero: se volvió deuda.
CREATE FUNCTION nq.liquidaciones(p_tipo text, p_id uuid, p_deudor text) RETURNS TABLE (fin date, dio numeric)
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT period_date, amount FROM internal_debt_settlements
   WHERE p_tipo = 'fijo' AND recurring_expense_id = p_id AND payer = p_deudor
  UNION ALL
  SELECT period_date, amount FROM credit_settlements
   WHERE p_tipo = 'credito' AND credit_id = p_id AND payer = p_deudor
$$;

-- Apunta lo que una persona debe. Si el monto es negativo, dio de más y la otra se lo regresa.
CREATE FUNCTION nq.apuntar_deuda(p_deudor text, p_concepto text, p_monto numeric, p_vence date,
                                 p_item uuid DEFAULT NULL, p_cubre date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  de_mas   boolean := p_monto < 0;
  debe     uuid := nq.persona(p_deudor);
  cobra    uuid := nq.persona(CASE p_deudor WHEN nq.yo() THEN nq.otro() ELSE nq.yo() END);
BEGIN
  IF p_monto = 0 THEN RETURN '[]'; END IF;
  IF de_mas THEN SELECT cobra, debe INTO debe, cobra; END IF;
  -- Sin tarjeta, aunque se haya pagado con una: la vieja la sumaría a su saldo.
  RETURN jsonb_build_array(nq.insertar('inter_person_debts', jsonb_build_object(
    'creditor_id', cobra, 'debtor_id', debe,
    'concept', CASE WHEN de_mas THEN left('Devolución de ' || p_concepto, 200) ELSE p_concepto END,
    'amount', abs(p_monto), 'due_date', CASE WHEN de_mas THEN nq.hoy() ELSE p_vence END, 'paid_installments', 0,
    'item_id', p_item, 'covers_period_date', p_cubre, 'is_refund', de_mas,
    'created_by', CASE WHEN debe = auth.uid() THEN debe END)));
END $$;

-- La parte de la otra persona se calcula cada quincena con el monto registrado. Cuando costó otra
-- cantidad, o cuando ya no va a salir en esa quincena, se convierte en una deuda por lo real, menos lo que
-- ya haya dado y lo que ya se haya apuntado. Se puede repetir: solo apunta la diferencia. La liquidación de
-- $0 evita contarla dos veces, aquí y en la app vieja.
CREATE FUNCTION nq.convertir_parte(p_tipo text, p_id uuid, p_concepto text, p_deudor text, p_quincena date, p_vence date, p_total numeric)
RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  efectos jsonb := '[]';
  ya      numeric := (SELECT l.dio FROM nq.liquidaciones(p_tipo, p_id, p_deudor) l WHERE l.fin = p_quincena);
BEGIN
  IF ya IS NULL THEN
    -- Los fijos y los créditos se liquidan cada uno en su tabla.
    efectos := efectos || nq.insertar(
      CASE p_tipo WHEN 'fijo' THEN 'internal_debt_settlements' ELSE 'credit_settlements' END,
      jsonb_build_object(CASE p_tipo WHEN 'fijo' THEN 'recurring_expense_id' ELSE 'credit_id' END, p_id,
        'period_date', p_quincena, 'payer', p_deudor, 'amount', 0,
        'paid_at', nq.hoy(), 'paid_by_user_id', auth.uid(), 'notes', nq.marca()));
  END IF;
  SELECT COALESCE(ya, 0) + COALESCE(sum(CASE d.debtor_id WHEN nq.persona(p_deudor) THEN d.amount ELSE -d.amount END), 0)
    INTO ya FROM inter_person_debts d WHERE d.item_id = p_id AND d.covers_period_date = p_quincena;
  RETURN efectos || nq.apuntar_deuda(p_deudor, p_concepto, nq.parte(p_total, p_deudor) - ya, p_vence, p_id, p_quincena);
END $$;

-- Antes de cambiar, quitar o liquidar un fijo o crédito de los dos: lo que una persona debe de las quincenas
-- que ya pasaron o ya se pagaron pasa a ser deuda, para que no cambie ni se pierda. Lo de antes de esta app no
-- se toca.
--   p_nuevo:      el precio nuevo, si sigue tocando igual; NULL si ya no.
--   p_sin_marcar: una quincena que pasó y nadie marcó como pagada también cuenta como pagada.
CREATE FUNCTION nq.asentar(p_tipo text, p_id uuid, p_nuevo numeric, p_sin_marcar boolean DEFAULT TRUE) RETURNS jsonb
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  efectos jsonb := '[]';
  actual  date := nq.quincena_actual();
  primera date := (SELECT valor FROM app_config WHERE clave = 'primera_quincena');
  i       record;
  x       record;
  costo   numeric;        -- NULL: no hay nada que asentar
BEGIN
  SELECT t.*, CASE t.paga WHEN 'lalo' THEN 'ale' ELSE 'lalo' END AS deudor INTO i FROM (
    SELECT r.concept AS concepto, r.total_amount AS total, r.paid_by AS paga, nq.mensual(r.interval_type) AS por_mes
      FROM recurring_expenses r WHERE p_tipo = 'fijo' AND r.id = p_id AND r.ownership = 'shared'
    UNION ALL
    SELECT c.name, c.monthly_payment, c.paid_by, TRUE
      FROM credits c WHERE p_tipo = 'credito' AND c.id = p_id AND c.ownership = 'shared') t
   WHERE t.paga IN ('lalo', 'ale');
  IF NOT FOUND THEN RETURN efectos; END IF;

  FOR x IN
    WITH pagos AS MATERIALIZED (SELECT * FROM nq.pagos_de(p_tipo, p_id, i.paga)),
         dados AS MATERIALIZED (SELECT * FROM nq.liquidaciones(p_tipo, p_id, i.deudor))
    SELECT t.fin, COALESCE(p.completa, FALSE) AS completa, COALESCE(p.salio, 0) AS salio, l.dio
      FROM (SELECT a FROM nq.quincenas_antes_de(actual) a UNION SELECT actual
            UNION SELECT fin FROM pagos UNION SELECT fin FROM dados) t(fin)
      LEFT JOIN pagos p ON p.fin = t.fin
      LEFT JOIN dados l ON l.fin = t.fin
     -- La quincena en que se estrenó la app es la de antes de la primera: ahí cuenta lo que sí se pagó.
     WHERE t.fin >= LEAST(actual, quincena_end(nq.inicio(primera) - 1))
     ORDER BY t.fin
  LOOP
    costo := CASE
      -- Ya pagada: si hay liquidación, ya está cuadrada. Los que van por fecha se cuadran al pagarlos.
      WHEN x.completa THEN CASE WHEN x.dio IS NULL AND i.por_mes THEN i.total END
      -- A medias: si no sigue, o si lo pagado ya cubre el precio nuevo, costó lo que se pagó.
      WHEN x.salio > 0 AND (p_nuevo IS NULL OR x.salio >= p_nuevo) THEN x.salio
      WHEN x.fin < actual THEN CASE WHEN x.dio IS NULL AND i.por_mes AND p_sin_marcar THEN i.total END
      -- Dio su parte por adelantado y ya no va a tocar.
      WHEN x.dio > 0 AND p_nuevo IS NULL AND x.salio = 0 THEN 0 END;
    IF costo IS NOT NULL AND (x.dio IS NOT NULL OR EXISTS (
         SELECT 1 FROM nq.cuentas(x.fin) k WHERE k.tipo = p_tipo AND k.id = p_id AND k.estado = 'pendiente')) THEN
      efectos := efectos || nq.convertir_parte(p_tipo, p_id, i.concepto, i.deudor, x.fin, nq.inicio(x.fin), costo);
    END IF;
  END LOOP;
  RETURN efectos;
END $$;

-- Paga una sola cosa de la lista. Devuelve {efectos, concepto, tarjeta, monto}.
--   p_vista:      la quincena que se está viendo.
--   p_es_total:   "este fue el total", aunque sea otra cantidad.
--   p_ya_pagado:  ya estaba pagado desde antes; no se carga a esta quincena.
CREATE FUNCTION nq.pagar_uno(p_op uuid, p_vista date, p_tipo text, p_id uuid, p_cubre date,
                             p_monto numeric, p_es_total boolean, p_ya_pagado boolean DEFAULT FALSE)
RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  x        record;                        -- lo que está pendiente
  i        card_expense_installments;
  g        card_expenses;
  r        recurring_expenses;            -- el fijo, también cuando lo que se paga es su cargo
  c        credits;
  efectos  jsonb := '[]';
  monto    numeric := p_monto;
  completo boolean;
  previo   numeric := 0;                  -- de un fijo o crédito, lo que ya se había pagado (completo)
  mia      numeric;
  real     numeric;
  periodo  uuid;
  fecha    date := nq.hoy();
  q        date;
  saldo    numeric;
  proxima  date;
  f        projections;
  d        inter_person_debts;
BEGIN
  SELECT * INTO x FROM nq.pendientes(p_vista) p WHERE p.tipo = p_tipo AND p.id = p_id AND p.cubre = p_cubre;
  IF NOT FOUND THEN RAISE EXCEPTION 'NQ_YA_PAGADO'; END IF;
  IF p_ya_pagado THEN
    IF NOT x.vencido THEN RAISE EXCEPTION 'NQ_COMBINACION'; END IF;
    monto := x.monto;
  END IF;

  IF p_tipo = 'cuota' THEN
    SELECT * INTO i FROM card_expense_installments WHERE id = p_id;
    SELECT * INTO g FROM card_expenses WHERE id = i.expense_id;
    IF g.source LIKE 'recurring-%' THEN
      SELECT * INTO r FROM recurring_expenses WHERE id = g.source_id FOR UPDATE;
    END IF;
  ELSIF p_tipo = 'fijo' THEN
    SELECT * INTO r FROM recurring_expenses WHERE id = p_id;
    previo := CASE WHEN r.ownership = 'shared' AND r.paid_by = 'each' THEN 0 ELSE r.total_amount - x.monto END;
  ELSIF p_tipo = 'credito' THEN
    SELECT * INTO c FROM credits WHERE id = p_id;
    saldo := nq.saldo_credito(p_id);
    monto := LEAST(monto, saldo);
    IF c.ownership = 'shared' AND c.paid_by = nq.yo() THEN
      previo := COALESCE((SELECT h.salio FROM nq.pagos_de('credito', p_id, nq.yo()) h WHERE h.fin = p_cubre), 0);
    END IF;
  ELSIF p_tipo = 'futuro' THEN
    SELECT * INTO f FROM projections WHERE id = p_id;
  END IF;

  -- Una compra vale lo que vale. Un fijo puede llegar por otra cantidad.
  IF monto > x.monto AND p_tipo <> 'credito' AND (NOT p_es_total OR (p_tipo = 'cuota' AND r.id IS NULL)) THEN
    RAISE EXCEPTION 'NQ_MONTO';
  END IF;
  completo := monto >= x.monto OR (p_es_total AND NOT (p_tipo = 'cuota' AND r.id IS NULL));

  mia := CASE
    WHEN monto = x.monto THEN x.mi_parte
    WHEN g.is_shared THEN monto - round(monto * COALESCE(g.shared_pct, 0) / 100, 2)
    WHEN f.id IS NOT NULL THEN monto - round(monto * COALESCE(f.shared_pct, 0) / 100, 2)
    WHEN x.parte_otro > 0 THEN nq.parte(previo + monto, nq.yo()) - nq.parte(previo, nq.yo())
    ELSE monto END;

  -- ── En qué quincena sale el dinero ──
  IF NOT p_ya_pagado THEN
    periodo := nq.periodo_de(auth.uid(), LEAST(p_vista, nq.quincena_actual()));
  ELSIF p_tipo = 'credito' OR (p_tipo = 'fijo' AND nq.mensual(r.interval_type)) THEN
    -- Sin un pago no habría forma de saber que ya no se debe.
    periodo := nq.periodo_de(auth.uid(), p_cubre);
    fecha := x.vence;
  ELSE
    fecha := x.vence;
  END IF;

  -- ── Lo que cambia en cada caso ──
  IF p_tipo = 'cuota' THEN
    IF monto < x.monto AND NOT completo OR x.monto < i.amount THEN
      efectos := efectos
        || nq.actualizar('card_expense_installments', p_id, jsonb_build_object('amount', monto, 'is_paid', TRUE, 'paid_at', now()))
        || nq.insertar('card_expense_installments', jsonb_build_object(
             'expense_id', i.expense_id, 'number', i.number, 'amount', i.amount - monto,
             'due_period_date', i.due_period_date, 'is_paid', FALSE));
    ELSE
      efectos := efectos || nq.actualizar('card_expense_installments', p_id,
        jsonb_build_object('amount', monto, 'is_paid', TRUE, 'paid_at', now()));
      IF monto <> x.monto THEN
        efectos := efectos || nq.actualizar('card_expenses', g.id,
          jsonb_build_object('total_amount', g.total_amount - x.monto + monto));
      END IF;
    END IF;
  ELSIF p_tipo = 'fijo' THEN
    IF r.card_id IS NOT NULL AND NOT p_ya_pagado THEN
      efectos := efectos || nq.abonar(r.card_id, 'Abono ' || r.concept, monto);
    END IF;
  ELSIF p_tipo = 'credito' THEN
    efectos := efectos || nq.insertar('credit_movements', jsonb_build_object(
      'credit_id', p_id, 'kind', 'payment', 'amount', monto, 'effective_date', nq.hoy(), 'created_by', auth.uid()));
  ELSE
    efectos := efectos || nq.actualizar('projections', p_id, CASE WHEN completo
      THEN jsonb_build_object('is_paid', TRUE, 'paid_at', fecha, 'amount', monto)
      ELSE jsonb_build_object('amount', x.monto - monto, 'paid_before', f.paid_before + monto) END);
    -- Costó otra cantidad: la parte de la otra persona también cambia. Si ya la dio, se apunta la diferencia.
    real := round((monto - x.monto) * COALESCE(f.shared_pct, 0) / 100, 2);
    IF completo AND real <> 0 THEN
      SELECT * INTO d FROM inter_person_debts WHERE id = f.inter_person_debt_id FOR UPDATE;
      IF d.is_paid IS FALSE AND d.amount + real > 0 THEN
        efectos := efectos || nq.actualizar('inter_person_debts', d.id, jsonb_build_object('amount', d.amount + real));
      ELSIF d.id IS NOT NULL THEN
        efectos := efectos || nq.apuntar_deuda(nq.otro(), x.concepto, real, d.due_date);
      END IF;
    END IF;
  END IF;

  IF periodo IS NOT NULL AND mia > 0 THEN
    efectos := efectos || nq.insertar('period_payments', jsonb_build_object(
      'period_id', periodo, 'concept', x.concepto, 'card_id', x.card_id, 'amount', mia,
      'payment_type', CASE WHEN x.cuotas > 1 THEN 'extra' ELSE 'fijo' END, 'paid_at', fecha,
      'installment_id', i.id, 'recurring_expense_id', r.id, 'credit_id', c.id,
      'projection_id', CASE p_tipo WHEN 'futuro' THEN p_id END,
      'covers_period_date', p_cubre, 'closes_item', completo, 'operation_id', p_op));
  END IF;

  -- ── La parte de la otra persona y la próxima fecha ──
  IF completo AND r.id IS NOT NULL THEN
    real := CASE p_tipo WHEN 'cuota' THEN g.total_amount - x.monto + monto ELSE previo + monto END;
    -- Un cargo es de la quincena en que se hizo, aunque después se haya cambiado cuándo pagarlo.
    q := nq.quincena_de_cuenta(r.id, COALESCE(quincena_end(g.purchase_date), p_cubre));
    IF r.ownership = 'shared' AND r.paid_by = nq.yo()
       AND (NOT nq.mensual(r.interval_type) OR real <> r.total_amount
            OR EXISTS (SELECT 1 FROM nq.liquidaciones('fijo', r.id, nq.otro()) l WHERE l.fin = q))
       -- Lo de antes de la app nueva no se reclama.
       AND (NOT p_ya_pagado OR q >= (SELECT valor::date FROM app_config WHERE clave = 'primera_quincena')) THEN
      efectos := efectos || nq.convertir_parte('fijo', r.id, r.concept, nq.otro(), q, nq.inicio(p_cubre), real);
    END IF;

    -- Si cada quien paga lo suyo, la fecha avanza cuando ya pagaron los dos.
    IF NOT nq.mensual(r.interval_type) AND r.next_payment_date <= p_cubre
       AND (r.ownership <> 'shared' OR r.paid_by <> 'each'
            OR EXISTS (SELECT 1 FROM nq.pagos_de('fijo', r.id, nq.otro()) h WHERE h.fin = p_cubre AND h.completa)) THEN
      proxima := nq.cae_en(r.next_payment_date, r.interval_type, p_cubre + 1, 'infinity');
      efectos := efectos || nq.actualizar('recurring_expenses', r.id, jsonb_build_object('next_payment_date', proxima));
    END IF;
  END IF;

  IF p_tipo = 'credito' AND completo AND c.ownership = 'shared' AND c.paid_by = nq.yo()
     AND (abs(previo + monto - c.monthly_payment) > 0.01
          OR EXISTS (SELECT 1 FROM nq.liquidaciones('credito', p_id, nq.otro()) l WHERE l.fin = p_cubre)) THEN
    efectos := efectos || nq.convertir_parte('credito', p_id, c.name, nq.otro(), p_cubre, nq.inicio(p_cubre), previo + monto);
  END IF;
  IF p_tipo = 'credito' AND saldo - monto < 0.01 THEN
    -- Liquidado, deja de salir en las cuentas: lo que aún me deben de él pasa a ser deuda. Las quincenas sin
    -- pagar iban en este saldo, así que no se cuentan otra vez.
    efectos := efectos || nq.asentar('credito', p_id, NULL, FALSE)
      || nq.actualizar('credits', p_id, jsonb_build_object('is_active', FALSE));
  END IF;

  RETURN jsonb_build_object('efectos', efectos, 'concepto', x.concepto, 'monto', monto,
                            'tarjeta', CASE WHEN x.tarjeta_credito THEN x.tarjeta END);
END $$;

CREATE FUNCTION public.pagar(p_op uuid, p_datos jsonb) RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  previo    jsonb := nq.apartar(p_op, 'pagar', p_datos);
  vista     date := quincena_end(nq.leer_fecha(p_datos ->> 'periodo'));
  pagos     jsonb := COALESCE(p_datos -> 'pagos', '[]');
  extra     jsonb := nullif(p_datos -> 'extra', 'null');
  p         jsonb;
  uno       jsonb;
  efectos   jsonb := '[]';
  suma      numeric := 0;
  conceptos text[] := '{}';
  tarjetas  text[] := '{}';    -- NULL en lo que no va con tarjeta de crédito
  tarjeta   text;
  monto     numeric;
BEGIN
  IF previo IS NOT NULL THEN RETURN previo; END IF;
  IF vista IS NULL THEN RAISE EXCEPTION 'NQ_FECHA'; END IF;
  IF jsonb_array_length(pagos) = 0 AND extra IS NULL THEN RAISE EXCEPTION 'NQ_MONTO'; END IF;

  -- Siempre en el mismo orden, para que dos listas a la vez no se traben entre sí.
  FOR p IN SELECT v FROM jsonb_array_elements(pagos) v ORDER BY v ->> 'tipo', v ->> 'id' LOOP
    PERFORM nq.bloquear(p ->> 'tipo', (p ->> 'id')::uuid);
  END LOOP;
  IF pagos @> '[{"tipo": "credito"}]' THEN PERFORM nq.devengar_intereses(); END IF;

  FOR p IN SELECT x.v FROM jsonb_array_elements(pagos) WITH ORDINALITY AS x(v, n) ORDER BY x.n LOOP
    uno := nq.pagar_uno(p_op, vista, p ->> 'tipo', (p ->> 'id')::uuid, nq.leer_fecha(p ->> 'cubre'),
                        nq.leer_monto(p ->> 'monto'), COALESCE((p ->> 'es_total')::boolean, FALSE));
    efectos   := efectos || (uno -> 'efectos');
    suma      := suma + (uno ->> 'monto')::numeric;
    conceptos := conceptos || (uno ->> 'concepto');
    tarjetas  := array_append(tarjetas, uno ->> 'tarjeta');
  END LOOP;

  IF extra IS NOT NULL THEN
    monto := nq.leer_monto(extra ->> 'monto');
    SELECT name INTO tarjeta FROM cards
     WHERE id = (extra ->> 'card_id')::uuid AND card_type = 'credit' AND nq.me_toca(ownership);
    IF NOT FOUND THEN RAISE EXCEPTION 'NQ_TARJETA'; END IF;
    efectos := efectos || nq.abonar((extra ->> 'card_id')::uuid, 'Abono extra ' || tarjeta, monto)
      || nq.insertar('period_payments', jsonb_build_object(
           'period_id', nq.periodo_de(auth.uid(), LEAST(vista, nq.quincena_actual())),
           'concept', 'Abono extra ' || tarjeta, 'card_id', extra -> 'card_id', 'amount', monto,
           'payment_type', 'extra', 'paid_at', nq.hoy(), 'covers_period_date', vista, 'closes_item', TRUE,
           'operation_id', p_op));
    suma := suma + monto;
    tarjetas := tarjetas || tarjeta;
  END IF;

  RETURN nq.concluir(p_op, CASE
    WHEN cardinality(conceptos) = 0 THEN 'Abonaste a ' || tarjeta
    WHEN tarjetas[1] IS NOT NULL AND tarjetas[1] = ALL (tarjetas) THEN 'Pagaste ' || tarjetas[1]
    WHEN cardinality(conceptos) = 1 THEN 'Pagaste ' || conceptos[1]
    ELSE 'Pagaste ' || cardinality(conceptos) || ' cosas' END, suma, efectos);
END $$;

-- "Ya lo había pagado": quita algo vencido de la lista sin cargarlo a esta quincena.
CREATE FUNCTION public.cerrar_vencido(p_op uuid, p_datos jsonb) RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  previo jsonb := nq.apartar(p_op, 'cerrar_vencido', p_datos);
  uno    jsonb;
BEGIN
  IF previo IS NOT NULL THEN RETURN previo; END IF;
  PERFORM nq.bloquear(p_datos ->> 'tipo', (p_datos ->> 'id')::uuid);
  uno := nq.pagar_uno(p_op, nq.quincena_actual(), p_datos ->> 'tipo', (p_datos ->> 'id')::uuid,
                      nq.leer_fecha(p_datos ->> 'cubre'), NULL, TRUE, TRUE);
  RETURN nq.concluir(p_op, 'Ya estaba pagado: ' || (uno ->> 'concepto'), (uno ->> 'monto')::numeric, uno -> 'efectos');
END $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 8. "Ya me pagó"
-- ═════════════════════════════════════════════════════════════════════════════

-- Con permisos propios, porque al saldar también se escribe en las filas de la otra persona. Solo
-- confirma quien recibe: para saldar todo hay que tener el neto a favor; para una línea, esa línea.
CREATE FUNCTION public.confirmar_recibido(p_op uuid, p_datos jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  previo  jsonb;
  fin     date := quincena_end(nq.leer_fecha(p_datos ->> 'periodo'));
  pedidas jsonb := nullif(p_datos -> 'lineas', 'null');
  yo      text := nq.yo();
  otro    text := nq.otro();
  otro_id uuid := (pareja() ->> 'id')::uuid;
  k       record;
  d       inter_person_debts;
  efectos jsonb := '[]';
  neto    numeric := 0;
  cuantas int := 0;
  unica   text;
  deudor  text;
  pagadas int;
  acabo   boolean;
BEGIN
  IF yo IS NULL OR otro_id IS NULL THEN RAISE EXCEPTION 'NQ_SIN_ACCESO'; END IF;
  previo := nq.apartar(p_op, 'confirmar', p_datos);
  IF previo IS NOT NULL THEN RETURN previo; END IF;
  IF fin IS NULL THEN RAISE EXCEPTION 'NQ_FECHA'; END IF;

  -- De uno en uno: si los dos confirman a la vez, el segundo ve lo que hizo el primero.
  PERFORM pg_advisory_xact_lock(hashtext('nq.cuentas'));

  FOR k IN
    SELECT c.* FROM nq.cuentas(fin) c
     WHERE c.estado = 'pendiente'
       AND (pedidas IS NULL OR pedidas @> jsonb_build_array(jsonb_build_object('tipo', c.tipo, 'id', c.id)))
     ORDER BY c.tipo, c.id
  LOOP
    IF pedidas IS NOT NULL AND k.acreedor <> 'yo' THEN RAISE EXCEPTION 'NQ_NO_TE_TOCA'; END IF;
    cuantas := cuantas + 1;
    unica := CASE k.tipo WHEN 'devolucion' THEN ' te dio la d' || substr(k.concepto, 2) ELSE ' te pagó ' || k.concepto END;
    neto := neto + CASE k.acreedor WHEN 'yo' THEN k.monto ELSE -k.monto END;
    deudor := CASE k.acreedor WHEN 'yo' THEN otro ELSE yo END;

    IF k.tipo = 'fijo' THEN
      efectos := efectos || nq.insertar('internal_debt_settlements', jsonb_build_object(
        'recurring_expense_id', k.id, 'period_date', fin, 'payer', deudor, 'amount', k.monto,
        'paid_at', nq.hoy(), 'paid_by_user_id', auth.uid(), 'notes', nq.marca()));
    ELSIF k.tipo = 'credito' THEN
      efectos := efectos || nq.insertar('credit_settlements', jsonb_build_object(
        'credit_id', k.id, 'period_date', fin, 'payer', deudor, 'amount', k.monto,
        'paid_at', nq.hoy(), 'paid_by_user_id', auth.uid(), 'notes', nq.marca()));
    ELSE
      -- Igual que components/shared/mark-debt-paid-button.tsx: avanza una cuota o se cierra.
      SELECT * INTO d FROM inter_person_debts WHERE id = k.id AND NOT is_paid FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'NQ_CAMBIO'; END IF;
      pagadas := COALESCE(d.paid_installments, 0) + CASE WHEN d.total_installments IS NULL THEN 0 ELSE 1 END;
      acabo := d.total_installments IS NULL OR pagadas >= d.total_installments;
      efectos := efectos
        || nq.actualizar('inter_person_debts', d.id, jsonb_build_object(
             'paid_installments', pagadas, 'is_paid', acabo, 'paid_at', CASE WHEN acabo THEN nq.hoy() END,
             'due_date', CASE WHEN acabo THEN d.due_date ELSE (d.due_date + interval '1 month')::date END))
        -- Que a quien pagó no le suba lo libre: ese dinero sí salió. Una devolución es al revés: quien la
        -- da nunca contó ese dinero como suyo, y a quien la recibe le habían bajado de más.
        || nq.insertar('period_payments', jsonb_build_object(
             'period_id', nq.periodo_de(CASE WHEN d.is_refund THEN d.creditor_id ELSE d.debtor_id END, nq.hoy()),
             'concept', CASE WHEN d.is_refund THEN d.concept
                             ELSE 'Pago a ' || initcap(CASE k.acreedor WHEN 'yo' THEN yo ELSE otro END) || ': ' || d.concept END,
             'amount', CASE WHEN d.is_refund THEN -k.monto ELSE k.monto END, 'payment_type', 'extra', 'paid_at', nq.hoy(),
             'covers_period_date', nq.quincena_actual(), 'closes_item', TRUE, 'operation_id', p_op));
    END IF;
  END LOOP;

  IF cuantas = 0 THEN RAISE EXCEPTION 'NQ_YA_PAGADO'; END IF;
  IF neto IS DISTINCT FROM round((p_datos ->> 'neto')::numeric, 2)
     OR cuantas <> COALESCE(jsonb_array_length(pedidas), cuantas) THEN
    RAISE EXCEPTION 'NQ_CAMBIO';
  END IF;
  IF neto < 0 THEN RAISE EXCEPTION 'NQ_NO_TE_TOCA'; END IF;

  RETURN nq.concluir(p_op, CASE
    WHEN neto = 0 THEN 'Quedaron a mano'
    WHEN pedidas IS NULL THEN initcap(otro) || ' te pagó'
    WHEN cuantas = 1 THEN initcap(otro) || unica
    ELSE initcap(otro) || ' te pagó ' || cuantas || ' cosas' END, neto, efectos);
EXCEPTION WHEN unique_violation THEN
  -- La app vieja saldó lo mismo en este instante.
  RAISE EXCEPTION 'NQ_CAMBIO';
END $$;

-- Deshacer una confirmación también toca filas de la otra persona. Sus efectos los escribió
-- confirmar_recibido(), porque nadie más puede guardar un movimiento de ese tipo.
CREATE FUNCTION nq.deshacer_confirmacion(p_op uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o app_operations;
BEGIN
  SELECT * INTO o FROM app_operations
   WHERE id = p_op AND owner_id = auth.uid() AND kind = 'confirmar' AND nq.yo() IS NOT NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NQ_NO_EXISTE'; END IF;
  IF o.undone_at IS NULL THEN
    PERFORM nq.deshacer_efectos(p_op, o.effects);
    UPDATE app_operations SET undone_at = now() WHERE id = p_op;
  END IF;
END $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 9. Corregir, movimientos y ajustes
-- ═════════════════════════════════════════════════════════════════════════════

CREATE FUNCTION public.corregir(p_viejo uuid, p_op uuid, p_datos jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM app_operations o WHERE o.id = p_viejo AND o.owner_id = auth.uid() AND o.kind = 'registrar'
       -- Si ya está borrado, solo vale como repetición de esta misma corrección.
       AND (o.undone_at IS NULL OR EXISTS (SELECT 1 FROM app_operations n WHERE n.id = p_op AND n.owner_id = auth.uid()))
  ) THEN
    RAISE EXCEPTION 'NQ_NO_EXISTE';
  END IF;
  PERFORM deshacer(p_viejo);
  RETURN registrar(p_op, p_datos);
END $$;

CREATE FUNCTION public.movimientos(p_limite int) RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'op', m.id, 'tipo', m.kind, 'resumen', m.summary, 'monto', m.amount, 'fecha', m.dia,
           -- Con su fecha, para que al corregirlo no cambie de quincena.
           'registro', CASE m.kind WHEN 'registrar' THEN jsonb_build_object('fecha', m.dia) || m.payload END,
           'deshecho', m.undone_at IS NOT NULL) ORDER BY m.created_at DESC), '[]')
    FROM (SELECT o.*, (o.created_at AT TIME ZONE 'America/Mexico_City')::date AS dia
            FROM app_operations o WHERE o.owner_id = auth.uid()
           ORDER BY o.created_at DESC LIMIT LEAST(GREATEST(p_limite, 0), 500)) m
$$;

CREATE FUNCTION public.opciones_registro() RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = public AS $$
BEGIN
  IF nq.yo() IS NULL THEN RAISE EXCEPTION 'NQ_SIN_ACCESO'; END IF;
  RETURN jsonb_build_object(
    'hoy', nq.hoy(),
    'tarjetas', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
                    'id', c.id, 'nombre', c.name, 'tipo', CASE c.card_type WHEN 'credit' THEN 'credito' ELSE 'debito' END)
                    ORDER BY c.card_type, c.name), '[]')
                   FROM cards c
                  WHERE c.is_active AND c.card_type IN ('credit', 'debit') AND nq.me_toca(c.ownership)),
    'pareja', pareja(),
    'pct_pareja', nq.porcentaje(nq.otro()),
    'conceptos', (SELECT COALESCE(jsonb_agg(jsonb_build_object('concepto', u.concept, 'categoria', u.category) ORDER BY u.created_at DESC), '[]')
                    FROM (SELECT * FROM (
                            SELECT DISTINCT ON (lower(t.concept)) t.* FROM (
                              SELECT concept, COALESCE(category, 'otros') AS category, created_at FROM card_expenses
                               WHERE owner_id = auth.uid() AND expense_type = 'compra' AND source NOT LIKE 'recurring-%'
                              UNION ALL
                              SELECT concept, COALESCE(category, 'otros'), created_at FROM recurring_expenses
                               WHERE ownership IN ('shared', nq.yo())
                              UNION ALL
                              SELECT concept, 'diversion', created_at FROM fun_expenses WHERE registered_by = auth.uid()
                            ) t ORDER BY lower(t.concept), t.created_at DESC) v
                           ORDER BY v.created_at DESC LIMIT 200) u),
    'diversion', nq.diversion(nq.quincena_actual()) - 'gastos');
END $$;

CREATE FUNCTION public.guardar_ingreso(p_mensual numeric) RETURNS void LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  mensual numeric := nq.leer_monto(p_mensual::text);
  periodo uuid;
BEGIN
  IF nq.yo() IS NULL THEN RAISE EXCEPTION 'NQ_SIN_ACCESO'; END IF;
  INSERT INTO income_config (owner_id, amount, valid_from) VALUES (auth.uid(), mensual, nq.hoy())
  ON CONFLICT (owner_id, valid_from) DO UPDATE SET amount = excluded.amount;
  periodo := nq.periodo_de(auth.uid(), nq.hoy());
  UPDATE periods SET income = round(mensual / 2, 2), budget_fijos = round(mensual / 2, 2) WHERE id = periodo;
END $$;

CREATE FUNCTION public.cambiar_presupuesto(p_monto numeric) RETURNS void LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  monto numeric := nq.leer_monto(p_monto::text);
  presupuesto uuid;
BEGIN
  IF nq.yo() IS NULL THEN RAISE EXCEPTION 'NQ_SIN_ACCESO'; END IF;
  presupuesto := nq.presupuesto_de(nq.hoy());
  UPDATE fun_budget_periods SET base_budget = monto WHERE id = presupuesto;
END $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- Permisos. Va al final: una función nueva nace abierta para PUBLIC y para anon.
-- ═════════════════════════════════════════════════════════════════════════════
DO $$
DECLARE
  f record;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS firma
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'nq'
        OR (n.nspname = 'public' AND p.proname = ANY (ARRAY[
          'pareja', 'registrar', 'deshacer', 'asegurar_periodo', 'preparar_quincena', 'quincena',
          'pagar', 'cerrar_vencido', 'confirmar_recibido', 'corregir', 'movimientos', 'opciones_registro',
          'guardar_ingreso', 'cambiar_presupuesto']))
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f.firma);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f.firma);
  END LOOP;
END $$;
