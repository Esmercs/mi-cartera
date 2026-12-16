-- Respaldo de todos los datos de las tablas de public. Solo lee.
--
-- Devuelve una fila por tabla con todos sus renglones en JSON, codificado en base64 para que
-- lleguen completos: npx supabase db query --remote --read-only --file supabase/respaldo.sql
-- El archivo que resulta tiene las cuentas de verdad: no va en el repositorio.
-- nueva/pruebas/ensayo.ts comprueba que se puede restaurar.

SELECT c.relname::text AS tabla,
       (xpath('//filas/text()', query_to_xml(format(
         $q$SELECT encode(convert_to(coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text COLLATE "C"), '[]')::text, 'UTF8'), 'base64') AS filas
              FROM public.%I t$q$, c.relname), false, false, '')))[1]::text AS filas
  FROM pg_class c
 WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p')
UNION ALL
-- De las cuentas para entrar, solo su identificador: ni correos ni contraseñas.
SELECT 'auth.users', encode(convert_to(coalesce(jsonb_agg(jsonb_build_object('id', id) ORDER BY id), '[]')::text, 'UTF8'), 'base64')
  FROM auth.users
UNION ALL
-- Y las reglas de acceso, para saber si la base real es como la del repositorio. No se restauran.
SELECT 'reglas', encode(convert_to(coalesce(jsonb_agg(jsonb_build_object(
         'tabla', schemaname || '.' || tablename, 'regla', policyname, 'cmd', cmd, 'roles', roles::text, 'qual', qual, 'with_check', with_check)
         ORDER BY schemaname, tablename, policyname), '[]')::text, 'UTF8'), 'base64')
  FROM pg_policies WHERE schemaname IN ('public', 'storage')
 ORDER BY 1;
