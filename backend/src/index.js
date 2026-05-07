const express = require("express");
const cors = require("cors");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const multer = require("multer");
require("dotenv").config();

const app = express();
const port = process.env.PORT || 4010;
const AI_PROVIDER = process.env.AI_PROVIDER || "openai";
const AI_MODEL = process.env.AI_MODEL || "gpt-4o-mini";
const OPENAI_API_KEY = process.env.OPENAI_API_KEY || "";
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || "";
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || "http://localhost:5173").split(",").map((s) => s.trim());

app.use(cors({ origin: ALLOWED_ORIGINS }));
app.use(express.json());

const uploadsDir = path.join(__dirname, "..", "uploads");
fs.mkdirSync(uploadsDir, { recursive: true });
app.use("/uploads", express.static(uploadsDir));

const uploadStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadsDir),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    cb(null, `${Date.now()}-${crypto.randomUUID().slice(0, 8)}${ext}`);
  },
});
const upload = multer({
  storage: uploadStorage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB cap
});

/** Require Bearer token on admin routes. Skipped when ADMIN_TOKEN is unset (open demo mode). */
function requireAdminAuth(req, res, next) {
  if (!ADMIN_TOKEN) return next();
  const auth = req.headers.authorization || "";
  const [, token] = auth.split(" ");
  if (token !== ADMIN_TOKEN) {
    return res.status(401).json({ error: "Unauthorized. Provide a valid admin token." });
  }
  return next();
}

const OPEN_DATA_URLS = {
  healthcareStaffCsv: "https://storage.data.gov.my/healthcare/healthcare_staff.csv",
  hospitalBedsCsv: "https://storage.data.gov.my/healthcare/hospital_beds.csv",
};

const klGovernmentHospitals = [
  { name: "Hospital Kuala Lumpur", district: "W.P. Kuala Lumpur" },
  { name: "Hospital Tunku Azizah", district: "W.P. Kuala Lumpur" },
  { name: "Hospital Rehabilitasi Cheras", district: "W.P. Kuala Lumpur" },
];

const openDataContext = {
  loadedAt: null,
  status: "loading",
  sourceUrls: OPEN_DATA_URLS,
  kualaLumpur: {
    staffTotalLatest: null,
    bedsTotalLatest: null,
    dataDateStaff: null,
    dataDateBeds: null,
    hospitals: klGovernmentHospitals.map((h) => ({ ...h, estimatedStaff: null, estimatedBeds: null })),
    estimationMethod:
      "Per-hospital staff/beds are demo estimates derived by proportional split from official WP Kuala Lumpur totals.",
  },
};

/** RFC 4180-compliant CSV parser that handles quoted fields containing commas and escaped quotes. */
function parseCsvRows(csvText) {
  const lines = csvText.trim().split(/\r?\n/);
  if (lines.length < 2) return [];

  function parseLine(line) {
    const fields = [];
    let i = 0;
    while (i <= line.length) {
      if (i === line.length) { fields.push(""); break; }
      if (line[i] === '"') {
        i++;
        let field = "";
        while (i < line.length) {
          if (line[i] === '"' && line[i + 1] === '"') { field += '"'; i += 2; }
          else if (line[i] === '"') { i++; break; }
          else { field += line[i++]; }
        }
        fields.push(field);
        if (line[i] === ",") i++;
        else break;
      } else {
        const end = line.indexOf(",", i);
        if (end === -1) { fields.push(line.slice(i)); break; }
        fields.push(line.slice(i, end));
        i = end + 1;
      }
    }
    return fields;
  }

  const headers = parseLine(lines[0]).map((h) => h.trim());
  return lines.slice(1).map((line) => {
    const cols = parseLine(line);
    return headers.reduce((acc, key, index) => {
      acc[key] = (cols[index] ?? "").trim();
      return acc;
    }, {});
  });
}

