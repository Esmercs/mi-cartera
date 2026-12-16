-- Datos inventados con el volumen de una casa que lleva año y medio usando la app.
-- Se carga encima de escenario.sql.
INSERT INTO cards (owner_id, ownership, name, card_type)
SELECT CASE WHEN n % 2 = 0 THEN 'a0000000-0000-4000-8000-000000000001' ELSE 'a0000000-0000-4000-8000-000000000002' END::uuid,
       CASE WHEN n % 2 = 0 THEN 'lalo' ELSE 'ale' END, 'Tarjeta ' || n, 'credit'
  FROM generate_series(1, 12) n;

INSERT INTO recurring_expenses (owner_id, ownership, paid_by, concept, total_amount, interval_type, payment_day, category, card_id, next_charge_date)
SELECT 'a0000000-0000-4000-8000-000000000001', CASE WHEN n % 3 = 0 THEN 'shared' ELSE 'lalo' END, 'lalo', 'Fijo ' || n, 100 + n, 'mensual',
       CASE WHEN n % 2 = 0 THEN 15 ELSE 30 END, 'otros', CASE WHEN n % 4 = 0 THEN c.id END, CASE WHEN n % 4 = 0 THEN date '2026-12-20' END
  FROM generate_series(1, 22) n, (SELECT id FROM cards WHERE name = 'Tarjeta 2') c;

INSERT INTO periods (owner_id, period_date, label, income, budget_fijos, budget_extra)
SELECT p.id, f.fin, 'q', 10000, 10000, 0
  FROM profiles p,
       (SELECT DISTINCT quincena_end(d::date) AS fin FROM generate_series(date '2026-04-01', date '2026-12-16', interval '10 days') d) f
 WHERE lower(p.display_name) IN ('lalo', 'ale')
ON CONFLICT DO NOTHING;

-- 200 compras con 300 cuotas; unas treinta se quedaron sin marcar.
WITH compras AS (
  INSERT INTO card_expenses (owner_id, card_id, concept, total_amount, purchase_date, months, expense_type, source)
  SELECT c.owner_id, c.id, 'Compra ' || n, 300, date '2026-05-01' + n, CASE WHEN n % 4 = 0 THEN 3 ELSE 1 END, 'compra', 'manual'
    FROM generate_series(1, 200) n JOIN cards c ON c.name = 'Tarjeta ' || (1 + n % 12)
  RETURNING id, concept, purchase_date, months)
INSERT INTO card_expense_installments (expense_id, number, amount, due_period_date, is_paid)
SELECT id, m, round(300.0 / months, 2), quincena_end((purchase_date + m * interval '1 month')::date),
       purchase_date + m * interval '1 month' < date '2026-12-15' AND substr(concept, 8)::int % 10 > 1
  FROM compras, generate_series(1, months) m;

INSERT INTO period_payments (period_id, concept, amount, payment_type, paid_at)
SELECT p.id, 'Fijo ' || n, 100 + n, 'fijo', p.period_date
  FROM periods p, generate_series(1, 6) n WHERE p.period_date < date '2026-12-15';

INSERT INTO inter_person_debts (creditor_id, debtor_id, concept, amount, due_date, is_paid)
SELECT CASE WHEN n % 2 = 0 THEN 'a0000000-0000-4000-8000-000000000001' ELSE 'a0000000-0000-4000-8000-000000000002' END::uuid,
       CASE WHEN n % 2 = 0 THEN 'a0000000-0000-4000-8000-000000000002' ELSE 'a0000000-0000-4000-8000-000000000001' END::uuid,
       'Deuda ' || n, 50 + n, date '2026-08-01' + n, n % 3 > 0
  FROM generate_series(1, 140) n;

INSERT INTO internal_debt_settlements (recurring_expense_id, period_date, payer, amount, paid_by_user_id, paid_at)
SELECT r.id, p.period_date, 'ale', 20, 'a0000000-0000-4000-8000-000000000001', p.period_date
  FROM recurring_expenses r, periods p
 WHERE r.concept LIKE 'Fijo %' AND r.ownership = 'shared' AND p.period_date < date '2026-12-15'
   AND p.owner_id = 'a0000000-0000-4000-8000-000000000001'
ON CONFLICT DO NOTHING;
