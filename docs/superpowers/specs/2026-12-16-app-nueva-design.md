# App nueva para las cuentas de Lalo y Ale: diseño

Fecha: 2026-12-16
Estado: **aprobado por Lalo y Ale el 2026-12-16**

Cada decisión dice de quién es: **[Lalo]** la dijo o la aprobó; **[Propuesta]** la
tomé yo y se puede corregir.

## 1. Qué es y por qué

Ni a Lalo ni a Ale les gusta la app actual (Mi Cartera) porque **cuesta usarla**
[Lalo]. Quieren una nueva, en otra dirección web, para controlar gastos y pagos,
los personales y los de los dos [Lalo].

Lo que encontré en el código y explica por qué cuesta:

- Registrar algo obliga a elegir entre seis formularios en cuatro pantallas, según
  cómo lo guarda la app y no según lo que pasó.
- Inicio puede mostrar hasta ocho bloques seguidos con subtotales parecidos.
- Pagar pide abrir una ventana y confirmar.
- **Guardar puede fallar sin avisar.** Los formularios de diversión, gasto fijo, deuda y
  proyección ignoran el error. La tabla de proyecciones no existe en la base
  real, así que ninguna se guarda.
- **A Ale le faltan opciones.** La base rechaza los gastos fijos compartidos que crea, y
  solo el administrador puede cambiar el presupuesto de diversión. (Corregido tras el paso 0:
  sí puede ver a Lalo para compartir compras y registrar deudas.)
- **Una deuda se borra sola.** Si Lalo paga una luz bimestral compartida, la fecha avanza
  y la parte de Ale desaparece antes de que la pague.

## 2. Metas, límites y fracasos

**Metas**

1. Registrar un gasto común con un botón, escribiendo monto y concepto, y no más de
   cuatro toques además de escribir.
2. Pagar algo con un toque, y deshacerlo con otro.
3. Saber en una mirada cuánto queda libre, qué toca pagar y cómo van entre los dos.
4. Que Ale pueda hacer todo lo que hace Lalo, menos administrar accesos.
5. Que nada falle en silencio.

**Fuera de alcance**

- Conectarse a bancos, leer correos o tickets, o mandar notificaciones.
- Registrar usuarios nuevos: son dos y ya tienen cuenta.
- Cambiar la fórmula de reparto por ingresos o las quincenas.
- Usarla sin internet.

**Sería un fracaso aunque funcione**

- Que las cifras no cuadren y haya que volver a la app vieja para creerles.
- Que para registrar haya que saber si algo es "fijo", "proyección" o "deuda".
- Que se pierda un solo dato del historial.
- Que uno vea gastos personales del otro. Se impide en la base, no solo en la pantalla.
  Lalo, como dueño de la base, aún puede verla desde el panel de Supabase.

## 3. Formas de hacerla

| Opción | A favor | En contra |
|---|---|---|
| **A. App nueva sobre los mismos datos** | Conserva historial y cálculos; las dos apps conviven | Tiene que guardar todo de forma que la vieja también lo entienda |
| B. Arreglar la actual | Menos trabajo | Cambia las pantallas mientras la usan; no es el comienzo nuevo que pidieron |
| C. Empezar de cero, también los datos | Más limpia por dentro | Hay que pasar el historial, con riesgo de que no cuadre |

**Elegida: A** [propuesta, aprobada por Lalo junto con las tres pantallas].

## 4. Pantallas

Menú inferior: **Inicio · Nosotros · (+) · Tarjetas · Más**. En computadora, el mismo
menú va a un lado y el contenido en una columna. Se diseña primero para el celular.

### 4.1 Inicio

```
 ‹  15 – 30 de diciembre  ›
 Te queda libre esta quincena
 $8,450
 ┌────────────────────────────┐
 │ Entre ustedes              │
 │ Ale te debe $1,320       › │
 └────────────────────────────┘
 Toca pagar            $10,700
 ○ Renta                $6,000
     incluye $1,440 de Ale
 ○ BBVA                 $3,500 ›
 ○ Internet               $700
 ○ Luz                    $500
 Pagado · $2,300              ›
```

