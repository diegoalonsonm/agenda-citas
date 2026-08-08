-- ============================================================================
-- 001_schema.sql
-- Esquema completo del MVP para el Planificador de Citas.
-- Incluye las tablas definidas en planning/plan.md §5 + adiciones del MVP:
--   - tabla mensajes (historial de conversaciones)
--   - conversaciones: telegram_chat_id, estado_flujo, datos_temporales
--
-- Ejecutar en el SQL Editor de Supabase o vía psql/psql connection.
-- Reentrante: usa IF NOT EXISTS / DROP IF EXISTS donde aplica.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. Extensiones
-- ----------------------------------------------------------------------------
create extension if not exists "pgcrypto";   -- gen_random_uuid()
create extension if not exists "uuid-ossp";  -- por compatibilidad futura

-- ----------------------------------------------------------------------------
-- 1. Enums
-- ----------------------------------------------------------------------------
do $$ begin
  create type periodo_cita as enum ('manana', 'tarde', 'tarde_noche', 'noche');
exception when duplicate_object then null; end $$;

do $$ begin
  create type estado_cita as enum (
    'pendiente_confirmacion',
    'confirmada',
    'cancelada',
    'completada',
    'no_asistio'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type emisor_mensaje as enum ('paciente', 'doctora', 'bot');
exception when duplicate_object then null; end $$;

-- ----------------------------------------------------------------------------
-- 2. Tabla: pacientes
-- ----------------------------------------------------------------------------
create table if not exists public.pacientes (
  id          uuid primary key default gen_random_uuid(),
  cedula      varchar(20) not null unique,
  nombre      varchar(200) not null,
  telefono    varchar(30),
  creado_en   timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 3. Tabla: tratamientos
-- ----------------------------------------------------------------------------
create table if not exists public.tratamientos (
  id               uuid primary key default gen_random_uuid(),
  nombre           varchar(200) not null unique,
  duracion_minutos integer not null check (duracion_minutos > 0),
  activo           boolean not null default true,
  creado_en        timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 4. Tabla: horario_clinica
--    dia_semana: 1=lunes ... 7=domingo  (ISO 8601)
-- ----------------------------------------------------------------------------
create table if not exists public.horario_clinica (
  id             uuid primary key default gen_random_uuid(),
  dia_semana     integer not null check (dia_semana between 1 and 7),
  hora_apertura time not null,
  hora_cierre    time not null,
  capacidad_max  integer not null check (capacidad_max between 1 and 4),
  activo         boolean not null default true
);

create unique index if not exists uq_horario_clinica_dia
  on public.horario_clinica (dia_semana);

-- ----------------------------------------------------------------------------
-- 5. Tabla: bloqueos
-- ----------------------------------------------------------------------------
create table if not exists public.bloqueos (
  id                uuid primary key default gen_random_uuid(),
  fecha             date not null,
  hora_inicio       time,  -- null = bloqueo todo el día
  hora_fin          time,  -- null = bloqueo todo el día
  salas_bloqueadas  integer not null default 1
                    check (salas_bloqueadas between 1 and 4),
  motivo            varchar(300),
  creado_en         timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 6. Tabla: conversaciones
--    Una conversación se identifica por el telegram_chat_id del paciente
--    (único por paciente en el MVP).
-- ----------------------------------------------------------------------------
create table if not exists public.conversaciones (
  id                 uuid primary key default gen_random_uuid(),
  paciente_id        uuid references public.pacientes(id) on delete set null,
  telegram_chat_id   bigint unique,
  bot_activo         boolean not null default true,
  estado_flujo       varchar(40) not null default 'onboarding',
  datos_temporales   jsonb,
  ultimo_mensaje     timestamptz,
  creado_en          timestamptz not null default now()
);

comment on column public.conversaciones.estado_flujo is
  'Estado del flujo del bot. Valores: onboarding, registrando_nombre, registrando_telefono, menu, ag_servicio, ag_fecha, ag_slot, ag_confirmacion, esperando_profesional, idle.';

-- ----------------------------------------------------------------------------
-- 7. Tabla: citas
-- ----------------------------------------------------------------------------
create table if not exists public.citas (
  id                 uuid primary key default gen_random_uuid(),
  paciente_id       uuid not null references public.pacientes(id) on delete restrict,
  tratamiento_id    uuid not null references public.tratamientos(id) on delete restrict,
  fecha_hora_utc    timestamptz not null,
  fecha_hora_cr     timestamp not null,   -- UTC-6 (Costa Rica), referencia
  periodo           periodo_cita not null,
  estado            estado_cita not null default 'pendiente_confirmacion',
  recordatorio_enviado boolean not null default false,
  bot_origen        boolean not null default false,
  creado_en         timestamptz not null default now()
);

create index if not exists idx_citas_fecha_cr     on public.citas (fecha_hora_cr);
create index if not exists idx_citas_estado       on public.citas (estado);
create index if not exists idx_citas_paciente     on public.citas (paciente_id);
create index if not exists idx_citas_tratamiento  on public.citas (tratamiento_id);

-- ----------------------------------------------------------------------------
-- 8. Tabla: mensajes  (historial completo de cada conversación)
-- ----------------------------------------------------------------------------
create table if not exists public.mensajes (
  id                   uuid primary key default gen_random_uuid(),
  conversacion_id      uuid not null references public.conversaciones(id) on delete cascade,
  emisor               emisor_mensaje not null,
  texto                text not null,
  telegram_message_id bigint,
  creado_en            timestamptz not null default now()
);

create index if not exists idx_mensajes_conversacion on public.mensajes (conversacion_id, creado_en);

-- ----------------------------------------------------------------------------
-- 9. Tabla: empleados  (login del panel, futura auth)
-- ----------------------------------------------------------------------------
create table if not exists public.empleados (
  id             uuid primary key default gen_random_uuid(),
  nombre         varchar(200) not null,
  apellido       varchar(200),
  puesto         varchar(100),
  estado         varchar(20) not null default 'activo',
  nombre_usuario varchar(100) not null unique,
  contrasena     varchar(300) not null,  -- bcrypt hash
  correo         varchar(200),
  cedula         varchar(20),
  creado_en      timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 10. (Reservado para triggers de auditoría. En V1 el panel no usa updated_at;
-- las tablas solo llevan `creado_en`. Si se añaden en el futuro triggers de
-- actualización, definir aquí.)
-- ----------------------------------------------------------------------------

-- ============================================================================
-- Fin del script.
-- ============================================================================