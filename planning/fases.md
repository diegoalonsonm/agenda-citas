# Fases de Desarrollo — Planificador de Citas

### Fase 1 — Base de Datos
Construir la fundación sobre la que todo lo demás opera. Nada del sistema funciona correctamente sin esto resuelto primero.

- Diseño final del esquema en Supabase: tablas `pacientes`, `tratamientos`, `citas`, `conversaciones`, `horario_clinica`, `bloqueos`, `empleados`
- Definición de todos los estados de citas y enums
- Configuración de RLS (Row Level Security) en Supabase
- Datos de prueba: horario de la clínica, catálogo inicial de tratamientos, pacientes de ejemplo
- Validar que las consultas de disponibilidad (solapamiento + capacidad) funcionan correctamente antes de seguir

**Criterio de salida:** se pueden hacer consultas de disponibilidad contra la BD y devuelven resultados correctos.

---

### Fase 2 — Panel de Administración
Con la BD lista, construir el panel que la clínica usará desde el día uno, independientemente del bot.

**2a — Estructura base y calendario**
- Setup de Next.js con conexión a Supabase via Server Components
- Autenticación básica (login para la doctora)
- Vista de calendario en modo día / semana / mes con las citas existentes

**2b — Gestión de citas**
- Crear cita manual (con búsqueda de paciente por cédula y registro de paciente nuevo)
- Editar, cancelar y reagendar citas
- Agendar citas recurrentes

**2c — Administración del sistema**
- Gestión del catálogo de tratamientos (crear, editar, desactivar)
- Configuración del horario de atención
- Gestión de bloqueos (feriados, mantenimiento)
- Botón "Tomar control" y "Devolver al bot" por conversación (puede dejarse sin efecto real hasta que el bot exista, pero el flag en BD debe funcionar)

**Criterio de salida:** la doctora puede gestionar el 100% de las citas manualmente desde el panel sin tocar la BD directamente.

---

### Fase 3 — Bot de Mensajería
Con BD y panel funcionando, construir el bot sobre una base estable.

**3a — Flujo base en Telegram**
- Setup de N8N con trigger de mensajes entrantes de Telegram
- Identificación de paciente por cédula (existente o registro nuevo)
- Extracción de intención y datos con Gemini 2.5 Flash
- Contexto de fechas inyectado al LLM (día actual + mapeo de próximos días)
- Consulta de disponibilidad contra la BD
- Oferta de slots por periodo (mañana / tarde / tarde-noche / noche)
- Confirmación de datos con el paciente antes de persistir
- Persistencia de la cita y respuesta de confirmación

**3b — Manejo de estados y conflictos**
- Reservas temporales con TTL de 30 minutos
- Job de limpieza de reservas expiradas
- Respuesta al paciente cuando no hay disponibilidad + oferta de alternativas
- Lectura del flag `bot_activo` al inicio de cada flujo (si es false, el bot no responde)

**3c — Funcionalidades adicionales**
- Cancelación y reagendamiento de citas por mensaje
- RAG con información básica de la clínica para preguntas frecuentes
- Escalación a la doctora cuando la consulta está fuera del alcance
- Recordatorios automáticos via Schedule Trigger en N8N

**3d — Migración a WhatsApp**
- Gestión del proveedor BSP (Twilio, 360dialog u otro)
- Aprobación de plantillas de mensajes en Meta para recordatorios
- Pruebas con el número empresarial de la clínica
- Validación del flujo completo en producción

**Criterio de salida:** un paciente puede agendar, cancelar y reagendar una cita completamente por WhatsApp sin intervención de la doctora, y la cita aparece correctamente en el panel.

---

### Orden de dependencias

```
Fase 1 (BD)
    └── Fase 2a (calendario)
            └── Fase 2b (gestión de citas)
                    └── Fase 2c (administración)
                            └── Fase 3a (bot base - Telegram)
                                    └── Fase 3b (estados y conflictos)
                                            └── Fase 3c (funcionalidades adicionales)
                                                        └── Fase 3d (migración WhatsApp)
```

Las fases 2a, 2b y 2c pueden solaparse parcialmente. Las subfases del bot son estrictamente secuenciales.