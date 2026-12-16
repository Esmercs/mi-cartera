-- Datos inventados. Ninguna cifra viene de las cuentas reales.
-- Los identificadores se repiten en arnes.ts.

INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('a0000000-0000-4000-8000-000000000001', 'lalo@prueba.test', '{"full_name": "Lalo Prueba", "display_name": "Lalo"}'),
  ('a0000000-0000-4000-8000-000000000002', 'ale@prueba.test',  '{"full_name": "Ale Prueba", "display_name": "Ale"}');

UPDATE profiles SET status = 'approved',
  role = CASE WHEN display_name = 'Lalo' THEN 'admin' ELSE 'user' END;

-- En la base real las dos cuentas ya existen cuando llega la 034, y ahí se anota quién es quién.
DO $$
BEGIN
  IF to_regclass('public.app_config') IS NOT NULL THEN
    INSERT INTO app_config (clave, valor) SELECT lower(display_name), id::text FROM profiles;
  END IF;
END $$;

INSERT INTO income_config (owner_id, amount, valid_from) VALUES
  ('a0000000-0000-4000-8000-000000000001', 76000, '2026-01-01'),
  ('a0000000-0000-4000-8000-000000000002', 24000, '2026-01-01');

INSERT INTO cards (id, owner_id, ownership, name, card_type, created_at) VALUES
  ('c0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'lalo', 'BBVA',        'credit', '2026-01-10'),
  ('c0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', 'lalo', 'BBVA débito', 'debit',  '2026-01-10');

INSERT INTO recurring_expenses
  (id, owner_id, ownership, concept, total_amount, interval_type, payment_day, next_payment_date, paid_by, category, created_at) VALUES
  ('f0000000-0000-4000-8000-000000000001', NULL, 'shared', 'Renta', 6000,   'mensual', 15, '2026-12-15', 'lalo', 'vivienda',  '2026-01-10'),
  ('f0000000-0000-4000-8000-000000000002', NULL, 'shared', 'Gas',   426.32, 'mensual', 15, '2026-12-15', 'ale',  'servicios', '2026-01-10'),
  ('f0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000001', 'lalo', 'Internet', 700, 'mensual', 15, '2026-12-15', 'each', 'servicios', '2026-01-10'),
  ('f0000000-0000-4000-8000-000000000004', NULL, 'shared', 'Luz',   500,    'bimestral', 15, '2026-12-20', 'lalo', 'servicios', '2026-01-10'),
  ('f0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000002', 'ale', 'Secreto', 999, 'mensual', 15, '2026-12-15', 'each', 'otros', '2026-01-10');
