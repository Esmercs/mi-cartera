-- Tarjetas, créditos, gastos fijos, proyectos y análisis de Nuestra Quincena.
--
-- Agrega funciones y una regla de acceso: no crea tablas ni toca datos. Sigue las reglas de la 034: cada cambio
-- aparta su identificador, anota lo que movió y se puede deshacer. Corren con los permisos de
-- quien llama, así que las reglas de acceso de cada tabla deciden qué ve y qué puede cambiar.

-- ═════════════════════════════════════════════════════════════════════════════
-- 1. Auxiliares
-- ═════════════════════════════════════════════════════════════════════════════

-- Como leer_monto, pero acepta cero: un saldo o un límite pueden serlo.
CREATE FUNCTION nq.leer_saldo(t text) RETURNS numeric LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
  IF t::numeric = 0 THEN RETURN 0; END IF;
  RETURN nq.leer_monto(t);
EXCEPTION WHEN invalid_text_representation THEN
  RAISE EXCEPTION 'NQ_MONTO';
END $$;

CREATE FUNCTION nq.con_acceso() RETURNS void LANGUAGE plpgsql STABLE AS $$
BEGIN
  IF nq.yo() IS NULL THEN RAISE EXCEPTION 'NQ_SIN_ACCESO'; END IF;
END $$;

-- 'yo', 'otro' o 'cada_quien', a partir de paid_by.
CREATE FUNCTION nq.quien_paga(de_quien text, paga text) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN de_quien <> 'shared' OR COALESCE(paga, 'each') = 'each' THEN 'cada_quien'
              WHEN paga = nq.yo() THEN 'yo' ELSE 'otro' END
$$;

-- Cambiar de quién es algo, quién lo paga o qué días toca vale desde la primera quincena que nadie ha pagado: lo anterior se
-- queda como estaba. Dice desde cuándo, o no deja si hay algo a medias, vencido o adelantado.
CREATE FUNCTION nq.desde_cuando(p_tipo text, p_id uuid, p_de text, p_paga text, p_por_mes boolean) RETURNS timestamptz
LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE
  actual   date := nq.quincena_actual();
  personas text[] := CASE WHEN p_de <> 'shared' THEN ARRAY[p_de] WHEN p_paga IN ('lalo', 'ale') THEN ARRAY[p_paga] ELSE ARRAY['lalo', 'ale'] END;
BEGIN
  IF EXISTS (SELECT 1 FROM nq.pendientes(actual) p WHERE p.tipo = p_tipo AND p.id = p_id AND p.vencido)
     OR EXISTS (SELECT 1 FROM unnest(personas) u CROSS JOIN LATERAL nq.pagos_de(p_tipo, p_id, u) g
                 WHERE g.fin >= actual
                 GROUP BY g.fin
                HAVING NOT bool_and(g.completa) OR count(*) < cardinality(personas) OR (p_por_mes AND g.fin > actual)) THEN
    RAISE EXCEPTION 'NQ_A_MEDIAS';
  END IF;
  IF EXISTS (SELECT 1 FROM nq.pagos_de(p_tipo, p_id, personas[1]) g WHERE g.fin = actual) THEN
    RETURN (nq.inicio(nq.siguiente_quincena(actual)) + time '12:00') AT TIME ZONE 'America/Mexico_City';
  END IF;
  RETURN nq.ahora();
END $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 2. Tarjetas y créditos: ver
-- ═════════════════════════════════════════════════════════════════════════════

-- Las deudas con una tarjeta que no vienen de una compra. Las que sí, ya cuentan en su compra.
CREATE FUNCTION nq.sueltas(p_tarjeta uuid) RETURNS TABLE (id uuid, concepto text, resta numeric)
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT d.id, d.concept, d.amount * COALESCE(d.total_installments - d.paid_installments, 1)
    FROM inter_person_debts d
   WHERE d.creditor_id = auth.uid() AND d.card_id = p_tarjeta AND d.is_paid IS NOT TRUE
     AND NOT EXISTS (SELECT 1 FROM card_expenses e WHERE e.inter_person_debt_id = d.id)
$$;

CREATE FUNCTION nq.saldo_tarjeta(p_tarjeta uuid) RETURNS numeric LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT COALESCE((SELECT sum(i.amount) FROM card_expense_installments i JOIN card_expenses e ON e.id = i.expense_id
                    WHERE NOT i.is_paid AND e.card_id IS NOT DISTINCT FROM p_tarjeta), 0)
       + COALESCE((SELECT sum(resta) FROM nq.sueltas(p_tarjeta)), 0)
$$;

CREATE FUNCTION nq.lista_tarjetas() RETURNS TABLE (
  id uuid, nombre text, tipo text, ultimos text, limite numeric, activa boolean, saldo numeric, toca numeric, vencido numeric)
LANGUAGE sql STABLE SET search_path = public AS $$
  WITH pide AS MATERIALIZED (
    SELECT p.card_id, sum(p.monto) AS toca, sum(p.monto) FILTER (WHERE p.vencido) AS vencido
      FROM nq.pendientes(nq.quincena_actual()) p
     -- Sin tarjeta solo cuentan las compras; lo demás no es una deuda.
     WHERE p.card_id IS NOT NULL OR p.tipo = 'cuota'
     GROUP BY p.card_id
  ),
  todas AS (
    SELECT c.id, c.name, CASE c.card_type WHEN 'credit' THEN 'credito' WHEN 'cash' THEN 'efectivo' ELSE 'debito' END AS tipo,
           nullif(btrim(c.last_four), '') AS ultimos, c.credit_limit, c.is_active IS NOT FALSE AS activa
      FROM cards c WHERE nq.me_toca(c.ownership)
    UNION ALL
    SELECT NULL, 'Sin tarjeta', 'efectivo', NULL, 0, FALSE
  )
  SELECT t.id, t.name, t.tipo, t.ultimos, t.credit_limit, t.activa, s.saldo, COALESCE(p.toca, 0), COALESCE(p.vencido, 0)
    FROM todas t
    CROSS JOIN LATERAL (SELECT nq.saldo_tarjeta(t.id) AS saldo) s
    LEFT JOIN pide p ON p.card_id IS NOT DISTINCT FROM t.id
$$;

CREATE FUNCTION nq.lista_creditos() RETURNS TABLE (
  id uuid, nombre text, saldo numeric, mi_saldo numeric, tasa numeric, cuota numeric, mi_cuota numeric,
  dia_pago smallint, de text, paga text)
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT c.id, c.name, s.saldo, CASE WHEN c.ownership = 'shared' THEN nq.parte(s.saldo, nq.yo()) ELSE s.saldo END,
         c.annual_rate, c.monthly_payment,
         CASE WHEN c.ownership = 'shared' THEN nq.parte(c.monthly_payment, nq.yo()) ELSE c.monthly_payment END,
         c.payment_day, CASE c.ownership WHEN 'shared' THEN 'dos' ELSE 'mio' END, nq.quien_paga(c.ownership, c.paid_by)
    FROM credits c CROSS JOIN LATERAL (SELECT nq.saldo_credito(c.id) AS saldo) s
   WHERE c.is_active AND nq.me_toca(c.ownership)
