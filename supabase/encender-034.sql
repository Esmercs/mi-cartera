-- Vuelve a encender la app nueva después de supabase/regresar-034.sql.
--
-- Repite las reglas de acceso y los permisos de las migraciones 034 y 035. No toca los datos. Se puede correr
-- más de una vez. No es una migración: solo se corre a mano, si hace falta.
-- Después hay que correr migrations/036_reglas_rapidas.sql; sin ella la app funciona, pero muy lenta.

BEGIN;

-- 1. Las reglas de acceso.
DROP POLICY IF EXISTS "cards_select" ON cards;
CREATE POLICY "cards_select" ON cards FOR SELECT TO authenticated
  USING (nq.lo_veo(owner_id, ownership)
         -- La app vieja le enseña a Lalo con qué tarjeta de Ale es cada deuda entre los dos. Al dejarla, esto se quita.
         OR (is_admin() AND EXISTS (SELECT 1 FROM inter_person_debts d
                                     WHERE d.card_id = cards.id AND auth.uid() IN (d.creditor_id, d.debtor_id))));
DROP POLICY IF EXISTS "cards_insert_approved" ON cards;
CREATE POLICY "cards_insert_approved" ON cards FOR INSERT TO authenticated
  WITH CHECK (nq.lo_veo(owner_id, ownership));
DROP POLICY IF EXISTS "cards_update_own" ON cards;
CREATE POLICY "cards_update_own" ON cards FOR UPDATE TO authenticated
  USING (nq.lo_veo(owner_id, ownership)) WITH CHECK (nq.lo_veo(owner_id, ownership));
DROP POLICY IF EXISTS "recurring_select" ON recurring_expenses;
CREATE POLICY "recurring_select" ON recurring_expenses FOR SELECT TO authenticated
  USING (nq.lo_veo(owner_id, ownership));
DROP POLICY IF EXISTS "recurring_insert" ON recurring_expenses;
CREATE POLICY "recurring_insert" ON recurring_expenses FOR INSERT TO authenticated
  WITH CHECK (nq.lo_veo(owner_id, ownership));
DROP POLICY IF EXISTS "recurring_update" ON recurring_expenses;
CREATE POLICY "recurring_update" ON recurring_expenses FOR UPDATE TO authenticated
  USING (nq.lo_veo(owner_id, ownership)) WITH CHECK (nq.lo_veo(owner_id, ownership));
DROP POLICY IF EXISTS "recurring_delete" ON recurring_expenses;
CREATE POLICY "recurring_delete" ON recurring_expenses FOR DELETE TO authenticated
  USING (nq.lo_veo(owner_id, ownership));
DROP POLICY IF EXISTS "credits_select" ON credits;
CREATE POLICY "credits_select" ON credits FOR SELECT TO authenticated
  USING (nq.lo_veo(owner_id, ownership));
DROP POLICY IF EXISTS "credits_insert" ON credits;
CREATE POLICY "credits_insert" ON credits FOR INSERT TO authenticated
  WITH CHECK (nq.lo_veo(owner_id, ownership));
DROP POLICY IF EXISTS "credits_update" ON credits;
CREATE POLICY "credits_update" ON credits FOR UPDATE TO authenticated
  USING (nq.lo_veo(owner_id, ownership)) WITH CHECK (nq.lo_veo(owner_id, ownership));
DROP POLICY IF EXISTS "credits_delete" ON credits;
CREATE POLICY "credits_delete" ON credits FOR DELETE TO authenticated
  USING (nq.lo_veo(owner_id, ownership));
DROP POLICY IF EXISTS "cm_select" ON credit_movements;
CREATE POLICY "cm_select" ON credit_movements FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM credits c WHERE c.id = credit_movements.credit_id));
DROP POLICY IF EXISTS "cm_insert" ON credit_movements;
CREATE POLICY "cm_insert" ON credit_movements FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM credits c WHERE c.id = credit_movements.credit_id));
DROP POLICY IF EXISTS "cm_delete" ON credit_movements;
CREATE POLICY "cm_delete" ON credit_movements FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM credits c WHERE c.id = credit_movements.credit_id)
         AND (kind = 'interest' OR created_by = auth.uid()));
