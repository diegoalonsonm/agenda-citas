# Planificador de Citas — Clínica de Fisioterapia

> Documento de requerimientos, decisiones de arquitectura y análisis de riesgos.  

---

## 1. Objetivo

Desarrollar un sistema de agendamiento de citas para una clínica de fisioterapia compuesto por dos partes principales:

1. **Bot de mensajería:** automatiza la recepción y agendamiento de citas a través de WhatsApp, liberando a la encargada de revisar mensajes manualmente.
2. **Panel de administración:** permite visualizar el calendario de citas y gestionar todo de forma manual, como complemento al bot.

El objetivo central es reducir la carga administrativa para que la doctora pueda enfocarse completamente en atender pacientes.

---

## 2. Componentes del Sistema

### 2.1 Bot de Mensajería
- Recibe mensajes de pacientes vía WhatsApp (Telegram durante pruebas)
- Usa un LLM para extraer información clave: nombre, cédula, tratamiento, fecha y hora
- Consulta disponibilidad en tiempo real antes de confirmar
- Confirma los datos con el paciente antes de persistir la cita
- Envía recordatorios automáticos (día anterior y horas antes de la cita)
- Responde preguntas frecuentes mediante RAG con información verificada por la doctora
- Escala a la doctora cuando la consulta está fuera del alcance del RAG
- Puede ser desactivado por conversación individual para que la doctora tome control manual

### 2.2 Base de Datos
- Almacena citas, pacientes, tratamientos y disponibilidad
- Gestiona estados de citas y reservas temporales
- Registra el flag de control del bot por conversación

### 2.3 Panel de Administración (Frontend)
- Visualización de calendario en vista día / semana / mes
- Creación manual de citas (equivalente funcional al bot)
- Registro de pacientes nuevos
- Edición, cancelación y reagendamiento de citas
- Agendamiento de citas recurrentes
- Botón "Tomar control" por conversación: desactiva el bot para ese paciente y notifica a la doctora
- Botón "Devolver al bot": reactiva el bot para esa conversación
- El panel **no** es una interfaz de mensajería; cuando la doctora toma control, responde directamente desde la app de WhatsApp Business en su teléfono

---

## 3. Stack Tecnológico

| Componente | Tecnología | Notas |
|---|---|---|
| Base de datos | PostgreSQL vía Supabase | |
| Bot | N8N (V1) | Python para versiones futuras si se requiere más control |
| Frontend | Next.js con Server Components | Conexión a Supabase directamente desde Server Components; sin API Express separada en V1 |
| LLM | Gemini 2.5 Flash | Gemma en modelo local es objetivo futuro, fuera de scope de V1 |
| Mensajería (pruebas) | Telegram | |
| Mensajería (producción) | WhatsApp Business API | Ver sección de riesgos |
| Recordatorios scheduler | N8N (Schedule Trigger) | |

---

## 4. Flujos Principales

### 4.1 Flujo de Agendamiento por Bot

1. Paciente envía mensaje
2. Bot verifica si el paciente existe en BD por número de teléfono o cédula
   - Si no existe: inicia flujo de registro (nombre, cédula, teléfono)
   - Si existe: continúa con agendamiento
3. Bot extrae intención y datos del mensaje usando LLM
4. Bot recibe contexto de fecha actual con el mapeo de días de la semana:
   ```
   DIA_ACTUAL: [fecha completa]
   PROXIMO_LUNES: [fecha]
   PROXIMO_MARTES: [fecha]
   ... y así para todos los días
   ```
5. Si el paciente indica un periodo general (mañana, tarde, noche), el bot consulta disponibilidad de ese periodo y ofrece slots específicos disponibles:
   - Mañana: 8:00–11:00
   - Tarde: 11:01–16:00
   - Tarde-noche: 16:01–18:00
   - Noche: 18:01 en adelante
6. Paciente selecciona hora exacta
7. Bot crea reserva temporal (TTL: 30 minutos) sobre ese slot
8. Bot confirma datos completos con el paciente:
   - Nombre completo
   - Cédula
   - Tratamiento
   - Fecha completa (ej: martes 20 de mayo a las 2:00pm)