$$;

CREATE FUNCTION public.tarjetas() RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = public AS $$
BEGIN
  PERFORM nq.con_acceso();
  RETURN jsonb_build_object(
    'tarjetas', (SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.tipo <> 'credito', t.id IS NULL, t.nombre), '[]')
                   FROM nq.lista_tarjetas() t WHERE t.activa OR t.saldo <> 0),
    'creditos', (SELECT COALESCE(jsonb_agg(to_jsonb(c) ORDER BY c.nombre), '[]') FROM nq.lista_creditos() c));
END $$;

-- Las compras y ajustes de una tarjeta, con lo que falta de cada una.
CREATE FUNCTION nq.compras(p_tarjeta uuid) RETURNS TABLE (
  id uuid, tipo text, concepto text, categoria text, fecha date, card_id uuid, total numeric, resta numeric,
  meses int, pagados int, siguiente jsonb, de text, falta_otro numeric, automatica boolean, mia boolean, creada timestamptz)
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT e.id, e.expense_type, e.concept, e.category, e.purchase_date, e.card_id, e.total_amount, i.resta,
         e.months, i.pagados,
         CASE WHEN e.expense_type = 'compra' THEN (
           SELECT jsonb_build_object('fin', n.due_period_date, 'monto', sum(n.amount)) FROM card_expense_installments n
            WHERE n.expense_id = e.id AND NOT n.is_paid AND n.due_period_date IS NOT NULL
            GROUP BY n.due_period_date ORDER BY n.due_period_date LIMIT 1) END,
         CASE WHEN NOT e.is_shared THEN 'mio' WHEN e.shared_pct = 100 THEN 'otro' ELSE 'dos' END,
         COALESCE(CASE WHEN d.is_paid IS NOT TRUE THEN d.amount * COALESCE(d.total_installments - d.paid_installments, 1) END, 0),
         e.source LIKE 'recurring-%', e.owner_id = auth.uid(), e.created_at
    FROM card_expenses e
    LEFT JOIN inter_person_debts d ON d.id = e.inter_person_debt_id
    CROSS JOIN LATERAL (
      SELECT COALESCE(sum(x.amount) FILTER (WHERE NOT x.is_paid), 0) AS resta,
             (count(DISTINCT x.number) FILTER (WHERE x.is_paid)
              - count(DISTINCT x.number) FILTER (WHERE x.is_paid AND EXISTS (
                  SELECT 1 FROM card_expense_installments y
                   WHERE y.expense_id = e.id AND y.number = x.number AND NOT y.is_paid)))::int AS pagados
        FROM card_expense_installments x WHERE x.expense_id = e.id) i
   WHERE e.card_id IS NOT DISTINCT FROM p_tarjeta
$$;

CREATE FUNCTION public.tarjeta(p_id uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE
  t jsonb;
BEGIN
  PERFORM nq.con_acceso();
  SELECT to_jsonb(x) INTO t FROM nq.lista_tarjetas() x WHERE x.id IS NOT DISTINCT FROM p_id;
  IF t IS NULL THEN RAISE EXCEPTION 'NQ_NO_EXISTE'; END IF;
  RETURN t || jsonb_build_object(
    'compras', (SELECT COALESCE(jsonb_agg(to_jsonb(c) - 'creada'
                  ORDER BY c.tipo DESC, c.siguiente ->> 'fin', c.resta DESC, c.creada DESC), '[]')
                  FROM nq.compras(p_id) c WHERE c.resta <> 0),
    'sueltas', (SELECT COALESCE(jsonb_agg(to_jsonb(s) ORDER BY s.resta DESC), '[]') FROM nq.sueltas(p_id) s),
    'pagadas', (SELECT COALESCE(jsonb_agg(to_jsonb(c) - 'creada' ORDER BY c.fecha DESC, c.creada DESC), '[]')
                  FROM (SELECT * FROM nq.compras(p_id) x WHERE x.resta = 0 AND x.tipo = 'compra'
                         ORDER BY x.fecha DESC, x.creada DESC LIMIT 100) c));
END $$;

CREATE FUNCTION public.credito(p_id uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE
  c jsonb;
BEGIN
  PERFORM nq.con_acceso();
  SELECT to_jsonb(x) INTO c FROM nq.lista_creditos() x WHERE x.id = p_id;
  IF c IS NULL THEN RAISE EXCEPTION 'NQ_NO_EXISTE'; END IF;
  RETURN c || jsonb_build_object('movimientos', (
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
             'id', m.id, 'monto', m.amount, 'fecha', m.effective_date, 'mio', m.created_by = auth.uid(), 'baja', m.kind = 'payment',
             'tipo', CASE WHEN m.notes = 'Ajuste' THEN 'ajuste' WHEN m.kind = 'disbursement' THEN 'inicial'
                          WHEN m.kind = 'interest' THEN 'interes' ELSE 'abono' END)
             ORDER BY m.effective_date DESC, m.created_at DESC), '[]')
      FROM (SELECT * FROM credit_movements WHERE credit_id = p_id
             ORDER BY effective_date DESC, created_at DESC LIMIT 120) m));
END $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 3. Tarjetas y compras: cambiar
-- ═════════════════════════════════════════════════════════════════════════════

-- Faltaba: sin esto no se puede deshacer una tarjeta recién agregada. Con compras no se borra.
CREATE POLICY "cards_delete" ON cards FOR DELETE TO authenticated
  USING (is_approved() AND owner_id = auth.uid() AND NOT nq.en_uso('cards', id));

CREATE FUNCTION public.guardar_tarjeta(p_op uuid, p_datos jsonb) RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  previo  jsonb := nq.apartar(p_op, 'cambiar', p_datos);
  cual    uuid := (p_datos ->> 'id')::uuid;
  nombre  text := nq.leer_concepto(p_datos ->> 'nombre');
  ultimos text := nullif(btrim(p_datos ->> 'ultimos'), '');
  fila    jsonb;
BEGIN
  IF previo IS NOT NULL THEN RETURN previo; END IF;
  IF p_datos ->> 'tipo' IS NULL OR p_datos ->> 'tipo' <> ALL (ARRAY['credito', 'debito', 'efectivo']) THEN
    RAISE EXCEPTION 'NQ_COMBINACION';
  END IF;
  IF ultimos !~ '^\d{4}$' THEN RAISE EXCEPTION 'NQ_ULTIMOS'; END IF;
  fila := jsonb_build_object('name', nombre, 'last_four', ultimos, 'credit_limit', nq.leer_saldo(p_datos ->> 'limite'),
    'card_type', CASE p_datos ->> 'tipo' WHEN 'credito' THEN 'credit' WHEN 'efectivo' THEN 'cash' ELSE 'debit' END);
  IF cual IS NULL THEN
    RETURN nq.concluir(p_op, 'Agregaste ' || nombre, 0, jsonb_build_array(
      nq.insertar('cards', fila || jsonb_build_object('owner_id', auth.uid(), 'ownership', nq.yo()))));
  END IF;
  RETURN nq.concluir(p_op, 'Cambiaste ' || nombre, 0, jsonb_build_array(nq.actualizar('cards', cual, fila)));