DROP POLICY IF EXISTS "periods_select_own" ON periods;
CREATE POLICY "periods_select_own" ON periods FOR SELECT TO authenticated
  USING (is_approved() AND owner_id = auth.uid());
DROP POLICY IF EXISTS "period_payments_select" ON period_payments;
CREATE POLICY "period_payments_select" ON period_payments FOR SELECT TO authenticated
  USING (is_approved() AND EXISTS (
    SELECT 1 FROM periods p WHERE p.id = period_payments.period_id AND p.owner_id = auth.uid()));
DROP POLICY IF EXISTS "installment_select" ON installment_plans;
CREATE POLICY "installment_select" ON installment_plans FOR SELECT TO authenticated
  USING (nq.lo_veo(owner_id, ownership));
DROP POLICY IF EXISTS "installment_insert" ON installment_plans;
CREATE POLICY "installment_insert" ON installment_plans FOR INSERT TO authenticated
  WITH CHECK (nq.lo_veo(owner_id, ownership));
DROP POLICY IF EXISTS "installment_update" ON installment_plans;
CREATE POLICY "installment_update" ON installment_plans FOR UPDATE TO authenticated
  USING (nq.lo_veo(owner_id, ownership)) WITH CHECK (nq.lo_veo(owner_id, ownership));
DROP POLICY IF EXISTS "installment_delete" ON installment_plans;
CREATE POLICY installment_delete ON installment_plans FOR DELETE TO authenticated
  USING (nq.lo_veo(owner_id, ownership));
DROP POLICY IF EXISTS "installment_payments_select" ON installment_payments;
CREATE POLICY "installment_payments_select" ON installment_payments FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM installment_plans ip WHERE ip.id = installment_payments.plan_id));
DROP POLICY IF EXISTS "installment_payments_insert" ON installment_payments;
CREATE POLICY "installment_payments_insert" ON installment_payments FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM installment_plans ip WHERE ip.id = installment_payments.plan_id));
DROP POLICY IF EXISTS "debts_insert_deudor" ON inter_person_debts;
CREATE POLICY debts_insert_deudor ON inter_person_debts FOR INSERT TO authenticated
  WITH CHECK (is_approved() AND debtor_id = auth.uid() AND created_by = auth.uid() AND is_paid IS NOT TRUE
              AND creditor_id = nq.persona(nq.otro()));
DROP POLICY IF EXISTS "debts_delete_deudor" ON inter_person_debts;
CREATE POLICY debts_delete_deudor ON inter_person_debts FOR DELETE TO authenticated
  USING (is_approved() AND debtor_id = auth.uid() AND created_by = auth.uid() AND is_paid IS NOT TRUE);
DROP POLICY IF EXISTS card_expenses_cargo ON card_expenses;
CREATE POLICY card_expenses_cargo ON card_expenses AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (source_id IS NULL OR source NOT LIKE 'recurring-%' OR nq.me_lo_cobran(source_id)
              OR EXISTS (SELECT 1 FROM cards c WHERE c.id = card_expenses.card_id));
DROP POLICY IF EXISTS "fun_budget_update" ON fun_budget_periods;
CREATE POLICY "fun_budget_update" ON fun_budget_periods FOR UPDATE TO authenticated
  USING (is_approved());
DROP POLICY IF EXISTS "cards_delete" ON cards;
CREATE POLICY "cards_delete" ON cards FOR DELETE TO authenticated
  USING (is_approved() AND owner_id = auth.uid() AND NOT nq.en_uso('cards', id));

-- 2. Los permisos de las funciones.
GRANT USAGE ON SCHEMA nq TO authenticated;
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
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f.firma);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f.firma);
  END LOOP;
END $$;

COMMIT;