9. Paciente confirma
10. Bot persiste la cita y libera la reserva temporal
11. Bot envía confirmación final al paciente

### 4.2 Flujo de Reserva Temporal y Conflictos

- Antes de crear una reserva, el bot verifica disponibilidad contando citas solapadas (confirmadas + pendientes) contra la capacidad efectiva del momento
- Si `citas_solapadas < capacidad_efectiva` (máx 4 salas): el slot está disponible y se crea la reserva temporal
- Si `citas_solapadas >= capacidad_efectiva`: el slot está lleno, el bot informa al paciente y ofrece alternativas en el mismo periodo
- La reserva temporal expira automáticamente a los **30 minutos** si no se confirma
- Un job en N8N revisa periódicamente y libera reservas expiradas
- Las citas en estado `pendiente_confirmacion` cuentan como ocupadas para el cálculo de capacidad, evitando sobreventa de slots mientras hay conversaciones activas

### 4.3 Flujo de Recordatorios

- N8N ejecuta un Schedule Trigger que consulta citas del día siguiente y las horas siguientes
- Envía mensaje de recordatorio al número de WhatsApp del paciente
- Se registra en BD si el recordatorio fue enviado (para no duplicar)
- Configuración: recordatorio el día anterior y unas horas antes de la cita (horario exacto por definir con la clínica)

### 4.4 Flujo de Toma de Control Manual

1. Paciente hace una consulta que el bot escala o que la doctora quiere atender personalmente
2. Doctora desde el panel hace clic en "Tomar control" para esa conversación
3. El flag `bot_activo = false` se actualiza en BD para ese paciente
4. El bot deja de responder en esa conversación
5. Los mensajes entrantes del paciente siguen registrándose en BD
6. Doctora responde directamente desde la app de WhatsApp Business en su teléfono
7. Cuando termina, desde el panel hace clic en "Devolver al bot"
8. El flag vuelve a `bot_activo = true`

### 4.5 Flujo Manual desde el Panel (sin bot)

Para citas de pacientes que llaman por teléfono o no usan WhatsApp:

1. Doctora abre el panel y selecciona "Nueva cita"
2. Ingresa cédula del paciente
   - Si existe: se cargan sus datos automáticamente
   - Si no existe: se habilita formulario de registro de paciente nuevo (nombre, cédula, teléfono)
3. Selecciona tratamiento, fecha y hora
4. Guarda — la cita se persiste directamente en BD

### 4.6 Flujo RAG para Preguntas Frecuentes

1. Paciente hace una pregunta no relacionada con agendar una cita
2. Bot consulta base de conocimiento con información verificada por la doctora (precios, ubicación, servicios, etc.)
3. Si encuentra respuesta relevante: responde al paciente
4. Si la pregunta está fuera del alcance del RAG: responde que no puede ayudar con ese tema y le da el contacto directo de la clínica para que la doctora atienda la consulta

---

## 5. Modelo de Datos

### Tabla: `pacientes`
| Campo | Tipo | Notas |
|---|---|---|
| id | UUID | PK |
| cedula | VARCHAR | Identificador principal |
| nombre | VARCHAR | |
| telefono | VARCHAR | Número de WhatsApp |
| creado_en | TIMESTAMP | |

### Tabla: `tratamientos`
| Campo | Tipo | Notas |
|---|---|---|
| id | UUID | PK |
| nombre | VARCHAR | |
| duracion_minutos | INTEGER | Define el tamaño del slot |
| activo | BOOLEAN | Para desactivar sin eliminar |

### Tabla: `citas`
| Campo | Tipo | Notas |
|---|---|---|
| id | UUID | PK |
| paciente_id | UUID | FK → pacientes |
| tratamiento_id | UUID | FK → tratamientos |
| fecha_hora_utc | TIMESTAMP | Almacenado en UTC |
| fecha_hora_cr | TIMESTAMP | UTC-6, para referencia y consultas locales |
| periodo | ENUM | mañana / tarde / tarde-noche / noche |
| estado | ENUM | Ver estados abajo |
| recordatorio_enviado | BOOLEAN | |
| bot_origen | BOOLEAN | true si fue agendada por bot, false si fue manual |
| creado_en | TIMESTAMP | |

