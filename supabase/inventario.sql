-- Retrato del esquema, para compararlo con el del repositorio. Solo lee.
-- No devuelve montos, conceptos, nombres ni correos: solo estructura y, al final, cuatro conteos.

WITH tablas AS (
  SELECT c.oid, c.relname, c.relkind, c.relrowsecurity, c.reloptions
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relkind IN ('r', 'v', 'm', 'p')
),
funciones AS (
  SELECT p.oid, p.proname, p.prosrc, p.prosecdef, p.proconfig, p.provolatile,
         pg_get_function_identity_arguments(p.oid) AS args
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public'
),
-- query_to_xml evalúa el conteo solo si la tabla existe; así la consulta no se cae si falta una.
conteos(nombre, tabla, consulta) AS (
  VALUES
    ('fijos compartidos "cada quien" con tarjeta de crédito', 'recurring_expenses',
     'SELECT count(*) AS n FROM public.recurring_expenses r JOIN public.cards c ON c.id = r.card_id
       WHERE r.is_active AND r.ownership = ''shared'' AND r.paid_by = ''each'' AND c.card_type = ''credit'''),
    ('fijos personales sin owner_id', 'recurring_expenses',
     'SELECT count(*) AS n FROM public.recurring_expenses WHERE ownership <> ''shared'' AND owner_id IS NULL'),
    ('tarjetas personales sin owner_id', 'cards',
     'SELECT count(*) AS n FROM public.cards WHERE ownership <> ''shared'' AND owner_id IS NULL'),
    ('créditos personales sin owner_id', 'credits',
     'SELECT count(*) AS n FROM public.credits WHERE ownership <> ''shared'' AND owner_id IS NULL')
)
SELECT 'tabla' AS clase, relname::text AS nombre,
       CASE relkind WHEN 'v' THEN 'vista' WHEN 'm' THEN 'vista materializada' ELSE 'tabla' END
         || ', rls=' || relrowsecurity
         || COALESCE(', opciones=' || array_to_string(reloptions, ','), '') AS detalle
  FROM tablas
UNION ALL
SELECT 'columna', t.relname || '.' || a.attname,
       format_type(a.atttypid, a.atttypmod)
         || CASE WHEN a.attnotnull THEN ' not null' ELSE '' END
         || COALESCE(' default ' || pg_get_expr(d.adbin, d.adrelid), '')
  FROM tablas t
  JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum > 0 AND NOT a.attisdropped
  LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
UNION ALL
SELECT 'restricción', t.relname || '.' || k.conname, pg_get_constraintdef(k.oid)
  FROM pg_constraint k JOIN tablas t ON t.oid = k.conrelid
UNION ALL
SELECT 'índice único', x.indexrelid::regclass::text, pg_get_indexdef(x.indexrelid)
  FROM pg_index x JOIN tablas t ON t.oid = x.indrelid WHERE x.indisunique
UNION ALL
SELECT 'política', p.tablename || '.' || p.policyname,
       p.cmd || ' para ' || array_to_string(p.roles, ',')
         || ' using (' || COALESCE(p.qual, '') || ') check (' || COALESCE(p.with_check, '') || ')'
  FROM pg_policies p WHERE p.schemaname = 'public'
UNION ALL
SELECT 'disparador', g.tgrelid::regclass::text || '.' || g.tgname, pg_get_triggerdef(g.oid)
  FROM pg_trigger g
 WHERE NOT g.tgisinternal AND g.tgfoid IN (SELECT oid FROM funciones)
UNION ALL
SELECT 'función', proname || '(' || args || ')',
       'md5=' || md5(prosrc) || ', definer=' || prosecdef || ', volatilidad=' || provolatile::text
         || COALESCE(', ' || array_to_string(proconfig, ','), '')
  FROM funciones
UNION ALL
SELECT 'permiso de anon', t.relname::text, array_to_string(ARRAY(
         SELECT p FROM unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE']) p
          WHERE has_table_privilege('anon', t.oid, p)), ',')
  FROM tablas t
UNION ALL
SELECT 'permiso de anon', proname || '(' || args || ')',
       CASE WHEN has_function_privilege('anon', oid, 'EXECUTE') THEN 'EXECUTE' ELSE '' END
  FROM funciones
UNION ALL
SELECT 'conteo', nombre,
       CASE WHEN to_regclass('public.' || tabla) IS NULL THEN 'no existe la tabla'
            ELSE (xpath('/row/n/text()', query_to_xml(consulta, false, true, '')))[1]::text END
  FROM conteos
ORDER BY 1, 2;