END $$;

-- El banco dice otra cantidad. La diferencia queda anotada; el saldo nunca se escribe encima.
CREATE FUNCTION public.ajustar_saldo(p_op uuid, p_datos jsonb) RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  previo  jsonb := nq.apartar(p_op, 'cambiar', p_datos);
  t       cards;
  saldo   numeric := nq.leer_saldo(p_datos ->> 'saldo');
  falta   numeric;
  efectos jsonb := '[]';
  e       jsonb;
BEGIN
  IF previo IS NOT NULL THEN RETURN previo; END IF;
  SELECT * INTO t FROM cards WHERE id = (p_datos ->> 'id')::uuid AND nq.me_toca(ownership) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NQ_NO_EXISTE'; END IF;
  falta := saldo - nq.saldo_tarjeta(t.id);
  IF falta <> 0 THEN
    e := nq.insertar('card_expenses', jsonb_build_object(
      'owner_id', auth.uid(), 'card_id', t.id, 'concept', 'Ajuste de saldo', 'total_amount', falta,
      'purchase_date', nq.hoy(), 'months', 1, 'expense_type', 'ajuste'));
    -- Sin quincena: cuenta en el saldo, pero nadie tiene que pagarlo.
    efectos := jsonb_build_array(e, nq.insertar('card_expense_installments', jsonb_build_object(
      'expense_id', e -> 'despues' -> 'id', 'number', 1, 'amount', falta, 'is_paid', FALSE)));
  END IF;
  RETURN nq.concluir(p_op, 'Ajustaste ' || t.name, saldo, efectos);
END $$;

-- Un cargo que la tarjeta hizo sola, de algo de los dos que pago yo, costó otra cantidad: la parte de la otra
-- persona también cambia. Cero: ese cargo no va. Si se pagó antes de que llegara, costó lo que se pagó.
CREATE FUNCTION nq.costo_del_cargo(g card_expenses, p_total numeric) RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  r       recurring_expenses;
  cubre   date := quincena_end(g.purchase_date);
  q       date;
  antes   record;
  efectos jsonb := '[]';
BEGIN
  SELECT * INTO r FROM recurring_expenses
   WHERE id = g.source_id AND g.source LIKE 'recurring-%' AND ownership = 'shared' AND paid_by = nq.yo();
  IF NOT FOUND THEN RETURN efectos; END IF;
  antes := nq.pagado_de('fijo', r.id, g.concept, g.card_id, cubre);
  IF antes.cerrado THEN RETURN efectos; END IF;
  q := nq.quincena_de_cuenta(r.id, cubre);
  IF p_total = 0 AND NOT nq.mensual(r.interval_type) AND r.next_payment_date <= cubre THEN
    efectos := efectos || nq.actualizar('recurring_expenses', r.id, jsonb_build_object(
      'next_payment_date', nq.cae_en(r.next_payment_date, r.interval_type, cubre + 1, 'infinity')));
  END IF;
  RETURN efectos || nq.convertir_parte('fijo', r.id, g.concept, nq.otro(), q, nq.inicio(cubre), p_total);
END $$;

CREATE FUNCTION public.cambiar_compra(p_op uuid, p_datos jsonb) RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  previo   jsonb := nq.apartar(p_op, 'cambiar', p_datos);
  g        card_expenses;
  d        inter_person_debts;
  i        card_expense_installments;
  concepto text := nq.leer_concepto(p_datos ->> 'concepto');
  total    numeric := nq.leer_monto(p_datos ->> 'total');
  tarjeta  uuid := (p_datos ->> 'card_id')::uuid;
  fecha    date := nq.leer_fecha(p_datos ->> 'fecha');
  efectos  jsonb := '[]';
  deuda    jsonb;
  pagados  int;
  primero  int;
  n        int := 0;
  cuota    numeric;
  movio    boolean := FALSE;
BEGIN
  IF previo IS NOT NULL THEN RETURN previo; END IF;
  SELECT * INTO g FROM card_expenses
   WHERE id = (p_datos ->> 'id')::uuid AND owner_id = auth.uid() AND expense_type = 'compra' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NQ_NO_EXISTE'; END IF;
  SELECT * INTO d FROM inter_person_debts WHERE id = g.inter_person_debt_id FOR UPDATE;
  SELECT count(*) FILTER (WHERE x.is_paid), min(x.number) FILTER (WHERE NOT x.is_paid) INTO pagados, primero
    FROM card_expense_installments x WHERE x.expense_id = g.id;

  IF tarjeta IS DISTINCT FROM g.card_id AND NOT EXISTS (
    SELECT 1 FROM cards c WHERE c.id = tarjeta AND c.is_active AND c.card_type = 'credit' AND nq.me_toca(c.ownership)) THEN
    RAISE EXCEPTION 'NQ_TARJETA';
  END IF;

  -- ── El total: se reparte de nuevo entre todos los pagos, si todavía no se hace ninguno ──
  IF total <> g.total_amount THEN
    IF pagados > 0 OR d.is_paid OR d.paid_installments > 0 THEN RAISE EXCEPTION 'NQ_CON_PAGOS'; END IF;
    cuota := round(total / g.months, 2);
    FOR i IN SELECT * FROM card_expense_installments WHERE expense_id = g.id ORDER BY number LOOP
      n := n + 1;
      efectos := efectos || nq.actualizar('card_expense_installments', i.id, jsonb_build_object(
        'amount', CASE WHEN n = g.months THEN total - cuota * (g.months - 1) ELSE cuota END));
    END LOOP;
    efectos := efectos || nq.costo_del_cargo(g, total);
  END IF;

  -- ── La fecha: lo que falta se recorre, mes a mes desde la nueva ──
  IF fecha IS NOT NULL AND primero IS NOT NULL THEN
    IF fecha < g.purchase_date THEN RAISE EXCEPTION 'NQ_FECHA'; END IF;
    FOR i IN SELECT * FROM card_expense_installments WHERE expense_id = g.id AND NOT is_paid ORDER BY number LOOP
      IF i.due_period_date IS DISTINCT FROM quincena_end((fecha + make_interval(months => i.number - primero))::date) THEN
        efectos := efectos || nq.actualizar('card_expense_installments', i.id, jsonb_build_object(
          'due_period_date', quincena_end((fecha + make_interval(months => i.number - primero))::date)));
        movio := TRUE;
      END IF;
    END LOOP;
  END IF;

  efectos := efectos || nq.actualizar('card_expenses', g.id, jsonb_build_object(
    'concept', concepto, 'category', nq.leer_categoria(p_datos ->> 'categoria'), 'card_id', tarjeta, 'total_amount', total));

  IF d.id IS NOT NULL THEN
    deuda := jsonb_build_object('concept', concepto, 'card_id', tarjeta);
    IF d.is_paid IS NOT TRUE THEN
      IF total <> g.total_amount THEN
        deuda := deuda || jsonb_build_object('amount', round(total * g.shared_pct / 100 / g.months, 2));
      END IF;
      IF movio THEN
        -- La otra persona puede llevar más o menos pagos que la tarjeta.
        deuda := deuda || jsonb_build_object('due_date',
          (fecha + make_interval(months => d.paid_installments + 1 - primero))::date);
      END IF;
    END IF;
    efectos := efectos || nq.actualizar('inter_person_debts', d.id, deuda);
  END IF;
  RETURN nq.concluir(p_op, 'Cambiaste ' || concepto, total, efectos);
