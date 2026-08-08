# Citas — Appointment Scheduler for Clinics

A system that automates appointment scheduling for healthcare clinics, reducing administrative overhead so practitioners can focus on patients.

## What it does

Patients can book, reschedule, or cancel appointments through a messaging bot (WhatsApp / Telegram). An AI layer understands natural-language requests, checks real-time availability, confirms details, and saves the appointment. The clinic gets an admin panel with a calendar view, manual scheduling, patient management, and service catalog configuration — all without touching the database directly.

## How it's built

| Layer | Stack |
|---|---|
| Database | PostgreSQL (Supabase) |
| Bot engine | N8N workflows |
| AI / NLP | Ollama (llama3.2) en el MVP — Gemini en producción |
| Frontend | Next.js (Server Components) |
| Messaging | Telegram (demo), WhatsApp Business API (prod) |
| Reminders | N8N scheduled triggers (planificado, fuera del MVP) |

## Key design decisions

- **Capacity-aware scheduling** — tracks overlapping appointments against available rooms in real time to prevent double-booking.
- **Temporary reservations** — holds a slot for 30 minutes while the patient confirms details; auto-releases if confirmation doesn't come.
- **Manual takeover** — clinicians can pause the bot for individual conversations and handle them personally from their phone, then hand back control.
- **FAQ via RAG** — common questions (pricing, location, services) are answered automatically from a clinic-curated knowledge base.
- **Direct DB access from the frontend** — no intermediate API layer in V1; Next.js Server Components talk to Supabase directly.

## Running locally

### 1. Base de datos (Supabase)

Ejecuta en el SQL Editor de Supabase, en orden:

```
db/001_schema.sql
db/002_seeds.sql
db/003_slots_function.sql
```

Verifica con la query de comprobación al final de `003_slots_function.sql`.

### 2. Bot (n8n + Telegram + Ollama)

Ver `n8n/README.md` para el detalle. Resumen:

```bash
ollama pull llama3.2:latest
ollama serve
# Edita n8n/w1_handler.js para reemplazar los placeholders
# (SUPABASE_KEY, TELEGRAM_BOT_TOKEN, DOCTORA_TELEGRAM_CHAT_ID, etc.)
cd n8n && node build_workflow.mjs
# Importa n8n/w1_workflow.json en n8n y activa el workflow
```

### 3. Vista web (Next.js)

```bash
cd web
cp .env.local.example .env.local   # edita con SUPABASE_URL y SUPABASE_KEY
npm install
npm run dev
# Abre http://localhost:3000
```

### 4. Demo end-to-end

1. Crea un bot con @BotFather y copia el token.
2. Conversa con el bot desde tu Telegram como paciente: cédula → agendar →
   tratamiento → fecha ("mañana") → slot → confirmar.
3. Verifica que la cita nueva aparezca en la vista web (puede tardar hasta 30s).
4. Como doctora, en otro chat de Telegram, sigue las instrucciones de
   `n8n/README.md` §3 para obtener tu chat_id, configurarlo, y probar los
   comandos `/pacientes`, `/responder <id>`, `/devolver`.

## Status

This project is in active development. See `planning/` for architecture, requirements, and phased roadmap.

## License

_To be determined._
