# Bot de Citas en Telegram (n8n)

Workflows de n8n para el MVP del sistema de agendamiento de citas de la **Clínica de Fisioterapia**.

## Archivos

| Archivo | Qué es |
|---|---|
| `w1_handler.js` | Código JavaScript del Code node (lógica completa del bot) |
| `w1_workflow.json` | Workflow de n8n listo para importar (incluye `w1_handler.js` embebido) |
| `build_workflow.mjs` | Script que regenera `w1_workflow.json` a partir de `w1_handler.js` |

> Modifica `w1_handler.js` y luego corre `node build_workflow.mjs` para regenerar el
> workflow con el código actualizado. Importa el `.json` resultante en n8n.

## Requisitos

1. **Supabase** con el esquema creado (ver `../db/`) y los datos semilla cargados.
2. **Telegram Bot Token** — crear un bot con [@BotFather](https://t.me/BotFather).
3. **Chat ID de la doctora** — un chat privado entre la doctora y el bot (ver §3 abajo).
4. **Ollama** corriendo localmente con el modelo `llama3.2:latest`.
5. **n8n** (≥ 1.40 recomendado) accesible, con el Code node habilitado (es decir, no en
   modo estricto Code-disabled).

## 1. Esquema de base de datos (Supabase)

En Supabase, abre el **SQL Editor** y ejecuta en orden:

```text
db/001_schema.sql
db/002_seeds.sql
db/003_slots_function.sql
```

Verifica con la query sugerida al final de `003_slots_function.sql`. Debes ver los
slots del día "+2" con el slot 14:00 saturado (`disponible=false`).

## 2. Credenciales y variables a reemplazar

Edita `w1_handler.js` y reemplaza estos placeholders al inicio del archivo:

```js
const SUPABASE_URL             = 'https://pygaukpeqlistxuiqctq.supabase.co';
const SUPABASE_KEY             = 'REEMPLAZAR_CON_SUPABASE_SERVICE_ROLE_KEY';
const TELEGRAM_BOT_TOKEN       = 'REEMPLAZAR_CON_TELEGRAM_BOT_TOKEN';
const DOCTORA_TELEGRAM_CHAT_ID = 'REEMPLAZAR_CON_CHAT_ID_NUMERICO_DE_LA_DOCTORA';
const OLLAMA_URL               = 'http://localhost:11434/v1/chat/completions';
const OLLAMA_MODEL             = 'llama3.2:latest';
```

| Placeholder | Cómo obtenerlo |
|---|---|
| `SUPABASE_KEY` | Supabase → Project Settings → API → **service_role** key (no la anon). |
| `TELEGRAM_BOT_TOKEN` | [@BotFather](https://t.me/BotFather) → /newbot. |
| `DOCTORA_TELEGRAM_CHAT_ID` | Escribe cualquier cosa al bot desde la cuenta de Telegram de la doctora (puede ser `/start`). Luego ejecuta contra la API de Telegram: `curl https://api.telegram.org/bot<TOKEN>/getUpdates` y copia el `chat.id` que aparece en el `result[].message.chat.id`. Para este MVP basta con un valor numérico (ej: `123456789`). |

Después de editar, regenera el workflow:

```bash
node build_workflow.mjs
```

## 3. Importar el workflow en n8n

1. Abre n8n → "Workflows" → "Import from File" → selecciona `w1_workflow.json`.
2. Haz doble clic en el nodo **Telegram Trigger** → en el apartado "Credential to
   connect with", crea/selecciona la credencial **Telegram API** con el bot token.
3. (Opcional) Verifica que el nodo **Handler** tenga carga el código (deberías ver
   todo el contenido de `w1_handler.js` en el campo JavaScript).
4. **Save**. Activa el workflow con el toggle de la esquina superior derecha.

## 4. Probar el flujo (script de demo)

Asegúrate de que:

- Ollama esté corriendo: `ollama serve` en una terminal, modelo descargado:
  ```bash
  ollama pull llama3.2:latest
  ```
- n8n esté activo y el workflow esté **activo** (toggle verde).

### 4.1 Paciente existente (María Pérez Demo)

Desde el Telegram de un paciente de prueba, escribe al bot cualquier mensaje.
Como su cédula todavía no figura porque es un chat nuevo, el bot va a pedir cédula.

```text
paciente:  hola
bot:       Bienvenido a Clínica de Fisioterapia 🙌
           Para continuar, por favor envíanos tu número de cédula.
paciente:  123456789                ← la cédula de María en los seeds
bot:       Hola María 👋
            ¿Qué deseas hacer?
            [Agendar cita] [Hablar con un profesional]
```

### 4.2 Agendar cita

```text
p: (toca) Agendar cita
bot: ¿Qué tratamiento deseas agendar?
     [Evaluación inicial (60 min)]
     [Sesión de terapia (45 min)]
     [Electroterapia (30 min)]
p: (toca) Sesión de terapia (45 min)
bot: Elegiste: Sesión de terapia
     ¿Para qué día? Puedes escribir "mañana", "martes", o una fecha en formato DD/MM.
p: mañana
bot: Horarios disponibles para el <fecha>:
     [8:00 AM] [8:30 AM] ... [14:00 PM] ...
     [❌ Cancelar]
p: (toca) 8:00 AM
bot: Confirma los datos:
     Nombre: María Pérez Demo
     Cédula: 123456789
     Tratamiento: Sesión de terapia
     Fecha: <fecha> a las 8:00 AM
     [✅ Confirmar] [❌ Cancelar]
p: (toca) Confirmar
bot: ¡Cita confirmada ✅!
     Te veremos el <fecha> a las 8:00 AM.
```

Abre la vista web (`cd web && npm install && npm run dev`) en
`http://localhost:3000` y deberías ver la cita nueva aparecer (en hasta 30s).

### 4.3 Hablar con un profesional + devuelta al bot

En un chat de Telegram distinto, **con la cuenta de la doctora**, escribe al bot el
mensaje `/start` (para que el bot obtenga su `chat_id`). Luego edita
`DOCTORA_TELEGRAM_CHAT_ID` en `w1_handler.js` con el id que veas en los logs de
n8n (o consultando `getUpdates`). Reconstruye con `node build_workflow.mjs` y
reactiva el workflow.

Flujo:

```text
(paciente) toca [Hablar con un profesional]
bot → paciente: Te estoy conectando con un profesional. En breve responderán ⏳
bot → doctora:  📞 El paciente María Pérez Demo (cédula 123456789) solicita hablar con un profesional...

(doctora) /pacientes
bot → doctora:  📞 Pacientes esperando:
                1. María Pérez Demo — 123456789
                   /responder <uuid>

(doctora) /responder <uuid>
bot → doctora:  ✅ Conversación activa con María Pérez Demo. Escribe tu mensaje...

(doctora) Hola María, ¿en qué te puedo ayudar?
bot → paciente: Hola María, ¿en qué te puedo ayudar?

(doctora) /devolver
bot → paciente: El profesional ha terminado. Si necesitas algo más, usa /menu...
bot → doctora:  ✅ Control devuelto al bot en la conversación de María Pérez Demo.
```

## 5. Comandos disponibles para la doctora

| Comando | Acción |
|---|---|
| `/ayuda` | Muestra la lista de comandos. |
| `/pacientes` | Lista las conversaciones en estado `esperando_profesional` (pacientes a la espera). |
| `/responder <uuid>` | Activa una conversación específica como destino de los próximos mensajes. |
| `/devolver` | Devuelve el control al bot en la conversación activa y notifica al paciente. |
| (texto normal) | Reenvía el texto a la conversación activa. |

## 6. Troubleshooting

- **El bot no responde nada:** Verifica que el workflow esté activo y que el webhook
  de Telegram esté registrado. En n8n, cancela y vuelve a activar el workflow: n8n
  registra automáticamente el webhook con Telegram. Si el bot ya estaba en otro
  webhook (otro n8n u otro bot), Telegram no acepta dos webhooks: corrige
  `curl https://api.telegram.org/bot<TOKEN>/deleteWebhook`.
- **`Service not available` al llamar a Ollama:** Verifica `ollama serve`, y que el
  workflow pueda alcanzar `localhost:11434`. Si n8n corre en Docker, el `localhost`
  del Code node es del host del navegador, no necesariamente el host donde corre
  n8n/o llama. Cambia `OLLAMA_URL` a `http://host.docker.internal:11434/...` o a
  la IP LAN pertinente.
- **`ligating Ollama returns null`:** llama3.2 puede agregar markdown o texto extra
  alrededor del JSON. El handler hace un `match(/\{[\s\S]*\}/)` para extraer el JSON,
  pero si el modelo no emite `\{...\}` en absoluto, el handler cae al fallback de
  regex DD/MM. Prueba con un prompt más explícito en el paciente, o cambia el modelo
  a `qwen2.5:7b` (mejor en español incluso siendo más pequeño).
- **Cita aparece como "Bot" en la web:** Correcto — `bot_origen=true` para todas las
  citas creadas por el bot. Las semilla tienen `bot_origen=false` (manual).

## 7. Limitaciones conocidas del MVP

- Sin reservas temporales (TTL 30 min) — el slot se reserva solo durante la
  conversación y se re-verifica justo antes de persistir. Aceptable para demo con
  un paciente a la vez.
- `n8n static data` no sobrevive reinicios del worker; el `active_conversacion_id`
  de la doctora puede perderse. Recuperación: usar `/pacientes` + `/responder <id>`.
- Sin log de errores visual en Telegram: el bot falla silenciosamente en caso de
  excepción. Revisa el panel de executions en n8n.