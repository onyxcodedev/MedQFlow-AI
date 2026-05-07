# MediQFlow AI - One-Page Summary

## Adaptive Malaysia AI Hackathon 2026

---

## What Is MediQFlow AI?

**An agentic healthcare operations system that autonomously triages patients, prioritizes urgency, matches specialists, optimizes scheduling, and generates clinician-approved consultation summaries with follow-up orchestration.**

### The Problem
Malaysian public hospitals manage high patient volume with constrained workforce and administrative capacity. Critical and routine cases often compete in the same queues, causing avoidable delays, poor specialist allocation, and fragmented communication to patients.

### Our Solution
MediQFlow AI combines deterministic safety policies with AI augmentation to ensure:
- High-risk patients are prioritized early
- The right specialist is assigned quickly
- Appointment and notification workflows run automatically
- Clinicians remain in control through approval and override gates

---

## How It Works: The 4-Step Agentic Loop

| Step | What the AI Does | Example |
|------|-------------------|---------|
| **1. SENSING** | Ingests patient symptoms and intake context | "Chest pain with shortness of breath" |
| **2. REASONING** | Assesses urgency using rule-based policy (+ AI rationale) | L1 Emergency detected |
| **3. DECIDING** | Matches specialty and selects best slot by queue policy | Cardiology slot assigned |
| **4. ACTING** | Books, alerts, logs, and prepares outbound communications | Booking confirmed, audit trail recorded |

**All steps execute in a transparent, auditable workflow.**

---

## Impact on PATIENTS

### Before
❌ Unclear triage priority  
❌ Delays in seeing correct specialist  
❌ Limited visibility into updates  
❌ Inconsistent follow-up planning

### After
✅ Immediate urgency classification (L1-L5)  
✅ Faster specialist matching and slot assignment  
✅ Simulated multi-channel notification flow (SMS/Email/WhatsApp)  
✅ Automatic follow-up recommendation for L1-L3 cases  
✅ Clear patient-side timeline and booking audit

---

## Impact on HOSPITALS

### Operational Benefits
- **Safer prioritization:** L1-L2 escalations are surfaced immediately
- **Better throughput:** urgency-aware scheduling and slot consumption
- **Lower admin overhead:** automated booking and dispatch preparation
- **Governance-ready:** full audit trail and human override controls
- **Clinical control preserved:** doctor approval required for report dispatch

### Real Scenarios (Before vs After)

| Scenario | Before | After |
|----------|--------|-------|
| Critical chest pain | Generic queue uncertainty | L1 prioritization + specialist routing |
| Semi-urgent chronic review | Manual re-triage | L3 pathway + planned follow-up |
| Staff schedule correction | Ad-hoc with weak traceability | Override with reason + audit logging |
| Post-consultation communication | Manual summary drafting | AI draft + clinician approval + tracked dispatch |

---

## Malaysian Context

### Localized Design Elements
- Government hospital workflow framing (queue, audit, override)
- Kuala Lumpur open-data context integration
- MyDigital ID-inspired simulated identity path (demo-safe)
- Malaysia-focused care coordination and operational constraints

### Why This Matters for Malaysia
- Supports public-sector throughput under resource pressure
- Improves fairness by routing based on medical urgency
- Strengthens traceability for Responsible AI deployment
- Provides a scalable foundation for broader hospital networks

---

## Technical Highlights

### Agentic + Responsible AI Capabilities
✅ Multi-step autonomous workflow (sense -> reason -> decide -> act)  
✅ Deterministic safety policy with AI augmentation (non-authoritative)  
✅ Human-in-the-loop override and approval checkpoints  
✅ Structured audit events across triage, override, report, and follow-up  
✅ Follow-up automation for high-risk urgency levels (L1-L3)

### Product Prototype Readiness
- **Backend:** Node.js + Express APIs
- **Frontend:** React + Vite product-style operations UI
- **Data Layer:** In-memory demo state with queue logic
- **Security Controls:** admin token support, CORS allowlist, safer upload handling

---

## For Your Presentation

**One-Line Pitch:**  
> "MediQFlow AI helps Malaysian hospitals prioritize the sickest patients first, route to the right specialist, and close the loop with auditable autonomous operations."

**Key Message for Judges:**  
> "This is not just a dashboard. MediQFlow AI performs autonomous multi-step decisions with governance controls, clinician checkpoints, and operational traceability aligned to real hospital workflows."

---

## Contact

**Adaptive Malaysia AI Hackathon 2026 - Grand Finale**

*Solving one high-impact problem: safer, faster, and more accountable patient flow through Agentic AI.*

---

**Version:** 1.0 | **Date:** 8 May 2026
