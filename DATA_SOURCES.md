# MediQFlow AI - Data Sources & Integration Documentation

## Adaptive Malaysia AI Hackathon 2026

---

## Executive Summary

MediQFlow AI is built as a Malaysia-focused healthcare operations prototype using verified public-sector context, practical triage rules, and auditable workflow design.  
This document summarizes data sources currently used in the implementation and how they map to production integration.

---

## 1. Real Malaysian Government Data Sources

### 1.1 Malaysia Open Data Portal

**Official Portal:** [data.gov.my](https://data.gov.my)

**Developer Access:** [developer.data.gov.my](https://developer.data.gov.my/)

MediQFlow consumes public healthcare CSV datasets from this ecosystem for contextual grounding.

### 1.2 Datasets Used in Current Prototype

| Dataset | Description | URL |
|---------|-------------|-----|
| Healthcare Staff | Staffing figures used for operational context estimation | https://storage.data.gov.my/healthcare/healthcare_staff.csv |
| Hospital Beds | Bed capacity context by state/district/type | https://storage.data.gov.my/healthcare/hospital_beds.csv |

### 1.3 Related Malaysian Reference Bodies

- Ministry of Health Malaysia (MOH): [moh.gov.my](https://www.moh.gov.my/)
- Hospital Kuala Lumpur reference context: [hkl.moh.gov.my](https://hkl.moh.gov.my/)
- Malaysian Medical Council specialties reference: [mmc.gov.my](https://mmc.gov.my/list-of-specialties-and-fields-of-practice/)
- Department of Statistics Malaysia: [dosm.gov.my](https://www.dosm.gov.my/)

---

## 2. Current Implementation Data (What the App Uses Today)

### 2.1 Open-Data Context in App

In the current codebase, MediQFlow:
- Fetches `healthcare_staff.csv` and `hospital_beds.csv`
- Filters for **W.P. Kuala Lumpur**
- Derives latest totals and estimates per KL government hospital entries
- Displays this in the patient-side operational context panel

### 2.2 Operational Reference Data (Prototype)

The following are currently modeled in-system for live demo behavior:
- Doctor roster with specialty and email
- Dynamic near-term slot generation
- Slot consumption tracking to prevent duplicate booking
- Case queue + report queue in memory

### 2.3 Clinical Triage Logic (Prototype Policy)

MediQFlow uses deterministic urgency rules (L1-L5) mapped from symptom keywords:

| Level | Label | Example Pattern | Response Target |
|------|-------|------------------|-----------------|
| L1 | Emergency | heart attack, stroke, unconscious | ~30 mins |
| L2 | Urgent | palpitations, severe dizziness, acute asthma | ~2 hours |
| L3 | Semi-Urgent | high blood pressure, migraine, moderate pain | ~24 hours |
| L4 | Routine | cough, flu, acne, joint pain | ~1 week |
| L5 | Non-Urgent | general checkup, vaccination, cold | ~2 weeks |

> Note: Deterministic policy is authoritative. AI-generated reasoning is supplementary and not allowed to override triage policy in this prototype.

---

## 3. Follow-Up and Report Data

### 3.1 Consultation Report Data Model

Generated report records include:
- linked case ID (if available)
- AI/deterministic summary context
- follow-up recommendation payload (for L1-L3)
- event timeline (`summary_generated`, `follow_up_flagged`, etc.)

### 3.2 Follow-Up Automation Data

For L1-L3 cases, the backend generates:
- urgency-based follow-up interval
- recommended follow-up date
- dispatch status lifecycle (`pending_approval` -> `notification_dispatched`)

On clinician approval, follow-up schedule data is stamped into the linked case record for patient-side visibility.

---

## 4. Production Integration Architecture (Target)

### 4.1 Data Flow Layers

```
Patient Intake -> Triage Policy + AI Rationale -> Specialist/Slot Decision -> Booking/Alert/Report Actions
                                          |
                                          +-> Audit Trail + Follow-up State
```

### 4.2 Planned Integration Points

- MOH / government open-data ingestion (scheduled refresh)
- Hospital Information Systems (HIS) interoperability layer
- Patient identity + verified contact integration
- Persistent operational database (replace in-memory demo stores)

### 4.3 Healthcare Interop Standard (Target)

For production rollout, MediQFlow can be mapped to **HL7 FHIR** resource patterns:
- `Patient`
- `Appointment`
- `Schedule` / `Slot`
- `Practitioner`
- `Organization`

---

## 5. Data Quality and Governance

### 5.1 Validation and Safety in Current Build

- Input validation on required fields (triage/report routes)
- Upload constraints (size limits + media type checks)
- Prompt sanitization before AI calls
- CORS allowlist support
- Optional admin bearer-token protection on sensitive routes

### 5.2 Responsible AI Controls

- Deterministic triage has final decision authority
- Human override supported with mandatory reason logging
- Clinician approval gate before summary dispatch
- Full event trail for major operational actions

---

## 6. Privacy & Compliance Considerations

MediQFlow is a prototype and **not for clinical deployment as-is**.  
For production, implementation should align with:
- Malaysia PDPA 2010 principles
- Hospital security baselines (encryption, access control, retention)
- Consent and data minimization requirements
- Clinical governance and audit policies

---

## 7. Conclusion

MediQFlow AI already demonstrates a credible, auditable, and Malaysia-contextual agentic workflow using real public data context and operationally meaningful triage logic.  
The architecture is ready to evolve from demo mode (in-memory state) to production-grade integration with HIS/FHIR and secure persistence.

---

**Document Version:** 1.0  
**Last Updated:** 8 May 2026  
**Prepared for:** Adaptive Malaysia AI Hackathon 2026 - Grand Finale  
**Author:** MediQFlow AI Development Team