- **Una línea por tarjeta de crédito**, con todo lo que vence en ella. Al tocar el
  nombre se abre su detalle.
- **Tocar el círculo paga el total** y muestra "Pagado · Deshacer" durante 8 segundos.
  Después se deshace desde "Pagado".
- **Tocar el nombre** abre el detalle: pagar otra cantidad, pagar solo una parte de la
  tarjeta, o ver de qué es.
- **Lo vencido** va arriba, marcado con la palabra "Vencido" [Propuesta]. Son vencidos:
  cuotas de tarjeta, fijos por fecha y gastos futuros cuya fecha ya pasó, y fijos de cada
  quincena o mes que quedaron sin pagar **desde la primera quincena en la app nueva**. Lo
  anterior a esa fecha no se reclama, porque no hay forma de saber si se pagó.
- **La primera vez** que alguien entra y hay vencidos, la app los enseña juntos y pregunta
  por cada uno: "Ya lo había pagado" (lo cierra sin cargarlo a esta quincena) o "Sigue
  pendiente" [Propuesta].
- Las flechas cambian de quincena. **El dinero sale de la quincena en que se paga; el pago
  cubre la quincena a la que pertenece** [Propuesta]. Pagar hoy la renta de la próxima
  baja lo libre de hoy, y la próxima ya la muestra pagada. Marcar algo mientras se ve una
  quincena pasada lo registra en esa.
- **Si el recibo llegó por otra cantidad**, el detalle pregunta: "Este fue el total"
  (opción inicial en fijos) o "Falta una parte". Con "Este fue el total", la parte de la
  otra persona se calcula sobre lo que de verdad costó. El monto registrado del fijo no
  cambia [Propuesta].

**Los montos de la lista son lo que sale de la cuenta** (la renta completa, el cargo
completo del banco). "Te queda libre" usa solo **mi parte** [Propuesta].

`Te queda libre = ingreso de la quincena − lo mío ya pagado − lo mío por pagar`

- *Lo mío ya pagado*: `period_payments` del periodo, más las liquidaciones
  (`internal_debt_settlements`, `credit_settlements`) de esa quincena donde quien
  paga soy yo. Si un pago hecho en la app vieja corresponde a la cuota de una compra
  compartida, se cuenta solo mi parte, porque la vieja guardó el total.
- *Lo mío por pagar*: mi parte de cada pendiente de la lista, más lo que le debo a la
  otra persona en la quincena.

### 4.2 Botón +

```
 ¿Cuánto?      $850
 ¿En qué?      Súper
               Alimentación · cambiar
 ¿Con qué?     [BBVA] [Rappi] [Efectivo]
 ¿De quién es? [De los dos] [Mío] [De Ale] [Diversión]
 ¿Cómo?        [Una vez] [A meses] [Se repite] [Más adelante]

 Se suma a BBVA. Ale te debe $204, su 24%.
 [ Guardar ]
```

- Abre con el teclado numérico en el monto.
- **Recuerda** la última forma de pago y el último "¿De quién es?" de cada persona.
- El concepto sugiere los ya usados. La categoría sale del último gasto con ese
  concepto; si no hay, de las palabras clave de la migración 028; si no, "Otros".
- La frase de abajo siempre dice qué va a pasar, antes de guardar.
- Solo pregunta lo que hace falta según lo elegido:
  - *A meses*: cuántos y cuándo es el primer pago (en un mes, editable). Solo con
    tarjeta de crédito.
  - *Se repite*: cada cuándo, qué día y, si es de los dos, quién lo paga (yo, la otra
    persona o cada quien). Con tarjeta de crédito, también qué día la cobra; y si es de los
    dos, lo paga el dueño de la tarjeta, porque el banco le cobra todo a esa persona. Ahí no
    se ofrece "cada quien" [Propuesta].
  - *Más adelante*: qué fecha. Solo para gastos míos.
  - *Una vez* con tarjeta de crédito: se paga en el próximo día de pago (15 o fin de
    mes), editable con "cambiar".
