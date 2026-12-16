-- Regresa las reglas de acceso a como estaban antes de las migraciones 034 y 035 y apaga la app nueva.
--
-- No borra nada: las tablas, las columnas y todo lo registrado se quedan. La app vieja sigue
-- funcionando igual. Se puede correr más de una vez.
--
-- Para volver a encender la app nueva: supabase/encender-034.sql.
-- No es una migración: solo se corre a mano, si hace falta.

BEGIN;

-- 1. Las reglas anteriores, tal como las tenía la base con la migración 033.
DROP POLICY IF EXISTS "cards_insert_approved" ON cards;
CREATE POLICY "cards_insert_approved" ON cards FOR INSERT
  WITH CHECK ((is_approved() AND ((owner_id = auth.uid()) OR is_admin())));
DROP POLICY IF EXISTS "cards_select" ON cards;
CREATE POLICY "cards_select" ON cards FOR SELECT
  USING ((is_approved() AND ((ownership = 'shared'::text) OR (owner_id = auth.uid()) OR is_admin())));
DROP POLICY IF EXISTS "cards_update_own" ON cards;
CREATE POLICY "cards_update_own" ON cards FOR UPDATE
  USING ((is_approved() AND ((owner_id = auth.uid()) OR (ownership = ( SELECT profiles.display_name
   FROM profiles
  WHERE (profiles.id = auth.uid()))) OR (ownership = 'shared'::text))))
  WITH CHECK ((is_approved() AND ((owner_id = auth.uid()) OR (ownership = ( SELECT profiles.display_name
   FROM profiles
  WHERE (profiles.id = auth.uid()))) OR (ownership = 'shared'::text))));
DROP POLICY IF EXISTS "cm_delete" ON credit_movements;
CREATE POLICY "cm_delete" ON credit_movements FOR DELETE
  USING ((is_approved() AND (EXISTS ( SELECT 1
   FROM credits c
  WHERE ((c.id = credit_movements.credit_id) AND ((c.ownership = 'shared'::text) OR (c.owner_id = auth.uid()) OR is_admin())))) AND ((kind = 'interest'::text) OR (created_by = auth.uid()))));
DROP POLICY IF EXISTS "cm_insert" ON credit_movements;
CREATE POLICY "cm_insert" ON credit_movements FOR INSERT
  WITH CHECK ((is_approved() AND (EXISTS ( SELECT 1
   FROM credits c
  WHERE ((c.id = credit_movements.credit_id) AND ((c.ownership = 'shared'::text) OR (c.owner_id = auth.uid()) OR is_admin()))))));
DROP POLICY IF EXISTS "cm_select" ON credit_movements;
CREATE POLICY "cm_select" ON credit_movements FOR SELECT
  USING ((is_approved() AND (EXISTS ( SELECT 1
   FROM credits c
  WHERE ((c.id = credit_movements.credit_id) AND ((c.ownership = 'shared'::text) OR (c.owner_id = auth.uid()) OR is_admin()))))));
DROP POLICY IF EXISTS "credits_delete" ON credits;
CREATE POLICY "credits_delete" ON credits FOR DELETE
  USING ((is_approved() AND ((ownership = 'shared'::text) OR (owner_id = auth.uid()) OR is_admin())));
DROP POLICY IF EXISTS "credits_insert" ON credits;
CREATE POLICY "credits_insert" ON credits FOR INSERT
  WITH CHECK ((is_approved() AND ((ownership = 'shared'::text) OR (owner_id = auth.uid()) OR is_admin())));
DROP POLICY IF EXISTS "credits_select" ON credits;
CREATE POLICY "credits_select" ON credits FOR SELECT
  USING ((is_approved() AND ((ownership = 'shared'::text) OR (owner_id = auth.uid()) OR is_admin())));
DROP POLICY IF EXISTS "credits_update" ON credits;
CREATE POLICY "credits_update" ON credits FOR UPDATE
  USING ((is_approved() AND ((ownership = 'shared'::text) OR (owner_id = auth.uid()) OR is_admin())));
DROP POLICY IF EXISTS "fun_budget_update" ON fun_budget_periods;
CREATE POLICY "fun_budget_update" ON fun_budget_periods FOR UPDATE
  USING (is_admin());