END $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 4. Créditos: guardar y abonar
-- ═════════════════════════════════════════════════════════════════════════════

-- Se pregunta cuánto se debe hoy. El monto original, sin los pagos ya hechos, daría otro saldo.
CREATE FUNCTION public.guardar_credito(p_op uuid, p_datos jsonb) RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  previo  jsonb := nq.apartar(p_op, 'cambiar', p_datos);
  cual    uuid := (p_datos ->> 'id')::uuid;
  nombre  text := nq.leer_concepto(p_datos ->> 'nombre');
  cuota   numeric := nq.leer_monto(p_datos ->> 'cuota');
  saldo   numeric;
  tasa    numeric := round((p_datos ->> 'tasa')::numeric, 2);
  dia     int := (p_datos ->> 'dia_pago')::int;
  de      text := p_datos ->> 'de';
  paga    text := p_datos ->> 'paga';
  c       credits;
  fila    jsonb;
  e       jsonb;
  efectos jsonb := '[]';
  falta   numeric;
  otra    boolean;
BEGIN
  IF previo IS NOT NULL THEN RETURN previo; END IF;
  IF tasa IS NULL OR tasa < 0 OR tasa > 300 THEN RAISE EXCEPTION 'NQ_TASA'; END IF;
  IF dia IS NULL OR dia <> ALL (ARRAY[15, 30]) THEN RAISE EXCEPTION 'NQ_FECHA'; END IF;
  IF de IS NULL OR de <> ALL (ARRAY['mio', 'dos'])
     OR (de = 'dos' AND (paga IS NULL OR paga <> ALL (ARRAY['yo', 'otro', 'cada_quien']))) THEN
    RAISE EXCEPTION 'NQ_COMBINACION';
  END IF;
  fila := jsonb_build_object(
    'name', nombre, 'annual_rate', tasa, 'monthly_payment', cuota, 'payment_day', dia,
    'owner_id', CASE WHEN de = 'mio' THEN auth.uid() END,
    'ownership', CASE WHEN de = 'mio' THEN nq.yo() ELSE 'shared' END,
    'paid_by', CASE WHEN de = 'mio' THEN 'each' WHEN paga = 'yo' THEN nq.yo() WHEN paga = 'otro' THEN nq.otro() ELSE 'each' END);

  IF cual IS NULL THEN
    saldo := nq.leer_monto(p_datos ->> 'saldo');
    e := nq.insertar('credits', fila || jsonb_build_object(
      'principal', saldo, 'term_months', LEAST(600, ceil(saldo / cuota)), 'started_at', nq.hoy(), 'created_at', nq.ahora()));
    RETURN nq.concluir(p_op, 'Agregaste ' || nombre, saldo, jsonb_build_array(e, nq.insertar('credit_movements', jsonb_build_object(
      'credit_id', e -> 'despues' -> 'id', 'kind', 'disbursement', 'amount', saldo, 'effective_date', nq.hoy(), 'created_by', auth.uid()))));
  END IF;

  saldo := nq.leer_saldo(p_datos ->> 'saldo');
  SELECT * INTO c FROM credits WHERE id = cual AND is_active AND nq.me_toca(ownership) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NQ_NO_EXISTE'; END IF;
  IF nq.quien_paga(c.ownership, c.paid_by) = 'otro' THEN RAISE EXCEPTION 'NQ_LO_PAGA_OTRO'; END IF;
  PERFORM nq.devengar_intereses();
  otra := (c.ownership, nq.quien_paga(c.ownership, c.paid_by)) IS DISTINCT FROM
          (fila ->> 'ownership', nq.quien_paga(fila ->> 'ownership', fila ->> 'paid_by'));

  IF otra AND saldo > 0 THEN
    -- Es otro trato: el anterior se queda con su historia y empieza uno nuevo con lo que se debe hoy.
    e := nq.insertar('credits', fila || jsonb_build_object(
      'principal', saldo, 'term_months', LEAST(600, ceil(saldo / cuota)), 'started_at', nq.hoy(),
      'created_at', nq.desde_cuando('credito', cual, c.ownership, c.paid_by, TRUE)));
    efectos := efectos || nq.asentar('credito', cual, NULL) || e
      || nq.insertar('credit_movements', jsonb_build_object('credit_id', e -> 'despues' -> 'id', 'kind', 'disbursement',
           'amount', saldo, 'effective_date', nq.hoy(), 'created_by', auth.uid()))
      || nq.actualizar('credits', cual, '{"is_active": false}');
    RETURN nq.concluir(p_op, 'Cambiaste ' || nombre, saldo, efectos);
  END IF;

  IF saldo = 0 THEN
    -- Ya no se debe: se cierra como estaba.
    efectos := efectos || nq.asentar('credito', cual, NULL);
    fila := jsonb_build_object('name', nombre);
  ELSIF c.monthly_payment <> cuota OR c.payment_day IS DISTINCT FROM dia THEN
    efectos := efectos || nq.asentar('credito', cual, CASE WHEN c.payment_day = dia THEN cuota END);
  END IF;
  efectos := efectos || nq.actualizar('credits', cual, fila || jsonb_build_object('is_active', saldo > 0));
  falta := saldo - nq.saldo_credito(cual);
  IF falta <> 0 THEN
    efectos := efectos || nq.insertar('credit_movements', jsonb_build_object(
      'credit_id', cual, 'kind', CASE WHEN falta > 0 THEN 'disbursement' ELSE 'payment' END, 'amount', abs(falta),
      'effective_date', nq.hoy(), 'created_by', auth.uid(), 'notes', 'Ajuste'));
  END IF;
  RETURN nq.concluir(p_op, 'Cambiaste ' || nombre, saldo, efectos);
END $$;

-- Un abono aparte del pago de la quincena.
CREATE FUNCTION public.abonar_credito(p_op uuid, p_datos jsonb) RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  previo  jsonb := nq.apartar(p_op, 'cambiar', p_datos);
  monto   numeric := nq.leer_monto(p_datos ->> 'monto');
  c       credits;
  saldo   numeric;
  de_otro numeric := 0;
  efectos jsonb := '[]';
