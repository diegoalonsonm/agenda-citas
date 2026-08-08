# Citas — Demo MVP

Vistas web del sistema de citas. Muestra las próximas citas agendadas, ya sea por
el bot de Telegram (n8n) o de forma manual. Se actualiza cada 30 segundos.

## Stack

- Next.js 14 (App Router) + Server Components
- Supabase (PostgreSQL) — vía `@supabase/supabase-js`
- TailwindCSS

## Setup

```bash
cd web
cp .env.local.example .env.local
# Edita .env.local con SUPABASE_URL y SUPABASE_KEY
npm install
npm run dev
```

Abre http://localhost:3000.

## Variables de entorno

| Variable | Descripción |
|---|---|
| `SUPABASE_URL` | URL del proyecto Supabase. Default: `https://pygaukpeqlistxuiqctq.supabase.co` |
| `SUPABASE_KEY` | `service_role` key (RLS desactivada en el MVP). También sirve la anon key. |

## Qué muestra esta vista

Solo muestra las citas con estado `confirmada` o `pendiente_confirmacion` y con
`fecha_hora_utc >= now()`, ordenadas ascendentemente. Las citas del pasado (ya
completadas o canceladas) no aparecen en esta vista.

La columna **Origen** indica si la cita fue agendada por el bot (`Bot`) o de forma
manual en el panel (`Manual`).

## Pruebas locales

Una vez que el bot confirme una cita nueva por Telegram, abre esta página y
deberías ver la cita aparecer en hasta 30 segundos.