**Estados de una cita:**
- `pendiente_confirmacion` — reserva temporal, expira en 30 min
- `confirmada`
- `cancelada`
- `completada`
- `no_asistio`

### Tabla: `conversaciones`
| Campo | Tipo | Notas |
|---|---|---|
| id | UUID | PK |
| paciente_id | UUID | FK → pacientes |
| bot_activo | BOOLEAN | Flag de control manual |
| ultimo_mensaje | TIMESTAMP | |

### Tabla: `horario_clinica`
| Campo | Tipo | Notas |
|---|---|---|
| id | UUID | PK |
| dia_semana | INTEGER | 1 = lunes, 7 = domingo |
| hora_apertura | TIME | ej: 08:00 |
| hora_cierre | TIME | ej: 18:00 |
| capacidad_max | INTEGER | Número de salas disponibles ese día (máx: 4) |
| activo | BOOLEAN | Para días que no hay atención |

El campo `capacidad_max` permite reducir la capacidad de un día específico sin afectar los demás (ej: si una sala está en mantenimiento).

### Tabla: `bloqueos`
| Campo | Tipo | Notas |
|---|---|---|
| id | UUID | PK |
| fecha | DATE | |
| hora_inicio | TIME | null = todo el día |
| hora_fin | TIME | null = todo el día |
| salas_bloqueadas | INTEGER | Cuántas salas afecta (1–4) |
| motivo | VARCHAR | ej: feriado, mantenimiento |

El campo `salas_bloqueadas` permite bloqueos parciales. Si solo una sala está fuera de servicio, la capacidad efectiva se reduce en 1 sin cerrar el día completo.

### Tabla: `empleados`
| Campo | Tipo | Notas |
|---|---|---|
| id | UUID | PK |
| nombre | VARCHAR | |
| apellido | VARCHAR | |
| puesto | VARCHAR | ej: doctora, recepcionista |
| estado | VARCHAR | activo / inactivo |
| nombre_usuario | VARCHAR | Único, para login en el panel |
| contraseña | VARCHAR | Hasheada con bcrypt |
| correo | VARCHAR | |
| cedula | VARCHAR | |
| creado_en | TIMESTAMP | |

### Lógica de disponibilidad

Un slot es válido si cumple todas estas condiciones:

```
1. El día y hora están dentro del horario_clinica (activo = true)
2. No existe un bloqueo que cubra ese momento de forma total
3. La capacidad efectiva aún no está llena:

   capacidad_efectiva = capacidad_max - salas_bloqueadas (en ese momento)

   citas_solapadas = COUNT de citas con estado (confirmada | pendiente_confirmacion)
                     donde el rango [hora_inicio, hora_inicio + duracion_tratamiento]
                     se solapa con el slot solicitado

   disponible = citas_solapadas < capacidad_efectiva
```

**Cálculo de solapamiento correcto** (no comparar solo hora de inicio):
```
Dos citas se solapan si:
  inicio_nueva < fin_existente
  Y
  fin_nueva > inicio_existente

Donde fin = inicio + duracion_tratamiento
```

Esto cubre casos como una cita de 60 min a las 3:00pm que solapa con una nueva cita a las 3:30pm, aunque no empiecen a la misma hora.

---

## 6. Decisiones Técnicas Cerradas