async function callOpenAiJson(prompt) {
  if (!OPENAI_API_KEY) {
    throw new Error("OPENAI_API_KEY not configured");
  }

  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${OPENAI_API_KEY}`,
    },
    body: JSON.stringify({
      model: AI_MODEL,
      temperature: 0.2,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content:
            "You are a healthcare operations assistant. Return only valid JSON. Never claim clinical certainty.",
        },
        { role: "user", content: prompt },
      ],
    }),
  });

  if (!response.ok) {
    throw new Error(`OpenAI request failed with status ${response.status}`);
  }
  const payload = await response.json();
  const content = payload.choices?.[0]?.message?.content;
  if (!content) throw new Error("OpenAI returned empty content");
  return JSON.parse(content);
}

/** Strip characters that could be used for prompt injection and cap length. */
function sanitizeForPrompt(text) {
  return String(text || "")
    .replace(/[<>{}`\\]/g, "")
    .replace(/\bignore\b.*\binstructions?\b/gi, "[filtered]")
    .slice(0, 500);
}

async function augmentTriageWithAi({ symptoms, deterministic }) {
  if (AI_PROVIDER !== "openai" || !OPENAI_API_KEY) {
    return {
      aiReasoning:
        "AI augmentation unavailable. Deterministic policy used as final triage decision.",
      aiSuggestedLevelCode: deterministic.urgencyLevelCode,
      aiProviderStatus: "fallback_no_model",
    };
  }

  const safeSymptoms = sanitizeForPrompt(symptoms);

  try {
    const ai = await callOpenAiJson(
      `Given patient symptoms: "${safeSymptoms}", provide JSON with keys ` +
        `"aiReasoning","aiSuggestedLevelCode","confidence". ` +
        `Use level code 1-5 where 1 is most urgent.`
    );
    return {
      aiReasoning:
        ai.aiReasoning || "AI provided no narrative reasoning. Deterministic triage remains final.",
      aiSuggestedLevelCode: Number(ai.aiSuggestedLevelCode) || deterministic.urgencyLevelCode,
      aiConfidence: Number(ai.confidence) || null,
      aiProviderStatus: "ok",
    };
  } catch (error) {
    return {
      aiReasoning:
        "AI augmentation failed. Deterministic policy used as final triage decision.",
      aiSuggestedLevelCode: deterministic.urgencyLevelCode,
      aiProviderStatus: `fallback_error:${error.message}`,
    };
  }
}

async function generateConsultationSummaryWithAi(inputs) {
  const fallback = summarizeConsultation(inputs);
  if (AI_PROVIDER !== "openai" || !OPENAI_API_KEY) {
    return { ...fallback, aiProviderStatus: "fallback_no_model" };
  }

  try {
    const safeContext = {
      ...inputs,
      conversationText: sanitizeForPrompt(inputs.conversationText),
    };
    const ai = await callOpenAiJson(
      "Create a structured post-consultation summary in JSON with keys: " +
        `"summaryText","keyFindings","medicationsMentioned","followUpPlan". ` +
        `Context: ${JSON.stringify(safeContext)}`
    );
    return {
      ...fallback,
      summaryText: ai.summaryText || fallback.summaryText,
      keyFindings: Array.isArray(ai.keyFindings) && ai.keyFindings.length ? ai.keyFindings : fallback.keyFindings,
      medicationsMentioned: Array.isArray(ai.medicationsMentioned)
        ? ai.medicationsMentioned
        : fallback.medicationsMentioned,
      followUpPlan: Array.isArray(ai.followUpPlan) && ai.followUpPlan.length ? ai.followUpPlan : fallback.followUpPlan,
      aiProviderStatus: "ok",
    };
  } catch (error) {
    return { ...fallback, aiProviderStatus: `fallback_error:${error.message}` };
  }
}

