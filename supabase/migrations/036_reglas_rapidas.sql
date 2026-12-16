-- 036: que las reglas de acceso se pregunten una vez por consulta y no una vez por renglón.
--
-- Nadie ve ni puede guardar nada distinto: las reglas dicen lo mismo. is_approved(), is_admin(),
-- auth.uid() y nq.yo() contestan igual para todos los renglones de una consulta; dentro de un
-- (SELECT …) Postgres las evalúa una sola vez y reusa la respuesta.
-- Se puede correr de nuevo sin efecto, por ejemplo después de encender-034.sql.

-- Contestan lo mismo durante toda una consulta. Sin decirlo, Postgres supone que pueden cambiar a la mitad.
ALTER FUNCTION public.is_approved()           STABLE;
ALTER FUNCTION public.is_admin()              STABLE;
ALTER FUNCTION public.get_split_percentages() STABLE;

CREATE FUNCTION pg_temp.una_vez(regla text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT regexp_replace(
    -- nq.lo_veo(), escrita completa: dentro de una función no se puede recordar la respuesta.
    regexp_replace(regla, 'nq\.lo_veo\(owner_id, ownership\)',
      '(is_approved() AND (owner_id = auth.uid() OR ownership IN (''shared'', nq.yo())))', 'g'),
    '(?<!SELECT )(?<!\.)((?:nq\.|auth\.|public\.|\m)(?:is_approved|is_admin|uid|yo|otro)\(\))', '(SELECT \1)', 'g')
$$;

DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT tablename, policyname, qual, with_check FROM pg_policies WHERE schemaname = 'public' LOOP
    IF r.qual IS NOT NULL THEN
      EXECUTE format('ALTER POLICY %I ON public.%I USING (%s)', r.policyname, r.tablename, pg_temp.una_vez(r.qual));
    END IF;
    IF r.with_check IS NOT NULL THEN
      EXECUTE format('ALTER POLICY %I ON public.%I WITH CHECK (%s)', r.policyname, r.tablename, pg_temp.una_vez(r.with_check));
    END IF;
  END LOOP;
END $$;

DROP FUNCTION pg_temp.una_vez(text);

-- Lo mismo en Análisis: buscaba quién es la otra persona por cada compra.
CREATE OR REPLACE FUNCTION nq.mis_compras(p_desde date, p_hasta date)
RETURNS TABLE (concepto text, categoria text, a_meses boolean, monto numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT e.concept, nq.leer_categoria(e.category), e.months > 1,
         round(sum(i.amount) * CASE WHEN e.owner_id = (SELECT auth.uid())
           THEN 100 - CASE WHEN e.is_shared THEN COALESCE(e.shared_pct, 0) ELSE 0 END ELSE e.shared_pct END / 100, 2)
    FROM card_expenses e JOIN card_expense_installments i ON i.expense_id = e.id
   WHERE (SELECT nq.yo()) IS NOT NULL AND e.expense_type = 'compra' AND e.source NOT LIKE 'recurring-%'
     AND (e.owner_id = (SELECT auth.uid()) OR (e.owner_id = (SELECT (pareja() ->> 'id')::uuid) AND e.is_shared AND e.shared_pct > 0))
     -- Cuenta cuando se pagó; si todavía no, cuando toca.
     AND CASE WHEN i.is_paid AND i.paid_at IS NOT NULL THEN (i.paid_at AT TIME ZONE 'America/Mexico_City')::date
              ELSE nq.inicio(i.due_period_date) END BETWEEN p_desde AND p_hasta
   GROUP BY e.id
  UNION ALL
  SELECT p.concept, nq.leer_categoria(p.category), FALSE,
         round((p.amount + p.paid_before) * CASE WHEN p.owner_id = (SELECT auth.uid()) THEN 100 - COALESCE(p.shared_pct, 0) ELSE p.shared_pct END / 100, 2)
    FROM projections p
   WHERE (SELECT nq.yo()) IS NOT NULL AND (p.owner_id = (SELECT auth.uid()) OR (p.owner_id = (SELECT (pareja() ->> 'id')::uuid) AND p.shared_pct > 0))
     AND COALESCE(p.paid_at, p.projected_date) BETWEEN p_desde AND p_hasta
$$;
-- La mayoría de las tablas nunca se había analizado (son chicas y no llegan al mínimo para que pase solo). Sin
-- saber cuántos renglones hay, Postgres elegía releer tablas completas miles de veces. No cambia ningún dato.
DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ANALYZE public.%I', t);
  END LOOP;
END $$;