| Decisión | Resolución |
|---|---|
| Bot V1 | N8N |
| Frontend → BD | Server Components de Next.js, sin API Express en V1 |
| API Express | Solo si surge un segundo consumidor (ej: app móvil); fuera de scope V1 |
| Identificación de paciente | Por cédula (a confirmar con la clínica) |
| Modelo de capacidad | Capacidad por slot; máximo 4 citas simultáneas (4 salas equivalentes) |
| Conflictos de slots simultáneos | Slot con `citas_solapadas >= capacidad_efectiva` = no disponible |
| TTL de reserva temporal | 30 minutos |
| Zona horaria | UTC en BD + campo UTC-6 para Costa Rica |
| Modelo LLM | Gemini 2.5 Flash |
| Recordatorios | Dentro del scope de V1, via N8N scheduler |
| Catálogo de tratamientos | Tabla en BD, editable desde el panel |
| Autenticación V1 | Login básico con usuario/contraseña (bcrypt), sin RBAC |
| Fuera de scope V1 | Modelo local (Gemma), API Express, sistema de colas complejas, RBAC |

---

## 7. Riesgos y Puntos Pendientes

### 🔴 Críticos

**WhatsApp Business API**
La migración de Telegram a WhatsApp no es trivial:
- Requiere aprobación de Meta (puede tomar semanas)
- Requiere un BSP (Business Solution Provider) como Twilio o 360dialog, con costos mensuales
- Los mensajes iniciados por el negocio (como recordatorios) requieren plantillas aprobadas por Meta
- El número empresarial no puede usarse simultáneamente en la app normal de WhatsApp
- Si la clínica usa actualmente ese número, la migración puede ser disruptiva

**Acción:** Investigar requisitos y costos de WhatsApp Business API antes del inicio del desarrollo. Definir proveedor BSP.

---

**Regulación de datos de salud en Costa Rica**
La clínica maneja datos personales y de salud (cédulas, tratamientos, historial de citas). Aplica la **Ley 8968 — Ley de Protección de la Persona frente al Tratamiento de sus Datos Personales**.

Puntos críticos:
- Consentimiento explícito del paciente para almacenar sus datos
- El paciente tiene derecho a solicitar eliminación de sus datos
- Los datos de salud son categoría especial con protecciones adicionales
- Supabase en nube (servidores en AWS us-east por defecto) puede ser punto de discusión legal

**Acción:** Consultar con la clínica y revisar la ley antes del lanzamiento. No es bloqueador para la demo, pero debe resolverse antes de producción.

---

### 🟡 Medios

**Roles y permisos del panel**
Pendiente definir con la clínica: ¿solo la doctora tiene acceso, o también recepcionista u otros? Afecta el diseño del sistema de autenticación.

**Mecanismo de escalación del RAG**
Cuando el bot no puede resolver una consulta, le da al paciente el contacto directo de la clínica. Definir con la clínica cuál es ese contacto (teléfono, correo, etc.).

**Horario de atención**
El bot necesita saber el horario de la clínica para no ofrecer slots fuera de horario. Por definir con la clínica y almacenar en BD o configuración.

**Horario exacto de recordatorios**
Por definir con la clínica: ¿con cuántas horas de anticipación se envía el recordatorio del día?

**Capacidad y equipamiento de salas**
Por confirmar con la clínica: ¿las 4 salas son equivalentes o alguna tiene equipamiento especial que restrinja qué tratamientos pueden hacerse ahí? Si hay salas especializadas, el modelo de capacidad genérica no es suficiente y se necesitará asignación por tipo de sala en una versión futura.

---

### 🟢 Menores

- Autenticación del panel: login con credenciales, alcance por definir con la clínica
- Ambientes separados: dev / staging / producción
- Manejo de alucinaciones del LLM: la confirmación obligatoria de datos antes de persistir mitiga este riesgo, pero el mensaje de confirmación siempre debe mostrar la fecha completa y explícita (no solo el día de la semana)

---

## 8. Fuera de Scope — V1

Los siguientes puntos están identificados pero no serán desarrollados en la primera versión:

- Modelo LLM local (Gemma u otro)
- Bot con Python (reemplazo de N8N)
- API Express separada
- Sistema de colas complejas para concurrencia alta
- App móvil

---

## 9. Canales de Prueba vs Producción

| Ambiente | Canal de mensajería | LLM |
|---|---|---|
| Pruebas / Demo | Telegram | Gemini 2.5 Flash |
| Producción | WhatsApp Business API | Gemini 2.5 Flash |

---