async function refreshOpenDataContext() {
  try {
    const [staffRes, bedsRes] = await Promise.all([
      fetch(OPEN_DATA_URLS.healthcareStaffCsv),
      fetch(OPEN_DATA_URLS.hospitalBedsCsv),
    ]);
    if (!staffRes.ok || !bedsRes.ok) {
      throw new Error(`Open data fetch failed: staff=${staffRes.status}, beds=${bedsRes.status}`);
    }
    const [staffCsv, bedsCsv] = await Promise.all([staffRes.text(), bedsRes.text()]);
    const staffRows = parseCsvRows(staffCsv)
      .filter((r) => r.state === "W.P. Kuala Lumpur" && r.type === "all")
      .sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const bedsRows = parseCsvRows(bedsCsv)
      .filter((r) => r.state === "W.P. Kuala Lumpur" && r.district === "All Districts" && r.type === "all")
      .sort((a, b) => String(a.date).localeCompare(String(b.date)));

    const latestStaff = staffRows[staffRows.length - 1];
    const latestBeds = bedsRows[bedsRows.length - 1];
    const totalStaff = latestStaff ? Number(latestStaff.staff) : null;
    const totalBeds = latestBeds ? Number(latestBeds.beds) : null;
    const divisor = klGovernmentHospitals.length || 1;

    openDataContext.loadedAt = new Date().toISOString();
    openDataContext.status = "ready";
    openDataContext.kualaLumpur.staffTotalLatest = Number.isFinite(totalStaff) ? totalStaff : null;
    openDataContext.kualaLumpur.bedsTotalLatest = Number.isFinite(totalBeds) ? totalBeds : null;
    openDataContext.kualaLumpur.dataDateStaff = latestStaff?.date || null;
    openDataContext.kualaLumpur.dataDateBeds = latestBeds?.date || null;
    openDataContext.kualaLumpur.hospitals = klGovernmentHospitals.map((h) => ({
      ...h,
      estimatedStaff: Number.isFinite(totalStaff) ? Math.round(totalStaff / divisor) : null,
      estimatedBeds: Number.isFinite(totalBeds) ? Math.round(totalBeds / divisor) : null,
    }));
  } catch (error) {
    openDataContext.loadedAt = new Date().toISOString();
    openDataContext.status = "error";
    openDataContext.error = String(error.message || error);
  }
}