BEGIN
  IF previo IS NOT NULL THEN RETURN previo; END IF;
  SELECT * INTO c FROM credits WHERE id = (p_datos ->> 'id')::uuid AND is_active AND nq.me_toca(ownership) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NQ_NO_EXISTE'; END IF;
  PERFORM nq.devengar_intereses();
  saldo := nq.saldo_credito(c.id);
  IF saldo <= 0 THEN RAISE EXCEPTION 'NQ_YA_PAGADO'; END IF;
  monto := LEAST(monto, saldo);

  IF monto = saldo THEN
    efectos := efectos || nq.asentar('credito', c.id, NULL, FALSE);
  END IF;
  efectos := efectos || nq.insertar('credit_movements', jsonb_build_object(
    'credit_id', c.id, 'kind', 'payment', 'amount', monto, 'effective_date', nq.hoy(), 'created_by', auth.uid()));
  IF c.ownership = 'shared' AND c.paid_by <> 'each' THEN
    de_otro := nq.parte(monto, nq.otro());
    IF de_otro > 0 THEN
      efectos := efectos || nq.insertar('inter_person_debts', jsonb_build_object(
        'creditor_id', auth.uid(), 'debtor_id', pareja() ->> 'id', 'concept', c.name, 'amount', de_otro,
        'due_date', nq.hoy(), 'paid_installments', 0));
    END IF;
  END IF;
  IF monto > de_otro THEN
    efectos := efectos || nq.insertar('period_payments', jsonb_build_object(
      'period_id', nq.periodo_de(auth.uid(), nq.hoy()), 'concept', c.name, 'amount', monto - de_otro,
      -- Sin quincena que cubrir: la cuota se sigue pidiendo.
      'payment_type', 'extra', 'paid_at', nq.hoy(), 'credit_id', c.id, 'closes_item', FALSE, 'operation_id', p_op));
  END IF;
  IF monto = saldo THEN
    efectos := efectos || nq.actualizar('credits', c.id, jsonb_build_object('is_active', FALSE));
  END IF;
  RETURN nq.concluir(p_op, 'Abonaste a ' || c.name, monto, efectos);
END $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 5. Gastos fijos
-- ═════════════════════════════════════════════════════════════════════════════

CREATE FUNCTION public.fijos() RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = public AS $$
BEGIN
  PERFORM nq.con_acceso();
  RETURN (SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id', r.id, 'concepto', r.concept, 'monto', r.total_amount,
      'mi_parte', CASE WHEN r.ownership = 'shared' THEN nq.parte(r.total_amount, nq.yo()) ELSE r.total_amount END,
      'categoria', nq.leer_categoria(r.category), 'de', CASE r.ownership WHEN 'shared' THEN 'dos' ELSE 'mio' END,
      'paga', nq.quien_paga(r.ownership, r.paid_by), 'dia_pago', COALESCE(r.payment_day, 0),
      -- Entre estos dos manda el día, no el nombre: sin día, cae en las dos quincenas.
      'intervalo', CASE WHEN NOT nq.mensual(r.interval_type) THEN r.interval_type
                        WHEN COALESCE(r.payment_day, 0) = 0 THEN 'quincenal' ELSE 'mensual' END,
      'proxima_fecha', CASE WHEN NOT nq.mensual(r.interval_type) THEN r.next_payment_date END,
      'medio', jsonb_build_object('card_id', c.id, 'tipo',
        CASE WHEN c.id IS NULL THEN 'efectivo' WHEN c.card_type = 'credit' THEN 'credito' ELSE 'debito' END),
      'tarjeta', c.name, 'fecha_cargo', CASE WHEN r.card_id IS NOT NULL THEN r.next_charge_date END,
      -- Con una tarjeta que no es mía, es de la otra persona.
      'editable', nq.quien_paga(r.ownership, r.paid_by) <> 'otro' AND (r.card_id IS NULL OR c.id IS NOT NULL))
      ORDER BY lower(r.concept)), '[]')
    FROM recurring_expenses r LEFT JOIN cards c ON c.id = r.card_id AND nq.me_toca(c.ownership)
   WHERE r.is_active AND nq.me_toca(r.ownership));
END $$;

CREATE FUNCTION public.guardar_fijo(p_op uuid, p_datos jsonb) RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  previo  jsonb := nq.apartar(p_op, 'cambiar', p_datos);
  r       recurring_expenses;
  fila    jsonb;
  efectos jsonb := '[]';
  pago    uuid;
  viejo   jsonb;
  mismos  boolean;
  nuevo   numeric;
BEGIN
  IF previo IS NOT NULL THEN RETURN previo; END IF;
  SELECT * INTO r FROM recurring_expenses WHERE id = (p_datos ->> 'id')::uuid AND is_active AND nq.me_toca(ownership) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NQ_NO_EXISTE'; END IF;
  IF nq.quien_paga(r.ownership, r.paid_by) = 'otro' THEN RAISE EXCEPTION 'NQ_LO_PAGA_OTRO'; END IF;
  fila := nq.fila_fijo(p_datos, r);

  mismos := CASE WHEN nq.mensual(r.interval_type)
    THEN nq.mensual(fila ->> 'interval_type') AND COALESCE(r.payment_day, 0) = (fila ->> 'payment_day')::int
    ELSE r.interval_type = fila ->> 'interval_type' END;
  IF (r.ownership, nq.quien_paga(r.ownership, r.paid_by)) IS DISTINCT FROM
     (fila ->> 'ownership', nq.quien_paga(fila ->> 'ownership', fila ->> 'paid_by'))
     OR (r.ownership = 'shared' AND NOT mismos) THEN
    -- De los dos, cambiar de quién es, quién lo paga o qué días toca es otro trato: el anterior se queda con su
    -- historia, que la otra persona sigue viendo, y empieza uno nuevo.
    fila := to_jsonb(r) - 'id' || fila
      || jsonb_build_object('created_at', nq.desde_cuando('fijo', r.id, r.ownership, r.paid_by, nq.mensual(r.interval_type)));
    RETURN nq.concluir(p_op, 'Cambiaste ' || (fila ->> 'concept'), (fila ->> 'total_amount')::numeric,
      nq.asentar('fijo', r.id, NULL) || nq.insertar('recurring_expenses', fila)
        || nq.actualizar('recurring_expenses', r.id, '{"is_active": false}'));
  END IF;

  nuevo := (fila ->> 'total_amount')::numeric;
  IF NOT nq.mensual(r.interval_type) AND r.next_payment_date <> (fila ->> 'next_payment_date')::date THEN
    efectos := efectos || nq.asentar('fijo', r.id, NULL);
  ELSIF r.total_amount <> nuevo THEN
    efectos := efectos || nq.asentar('fijo', r.id, nuevo);
  END IF;

  -- Los pagos hechos antes de esta app se reconocen por concepto y tarjeta: cambian con él.
  IF fila ->> 'concept' <> r.concept OR (fila ->> 'card_id')::uuid IS DISTINCT FROM r.card_id THEN
    FOR pago IN
      SELECT pp.id FROM period_payments pp JOIN periods p ON p.id = pp.period_id
       WHERE p.owner_id = auth.uid() AND pp.operation_id IS NULL AND pp.installment_id IS NULL
         AND pp.concept = r.concept AND pp.card_id IS NOT DISTINCT FROM r.card_id
         AND p.period_date >= LEAST(nq.quincena_actual(), (SELECT valor::date FROM app_config WHERE clave = 'primera_quincena'))
       ORDER BY pp.id
    LOOP
      -- Un pago no se puede cambiar, solo borrar y volver a poner.
      viejo := nq.borrar('period_payments', pago);
      efectos := efectos || viejo || nq.insertar('period_payments', viejo -> 'antes'
        || jsonb_build_object('concept', fila -> 'concept', 'card_id', fila -> 'card_id'));
    END LOOP;
  END IF;

  efectos := efectos || nq.actualizar('recurring_expenses', r.id, fila);
  RETURN nq.concluir(p_op, 'Cambiaste ' || (fila ->> 'concept'), (fila ->> 'total_amount')::numeric, efectos);
