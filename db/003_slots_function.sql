-- ============================================================================
-- 003_slots_function.sql
-- Función Postgres `slots_disponibles(tratamiento_id, fecha)` que retorna los
-- slots válidos de un día junto con su capacidad efectiva y citas solapadas,
-- aplicando la lógica de horario_clinica + bloqueos + solapamiento real
-- (definida en planning/plan.md §5).
--
-- Firma:
--   public.slots_disponibles(p_tratamiento_id uuid, p_fecha date)
--     returns table (
--       slot_hora           time,
--       slot_fin            time,
--       periodo             periodo_cita,
--       capacidad_efectiva  integer,
--       citas_solapadas     integer,
--       disponible          boolean
--     )
--
-- Implementación en SQL puro (set-returning) usando generate_series.
-- Granularidad: slot step = 30 minutos. La duración del slot = duración del
-- tratamiento.
-- ============================================================================

create or replace function public.slots_disponibles(
  p_tratamiento_id uuid,
  p_fecha          date
)
returns table (
  slot_hora           time,
  slot_fin            time,
  periodo             periodo_cita,
  capacidad_efectiva  integer,
  citas_solapadas     integer,
  disponible          boolean
)
language sql
as $$
  with
  -- 1. Horario de la clínica para ese día (ISO dow: 1=lunes ... 7=domingo)
  hc as (
    select hora_apertura, hora_cierre, capacidad_max
      from public.horario_clinica
     where dia_semana = extract(isodow from p_fecha)::int
       and activo = true
  ),
  -- 2. Tratamiento (duración y validez)
  tr as (
    select duracion_minutos
      from public.tratamientos
     where id = p_tratamiento_id
       and activo = true
  ),
  -- 3. Bloqueo total del día → si existe, no se devuelve nada
  bloqueo_total as (
    select 1 from public.bloqueos
     where fecha = p_fecha
       and hora_inicio is null
       and hora_fin   is null
  ),
  -- 4. Generación de slots cada 30 minutos desde la apertura hasta que
  --    el final del slot exceda el cierre. Usamos un offset en minutos
  --    desde la apertura (0, 30, 60, ...) y lo cortamos cuando la hora + offset
  --    + duración > cierre.
  slot_offsets as (
    select n * 30 as offset_min
      from generate_series(0, 23 * 60) n   -- 23h*60min/30step = suficiente
     where n * 30 < (24 * 60)              -- tope de seguridad
  ),
  slots as (
    select
      (hc.hora_apertura + so.offset_min * interval '1 minute')::time         as slot_hora,
      (hc.hora_apertura + so.offset_min * interval '1 minute'
         + tr.duracion_minutos * interval '1 minute')::time                   as slot_fin,
      hc.capacidad_max,
      tr.duracion_minutos
      from hc
     cross join tr
     cross join slot_offsets so
     where (hc.hora_apertura + so.offset_min * interval '1 minute'
              + tr.duracion_minutos * interval '1 minute')::time <= hc.hora_cierre
  ),
  -- 5. Salas bloqueadas que se solapan con cada slot
  bloqueos_slot as (
    select s.slot_hora, s.slot_fin,
           coalesce(sum(b.salas_bloqueadas), 0) as salas_bloqueadas
      from slots s
      left join public.bloqueos b
        on b.fecha = p_fecha
       and b.hora_inicio is not null
       and b.hora_fin   is not null
       and s.slot_hora    < b.hora_fin
       and s.slot_fin     > b.hora_inicio
     group by s.slot_hora, s.slot_fin
  ),
  -- 6. Citas solapadas (confirmadas o pendientes) que se solapan con el slot
  citas_del_dia as (
    select c.id,
           c.fecha_hora_cr::time as cita_inicio,
           (c.fecha_hora_cr::time
             + ct.duracion_minutos * interval '1 minute')::time as cita_fin
      from public.citas c
      join public.tratamientos ct on ct.id = c.tratamiento_id
     where c.fecha_hora_cr::date = p_fecha
       and c.estado in ('confirmada', 'pendiente_confirmacion')
  ),
  citas_slot as (
    select s.slot_hora, s.slot_fin,
           count(cd.id) as citas_solapadas
      from slots s
      left join citas_del_dia cd
        on cd.cita_inicio < s.slot_fin
       and cd.cita_fin    > s.slot_hora
     group by s.slot_hora, s.slot_fin
  )
  -- 7. Unión final: calcula capacidad efectiva, periodo y disponibilidad
  select
    s.slot_hora,
    s.slot_fin,
    case
      when s.slot_hora <  time '11:00' then 'manana'::periodo_cita
      when s.slot_hora <  time '16:00' then 'tarde'::periodo_cita
      when s.slot_hora <  time '18:00' then 'tarde_noche'::periodo_cita
      else                                   'noche'::periodo_cita
    end as periodo,
    greatest(s.capacidad_max - bs.salas_bloqueadas, 0) as capacidad_efectiva,
    cs.citas_solapadas as citas_solapadas,
    (cs.citas_solapadas < greatest(s.capacidad_max - bs.salas_bloqueadas, 0)) as disponible
    from slots s
    join bloqueos_slot bs on bs.slot_hora = s.slot_hora and bs.slot_fin = s.slot_fin
    join citas_slot    cs on cs.slot_hora = s.slot_hora and cs.slot_fin = s.slot_fin
    -- Si hay bloqueo total del día, devolvemos 0 filas.
    where not exists (select 1 from bloqueo_total)
    order by s.slot_hora;
$$;

-- Permisos: cualquier rol autenticado puede ejecutarla (RLS desactivada en MVP).
grant execute on function public.slots_disponibles(uuid, date) to anon, authenticated;

-- ============================================================================
-- Tests rápidos (descomentar y ejecutar para validar):
-- ============================================================================
-- select to_char(slot_hora, 'HH24:MI') || '-' || to_char(slot_fin, 'HH24:MI') as hora,
--        periodo,
--        capacidad_efectiva as cap,
--        citas_solapadas    as sol,
--        disponible         as disp
--   from public.slots_disponibles(
--          (select id from public.tratamientos where nombre = 'Electroterapia'),
--          (now() at time zone 'America/Costa_Rica')::date + 2
--        )
--  order by slot_hora;
--
-- Resultado esperado: en el día +2 con 4 electroterapias a las 14:00, el slot
-- 14:00-14:30 muestra `sol=4, cap=4, disp=false` (capacidad saturada) y el
-- slot 14:30 (siguiente) debería mostrar sol=0 y `disp=true` (electroterapia
-- 30 min, hecho a las 14:00 termina 14:30, sin solapar con 14:30).
-- ============================================================================
-- Fin del script.
-- ============================================================================