/** Returns an ISO datetime string (no timezone) N days from today at the given hour:minute. */
function getRelativeSlot(daysOffset, hour, minute = 0) {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(hour)}:${pad(minute)}:00`;
}

const doctors = [
  { id: "D001", name: "Dr. Farah Omar",   email: "farah.omar@hkl.gov.my",   specialty: "General Medicine", nextSlots: [getRelativeSlot(3, 9, 0),  getRelativeSlot(3, 9, 30)],  hospital: "Hospital Kuala Lumpur" },
  { id: "D002", name: "Dr. Amir Hakim",   email: "amir.hakim@hkl.gov.my",   specialty: "Cardiology",       nextSlots: [getRelativeSlot(3, 10, 0), getRelativeSlot(3, 11, 0)],  hospital: "Hospital Kuala Lumpur" },
  { id: "D003", name: "Dr. Siti Nurlina", email: "siti.nurlina@hkl.gov.my", specialty: "Respiratory",      nextSlots: [getRelativeSlot(4, 8, 30), getRelativeSlot(4, 10, 30)], hospital: "Hospital Kuala Lumpur" },
  { id: "D004", name: "Dr. Kavitha Raj",  email: "kavitha.raj@hkl.gov.my",  specialty: "Neurology",        nextSlots: [getRelativeSlot(5, 13, 30),getRelativeSlot(5, 15, 0)],  hospital: "Hospital Kuala Lumpur" },
];

const urgencyRules = [
  { keywords: ["heart attack", "stroke", "seizure", "unconscious"], score: 98, levelCode: 1, level: "Emergency",   responseMins: 30,    specialty: "Cardiology"       },
  { keywords: ["chest pain", "shortness of breath", "fainting"],    score: 95, levelCode: 1, level: "Emergency",   responseMins: 30,    specialty: "Cardiology"       },
  { keywords: ["palpitations", "severe dizziness", "sports injury", "acute asthma"], score: 85, levelCode: 2, level: "Urgent",     responseMins: 120,   specialty: "General Medicine" },
  { keywords: ["severe headache", "numbness", "weakness"],           score: 82, levelCode: 2, level: "Urgent",     responseMins: 120,   specialty: "Neurology"        },
  { keywords: ["high blood pressure", "back pain", "migraine", "moderate pain"],     score: 68, levelCode: 3, level: "Semi-Urgent", responseMins: 1440,  specialty: "General Medicine" },
  { keywords: ["joint pain", "flu", "cough", "acne"],                score: 50, levelCode: 4, level: "Routine",    responseMins: 10080, specialty: "General Medicine" },
  { keywords: ["vaccination", "general checkup", "cold", "follow up"], score: 35, levelCode: 5, level: "Non-Urgent", responseMins: 20160, specialty: "General Medicine" },
];

/** In-memory case log — replace with DB in production. */
const cases = [];
/** In-memory consultation reports — replace with DB/object storage in production. */
const consultationReports = [];
/**
 * Tracks booked appointment slots per doctor to prevent double-booking within a session.
 * Key: doctorId, Value: Set<slotString>
 */
const bookedSlots = new Map();

function getAvailableSlots(doctor) {
  const taken = bookedSlots.get(doctor.id) || new Set();
  return doctor.nextSlots.filter((s) => !taken.has(s));
}

function consumeSlot(doctorId, slot) {
  if (!bookedSlots.has(doctorId)) bookedSlots.set(doctorId, new Set());
  bookedSlots.get(doctorId).add(slot);
}

function assessUrgency(symptoms) {
  const normalized = symptoms.toLowerCase();
  const matched = urgencyRules.find((rule) =>
    rule.keywords.some((keyword) => normalized.includes(keyword))
  );

  if (!matched) {
    return {
      urgencyScore: 40,
      urgencyLevelCode: 4,
      urgencyLevel: "Routine",
      targetResponseMins: 10080,
      suspectedSpecialty: "General Medicine",
      rationale: "No high-risk indicators detected from current input. Routed to routine pathway.",
    };
  }

  return {
    urgencyScore: matched.score,
    urgencyLevelCode: matched.levelCode,
    urgencyLevel: matched.level,
    targetResponseMins: matched.responseMins,
    suspectedSpecialty: matched.specialty,
    rationale: `Detected symptom keywords mapped to Level ${matched.levelCode} ${matched.level} pathway (${matched.specialty}).`,
  };
}

function matchSpecialist(triage) {
  const candidates = doctors.filter((doctor) => doctor.specialty === triage.suspectedSpecialty);
  const preferred = candidates[0] || doctors.find((doctor) => doctor.specialty === "General Medicine");

  return {
    doctorId: preferred.id,
    doctorName: preferred.name,
    specialty: preferred.specialty,
    hospital: preferred.hospital,
    doctorEmail: preferred.email || null,
    alternatives: candidates.slice(1).map((doctor) => ({
      doctorId: doctor.id,
      doctorName: doctor.name,
      specialty: doctor.specialty,
      doctorEmail: doctor.email || null,
    })),
    rationale: `Matched to ${preferred.specialty} based on triage priority.`,
  };
}

function optimizeSchedule(triage, match, preferredTime) {
  const doctor = doctors.find((entry) => entry.id === match.doctorId);
  const available = getAvailableSlots(doctor);
  const fallbackSlot = available[0] || doctor.nextSlots[0];

  let selectedSlot = fallbackSlot;
  let scheduleReason = `Selected slot ${selectedSlot} using urgency-aware queue policy.`;

  if (preferredTime) {
    if (available.includes(preferredTime)) {
      selectedSlot = preferredTime;
      scheduleReason = `Preferred slot ${preferredTime} is available and has been assigned.`;
    } else {
      const preferredMs = new Date(preferredTime).getTime();
      if (Number.isFinite(preferredMs)) {
        const closestSlot = available.reduce((closest, candidate) => {
          const candidateMs = new Date(candidate).getTime();
          if (!Number.isFinite(candidateMs)) return closest;
          if (!closest) return candidate;
          const closestMs = new Date(closest).getTime();
          return Math.abs(candidateMs - preferredMs) < Math.abs(closestMs - preferredMs)
            ? candidate
            : closest;
        }, null);
        if (closestSlot) {
          selectedSlot = closestSlot;
          scheduleReason =
            `Preferred slot ${preferredTime} was unavailable. Assigned nearest available slot ${closestSlot}.`;
        }
      }
    }
  }

  consumeSlot(match.doctorId, selectedSlot);

  const queuePolicy =
    triage.urgencyLevelCode <= 2
      ? "Prioritize in urgent queue and reserve earliest protected slot."
      : "Assign earliest available slot within target response window.";

  const expectedWaitMins = Math.min(
    triage.targetResponseMins,
    triage.urgencyLevelCode <= 2 ? 60 : triage.urgencyLevelCode === 3 ? 720 : 2880
  );

  return { assignedSlot: selectedSlot, queuePolicy, expectedWaitMins, rationale: scheduleReason };
}

function buildNotificationAction(patient, identityContext) {
  if (identityContext?.flow === "demo_oidc_simulated") {
    const sms = identityContext.maskedPhone || "on file";
    const email = identityContext.maskedEmail || "on file";
    return {
      type: "PATIENT_NOTIFICATION",
      status: "completed",
      details:
        `Queued appointment summary to verified channels (SMS ${sms}, email ${email}, WhatsApp ${sms}) via hospital communications gateway. ` +
        `Demo simulates OIDC-linked record data; production dispatches only after relying-party integration and consent.`,
    };
  }

  if (identityContext?.flow === "limited_demo") {
    return {
      type: "PATIENT_NOTIFICATION",
      status: "queued",
      details:
        "No verified identity in this session. Production requires MyDigital ID SSO, MRN-linked contacts, or staffed verification before SMS/email dispatch.",
    };
  }

  return {
    type: "PATIENT_NOTIFICATION",
    status: "queued",
    details: `Notification template prepared for ${patient.fullName}; awaiting verified contact channel from hospital record.`,
  };
}

function executeActions(patient, triage, match, schedule, identityContext) {
  const actions = [];

  actions.push({
    type: "BOOK_APPOINTMENT",
    status: "completed",
    details: `Appointment auto-booked with ${match.doctorName} at ${schedule.assignedSlot}.`,
  });

  if (triage.urgencyLevelCode <= 2) {
    actions.push({
      type: "ESCALATE_ALERT",
      status: "completed",
      details: `Alert sent to hospital coordination desk for Level ${triage.urgencyLevelCode} ${triage.urgencyLevel} case.`,
    });
  }

  actions.push(buildNotificationAction(patient, identityContext));

  return actions;
}

function buildTriageResult({ fullName, age, symptoms, preferredTime, identityContext, triageOverride }) {
  const triage = assessUrgency(symptoms);
  const mergedTriage = triageOverride ? { ...triage, ...triageOverride } : triage;
  const specialist = matchSpecialist(mergedTriage);
  const schedule = optimizeSchedule(mergedTriage, specialist, preferredTime);
  const actions = executeActions({ fullName, age }, mergedTriage, specialist, schedule, identityContext);

  return {
    patient: { fullName, age, symptoms, preferredTime: preferredTime || null },
    identityContext: identityContext || null,
    workflow: [
      { step: 1, name: "Symptom Analysis & Urgency Assessment", output: mergedTriage },
      { step: 2, name: "Specialist Matching", output: specialist },
      { step: 3, name: "Schedule Optimization", output: schedule },
      { step: 4, name: "Autonomous Action Execution", output: actions },
    ],
    summary: {
      urgencyLevelCode: mergedTriage.urgencyLevelCode,
      urgencyLevel: mergedTriage.urgencyLevel,
      urgencyScore: mergedTriage.urgencyScore,
      assignedDoctor: specialist.doctorName,
      assignedDoctorId: specialist.doctorId,
      assignedDoctorEmail: specialist.doctorEmail,
      assignedSlot: schedule.assignedSlot,
      totalActions: actions.length,
    },
  };
}

function appendAudit(caseRecord, entry) {
  caseRecord.auditTrail.push({ at: new Date().toISOString(), ...entry });
  caseRecord.updatedAt = new Date().toISOString();
}

function summarizeConsultation({ conversationText, urgencyLevel, attachedImageUrl, attachedAudioUrl }) {
  const text = String(conversationText || "").trim();
  const lower = text.toLowerCase();
  const findings = [];
  const meds = [];
  const followUps = [];

  if (lower.includes("hypertension") || lower.includes("blood pressure")) findings.push("Possible blood pressure management concern.");
  if (lower.includes("asthma") || lower.includes("wheeze")) findings.push("Respiratory symptom discussion detected.");
  if (lower.includes("chest pain")) findings.push("Chest pain history discussed; monitor recurrence risk.");
  if (lower.includes("metformin"))   meds.push("Metformin");
  if (lower.includes("amlodipine"))  meds.push("Amlodipine");
  if (lower.includes("paracetamol")) meds.push("Paracetamol");
  if (lower.includes("follow up") || lower.includes("review")) followUps.push("Follow-up review requested.");
  if (lower.includes("blood test")) followUps.push("Blood test advised before next visit.");
  if (lower.includes("x-ray"))      followUps.push("Imaging follow-up suggested.");

  return {
    triageContext: urgencyLevel || "Unknown",
    summaryText:
      text.length > 0
        ? `Consultation summary generated from provided encounter notes (${Math.min(text.length, 1200)} chars).`
        : "No transcript text provided; summary generated from structured context only.",
    keyFindings: findings.length ? findings : ["General consultation completed with no specific high-risk findings extracted."],
    medicationsMentioned: meds,
    followUpPlan: followUps.length ? followUps : ["Routine follow-up based on clinician discretion."],
    sourceArtifacts: {
      transcriptIncluded: Boolean(text),
      imageAttached: Boolean(attachedImageUrl),
      audioAttached: Boolean(attachedAudioUrl),
    },
    disclaimer:
      "AI-generated draft for documentation support. Clinician review and approval required before patient communication.",
  };
}

/**
 * Returns a follow-up appointment recommendation for urgency levels 1–3.
 * The follow-up schedule is rule-based (deterministic) for patient safety.
 */
function getFollowUpRecommendation(urgencyLevelCode) {
  const rules = {
    1: { days: 7,  label: "Emergency",   rationale: "L1 Emergency: clinical pathway requires follow-up within 7 days to monitor recovery and prevent relapse." },
    2: { days: 14, label: "Urgent",       rationale: "L2 Urgent: recommended follow-up within 14 days for care continuity and symptom reassessment." },
    3: { days: 30, label: "Semi-Urgent",  rationale: "L3 Semi-Urgent: follow-up within 30 days advised for ongoing monitoring and management review." },
  };

  const rule = rules[urgencyLevelCode];
  if (!rule) return { required: false };

  const followUpDate = new Date();
  followUpDate.setDate(followUpDate.getDate() + rule.days);
  const pad = (n) => String(n).padStart(2, "0");
  const dateStr = `${followUpDate.getFullYear()}-${pad(followUpDate.getMonth() + 1)}-${pad(followUpDate.getDate())}`;

  return {
    required: true,
    urgencyLevelCode,
    urgencyLevel: rule.label,
    daysFromNow: rule.days,
    recommendedFollowUpDate: dateStr,
    rationale: rule.rationale,
    notificationChannels: ["sms", "email", "whatsapp"],
    status: "pending_approval",
  };
}

// ─── Routes ───────────────────────────────────────────────────────────────────

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", service: "Adaptive Malaysia Healthcare Agent" });
});

app.get("/api/open-data/context", (_req, res) => {
  res.json(openDataContext);
});

app.get("/api/doctors", requireAdminAuth, (_req, res) => {
  res.json({ doctors });
});

app.get("/api/cases", requireAdminAuth, (_req, res) => {
  res.json({ cases });
});

app.get("/api/cases/:id", requireAdminAuth, (req, res) => {
  const found = cases.find((c) => c.id === req.params.id);
  if (!found) return res.status(404).json({ error: "Case not found." });
  return res.json(found);
});

app.get("/api/reports", requireAdminAuth, (_req, res) => {
  res.json({ reports: consultationReports });
});

app.post("/api/uploads", upload.single("file"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "No file uploaded." });
  const type = String(req.body.fileType || "").toLowerCase();
  const mime = String(req.file.mimetype || "").toLowerCase();
  const isImage = mime.startsWith("image/");
  const isAudio = mime.startsWith("audio/");

  if (type === "image" && !isImage) {
    fs.unlink(req.file.path, () => {});
    return res.status(400).json({ error: "Uploaded file is not an image." });
  }
  if (type === "audio" && !isAudio) {
    fs.unlink(req.file.path, () => {});
    return res.status(400).json({ error: "Uploaded file is not audio." });
  }

  const fileUrl = `${req.protocol}://${req.get("host")}/uploads/${req.file.filename}`;
  return res.json({
    fileUrl,
    fileName: req.file.originalname,
    mimeType: req.file.mimetype,
    size: req.file.size,
  });
});

