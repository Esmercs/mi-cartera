-- Deja la base local como la real: lo que el paso 0 encontró distinto del repositorio.
-- Ver docs/superpowers/plans/2026-12-16-diferencias-esquema.md

DROP TABLE projections;

CREATE POLICY profiles_select_approved_peers ON profiles FOR SELECT
  USING (status = 'approved' AND (id = auth.uid() OR is_approved()));
