# Paso 0: la base real frente al repositorio

Fecha: 2026-12-16. Consulta: `supabase/inventario.sql`, una vez, solo lectura, con permiso de
Eduardo. Se comparó con una base local que tiene las 33 migraciones del repositorio.

De unos 500 objetos (tablas, columnas, restricciones, índices, reglas, disparadores, funciones y
permisos), todo coincide salvo esto:

| Diferencia | Qué significa | Qué cambia en la 034 |
|---|---|---|
| Falta la tabla `projections` | La migración 015 figura como aplicada, pero la tabla no existe. Proyecciones nunca ha guardado | La crea, como estaba previsto |
| Existe la regla `profiles_select_approved_peers`, que no está en el repositorio | Cada persona con acceso ya puede leer el perfil de la otra | Nada. `pareja()` sigue haciendo falta para devolver solo el nombre |
| `handle_new_user()` tiene otro texto y fija `search_path` | Se corrigió a mano en la base. Solo actúa al registrarse alguien | Nada. La 034 no la toca |

## Conteos

| Qué | Cuántos |
|---|---|
| Fijos compartidos "cada quien" con tarjeta de crédito | 0 |
| Fijos, tarjetas y créditos personales sin `owner_id` | 0, 0 y 0 |

No hay casos que preguntar.

## Corrección al diseño

El diseño decía que a Ale no le aparecen "Compartido con…" ni Lalo en "¿Quién te debe?". Era
cierto con las reglas del repositorio, pero **no en la base real**, por la segunda diferencia.
Lo demás sí se confirmó: la base rechaza los gastos fijos compartidos que crea Ale.

## En las pruebas

La base local se ajusta con `nueva/pruebas/base/produccion.sql` para quedar como la real antes de
aplicar la 034. También se prueba que la 034 corre sobre una base armada solo con el repositorio.
