# App nueva, partes 2 y 3: Plan de construcción

> **Para quien lo ejecute:** usar superpowers:executing-plans, tarea por tarea.

**Meta:** que la app nueva haga todo por sí sola (Tarjetas, créditos, Gastos fijos, Proyectos y
Análisis) sin enlazar ni mencionar a la app anterior.

**Arquitectura:** la misma de la parte 1. Cada pantalla lee una función de la base y cada cambio
pasa por otra que deja un renglón en `app_operations`, así que **todo se puede deshacer**. Los
auxiliares nuevos van en la 034 (todavía no se aplica en ningún lado); las funciones, en la
`035_app_nueva_completa.sql`. Los cálculos de créditos y análisis son funciones puras en `lib/`.

**Spec:** `docs/superpowers/specs/2026-12-16-app-nueva-design.md` (4.5, 4.6, 5, 6 y 11).

## Reglas globales

Las del plan de la parte 1, sin cambios. Además:

- Ningún texto, enlace ni dirección de la app anterior en `nueva/app`, `nueva/componentes` o `nueva/lib`.
- Quitar algo no pide confirmación: se quita y el aviso ofrece "Deshacer".
- Los montos muestran mi parte cuando es un gasto mío, y el total cuando es una deuda con el banco. Cada cifra dice cuál es.

## Qué revisar al final

1. Quitar o cambiar algo que ya tiene pagos: el historial de lo pagado no cambia.
2. Cambiar una compra de los dos cuando la otra persona ya pagó su parte: no se altera lo saldado.
3. Un proyecto, crédito o tarjeta privada de una persona nunca le llega a la otra.
4. Un gasto fijo o tarjeta de antes, con valores que la app nueva ya no ofrece, se puede abrir y guardar sin perderlos.
5. Abrir una dirección de algo que ya no existe o no es mío: lo dice y ofrece regresar, sin error.

## Tareas

### 1. Cambios que se pueden deshacer (base)

034: `kind` acepta `cambiar`; `nq.exigir_tabla` acepta `cards`, `projects`, `project_payments`;
`nq.borrar(tabla, id) → efecto` (`despues` nulo); `nq.deshacer_efectos` repone lo borrado;
`nq.en_uso(tabla, id)` sustituye a `nq.fijo_en_uso` y cubre tarjetas, créditos y proyectos;
`nq.leer_concepto`, `nq.leer_categoria`, `nq.leer_medio` y `nq.fila_fijo(datos, actual)` salen de `registrar`.

### 2. Tarjetas y compras (base)

| Función | Devuelve o hace |
|---|---|
| `tarjetas()` | `{tarjetas: Tarjeta[], creditos: Credito[]}`. Saldo como la sección 9, parte 2; `toca` = lo mismo que pide Inicio |
| `tarjeta(p_id)` | `Tarjeta` + `compras`, `sueltas` (deudas con esa tarjeta que no vienen de una compra) y `pagadas` (100) |
| `guardar_tarjeta(op, {id?, nombre, tipo, ultimos, limite})` | Crea o cambia |
| `ajustar_saldo(op, {id, saldo})` | Registra la diferencia como ajuste; el saldo nunca se escribe encima |
| `cambiar_compra(op, {id, concepto, categoria, total, card_id, fecha})` | El total solo si no hay pagos; la fecha mueve lo pendiente, mes a mes; la deuda ligada se mueve igual |
| `quitar(op, {que, id})` | `tarjeta` y `fijo`: inactivos. `credito`: inactivo. `compra`: se quita lo que falta y lo pagado se queda. `ajuste`, `deuda`, `proyecto`, `abono`: se borran |

Pruebas: saldo igual al de la app vieja; ajustar a más, a menos y a cero; cambiar total a una
compra a meses con deuda; `NQ_CON_PAGOS` si ya hay pagos; quitar con y sin pagos; hacer y
deshacer deja las tablas idénticas; Ale no ve ni cambia lo de Lalo.

### 3. Créditos (base)

`credito(p_id)`, `guardar_credito(op, {id?, nombre, saldo, tasa, cuota, dia_pago, de, paga})`,
`abonar_credito(op, {id, monto})`. Se pregunta **cuánto debes hoy**, no el monto original ni el
plazo. Cambiar el saldo registra la diferencia como movimiento. Un abono extra no cuenta como la
cuota de la quincena; si el crédito es de los dos y lo paga uno, la otra persona le debe su parte.
Al llegar a cero se cierra como en `pagar_uno`.

### 4. Gastos fijos (base)

`fijos()` y `guardar_fijo(op, {id, …Registro})` con `nq.fila_fijo`. Acepta los valores de antes
(cada 15 o 21 días, débito, una fecha ya vencida) si no cambiaron. Si cambia el concepto o la
tarjeta, mis pagos de antes que se reconocen por nombre cambian igual, para no volver a pedirlos.
No editable si lo paga la otra persona con una tarjeta que no veo.

### 5. Proyectos (base)

`proyectos()`, `guardar_proyecto(op, {id?, nombre, costo, fecha, notas, compartido})`,
`abonar_proyecto(op, {id, monto, fecha, nota, comprobante})`. Mis abonos salen en "Pagado" y
bajan lo que me queda libre. No se quita un proyecto con abonos de la otra persona (`NQ_CON_ABONOS`).

### 6. Análisis (base y cálculo)

`analisis(p_desde, p_hasta)`: ingreso, compras por categoría (**mi parte**, también de las que
pagó la otra persona), diversión, ahorro, créditos, fijos y lo que salió cada mes.
`lib/analisis.ts` → `analizar(datos, meses)`, con los topes 50/30/20 de
`lib/utils/financial-analysis.ts`; `lib/creditos.ts` → `proyectar(saldo, tasa, cuota)`.

### 7. Sin la app anterior

Se borra `lib/app-anterior.ts`. Menú con Tarjetas propia; "Más" con Gastos fijos, Proyectos y
Análisis propios. Prueba que recorre los archivos y falla si vuelve a aparecer.

### 8. Pantallas de Tarjetas y créditos

`/tarjetas`, `/tarjetas/[id]`, `/tarjetas/credito/[id]`. Pagar usa la misma hoja de Inicio.

### 9. Pantalla de Gastos fijos

`/fijos`. Cambiar usa la hoja del botón +. "Agregar" la abre ya en "Se repite".

### 10. Pantallas de Proyectos

`/proyectos`, `/proyectos/[id]`. Lo privado sale tapado hasta tocar "Mostrar cantidades".
El comprobante se sube al mismo lugar que hoy; en modo de prueba, a una carpeta temporal.

### 11. Pantalla de Análisis

`/analisis?r=1|anterior|3|6|12`.

### 12. Deudas de antes en Nosotros

`deuda(p_id)` y `cambiar_deuda(op, {id, concepto, monto, fecha})`: una deuda que me deben y no
viene de una compra se corrige o se quita desde su línea; si viene de una compra, lleva a ella.

### 13. Mostrarlo

Datos inventados para todo, revisión en celular y computadora, claro y oscuro, como Lalo y como
Ale. Después, la aprobación de Eduardo y la tarea 14 del plan de la parte 1.
