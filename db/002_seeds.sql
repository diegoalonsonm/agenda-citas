-- ============================================================================
-- 002_seeds.sql
-- Datos semilla para el MVP.
--
-- Genera:
--   - 5 pacientes (María Pérez Demo es la paciente principal de la demo)
--   - 3 tratamientos (60, 45, 30 min)
--   - horario_clinica: lun–vie 08:00–18:00 cap 4 | sáb 09:00–13:00 cap 2 | dom cerrado
--   - 9 citas distribuidas en los próximos días, incluyendo un slot "lleno"
--     (4 electroterapias a las 14:00 el día +2 para demostrar capacidad saturada)
--
-- Reentrable: usa ON CONFLICT para pacientes/tratamientos/horario, y DELETE+INSERT
-- para citas (siempre relativas a now()).
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Pacientes
-- ----------------------------------------------------------------------------
insert into public.pacientes (cedula, nombre, telefono) values
  ('123456789', 'María Pérez Demo', '+50688888888'),
  ('111111111', 'Carlos Rojas',     '+50677777777'),
  ('222222222', 'Ana Salas',        '+50666666666'),
  ('333333333', 'Roberto Mora',     '+50655555555'),
  ('444444444', 'Luna Castro',      '+50644444444')
on conflict (cedula) do update set
  nombre   = excluded.nombre,
  telefono = excluded.telefono;

-- Conversación pre-existente de María (enrolada, idle). telegram_chat_id se
-- seteará automáticamente al primer mensaje de su cuenta de Telegram.
insert into public.conversaciones (paciente_id, bot_activo, estado_flujo, ultimo_mensaje)
select id, true, 'idle', now()
  from public.pacientes
 where cedula = '123456789'
on conflict do nothing;

-- ----------------------------------------------------------------------------
-- 2. Tratamientos
-- ----------------------------------------------------------------------------
insert into public.tratamientos (nombre, duracion_minutos, activo) values
  ('Evaluación inicial', 60, true),
  ('Sesión de terapia',  45, true),
  ('Electroterapia',      30, true)
on conflict (nombre) do update set
  duracion_minutos = excluded.duracion_minutos,
  activo           = excluded.activo;

-- ----------------------------------------------------------------------------
-- 3. Horario de la clínica
--    1=lunes ... 7=domingo
-- ----------------------------------------------------------------------------
insert into public.horario_clinica (dia_semana, hora_apertura, hora_cierre, capacidad_max, activo) values
  (1, '08:00', '18:00', 4, true),
  (2, '08:00', '18:00', 4, true),
  (3, '08:00', '18:00', 4, true),
  (4, '08:00', '18:00', 4, true),
  (5, '08:00', '18:00', 4, true),
  (6, '09:00', '13:00', 2, true),
  (7, '08:00', '18:00', 4, false)   -- domingo cerrado
on conflict (dia_semana) do update set
  hora_apertura = excluded.hora_apertura,
  hora_cierre   = excluded.hora_cierre,
  capacidad_max = excluded.capacidad_max,
  activo        = excluded.activo;

-- ----------------------------------------------------------------------------
-- 4. Citas
--    Estrategia idempotente: borra todas las citas de los pacientes semilla y
--    las vuelve a insertar con fechas siempre relativas a now() en CR.
-- ----------------------------------------------------------------------------
delete from public.citas
 where paciente_id in (
   select id from public.pacientes
    where cedula in ('123456789','111111111','222222222','333333333','444444444')
 );

-- Construye las fechas en CR local y convierte a UTC sin depender del TZ
-- de la sesión.
with base as (
  select date_trunc('day', now() at time zone 'America/Costa_Rica')::timestamp as cr_day
),
seed_rows as (
  select * from (values
    -- (cedula,           tratamiento,         dias, hora_cr,  periodo,        estado)
    ('123456789',        'Evaluación inicial', -1, '09:00', 'manana',      'completada'),
    ('222222222',        'Sesión de terapia',   0, '15:00', 'tarde',       'confirmada'),
    ('333333333',        'Electroterapia',      1, '10:00', 'manana',      'confirmada'),
    ('111111111',        'Electroterapia',      2, '14:00', 'tarde',       'confirmada'),
    ('222222222',        'Electroterapia',      2, '14:00', 'tarde',       'confirmada'),
    ('333333333',        'Electroterapia',      2, '14:00', 'tarde',       'confirmada'),
    ('444444444',        'Electroterapia',      2, '14:00', 'tarde',       'confirmada'),
    ('123456789',        'Sesión de terapia',   2, '16:30', 'tarde_noche', 'confirmada'),
    ('444444444',        'Evaluación inicial',  3, '09:00', 'manana',      'confirmada')
  ) as v(cedula, tratamiento, dias, hora_cr, periodo, estado)
),
calc as (
  select
    s.cedula, s.tratamiento, s.periodo, s.estado,
    b.cr_day + (s.dias || ' days')::interval + s.hora_cr::time as cr_local
  from seed_rows s
  cross join base b
)
insert into public.citas (
  paciente_id, tratamiento_id,
  fecha_hora_utc, fecha_hora_cr,
  periodo, estado, bot_origen
)
select
  p.id,
  t.id,
  c.cr_local at time zone 'America/Costa_Rica',   -- timestamptz UTC de la instantánea CR local
  c.cr_local,                                       -- timestamp (sin tz) representando la hora CR local
  c.periodo::public.periodo_cita,
  c.estado::public.estado_cita,
  false
  from calc c
  join public.pacientes p     on p.cedula = c.cedula
  join public.tratamientos t  on t.nombre = c.tratamiento;

-- ----------------------------------------------------------------------------
-- 5. Empleado (login del panel — fuera de alcance del MVP, peroejemplificado)
--    La contraseña es un placeholder. Para el login real cuando se active el
--    panel, generar un hash bcrypt válido provisto por node bcrypt o por
--    una utilidad similar.
-- ----------------------------------------------------------------------------
insert into public.empleados (nombre, apellido, puesto, estado, nombre_usuario, contrasena, correo, cedula)
values ('Ana', 'López', 'doctora', 'activo', 'alopez',
        '$2a$10$placeholderplaceholderplaceholderplaceholderplaceholderplaceh',  -- placeholder hash bcrypt
        'ana@clinica.com', '999999999')
on conflict (nombre_usuario) do nothing;

commit;

-- ============================================================================
-- Verificación rápida (opcional, ejecutar aparte para inspeccionar):
-- ============================================================================
-- select to_char(c.fecha_hora_cr, 'YYYY-MM-DD HH24:MI') as hora_cr,
--        c.estado, c.periodo, c.bot_origen,
--        p.nombre as paciente, t.nombre as tratamiento
--   from public.citas c
--   join public.pacientes p    on p.id = c.paciente_id
--   join public.tratamientos t on t.id = c.tratamiento_id
--  order by c.fecha_hora_cr;
-- ============================================================================
-- Fin del script.
-- ============================================================================