END $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 6. Proyectos
-- ═════════════════════════════════════════════════════════════════════════════

CREATE FUNCTION public.proyectos() RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = public AS $$
BEGIN
  PERFORM nq.con_acceso();
  RETURN (SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id', p.id, 'nombre', p.name, 'costo', p.total_cost, 'fecha', p.due_date, 'notas', nullif(btrim(p.notes), ''),
      'compartido', p.is_shared, 'mio', p.owner_id = auth.uid(),
      'abonado', COALESCE((SELECT sum(x.amount) FROM project_payments x WHERE x.project_id = p.id), 0),
      'abonos', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
                    'id', x.id, 'monto', x.amount, 'fecha', x.paid_at, 'nota', nullif(btrim(x.notes), ''),
                    'comprobante', x.receipt_path, 'mio', x.owner_id = auth.uid(),
                    'quien', initcap(CASE WHEN x.owner_id = auth.uid() THEN nq.yo() ELSE nq.otro() END))
                    ORDER BY x.paid_at DESC, x.created_at DESC), '[]')
                   FROM project_payments x WHERE x.project_id = p.id))
      ORDER BY p.due_date NULLS LAST, p.created_at), '[]')
    FROM projects p);
END $$;

CREATE FUNCTION nq.con_abonos_del_otro(p_id uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM project_payments WHERE project_id = p_id AND owner_id <> auth.uid())
$$;

CREATE FUNCTION public.guardar_proyecto(p_op uuid, p_datos jsonb) RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  previo     jsonb := nq.apartar(p_op, 'cambiar', p_datos);
  cual       uuid := (p_datos ->> 'id')::uuid;
  nombre     text := nq.leer_concepto(p_datos ->> 'nombre');
  costo      numeric := nq.leer_monto(p_datos ->> 'costo');
  compartido boolean := COALESCE((p_datos ->> 'compartido')::boolean, FALSE);
  fila       jsonb := jsonb_build_object('name', nombre, 'total_cost', costo, 'is_shared', compartido,
    'due_date', nq.leer_fecha(p_datos ->> 'fecha'), 'notes', nullif(left(btrim(p_datos ->> 'notas'), 500), ''));
BEGIN
  IF previo IS NOT NULL THEN RETURN previo; END IF;
  IF cual IS NULL THEN
    RETURN nq.concluir(p_op, 'Agregaste ' || nombre, costo, jsonb_build_array(
      nq.insertar('projects', fila || jsonb_build_object('owner_id', auth.uid()))));
  END IF;
  IF NOT compartido AND nq.con_abonos_del_otro(cual) THEN RAISE EXCEPTION 'NQ_CON_ABONOS'; END IF;
  RETURN nq.concluir(p_op, 'Cambiaste ' || nombre, costo, jsonb_build_array(nq.actualizar('projects', cual, fila)));
END $$;

CREATE FUNCTION public.abonar_proyecto(p_op uuid, p_datos jsonb) RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  previo jsonb := nq.apartar(p_op, 'cambiar', p_datos);
  monto  numeric := nq.leer_monto(p_datos ->> 'monto');
  fecha  date := COALESCE(nq.leer_fecha(p_datos ->> 'fecha'), nq.hoy());
  p      projects;
BEGIN
  IF previo IS NOT NULL THEN RETURN previo; END IF;
  SELECT * INTO p FROM projects WHERE id = (p_datos ->> 'id')::uuid;
  IF NOT FOUND THEN RAISE EXCEPTION 'NQ_NO_EXISTE'; END IF;
  IF fecha > nq.hoy() THEN RAISE EXCEPTION 'NQ_FECHA'; END IF;
  RETURN nq.concluir(p_op, 'Abonaste a ' || p.name, monto, jsonb_build_array(nq.insertar('project_payments', jsonb_build_object(
    'project_id', p.id, 'owner_id', auth.uid(), 'amount', monto, 'paid_at', fecha,
    'notes', nullif(left(btrim(p_datos ->> 'nota'), 500), ''), 'receipt_path', nullif(p_datos ->> 'comprobante', '')))));
END $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 7. Deudas que no vienen de una compra
-- ═════════════════════════════════════════════════════════════════════════════