- *Diversión* solo aplica a "Una vez" y oculta "¿Con qué?": descuenta del presupuesto
  de los dos y no mueve tarjetas ni deudas, igual que hoy [Propuesta].
- *De Ale* (Ale ve *De Lalo*) es para lo que pagué y le toca completo a la otra
  persona. Sustituye al formulario de deudas.

### 4.3 Nosotros

```
 ‹  15 – 30 de diciembre  ›
 Ale te debe
 $1,320
 [ Ya me pagó ]
 De dónde sale
 Renta                  $1,440
 Súper                    $204
 Gas, lo pagó Ale        −$324
 ──────────────────────────────
 Diversión de la quincena
 Quedan $2,600 de $4,000
```

- **Una cifra neta**, con su desglose. Si no hay pendientes: "Están a mano".
- **Solo confirma quien recibe** [Lalo]. Hoy es así con las deudas, pero los fijos y
  créditos los puede marcar cualquiera; la app vieja lo seguirá permitiendo mientras
  convivan. "Ya me pagó" le aparece a quien tiene saldo a favor. A quien debe le aparece
  "Le debes $1,320 a Lalo. Lalo lo confirma cuando lo reciba".
- **"Ya me pagó" salda las dos direcciones** [Propuesta]: si recibo $1,320 netos, también
  quedan cubiertos los $324 que yo debía, aunque ahí el acreedor sea la otra persona.
  Es válido porque recibí el neto: quien confirma es quien perdería si fuera falso.
- Cada línea a mi favor también se puede confirmar sola, aunque en el neto yo deba.
- **Una compra compartida con tarjeta se debe cuando toca pagar la tarjeta**, como hoy. Para
  que no parezca perdida, aparece de inmediato bajo "Para la próxima quincena" y no suma al
  neto actual. Con débito o efectivo se debe desde hoy, como el súper de este ejemplo.
- Si quedaron partes de fijos o créditos sin saldar en quincenas anteriores (desde la
  primera en la app nueva), aparece una línea con el monto y un enlace. Las deudas entre
  personas no entran ahí: ya se arrastran solas.
- Diversión muestra lo que queda; al tocarla se ven los gastos y cualquiera de los dos
  puede cambiar el presupuesto.

### 4.4 Movimientos

Lista de lo que registré, pagué o confirmé, lo más reciente arriba. Cada uno se puede
**corregir** (abre el + con los datos puestos) o **borrar**. Los pagos y las confirmaciones
se deshacen y se vuelven a hacer desde su pantalla. Se llega desde "Pagado" y
desde "Más". Si algo ya no se puede deshacer porque otro movimiento depende de él, dice
cuál hay que deshacer primero.

Solo incluye lo hecho en la app nueva. Lo registrado en la vieja se ve en "Pagado", sin
opción de corregir, con la nota "Es de antes y no se puede deshacer" [Propuesta]: la vieja no
guardó qué más movió cada pago, y adivinarlo arriesga los saldos.

### 4.5 Tarjetas

Una línea por tarjeta con su saldo y lo que vence; dentro, compras, meses restantes y
ajuste de saldo. Los créditos y préstamos van en la misma pantalla, debajo.

### 4.6 Más

Gastos fijos, Proyectos, Análisis, Ingreso y Movimientos, todo dentro de la app nueva.

**Cambio del 2026-12-16** [Lalo]: "No quiero que vincules para nada la app anterior, que todo
sea nuevo y nativo". La app nueva no enlaza ni menciona a la vieja en ningún lado, y se
publica hasta que tenga todo. Los datos sí se conservan.

## 5. Aspecto

[Propuesta] Tranquilo y legible, sin parecer un tablero de control.

- Un solo número grande por pantalla. Un solo color de acento.
- Texto base de 16 px, cifras alineadas y zonas de toque de al menos 44 px.
- Claro u oscuro según el teléfono. Contraste mínimo 4.5:1.
- El color nunca es la única señal: "Vencido" y "te debe" siempre van escritos.
- Frases cortas y en segunda persona. Nada de "desembolso", "recabar", "MSI" o
  "proyección".