DROP POLICY IF EXISTS "installment_payments_insert" ON installment_payments;
CREATE POLICY "installment_payments_insert" ON installment_payments FOR INSERT
  WITH CHECK ((is_approved() AND (EXISTS ( SELECT 1
   FROM installment_plans ip
  WHERE ((ip.id = installment_payments.plan_id) AND ((ip.owner_id = auth.uid()) OR is_admin()))))));
DROP POLICY IF EXISTS "installment_payments_select" ON installment_payments;
CREATE POLICY "installment_payments_select" ON installment_payments FOR SELECT
  USING ((is_approved() AND (EXISTS ( SELECT 1
   FROM installment_plans ip
  WHERE ((ip.id = installment_payments.plan_id) AND ((ip.owner_id = auth.uid()) OR is_admin()))))));
DROP POLICY IF EXISTS "installment_delete" ON installment_plans;
CREATE POLICY "installment_delete" ON installment_plans FOR DELETE TO authenticated
  USING ((is_approved() AND ((owner_id = auth.uid()) OR is_admin())));
DROP POLICY IF EXISTS "installment_insert" ON installment_plans;
CREATE POLICY "installment_insert" ON installment_plans FOR INSERT
  WITH CHECK ((is_approved() AND ((owner_id = auth.uid()) OR is_admin())));
DROP POLICY IF EXISTS "installment_select" ON installment_plans;
CREATE POLICY "installment_select" ON installment_plans FOR SELECT
  USING ((is_approved() AND ((owner_id = auth.uid()) OR is_admin())));
DROP POLICY IF EXISTS "installment_update" ON installment_plans;
CREATE POLICY "installment_update" ON installment_plans FOR UPDATE
  USING ((is_approved() AND ((owner_id = auth.uid()) OR is_admin())));
DROP POLICY IF EXISTS "period_payments_select" ON period_payments;
CREATE POLICY "period_payments_select" ON period_payments FOR SELECT
  USING ((is_approved() AND (EXISTS ( SELECT 1
   FROM periods p
  WHERE ((p.id = period_payments.period_id) AND ((p.owner_id = auth.uid()) OR is_admin()))))));
DROP POLICY IF EXISTS "periods_select_own" ON periods;
CREATE POLICY "periods_select_own" ON periods FOR SELECT
  USING ((is_approved() AND ((owner_id = auth.uid()) OR is_admin())));
DROP POLICY IF EXISTS "recurring_delete" ON recurring_expenses;
CREATE POLICY "recurring_delete" ON recurring_expenses FOR DELETE
  USING ((is_approved() AND ((owner_id = auth.uid()) OR is_admin())));
DROP POLICY IF EXISTS "recurring_insert" ON recurring_expenses;
CREATE POLICY "recurring_insert" ON recurring_expenses FOR INSERT
  WITH CHECK ((is_approved() AND ((owner_id = auth.uid()) OR is_admin())));
DROP POLICY IF EXISTS "recurring_select" ON recurring_expenses;
CREATE POLICY "recurring_select" ON recurring_expenses FOR SELECT
  USING ((is_approved() AND ((ownership = 'shared'::text) OR (owner_id = auth.uid()) OR is_admin())));
DROP POLICY IF EXISTS "recurring_update" ON recurring_expenses;
CREATE POLICY "recurring_update" ON recurring_expenses FOR UPDATE
  USING ((is_approved() AND ((owner_id = auth.uid()) OR (ownership = 'shared'::text) OR is_admin())));

DROP POLICY IF EXISTS "cards_delete" ON cards;
DROP POLICY IF EXISTS debts_insert_deudor ON inter_person_debts;
DROP POLICY IF EXISTS debts_delete_deudor ON inter_person_debts;
DROP POLICY IF EXISTS card_expenses_cargo ON card_expenses;

-- 2. Nadie puede usar las funciones de la app nueva.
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
          'guardar_ingreso', 'cambiar_presupuesto',
          'tarjetas', 'tarjeta', 'guardar_tarjeta', 'ajustar_saldo', 'cambiar_compra', 'quitar',
          'credito', 'guardar_credito', 'abonar_credito', 'fijos', 'guardar_fijo',
          'proyectos', 'guardar_proyecto', 'abonar_proyecto', 'analisis', 'deuda', 'cambiar_deuda']))
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.firma);
  END LOOP;
END $$;
REVOKE ALL ON SCHEMA nq FROM authenticated;

COMMIT;