CREATE FUNCTION public.deuda(p_id uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE
  r jsonb;
BEGIN
  PERFORM nq.con_acceso();
  SELECT jsonb_build_object(
      'id', d.id, 'concepto', d.concept, 'monto', d.amount, 'fecha', d.due_date,
      'cuotas', d.total_installments, 'pagadas', d.paid_installments,
      'compra', CASE WHEN e.id IS NOT NULL THEN jsonb_build_object('card_id', e.card_id, 'tarjeta', c.name) END,
      'futuro', (SELECT p.projected_date FROM projections p WHERE p.inter_person_debt_id = d.id LIMIT 1))
    INTO r
    FROM inter_person_debts d
    LEFT JOIN card_expenses e ON e.inter_person_debt_id = d.id
    LEFT JOIN cards c ON c.id = e.card_id AND nq.me_toca(c.ownership)
   WHERE d.id = p_id AND d.creditor_id = auth.uid() LIMIT 1;
  IF r IS NULL THEN RAISE EXCEPTION 'NQ_NO_EXISTE'; END IF;
  RETURN r;
END $$;

-- La que se quiere cambiar o quitar: mía, sin saldar y que no venga de una compra ni de algo apuntado.
CREATE FUNCTION nq.deuda_suelta(p_id uuid) RETURNS inter_person_debts LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  d inter_person_debts;
BEGIN
  SELECT * INTO d FROM inter_person_debts WHERE id = p_id AND creditor_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NQ_NO_EXISTE'; END IF;
  IF EXISTS (SELECT 1 FROM card_expenses WHERE inter_person_debt_id = p_id)
     OR EXISTS (SELECT 1 FROM projections WHERE inter_person_debt_id = p_id) THEN RAISE EXCEPTION 'NQ_COMBINACION'; END IF;
  IF d.is_paid THEN RAISE EXCEPTION 'NQ_YA_PAGADO'; END IF;
  RETURN d;
END $$;

CREATE FUNCTION public.cambiar_deuda(p_op uuid, p_datos jsonb) RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  previo   jsonb := nq.apartar(p_op, 'cambiar', p_datos);
  concepto text := nq.leer_concepto(p_datos ->> 'concepto');
  monto    numeric := nq.leer_monto(p_datos ->> 'monto');
  d        inter_person_debts;
BEGIN
  IF previo IS NOT NULL THEN RETURN previo; END IF;
  d := nq.deuda_suelta((p_datos ->> 'id')::uuid);
  RETURN nq.concluir(p_op, 'Cambiaste ' || concepto, monto, jsonb_build_array(nq.actualizar('inter_person_debts', d.id,
    jsonb_build_object('concept', concepto, 'amount', monto, 'due_date', nq.leer_fecha(p_datos ->> 'fecha')))));
END $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 8. Quitar
-- ═════════════════════════════════════════════════════════════════════════════

-- Lo que falta de una compra ya no se debe. Lo que ya se pagó se queda, y la otra persona debe su parte de
-- eso, ni más ni menos: si ya había dado más, se le devuelve.
CREATE FUNCTION nq.quitar_compra(g card_expenses) RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  d       inter_person_debts;
  i       uuid;
  efectos jsonb := '[]';
  pagado  numeric;
  pagos   int;
  dio     numeric;
  falta   numeric;
BEGIN
  SELECT * INTO d FROM inter_person_debts WHERE id = g.inter_person_debt_id FOR UPDATE;
  FOR i IN SELECT id FROM card_expense_installments WHERE expense_id = g.id AND NOT is_paid ORDER BY number, id LOOP
    efectos := efectos || nq.borrar('card_expense_installments', i);
  END LOOP;
  SELECT COALESCE(sum(amount), 0), count(DISTINCT number) INTO pagado, pagos FROM card_expense_installments WHERE expense_id = g.id;
  efectos := efectos || CASE WHEN pagos = 0 THEN nq.borrar('card_expenses', g.id)
    ELSE nq.actualizar('card_expenses', g.id, jsonb_build_object('total_amount', pagado, 'months', pagos)) END;
  efectos := efectos || nq.costo_del_cargo(g, pagado);
  IF d.id IS NULL THEN RETURN efectos; END IF;

  dio := d.amount * CASE WHEN d.is_paid THEN COALESCE(d.total_installments, 1) ELSE COALESCE(d.paid_installments, 0) END;
  falta := round(pagado * g.shared_pct / 100, 2) - dio;
  IF falta < 0 THEN efectos := efectos || nq.apuntar_deuda(nq.otro(), g.concept, falta, NULL); END IF;
  IF d.is_paid THEN RETURN efectos; END IF;

  IF dio = 0 THEN
    IF falta = 0 THEN RETURN efectos || nq.borrar('inter_person_debts', d.id); END IF;
    -- Solo pagos completos: los sigue pagando uno por uno. Si hay uno a medias, es un solo pago por lo que toca.
    IF d.total_installments IS NOT NULL AND abs(falta - d.amount * pagos) <= 0.01 * pagos THEN
      RETURN efectos || nq.actualizar('inter_person_debts', d.id, jsonb_build_object('total_installments', pagos));
    END IF;
    RETURN efectos || nq.actualizar('inter_person_debts', d.id, jsonb_build_object(
      'amount', falta, 'total_installments', CASE WHEN d.total_installments IS NOT NULL THEN 1 END));
  END IF;
  IF falta > 0 AND abs(falta - d.amount * (pagos - d.paid_installments)) <= 0.01 * pagos THEN
    RETURN efectos || nq.actualizar('inter_person_debts', d.id, jsonb_build_object('total_installments', pagos));
  END IF;
  -- Lo que ya dio se queda cerrado; lo que falte va aparte.
  efectos := efectos || nq.actualizar('inter_person_debts', d.id, jsonb_build_object(
    'total_installments', d.paid_installments, 'is_paid', TRUE, 'paid_at', nq.hoy()));
  RETURN efectos || nq.apuntar_deuda(nq.otro(), g.concept, GREATEST(falta, 0), d.due_date);
END $$;

CREATE FUNCTION public.quitar(p_op uuid, p_datos jsonb) RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  previo  jsonb := nq.apartar(p_op, 'cambiar', p_datos);
  que     text := p_datos ->> 'que';
  cual    uuid := (p_datos ->> 'id')::uuid;
  efectos jsonb := '[]';
  nombre  text;
  monto   numeric := 0;
  t       cards;
  r       recurring_expenses;
  c       credits;
  g       card_expenses;
  d       inter_person_debts;
  p       projects;
  a       project_payments;
  x       uuid;
BEGIN
  IF previo IS NOT NULL THEN RETURN previo; END IF;
  CASE que
  WHEN 'tarjeta' THEN
    SELECT * INTO t FROM cards WHERE id = cual AND is_active AND nq.me_toca(ownership) FOR UPDATE;
    nombre := t.name;
    IF t.id IS NOT NULL THEN efectos := efectos || nq.actualizar('cards', cual, '{"is_active": false}'); END IF;
  WHEN 'fijo' THEN
    SELECT * INTO r FROM recurring_expenses WHERE id = cual AND is_active AND nq.me_toca(ownership) FOR UPDATE;
    nombre := r.concept;
    monto := r.total_amount;
    IF r.id IS NOT NULL THEN
      IF nq.quien_paga(r.ownership, r.paid_by) = 'otro' THEN RAISE EXCEPTION 'NQ_LO_PAGA_OTRO'; END IF;
      efectos := efectos || nq.asentar('fijo', cual, NULL) || nq.actualizar('recurring_expenses', cual, '{"is_active": false}');
    END IF;
  WHEN 'credito' THEN
    SELECT * INTO c FROM credits WHERE id = cual AND is_active AND nq.me_toca(ownership) FOR UPDATE;
    nombre := c.name;
    IF c.id IS NOT NULL THEN
      IF nq.quien_paga(c.ownership, c.paid_by) = 'otro' THEN RAISE EXCEPTION 'NQ_LO_PAGA_OTRO'; END IF;
      monto := nq.saldo_credito(cual);
      efectos := efectos || nq.asentar('credito', cual, NULL)
        || nq.actualizar('credits', cual, '{"is_active": false}');
    END IF;
  WHEN 'compra', 'ajuste' THEN
    SELECT * INTO g FROM card_expenses WHERE id = cual AND owner_id = auth.uid() AND expense_type = que FOR UPDATE;
    nombre := g.concept;
    IF g.id IS NOT NULL THEN
      SELECT COALESCE(sum(amount), 0) INTO monto FROM card_expense_installments WHERE expense_id = cual AND NOT is_paid;
      IF monto = 0 THEN RAISE EXCEPTION 'NQ_YA_PAGADO'; END IF;
      efectos := efectos || nq.quitar_compra(g);
    END IF;
  WHEN 'deuda' THEN
    d := nq.deuda_suelta(cual);
    nombre := d.concept;
    monto := d.amount;
    efectos := efectos || CASE WHEN d.paid_installments = 0 THEN nq.borrar('inter_person_debts', cual)
      ELSE nq.actualizar('inter_person_debts', cual, jsonb_build_object(
        'is_paid', TRUE, 'paid_at', nq.hoy(), 'total_installments', d.paid_installments)) END;
  WHEN 'proyecto' THEN
    SELECT * INTO p FROM projects WHERE id = cual AND owner_id = auth.uid() FOR UPDATE;
    nombre := p.name;
    monto := p.total_cost;
    IF p.id IS NOT NULL THEN
      IF nq.con_abonos_del_otro(cual) THEN RAISE EXCEPTION 'NQ_CON_ABONOS'; END IF;
      FOR x IN SELECT id FROM project_payments WHERE project_id = cual ORDER BY id LOOP
        efectos := efectos || nq.borrar('project_payments', x);
      END LOOP;
      efectos := efectos || nq.borrar('projects', cual);
    END IF;
  WHEN 'abono' THEN
    SELECT * INTO a FROM project_payments WHERE id = cual AND owner_id = auth.uid() FOR UPDATE;
    IF a.id IS NOT NULL THEN
      SELECT 'un abono a ' || name INTO nombre FROM projects WHERE id = a.project_id;
      nombre := COALESCE(nombre, 'un abono');
      monto := a.amount;
      efectos := efectos || nq.borrar('project_payments', cual);
    END IF;
  ELSE RAISE EXCEPTION 'NQ_NO_EXISTE';
  END CASE;
  IF nombre IS NULL THEN RAISE EXCEPTION 'NQ_NO_EXISTE'; END IF;
  RETURN nq.concluir(p_op, 'Quitaste ' || nombre, monto, efectos);
END $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 9. Análisis
-- ═════════════════════════════════════════════════════════════════════════════

-- Mi parte de las compras de los dos, también de las que hizo la otra persona. Con permisos propios,
-- porque sus compras no se ven; solo devuelve las que me comparte y solo lo que me toca.
CREATE FUNCTION nq.mis_compras(p_desde date, p_hasta date)
RETURNS TABLE (concepto text, categoria text, a_meses boolean, monto numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT e.concept, nq.leer_categoria(e.category), e.months > 1,
         round(sum(i.amount) * CASE WHEN e.owner_id = auth.uid()
           THEN 100 - CASE WHEN e.is_shared THEN COALESCE(e.shared_pct, 0) ELSE 0 END ELSE e.shared_pct END / 100, 2)
    FROM card_expenses e JOIN card_expense_installments i ON i.expense_id = e.id
   WHERE nq.yo() IS NOT NULL AND e.expense_type = 'compra' AND e.source NOT LIKE 'recurring-%'
     AND (e.owner_id = auth.uid() OR (e.owner_id = (pareja() ->> 'id')::uuid AND e.is_shared AND e.shared_pct > 0))
     -- Cuenta cuando se pagó; si todavía no, cuando toca.
     AND CASE WHEN i.is_paid AND i.paid_at IS NOT NULL THEN (i.paid_at AT TIME ZONE 'America/Mexico_City')::date
              ELSE nq.inicio(i.due_period_date) END BETWEEN p_desde AND p_hasta
   GROUP BY e.id
  UNION ALL
  SELECT p.concept, nq.leer_categoria(p.category), FALSE,
         round((p.amount + p.paid_before) * CASE WHEN p.owner_id = auth.uid() THEN 100 - COALESCE(p.shared_pct, 0) ELSE p.shared_pct END / 100, 2)
    FROM projections p
   WHERE nq.yo() IS NOT NULL AND (p.owner_id = auth.uid() OR (p.owner_id = (pareja() ->> 'id')::uuid AND p.shared_pct > 0))
     AND COALESCE(p.paid_at, p.projected_date) BETWEEN p_desde AND p_hasta
$$;

CREATE FUNCTION public.analisis(p_desde date, p_hasta date) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = public AS $$
BEGIN
  PERFORM nq.con_acceso();
  IF p_desde IS NULL OR p_hasta < p_desde OR p_hasta > p_desde + 370 THEN RAISE EXCEPTION 'NQ_FECHA'; END IF;
  RETURN jsonb_build_object(
    'hoy', nq.hoy(),
    'ingreso', nq.ingreso_quincenal(auth.uid()) * 2,
    'compras', (SELECT COALESCE(jsonb_agg(to_jsonb(m) ORDER BY m.a_meses, m.monto DESC, m.concepto), '[]')
                  FROM nq.mis_compras(p_desde, p_hasta) m WHERE m.monto > 0),
    'diversion', (SELECT COALESCE(nq.parte(sum(amount), nq.yo()), 0) FROM fun_expenses WHERE expense_date BETWEEN p_desde AND p_hasta),
    'ahorro', (SELECT COALESCE(sum(amount), 0) FROM project_payments
                WHERE owner_id = auth.uid() AND paid_at BETWEEN p_desde AND p_hasta),
    'fijos', fijos(),
    'creditos', tarjetas() -> 'creditos',
    'por_mes', (SELECT jsonb_agg(jsonb_build_object('mes', to_char(m, 'YYYY-MM'), 'monto', s.todo, 'grupos',
                    jsonb_build_object('fijos', s.fijos, 'gastos', s.gastos, 'deudas', s.deudas, 'ahorro', s.ahorro)) ORDER BY m DESC)
                  FROM generate_series(date_trunc('month', p_desde), p_hasta, interval '1 month') m
                 CROSS JOIN LATERAL (
                    SELECT COALESCE(sum(g.mi_parte), 0) AS todo,
                           COALESCE(sum(g.mi_parte) FILTER (WHERE g.grupo = 'fijos'), 0) AS fijos,
                           COALESCE(sum(g.mi_parte) FILTER (WHERE g.grupo = 'gastos'), 0) AS gastos,
                           COALESCE(sum(g.mi_parte) FILTER (WHERE g.grupo = 'deudas'), 0) AS deudas,
                           COALESCE(sum(g.mi_parte) FILTER (WHERE g.grupo = 'ahorro'), 0) AS ahorro
                      FROM (VALUES (make_date(extract(year FROM m)::int, extract(month FROM m)::int, 14)),
                                   ((m + interval '1 month - 2 days')::date)) q(fin)
                     CROSS JOIN LATERAL nq.pagado(q.fin) g) s));
END $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- Permisos. Igual que en la 034: una función nueva nace abierta para PUBLIC y para anon.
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
          'tarjetas', 'tarjeta', 'guardar_tarjeta', 'ajustar_saldo', 'cambiar_compra', 'quitar',
          'credito', 'guardar_credito', 'abonar_credito', 'fijos', 'guardar_fijo',
          'proyectos', 'guardar_proyecto', 'abonar_proyecto', 'analisis', 'deuda', 'cambiar_deuda']))
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f.firma);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f.firma);
  END LOOP;
END $$;