- Se instala en el celular con ícono propio. La actual no puede: le falta el manifiesto.

Tipografía, color exacto e ícono quedan a quien construya, dentro de esto.

## 6. Cómo se guarda cada cosa

La app nueva escribe en las tablas que ya existen. **Regla central:
`period_payments` guarda mi parte; `card_expenses` y sus cuotas guardan el total.**

| ¿Cómo? | Tarjeta de crédito | Débito o efectivo |
|---|---|---|
| Una vez | `card_expenses` (1 mes) + una cuota pendiente | `card_expenses` + cuota ya pagada + `period_payments` por mi parte, hoy |
| A meses | `card_expenses` (n) + n cuotas | No aplica |
| Se repite | `recurring_expenses` con tarjeta y `next_charge_date` | `recurring_expenses` sin tarjeta |
| Más adelante | `projections` | `projections` |

| ¿De quién es? | Efecto |
|---|---|
| Mío | Nada más |
| De los dos | `is_shared`, `shared_pct` = % de la otra persona hoy, y una `inter_person_debts` ligada, donde yo soy acreedor. `due_date` = fecha en que toca pagar la tarjeta; hoy si fue débito o efectivo |
| De la otra persona | Igual, con 100 %. Mi parte es $0, así que no hay `period_payments` |
| Diversión | Solo `fun_expenses` en el periodo de diversión actual (se crea si falta) |

En *Se repite*, "De los dos" usa `ownership = 'shared'` y `paid_by`; no crea deuda al
registrarlo, porque la de cada quincena se calcula como hoy. "De la otra persona" no se
ofrece en *Se repite* ni en *Más adelante*.

**Pagar**

| Qué | Efecto |
|---|---|
| Cuota de tarjeta | Marca la cuota pagada (o la parte en dos si es parcial) + `period_payments` por mi parte |
| Fijo con tarjeta de crédito | Además baja el saldo: liquida la cuota del cargo o, si no existe, registra el ajuste negativo, como `settleRecurringCardCharge` |
| Fijo por fecha (bimestral, anual…) | Además recorre `next_payment_date` |
| Fijo compartido que pago yo, si es por fecha o costó otra cantidad | Además convierte la parte de la otra persona en una `inter_person_debts` por el monto real, y deja una liquidación de $0 en esa quincena para no contarla dos veces. Si ya la había dado, solo apunta la diferencia (sección 15) |
| Crédito | Primero pone al día los intereses; luego `credit_movements` por el total, topado al saldo, + mi parte en `period_payments`. Con otra cantidad, la parte de la otra persona también cambia |
| Gasto futuro | `projections.is_paid` + `period_payments` |
| Tarjeta con otra cantidad | Primero cuotas, luego fijos. Lo que sobre se registra como "Abono extra" y baja el saldo |

**Confirmar recibido**: inserta las liquidaciones de fijos y créditos, y avanza o cierra
las `inter_person_debts` en ambas direcciones. Por cada deuda entre personas cerrada,
registra en la quincena del deudor un `period_payments` por lo que debía, para que su
"Te queda libre" no suba al saldar.

La conversión de fijos compartidos usa tablas que la app vieja ya lee, así que el neto
coincide en las dos.

**Comparar pagos**: hoy un fijo se da por pagado si hay un pago con el mismo concepto y la
misma tarjeta. La nueva lo liga por identificador y usa el concepto solo para los pagos
hechos en la app vieja.

## 7. Cambios en la base

Una migración, `034_app_nueva.sql`. No borra ni cambia datos. En la app vieja se nota en
dos cosas: Proyecciones empieza a guardar, y esos montos se restan de su "Restante"; y la
gráfica mensual de Lalo deja de sumar los pagos de Ale.

