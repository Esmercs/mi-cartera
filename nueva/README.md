# Nuestra Quincena

La app nueva de Lalo y Ale. Usa la misma base que la app de la carpeta raíz; las migraciones
están en `../supabase/migrations`. El diseño y el plan están en `../docs/superpowers`.

| Comando | Qué hace |
|---|---|
| `npm run dev` | La abre en http://localhost:3100 |
| `npm run prueba` | Cálculos y funciones de la base, contra un Postgres local |
| `npm run prueba:pantallas` | Pantallas, con datos inventados |
| `npm run tipos` | Revisa los tipos |

Las pruebas nunca usan la base real. Necesitan Postgres 16 corriendo en la computadora.

Cada prueba crea su base (`nq_prueba_…`) y la borra al terminar. Queda una plantilla
(`nq_plantilla_…`) para que la siguiente corrida sea rápida; se puede borrar sin problema.
