# Citas — Appointment Scheduler for Clinics

A system that automates appointment scheduling for healthcare clinics, reducing administrative overhead so practitioners can focus on patients.

## What it does

Patients can book, reschedule, or cancel appointments through a messaging bot (WhatsApp / Telegram). An AI layer understands natural-language requests, checks real-time availability, confirms details, and saves the appointment. The clinic gets an admin panel with a calendar view, manual scheduling, patient management, and service catalog configuration — all without touching the database directly.

## How it's built

| Layer | Stack |
|---|---|
| Database | PostgreSQL (Supabase) |
| Bot engine | N8N workflows |
| AI / NLP | Gemini |
| Frontend | Next.js (Server Components) |
| Messaging | Telegram (dev), WhatsApp Business API (prod) |
| Reminders | N8N scheduled triggers |

## Key design decisions

- **Capacity-aware scheduling** — tracks overlapping appointments against available rooms in real time to prevent double-booking.
- **Temporary reservations** — holds a slot for 30 minutes while the patient confirms details; auto-releases if confirmation doesn't come.
- **Manual takeover** — clinicians can pause the bot for individual conversations and handle them personally from their phone, then hand back control.
- **FAQ via RAG** — common questions (pricing, location, services) are answered automatically from a clinic-curated knowledge base.
- **Direct DB access from the frontend** — no intermediate API layer in V1; Next.js Server Components talk to Supabase directly.

## Running locally

_Setup instructions will be added as the project progresses._

## Status

This project is in active development. See `planning/` for architecture, requirements, and phased roadmap.

## License

_To be determined._