1. `projections`, con la definición de la 015 y `IF NOT EXISTS`.
2. `period_payments`: columnas opcionales `recurring_expense_id`, `credit_id`,
   `projection_id`, `covers_period_date` (la quincena que cubre el pago), `closes_item` (ya
   no queda nada pendiente) y `operation_id` (el movimiento que lo creó).
3. `app_operations`: cada acción con su identificador, dueño, resumen y los efectos que
   tuvo, para poder deshacerla exactamente. Solo la ve su dueño. Y `app_config`, con la
   primera quincena de la app nueva y qué cuenta es la de cada quien.
4. Reglas de acceso: cualquiera de los dos puede crear y borrar fijos compartidos, y
   cambiar el presupuesto de diversión. Hoy solo puede el administrador.
   **Además se cierra la lectura del administrador** [Lalo]: cada quien lee y cambia solo lo
   suyo y lo de los dos en `periods`, `period_payments`, `recurring_expenses`, `cards`,
   `credits`, `credit_movements` y las tablas archivadas de planes. De quién es algo lo dice
   `ownership`, según `app_config` y no según el nombre del perfil. `owner_id` es quien lo
   capturó: lo sigue viendo y puede corregirlo, porque la app vieja deja poner un fijo o un
   crédito a nombre de la otra persona. La app nueva lo muestra solo a quien le toca. La lectura de `profiles` para
   aprobar accesos no cambia. `income_config` sigue visible para los dos, como hoy.
   **Que la app vieja no pierda nada** [Lalo, 2026-12-16: "asegúrate que nada de la
   funcionalidad actual se rompa"]. Mientras la usen: Lalo sigue viendo con qué tarjeta de
   Ale es cada deuda entre los dos (al dejar la vieja, esa excepción de `cards_select` se
   quita), y un cargo automático no se le puede asignar a quien no lo paga
   (`card_expenses_cargo`). Lo comprueba `nueva/pruebas/base/app-actual.test.ts`, que repite
   cada acción de la vieja en una base como la de hoy y en una ya cambiada.
5. Funciones, cada una en una sola transacción: `registrar`, `pagar`,
   `confirmar_recibido`, `deshacer`, `corregir`, `cerrar_vencido`, `materializar_cargos`,
   `devengar_intereses`, `asegurar_periodo` y `pareja`.

Reglas para las funciones:

- **Todo o nada.** Hoy un pago son varias escrituras sueltas y puede quedar a medias.
- **Repetir no duplica.** El teléfono manda el identificador; si llega dos veces, la
  segunda devuelve el resultado de la primera. Pagar algo ya pagado responde "ya
  estaba pagado".
- Corren con los permisos de quien llama, salvo `pareja` (devuelve solo identificador y
  nombre de la otra persona), `confirmar_recibido` y su deshacer, que tocan filas de los
  dos. Para saldar todo, verifican que quien llama tenga el neto a favor; para una línea,
  que esa línea sea a su favor.
- A todas se les quita el permiso de `PUBLIC` y `anon`. No se usa `DROP VIEW` sobre las
  vistas existentes: reabre el acceso anónimo.
- `materializar_cargos` usa las mismas claves que la app vieja (`recurring-<fecha>` y el
  id del fijo), para que las dos no dupliquen un cargo.

**"Hoy" siempre es la fecha de la Ciudad de México.** La actual usa la del servidor, que
cambia de día seis horas antes.

## 8. Diferencias que van a notar frente a la app vieja

Mientras usen las dos, "Te queda libre" puede no coincidir con "Restante":

1. Una compra compartida con tarjeta cuenta solo por mi parte. Hoy cuenta completa.
2. Se resta lo que le debo a la otra persona por gastos fijos que pagó. Hoy no.
3. Se cuentan los vencidos. Hoy las cuotas vencidas solo salen en Tarjetas, y los fijos
   sin pagar desaparecen al cambiar la quincena.
4. Un fijo pagado por adelantado sale pagado en su quincena. En la vieja vuelve a salir
   pendiente.
5. Un fijo que costó menos de lo registrado queda cerrado. En la vieja sigue saliendo la
   diferencia como pendiente.

El saldo de las tarjetas y las deudas entre los dos sí deben coincidir siempre.

## 9. Orden de construcción

**Paso 0. Comprobar la base real.** El historial de migraciones marcó como aplicada una
tabla que no existe, así que no basta. Se compara el esquema real con el del repositorio
(tablas, columnas, reglas y funciones), solo lectura y con permiso de Lalo. Si algo
difiere, se ajusta la 034. También se cuenta cuántos fijos compartidos son "cada quien" y
están en la tarjeta de crédito de uno, y cuántas filas personales no tienen `owner_id`.
Sobre los primeros: la vieja le cobra todo al dueño sin crear la deuda
del otro. Si hay alguno, se les pregunta cómo tratarlo.

**Parte 1. Lo de todos los días.** Entrar, Inicio, +, Nosotros, Movimientos, Ingreso e
instalación en el celular. Incluye calcular los intereses de los créditos igual que hoy,
porque desde Inicio ya se pueden pagar.

**Parte 2. Tarjetas y créditos.** El saldo de cada tarjeta incluye, como hoy, las deudas
entre personas ligadas a la tarjeta que no vienen de una compra.

**Parte 3. Lo demás.** Gastos fijos, Proyectos y Análisis.

**Cierre.** Tras una quincena completa sin volver a la vieja, y con el visto bueno de los
dos, la dirección vieja redirige a la nueva. No se borra nada de la base.

Las tres partes se enseñan juntas en pantalla para aprobarlas, y se publican juntas
(cambio del 2026-12-16).

## 10. Técnica

[Propuesta, son decisiones de construcción]

- Vive en la carpeta `nueva/` de este repositorio, con su propio `package.json`. Así las
  migraciones y la historia se quedan en un lugar. El `tsconfig.json` de la raíz excluye
  `nueva/`, y cada app se publica solo si cambió su carpeta.
- Next.js estable actual, TypeScript, Tailwind y `@supabase/ssr`. El paquete de sesión que
  usa la vieja está descontinuado.
- Se copian, con pruebas, las reglas que ya funcionan: quincenas, cuotas, créditos y
  análisis. La vieja queda congelada salvo urgencias.
- Las cifras de Inicio y Nosotros salen de funciones puras, separadas de la pantalla.
- Conserva la consulta diaria que evita que Supabase se pause.
- Nombre provisional: **Nuestra Quincena**, en una dirección gratuita `.vercel.app`. Un
  dominio propio lo compran ellos y se conecta después.

## 11. Errores

- Si guardar falla, la pantalla conserva lo escrito y dice qué pasó y qué hacer.
- El círculo de pagar se marca al toque y se regresa, con aviso, si la base lo rechaza.
- Si Supabase no responde, se distingue de una contraseña equivocada (ya resuelto en la
  vieja; se copia).

## 12. Cómo se comprueba

- **Cálculos**: pruebas de quincenas, reparto, cuotas, "Te queda libre" y el neto, con los
  casos de la sección 8.
- **Base**: cada función contra un Postgres local con las reglas reales, como Lalo, como
  Ale y sin sesión. Para cada acción: hacerla y deshacerla deja las tablas idénticas.
- **Convivencia**: lo registrado en una app se ve bien en la otra.
- **En el celular**: las tres pantallas con cuentas de prueba, en claro y oscuro.
- Nunca se prueba con los datos reales.

**Listo para usarse** cuando los dos registran un súper compartido, pagan una tarjeta y
saldan cuentas sin ayuda, y los saldos coinciden con la app vieja.

## 13. Necesita permiso de Lalo en su momento

1. Leer el esquema real de la base (paso 0).
2. Respaldar y aplicar la migración 034.
3. Crear el proyecto nuevo en Vercel con su dirección.
4. Redirigir la dirección vieja al cierre.

## 14. Gastos extra y gráfica (pedido el 16 de diciembre de 2026)

Al ver la demo, Lalo pidió tres cosas: agregar gastos extra en cada quincena, una gráfica mucho más bonita de gastos,
fijos e inversiones, y que todo se vea más claro y atractivo. Donde esta sección contradiga a las anteriores, manda esta.

**Gráfica de Inicio.** Un anillo con todo el ingreso de la quincena y lo que queda libre al centro. Cuatro grupos, siempre
en el mismo orden y color: fijos (azul talavera), gastos (cempasúchil), meses y créditos (jacaranda) y ahorro e inversión
(nopal). Lo que sobra del anillo es lo libre. Debajo va cada grupo con su cantidad y su porcentaje; tocarlo lo resalta y
dice qué hay en él. Solo cuenta mi parte: pagado, por pagar y lo que le debo a la otra persona. Los cuatro grupos más lo
libre dan el ingreso, siempre. Los colores pasan la revisión de daltonismo y nunca van sin su nombre.

**De qué grupo es cada cosa** (lo decide la base, `nq.grupo`): la categoría "Ahorro e inversión" y los abonos a proyectos
son ahorro; lo que se repite, fijo; créditos, compras a meses y abonos extra a la tarjeta, deuda; lo demás, gasto. Los
pagos de la app anterior se reconocen por su nombre; si no se reconocen, son gastos.

**Gasto extra.** Un botón en Inicio que vale para la quincena que se está viendo. Solo se elige el día, dentro de ella:
si ya pasó, es un gasto normal de ese día; si no llega, queda apuntado y aparece en "Toca pagar". Lo de después ahora
también puede ser de los dos: la parte de la otra persona es una deuda que vence ese día, y si al pagar costó otra
cantidad, se corrige. Inicio lista los de esa quincena, cuándo se paga cada uno, y ahí se corrigen o se borran.

**Aspecto.** Cada pantalla abre con una portada verde de orilla a orilla con el número que importa. Cada línea lleva un
dibujo de su categoría con el color de su grupo. Bugambilia sigue siendo solo para actuar. Las tarjetas muestran qué tanto
del límite se usa. Análisis reparte cada mes con los mismos cuatro colores y ordena las categorías de mayor a menor.

## 15. Cuentas exactas entre los dos (revisión final, 16 de diciembre de 2026)

La revisión encontró casos poco comunes pero normales en los que las cuentas no cuadraban: cuando algo costaba otra
cantidad, cambiaba, se quitaba o se deshacía después de que la otra persona ya había dado su parte. Regla única: **en
cada gasto de los dos, lo que da quien no lo paga, más lo que debe o se le debe, es siempre su parte de lo que costó.**
Donde esta sección contradiga a las anteriores, manda esta.

- **Devolución.** Si alguien dio de más, la otra persona le debe la diferencia: "Devolución de Luz". Sale en Nosotros y la
  confirma quien la recibe. No baja lo libre de quien la debe, porque ese dinero no era suyo; al confirmarla, le sube a
  quien la recibe. Cada deuda que viene de un fijo o crédito guarda de cuál y de qué quincena (`item_id`,
  `covers_period_date`), y por eso solo se apunta la diferencia.
- **Cambiar el precio** de algo que se repite no cambia lo que ya se pagó o se dio.
- **Cambiar de quién es, quién lo paga o qué día toca** algo de los dos cierra el anterior, con su historia, y empieza uno nuevo desde la primera quincena
  sin pagar. Si hay un pago a medias, vencido o adelantado, primero hay que terminarlo o deshacerlo.
- **Quitar una compra** deja a la otra persona debiendo su parte de lo que sí se pagó. Si ya había dado más, se le devuelve.
- **Deshacer** no se permite si algo posterior cuenta con ese movimiento; dice cuál deshacer primero. Si lo hizo la otra
  persona, dice que ya no se puede desde ahí, sin decir qué fue.
- **Regresar y volver a encender.** `supabase/regresar-034.sql` apaga la app nueva y `supabase/encender-034.sql` la vuelve a
  encender. Ninguno toca los datos.

Una prueba hace acciones al azar de las dos personas, paga y salda todo, y comprueba que cada quien puso justo lo que le
tocaba (`nueva/pruebas/base/conservacion.test.ts`).
