# Adaptive Malaysia Healthcare Triage Agent

Full-stack hackathon prototype for a **government hospital** outpatient triage and resource optimization system with visible agentic behavior, operations queue, and staff override with audit trail.

## What this demo proves

- Multi-step autonomous behavior (4 steps): assess urgency, match specialist, optimize schedule, execute actions (book, escalate when needed, notify patient).
- **Hospital admin** view: live queue, case detail, **human-in-the-loop override** with immutable audit log (Responsible AI).
- **Simulated OIDC-style patient sign-in** (no official IdP branding): masked contacts on file, defensible notification step for juries.
- API-driven workflow suitable for live deployment.

## Tech stack

- Frontend: React + Vite
- Backend: Node.js + Express

## Run locally

### 1) Backend

```bash
cd backend
npm install
npm run dev
```

Backend runs on `http://localhost:4000`.

### 2) Frontend

```bash
cd frontend
npm install
npm run dev
```

Frontend runs on `http://localhost:5173`.

If your backend is hosted elsewhere, set:

```bash
VITE_API_BASE=https://your-backend-domain.com
```

## API contract

### `POST /api/triage`

Creates a case, runs the full agent pipeline, appends to the in-memory queue.

Request body:

```json
{
  "fullName": "Nur Aisyah",
  "age": 35,
  "symptoms": "Chest pain with shortness of breath",
  "preferredTime": "2026-05-10T09:30:00",
  "identityContext": {
    "flow": "demo_oidc_simulated",
    "maskedNationalId": "••••••8812",
    "facility": "Hospital Kuala Lumpur (demo)",
    "maskedPhone": "+60 •••• 7821",
    "maskedEmail": "n••••@patient.demo",
    "displayName": "Nur Aisyah"
  }
}
```

Optional `identityContext` is sent by the UI after the **simulated verify** path so Step 4 notification wording matches the jury narrative. Use `flow: "limited_demo"` for the skip path so notifications are marked **queued**, not sent.

Response: `caseId`, `patient`, `identityContext`, `workflow` (4 steps), `summary`.

### Patient identity UX (demo)

1. **Continue to verify identity (simulated OIDC)** — handoff screen → short “callback” spinner → session banner with masked ID and masked contacts (session stored in `sessionStorage`).
2. **Continue without verification** — triage still works; Step 4 explains that dispatch requires real identity integration.
3. **Hospital admin** tab stays available without patient sign-in.

### `GET /api/cases`

Returns `{ cases: [...] }` for the operations dashboard (newest first).

### `GET /api/cases/:id`

Single case including `auditTrail`.

### `PATCH /api/cases/:id`

Staff override. Body:

```json
{
  "actorName": "Pn. Siti",
  "reason": "Referral letter indicates neurology follow-up",
  "assignedDoctorId": "D004",
  "assignedSlot": "2026-05-10T15:00:00"
}
```

`assignedDoctorId` and `assignedSlot` are optional. Appends audit entry and sets `status` to `human_override`.

### `GET /api/doctors`

Returns roster for override dropdown.

### `GET /api/health`

Service check.

## Data model (prototype)

| Field | Purpose |
| --- | --- |
| `Case.id` | Stable case reference (e.g. `CASE-XXXXXXXX`) |
| `Case.status` | `agent_completed` or `human_override` |
| `Case.patient` | Intake snapshot |
| `Case.workflow` | Four agent steps with JSON outputs |
| `Case.summary` | Urgency, doctor, slot |
| `Case.auditTrail[]` | Timestamped actor, action, detail |

Production would map this to PostgreSQL or similar; the prototype uses in-memory storage (resets on server restart).

## Triage policy table (concept)

Rules are keyword-driven in code (`urgencyRules` in `backend/src/index.js`). For your deck, describe them as **policy-configurable** clinical pathways:

| Pattern | Urgency | Target response | Route specialty |
| --- | --- | --- | --- |
| Chest pain / SOB / syncope | Critical | Minutes | Cardiology |
| Severe headache / neuro deficit | High | ~1 hour | Neurology |
| Respiratory infection pattern | Moderate | Hours | Respiratory |
| Default / low-risk language | Low | Routine | General medicine |

## Frontend screens

1. **Patient intake** — form + four-step agent output + `caseId`.
2. **Hospital admin** — queue table, audit trail, override form (doctor + slot).

## 3-minute Grand Finale demo script

1. **Problem (20 s)** — Government hospital specialist queues: urgent cases compete with routine backlog; staff need autonomous triage + scheduling with governance.
2. **Patient intake (45 s)** — Enter a **critical** example: “Chest pain and shortness of breath.” Run triage. Point to Steps 1–4: urgency, match, slot policy, **BOOK + ESCALATE + NOTIFY**.
3. **Admin (45 s)** — Open **Hospital admin**, show case in queue, audit line from system. Perform **staff override** with a documented reason; show new audit entry and `STAFF_OVERRIDE` in workflow step 4.
4. **Impact & deploy (30 s)** — Mention KPIs: urgent booking latency, utilization, auditability. Show live URL (or backup video). State data sources for your final pitch (MOH / open clinical references — no synthetic-only data in competition).

## Deployment suggestion for Grand Finale

- Deploy backend on Railway, Render, or Fly.io.
- Deploy frontend on Vercel or Netlify.
- Set `VITE_API_BASE` to the public API origin; restrict CORS to the frontend domain in production.
- Record a backup demo video for pitch-day contingency.

## Disclaimer

This is a **decision-support and operations prototype**, not a medical device. Final clinical use requires validation, integration with hospital systems, and appropriate governance.
