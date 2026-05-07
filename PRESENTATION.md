# MediQFlow AI - Agentic Healthcare Operations System

## Adaptive Malaysia AI Hackathon 2026

---

## Problem Statement

### The Challenge
Malaysian public hospitals face pressure across triage, scheduling, and post-consultation coordination:
- Urgent and routine cases can compete in the same operational queue
- Specialist and slot assignment is often manual and reactive
- Administrative staff spend high effort on booking updates and notifications
- Follow-up workflows for high-risk patients are inconsistently tracked

### Our Solution
An **Agentic AI System** that autonomously senses intake signals, reasons about urgency, decides specialist/slot routing, and acts by executing booking + communication workflows with full auditability and human control points.

---

## System Architecture

### The Agentic Loop
```
┌─────────────────────────────────────────────────────────────┐
│                    SENSING LAYER                            │
│  Patient intake → symptom/context capture → validation      │
└─────────────────────────────────────────────────────────────┘
                              ↓
┌─────────────────────────────────────────────────────────────┐
│                   REASONING LAYER                           │
│  Deterministic triage policy → urgency scoring (L1-L5)      │
│  AI augmentation for rationale (policy remains authoritative)│
└─────────────────────────────────────────────────────────────┘
                              ↓
┌─────────────────────────────────────────────────────────────┐
│                    DECIDING LAYER                           │
│  Specialist matching → urgency-aware slot selection          │
│  Queue policy + wait-time constraints                        │
└─────────────────────────────────────────────────────────────┘
                              ↓
┌─────────────────────────────────────────────────────────────┐
│                     ACTING LAYER                            │
│  Auto-booking → escalation for critical cases               │
│  Notification dispatch flow → audit event generation         │
└─────────────────────────────────────────────────────────────┘
```

---

## Agentic Behaviors Demonstrated

### Minimum 3-Step Autonomous Decision Process

**Step 1: SENSING** (automatic intake interpretation)
- Reads patient symptom narratives and preferred-time hints
- Captures identity-context mode (verified vs limited demo path)
- Normalizes context for downstream decisioning

**Step 2: REASONING** (autonomous urgency assessment)
- Applies deterministic urgency rules for safety-first triage
- Produces urgency level, rationale, and target response window
- Adds AI-generated reasoning context without overriding policy

**Step 3: DECIDING** (autonomous resource optimization)
- Matches specialty to clinical signal
- Selects optimal available slot using queue policy
- Prevents slot double-booking with in-memory slot tracking

**Step 4: ACTING** (autonomous workflow execution)
- Creates booking, notification, and escalation actions
- Generates consultation summary drafts from encounter notes
- Triggers follow-up recommendation for L1-L3 pathways
- Logs all actions/events for traceability

---

## Key Features

### 1. Intelligent Urgency Assessment
- 5-level triage model (L1 Emergency -> L5 Non-Urgent)
- Deterministic policy guardrails for clinical safety
- AI-assisted rationale for explainability

### 2. Real-Time Resource Matching
- Specialist matching by urgency/symptom profile
- Urgency-aware slot optimization and wait control
- Booking conflict prevention through slot consumption logic

### 3. Autonomous + Human-Controlled Actions
- Auto-generated case actions (book, notify, escalate)
- Human override with mandatory reason logging
- Doctor approval gate before consultation summary dispatch

### 4. Follow-Up Safety Automation
- Automatic follow-up recommendation for L1-L3
- Follow-up lifecycle state (pending approval -> dispatched)
- Timeline visibility in both patient and operational views

---

## Malaysian Context

### Data Sources and Localization
- Kuala Lumpur government hospital context via open data integration
- Malaysia-appropriate public hospital workflow framing
- Simulated MyDigital ID-style identity handoff for patient context
- Operational terminology aligned to Malaysian care pathways

### Real-World Applicability
- Designed for public-sector throughput and fairness
- Supports clinician governance through approvals and overrides
- Audit-first workflow suitable for Responsible AI deployment
- Architecture can integrate with production appointment systems

---

## Technical Implementation

### Backend: Node.js + Express
- REST APIs for triage, case operations, reports, and dispatch flow
- Deterministic triage engine + AI augmentation interfaces
- Upload handling with size/type guardrails
- Admin token/CORS controls and event-rich audit model

### Frontend: React + Vite
- Product-style multi-workspace UI (patient/admin/reporting)
- Queue controls (search/filter/sort/pagination)
- Command palette and timeline drawer for operator productivity
- Follow-up visualization across report and patient booking views

### Prototype Readiness
- Environment-based configuration
- Build-ready frontend bundle
- Clear separation of workflow modules for cloud scaling

---

## Evaluation Criteria Alignment

| Criterion | Points | How We Address |
|-----------|--------|----------------|
| Problem Relevance | 15 | Public-hospital triage and throughput optimization |
| AI Agent Design | 20 | End-to-end autonomous 4-step decision loop |
| Technical Execution | 15 | Full-stack implementation with governance controls |
| User Experience | 15 | Workflow-first UI with traceable decision states |
| Innovation | 10 | Agentic operations + follow-up orchestration |
| Scalability | 10 | Modular API + frontend architecture |
| Responsible AI | 5 | Deterministic guardrails, override, approval, audit |
| Demo | 10 | Live runnable triage-to-report pipeline |

**Total: 100 points**

---

## Live Demo

### Experience the AI Agent

1. **Submit patient intake** with high-risk symptoms (e.g., chest pain)
2. **Watch agent workflow** reveal sensing -> reasoning -> deciding -> acting
3. **Review queue output** in Hospital admin and inspect audit trail
4. **Generate consultation report** and observe follow-up card for L1-L3
5. **Approve dispatch** and confirm follow-up scheduling lifecycle updates

### Test Cases to Try
- "heart attack" -> L1 emergency routing + escalation
- "severe headache, numbness" -> urgent neurological pathway
- "high blood pressure, migraine" -> semi-urgent monitoring pathway
- "general checkup" -> routine/non-urgent allocation

---

## Thank You

### MediQFlow AI
*Adaptive Malaysia Agentic Healthcare Operations Prototype*

**Built for the Adaptive Malaysia AI Hackathon 2026**

*"Solving one high-impact problem exceptionally well: safer, faster, and more accountable patient flow through Agentic AI."*