app.post("/api/reports/generate", requireAdminAuth, async (req, res) => {
  const { caseId, patientName, patientEmail, doctorEmail, conversationText, attachedImageUrl, attachedAudioUrl, urgencyLevelCode: bodyUrgencyCode } = req.body;

  if (!patientName || !conversationText) {
    return res.status(400).json({ error: "patientName and conversationText are required." });
  }

  const linkedCase = caseId ? cases.find((c) => c.id === caseId) : null;
  const summary = await generateConsultationSummaryWithAi({
    conversationText,
    urgencyLevel: linkedCase?.summary?.urgencyLevel,
    attachedImageUrl,
    attachedAudioUrl,
  });

  // Use linked-case urgency if available; fall back to client-provided value (survives server restarts)
  const resolvedUrgencyCode = linkedCase?.summary?.urgencyLevelCode ?? (bodyUrgencyCode ? Number(bodyUrgencyCode) : null);
  const followUpAction = getFollowUpRecommendation(resolvedUrgencyCode);

  const id = `RPT-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const now = new Date().toISOString();
  const events = [
    { at: now, actor: "system", action: "summary_generated", detail: "AI draft summary generated from consultation inputs." },
  ];

  if (followUpAction.required) {
    events.push({
      at: now, actor: "system", action: "follow_up_flagged",
      detail: `${followUpAction.urgencyLevel} case (L${followUpAction.urgencyLevelCode}): follow-up appointment recommended by ${followUpAction.recommendedFollowUpDate} (${followUpAction.daysFromNow} days). Awaiting doctor approval to dispatch patient notification.`,
    });
  }

  const report = {
    id, caseId: caseId || null, patientName,
    patientEmail: patientEmail || null, doctorEmail: doctorEmail || null,
    attachedImageUrl: attachedImageUrl || null, attachedAudioUrl: attachedAudioUrl || null,
    generatedSummary: summary,
    followUpAction: followUpAction.required ? followUpAction : null,
    resolvedUrgencyCode: resolvedUrgencyCode,   // exposed for UI diagnostics
    status: "pending_doctor_approval",
    createdAt: now, updatedAt: now,
    events,
  };
  consultationReports.unshift(report);
  return res.json(report);
});

app.post("/api/reports/:id/send", requireAdminAuth, (req, res) => {
  const report = consultationReports.find((r) => r.id === req.params.id);
  if (!report) return res.status(404).json({ error: "Report not found." });

  const { approverName } = req.body;
  if (!approverName) return res.status(400).json({ error: "approverName is required." });

  report.status = "approved_and_notified";
  report.updatedAt = new Date().toISOString();
  report.events.push({
    at: report.updatedAt, actor: approverName, action: "doctor_approved",
    detail: "Clinician approved AI draft summary for outbound communication.",
  });
  report.events.push({
    at: report.updatedAt, actor: "system", action: "summary_dispatched_simulated",
    detail: `Consultation summary sent (simulated) to patient=${report.patientEmail || "N/A"} and doctor=${report.doctorEmail || "N/A"}.`,
  });

  if (report.followUpAction?.required) {
    report.followUpAction.status = "notification_dispatched";
    report.followUpAction.approvedBy = approverName;
    report.followUpAction.approvedAt = report.updatedAt;
    const channels = report.patientEmail ? `${report.patientEmail} (email)` : "patient contact on file";
    report.events.push({
      at: report.updatedAt, actor: "system", action: "follow_up_notification_dispatched",
      detail: `Follow-up appointment reminder dispatched (simulated) to ${channels} via SMS, email, and WhatsApp. Recommended date: ${report.followUpAction.recommendedFollowUpDate}. Approved by ${approverName}.`,
    });

    // Stamp the follow-up onto the linked case so the patient-side polling reflects it
    if (report.caseId) {
      const linkedCase = cases.find((c) => c.id === report.caseId);
      if (linkedCase) {
        linkedCase.followUpScheduled = {
          reportId: report.id,
          urgencyLevelCode: report.followUpAction.urgencyLevelCode,
          urgencyLevel: report.followUpAction.urgencyLevel,
          recommendedFollowUpDate: report.followUpAction.recommendedFollowUpDate,
          daysFromInitialTriage: report.followUpAction.daysFromNow,
          scheduledBy: approverName,
          scheduledAt: report.updatedAt,
          notificationChannels: report.followUpAction.notificationChannels,
        };
        appendAudit(linkedCase, {
          actor: approverName,
          action: "follow_up_scheduled",
          detail: `Follow-up appointment scheduled for ${report.followUpAction.recommendedFollowUpDate} (${report.followUpAction.daysFromNow} days). Patient notified via SMS, email, and WhatsApp.`,
        });
      }
    }
  }

  return res.json(report);
});

/**
 * Human-in-the-loop override for government hospital operations.
 * Body: { actorName, reason, assignedDoctorId?, assignedSlot? }
 */
app.patch("/api/cases/:id", requireAdminAuth, (req, res) => {
  const found = cases.find((c) => c.id === req.params.id);
  if (!found) return res.status(404).json({ error: "Case not found." });

  const { actorName, reason, assignedDoctorId, assignedSlot } = req.body;
  if (!actorName || !reason) return res.status(400).json({ error: "actorName and reason are required." });

  let doctorName = found.summary.assignedDoctor;
  if (assignedDoctorId) {
    const doctor = doctors.find((d) => d.id === assignedDoctorId);
    if (!doctor) return res.status(400).json({ error: "Invalid assignedDoctorId." });
    found.summary.assignedDoctorId = doctor.id;
    found.summary.assignedDoctor = doctor.name;
    doctorName = doctor.name;
  }

  if (assignedSlot) found.summary.assignedSlot = assignedSlot;

  found.status = "human_override";
  appendAudit(found, {
    actor: actorName, action: "human_override", detail: reason,
    changes: { assignedDoctorId: assignedDoctorId || null, assignedSlot: assignedSlot || null },
  });

  const step4 = found.workflow.find((w) => w.step === 4);
  if (step4 && Array.isArray(step4.output)) {
    step4.output.push({
      type: "STAFF_OVERRIDE",
      status: "completed",
      details: `${actorName} adjusted assignment: ${doctorName} @ ${found.summary.assignedSlot}. Reason: ${reason}`,
    });

    const identityFlow = found.identityContext?.flow;
    const maskedPhone = found.identityContext?.maskedPhone || "on file";
    const maskedEmail = found.identityContext?.maskedEmail || "on file";
    const overrideNotice =
      identityFlow === "demo_oidc_simulated"
        ? {
            type: "PATIENT_OVERRIDE_NOTIFICATION",
            status: "completed",
            details:
              `Updated appointment notice sent to verified channels (SMS ${maskedPhone}, email ${maskedEmail}, WhatsApp ${maskedPhone}). ` +
              `Message includes new doctor/slot and override reason summary.`,
          }
        : {
            type: "PATIENT_OVERRIDE_NOTIFICATION",
            status: "queued",
            details: "Override notification queued. Dispatch requires verified identity or MRN-linked contacts in production.",
          };

    step4.output.push(overrideNotice);
    appendAudit(found, {
      actor: "system",
      action: overrideNotice.status === "completed" ? "override_notification_sent" : "override_notification_queued",
      detail: overrideNotice.details,
    });
  }

  return res.json(found);
});

app.post("/api/triage", async (req, res) => {
  const { fullName, age, symptoms, preferredTime, identityContext } = req.body;

  if (!fullName || !symptoms || age === undefined || age === null) {
    return res.status(400).json({ error: "fullName, age, and symptoms are required." });
  }

  const deterministicTriage = assessUrgency(symptoms);
  const aiAugmentation = await augmentTriageWithAi({ symptoms, deterministic: deterministicTriage });

  const result = buildTriageResult({
    fullName,
    age: Number(age),
    symptoms,
    preferredTime,
    identityContext: identityContext || null,
    triageOverride: {
      ...deterministicTriage,
      aiReasoning: aiAugmentation.aiReasoning,
      aiSuggestedLevelCode: aiAugmentation.aiSuggestedLevelCode,
      aiConfidence: aiAugmentation.aiConfidence || null,
      aiProviderStatus: aiAugmentation.aiProviderStatus,
      decisionMode: "hybrid_policy_with_ai_augmentation",
      finalDecisionSource: "deterministic_policy",
    },
  });

  const id = `CASE-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const referenceUuid = crypto.randomUUID();
  const now = new Date().toISOString();
  const caseRecord = {
    id, referenceUuid, status: "agent_completed",
    createdAt: now, updatedAt: now,
    ...result,
    auditTrail: [{
      at: now, actor: "system",
      action: "triage_pipeline_completed",
      detail: "Autonomous triage, match, schedule, and actions executed.",
    }],
  };

  cases.unshift(caseRecord);
  return res.json({ caseId: id, referenceUuid, status: caseRecord.status, ...result });
});

app.listen(port, () => {
  console.log(`Healthcare triage backend listening on port ${port}`);
});

refreshOpenDataContext();
