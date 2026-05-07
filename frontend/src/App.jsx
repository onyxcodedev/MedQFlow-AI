import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "./App.css";
import {
  clearPatientIdentity,
  createLimitedDemoIdentity,
  createVerifiedDemoIdentity,
  loadPatientIdentity,
  savePatientIdentity,
} from "./demoIdentityStorage.js";

const API_BASE = import.meta.env.VITE_API_BASE || "http://localhost:4010";
const ADMIN_TOKEN = import.meta.env.VITE_ADMIN_TOKEN || "";
const STEP_REVEAL_DELAY_MS = 1200;
const PAGE_SIZE = 8;

function adminHeaders(withBody = false) {
  const h = {};
  if (ADMIN_TOKEN) h["Authorization"] = `Bearer ${ADMIN_TOKEN}`;
  if (withBody) h["Content-Type"] = "application/json";
  return h;
}

// ─── Small shared components ──────────────────────────────────────────────────

function UrgencyBadge({ code, level }) {
  if (!code && !level) return <span>—</span>;
  return (
    <span className="urgencyBadge" data-level={code}>
      L{code} {level}
    </span>
  );
}

function InlineNotice({ type = "info", text }) {
  if (!text) return null;
  const normalized = type === "error" ? "error" : type === "success" ? "success" : "info";
  return <div className={`notice notice--${normalized}`}>{text}</div>;
}

function TablePagination({ page, totalPages, onChange }) {
  if (totalPages <= 1) return null;
  return (
    <div className="tablePagination">
      <button type="button" className="secondary" disabled={page <= 1} onClick={() => onChange(page - 1)}>
        Previous
      </button>
      <span className="tablePagination__meta">Page {page} of {totalPages}</span>
      <button type="button" className="secondary" disabled={page >= totalPages} onClick={() => onChange(page + 1)}>
        Next
      </button>
    </div>
  );
}

function LandingPage({ onEnter }) {
  return (
    <div className="landing">
      <div className="landing__content">
        <div className="landing__eyebrow">Adaptive Malaysia Healthcare System · Prototype</div>

        <h1 className="landing__title">MediQFlow AI</h1>
        <p className="landing__tagline">
          Intelligent patient intake and care coordination<br />
          for Malaysia&rsquo;s government hospitals.
        </p>

        <div className="landing__features">
          <div className="landing__feat">
            <div className="landing__featNum">01</div>
            <h3>Autonomous Triage</h3>
            <p>
              AI-augmented urgency scoring with a deterministic safety policy.
              The rule engine always has final say — AI only annotates.
            </p>
          </div>
          <div className="landing__feat">
            <div className="landing__featNum">02</div>
            <h3>Care Coordination</h3>
            <p>
              Specialist matching and preference-aware schedule optimisation,
              with SMS, email, and WhatsApp appointment alerts.
            </p>
          </div>
          <div className="landing__feat">
            <div className="landing__featNum">03</div>
            <h3>Human-in-the-Loop</h3>
            <p>
              Staff override with mandatory reason field and full audit trail.
              Every AI decision is explainable, auditable, and reversible.
            </p>
          </div>
          <div className="landing__feat">
            <div className="landing__featNum">04</div>
            <h3>Consultation Reports</h3>
            <p>
              AI-drafted post-visit summaries with a clinician approval gate
              before any patient-facing communication is dispatched.
            </p>
          </div>
        </div>

        <button className="landing__cta" onClick={onEnter}>
          Open application
        </button>

        <p className="landing__footer">
          Not for clinical use &nbsp;&middot;&nbsp; Open data:{" "}
          <a href="https://data.gov.my" target="_blank" rel="noreferrer">
            data.gov.my
          </a>{" "}
          &nbsp;&middot;&nbsp; KL government hospitals
        </p>
      </div>
    </div>
  );
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function parseAppointmentSlot(iso) {
  if (!iso) return { date: "—", time: "—" };
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { date: String(iso), time: "—" };
  return {
    date: d.toISOString().slice(0, 10),
    time: d.toTimeString().slice(0, 5),
  };
}

function getWorkflowStepOutput(result, stepNum) {
  return result.workflow?.find((s) => s.step === stepNum)?.output;
}

function buildAutonomousActionRows(result) {
  const raw = getWorkflowStepOutput(result, 4);
  if (!Array.isArray(raw)) return [];
  const titles = {
    BOOK_APPOINTMENT: "Appointment booked",
    PATIENT_NOTIFICATION: "Patient notification",
    ESCALATE_ALERT: "High priority alert",
    STAFF_OVERRIDE: "Staff override",
    PATIENT_OVERRIDE_NOTIFICATION: "Override notification",
  };
  return raw.map((a) => ({
    key: `${a.type}-${a.details?.slice(0, 24)}`,
    title: titles[a.type] || a.type.replaceAll("_", " "),
    detail: a.details || "",
    done: a.status === "completed" || a.status === "queued",
  }));
}

function sleep(ms) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function formatAuditAction(action) {
  const labels = {
    triage_pipeline_completed: "Agent triage pipeline completed",
    human_override: "Hospital staff override applied",
    override_notification_sent: "Override notification sent to patient channels",
    override_notification_queued: "Patient override notification prepared",
    follow_up_scheduled: "Follow-up appointment scheduled by clinician",
  };
  return labels[action] || action;
}

function notificationChannelState(result) {
  const actions = getWorkflowStepOutput(result, 4);
  if (!Array.isArray(actions)) return { sms: "unknown", email: "unknown", whatsapp: "unknown" };
  const notice = [...actions]
    .reverse()
    .find((a) => a.type === "PATIENT_OVERRIDE_NOTIFICATION" || a.type === "PATIENT_NOTIFICATION");
  if (!notice) return { sms: "unknown", email: "unknown", whatsapp: "unknown" };
  const mapped = notice.status === "completed" ? "sent (simulated)" : "queued";
  return { sms: mapped, email: mapped, whatsapp: mapped };
}

function getLatestOverrideNotificationStatus(result) {
  const actions = getWorkflowStepOutput(result, 4);
  if (!Array.isArray(actions)) return null;
  const latest = [...actions].reverse().find((a) => a.type === "PATIENT_OVERRIDE_NOTIFICATION");
  if (!latest) return null;
  return latest.status === "completed" ? "sent (simulated)" : "queued";
}

function formatResponseWindow(minutes) {
  if (!Number.isFinite(minutes)) return "N/A";
  if (minutes < 60)    return `${minutes} min`;
  if (minutes < 1440)  return `${Math.round(minutes / 60)} hr`;
  if (minutes < 10080) return `${Math.round(minutes / 1440)} day(s)`;
  return `${Math.round(minutes / 10080)} week(s)`;
}

function formatActionLabel(type) {
  return String(type || "")
    .toLowerCase()
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

// ─── App ──────────────────────────────────────────────────────────────────────

function App() {
  const [showLanding, setShowLanding] = useState(true);
  const [activeTab, setActiveTab] = useState("patient");
  const [patientSession, setPatientSession] = useState(null);
  const [identityStep, setIdentityStep] = useState("landing");

  const [form, setForm] = useState({ fullName: "", age: "", symptoms: "", preferredTime: "" });
  const [result, setResult] = useState(null);
  const [caseId, setCaseId] = useState(null);
  const [referenceUuid, setReferenceUuid] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [caseStatus, setCaseStatus] = useState(null);
  const [patientNotice, setPatientNotice] = useState("");
  const [patientLastUpdatedAt, setPatientLastUpdatedAt] = useState(null);
  const [openDataContext, setOpenDataContext] = useState(null);
  const [workflowPlayback, setWorkflowPlayback] = useState({ status: "idle", revealed: [], currentStep: 0 });
  const runTokenRef = useRef(0);
  const hasOverrideUpdate = caseStatus === "human_override";

  const [cases, setCases] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [selectedCaseId, setSelectedCaseId] = useState(null);
  const [adminLoading, setAdminLoading] = useState(false);
  const [overrideForm, setOverrideForm] = useState({ actorName: "", reason: "", assignedDoctorId: "", assignedSlot: "" });
  const [adminNotice, setAdminNotice] = useState({ type: "", text: "" });
  const [adminLastSyncedAt, setAdminLastSyncedAt] = useState(null);
  const [reportsLastSyncedAt, setReportsLastSyncedAt] = useState(null);
  const [adminQuery, setAdminQuery] = useState("");
  const [adminUrgencyFilter, setAdminUrgencyFilter] = useState("all");
  const [adminSort, setAdminSort] = useState("newest");
  const [adminPage, setAdminPage] = useState(1);
  const [reportQuery, setReportQuery] = useState("");
  const [reportUrgencyFilter, setReportUrgencyFilter] = useState("all");
  const [reportSort, setReportSort] = useState("newest");
  const [reportingPage, setReportingPage] = useState(1);
  const [reportsPage, setReportsPage] = useState(1);
  const [reportForm, setReportForm] = useState({
    caseId: "", patientName: "", patientEmail: "", doctorEmail: "",
    conversationText: "", attachedImageUrl: "", attachedAudioUrl: "",
    urgencyLevelCode: null, urgencyLevel: "",
  });
  const [reportApprover, setReportApprover] = useState("");
  const [reports, setReports] = useState([]);
  const [reportResult, setReportResult] = useState(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportNotice, setReportNotice] = useState({ type: "", text: "" });
  const [selectedReportCaseId, setSelectedReportCaseId] = useState(null);
  const [imageFile, setImageFile] = useState(null);
  const [audioFile, setAudioFile] = useState(null);
  const [imageUploadLoading, setImageUploadLoading] = useState(false);
  const [audioUploadLoading, setAudioUploadLoading] = useState(false);
  const [timelineCaseId, setTimelineCaseId] = useState(null);
  const [timelineOpen, setTimelineOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [commandQuery, setCommandQuery] = useState("");
  const commandInputRef = useRef(null);

  useEffect(() => {
    const saved = loadPatientIdentity();
    if (saved) setPatientSession(saved);
  }, []);

  useEffect(() => {
    if (patientSession?.flow === "demo_oidc_simulated" && patientSession.displayName) {
      setForm((f) => ({
        ...f,
        fullName: f.fullName.trim() ? f.fullName : patientSession.displayName,
      }));
    }
  }, [patientSession]);

  const canSubmit = useMemo(
    () => form.fullName.trim() && form.age && form.symptoms.trim(),
    [form]
  );

  const selectedCase = useMemo(
    () => cases.find((c) => c.id === selectedCaseId) || null,
    [cases, selectedCaseId]
  );
  const timelineCase = useMemo(
    () => cases.find((c) => c.id === timelineCaseId) || null,
    [cases, timelineCaseId]
  );

  const filteredAdminCases = useMemo(() => {
    let list = [...cases];
    const query = adminQuery.trim().toLowerCase();
    if (query) {
      list = list.filter((c) =>
        String(c.id || "").toLowerCase().includes(query) ||
        String(c.patient?.fullName || "").toLowerCase().includes(query) ||
        String(c.summary?.assignedDoctor || "").toLowerCase().includes(query)
      );
    }
    if (adminUrgencyFilter !== "all") {
      const urgency = Number(adminUrgencyFilter);
      list = list.filter((c) => Number(c.summary?.urgencyLevelCode) === urgency);
    }
    if (adminSort === "oldest") {
      list.sort((a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime());
    } else if (adminSort === "urgency_high") {
      list.sort((a, b) => Number(a.summary?.urgencyLevelCode || 99) - Number(b.summary?.urgencyLevelCode || 99));
    } else if (adminSort === "urgency_low") {
      list.sort((a, b) => Number(b.summary?.urgencyLevelCode || 0) - Number(a.summary?.urgencyLevelCode || 0));
    } else {
      list.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
    }
    return list;
  }, [cases, adminQuery, adminUrgencyFilter, adminSort]);

  const filteredReportingCases = useMemo(() => {
    let list = [...cases];
    const query = reportQuery.trim().toLowerCase();
    if (query) {
      list = list.filter((c) =>
        String(c.id || "").toLowerCase().includes(query) ||
        String(c.patient?.fullName || "").toLowerCase().includes(query) ||
        String(c.summary?.assignedDoctor || "").toLowerCase().includes(query)
      );
    }
    if (reportUrgencyFilter !== "all") {
      const urgency = Number(reportUrgencyFilter);
      list = list.filter((c) => Number(c.summary?.urgencyLevelCode) === urgency);
    }
    if (reportSort === "oldest") {
      list.sort((a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime());
    } else if (reportSort === "urgency_high") {
      list.sort((a, b) => Number(a.summary?.urgencyLevelCode || 99) - Number(b.summary?.urgencyLevelCode || 99));
    } else if (reportSort === "urgency_low") {
      list.sort((a, b) => Number(b.summary?.urgencyLevelCode || 0) - Number(a.summary?.urgencyLevelCode || 0));
    } else {
      list.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
    }
    return list;
  }, [cases, reportQuery, reportUrgencyFilter, reportSort]);

  const adminTotalPages = Math.max(1, Math.ceil(filteredAdminCases.length / PAGE_SIZE));
  const reportingTotalPages = Math.max(1, Math.ceil(filteredReportingCases.length / PAGE_SIZE));
  const reportsTotalPages = Math.max(1, Math.ceil(reports.length / PAGE_SIZE));

  const paginatedAdminCases = useMemo(() => {
    const start = (adminPage - 1) * PAGE_SIZE;
    return filteredAdminCases.slice(start, start + PAGE_SIZE);
  }, [filteredAdminCases, adminPage]);

  const paginatedReportingCases = useMemo(() => {
    const start = (reportingPage - 1) * PAGE_SIZE;
    return filteredReportingCases.slice(start, start + PAGE_SIZE);
  }, [filteredReportingCases, reportingPage]);

  const paginatedReports = useMemo(() => {
    const start = (reportsPage - 1) * PAGE_SIZE;
    return reports.slice(start, start + PAGE_SIZE);
  }, [reports, reportsPage]);

  useEffect(() => {
    setAdminPage(1);
  }, [adminQuery, adminUrgencyFilter, adminSort]);

  useEffect(() => {
    setReportingPage(1);
  }, [reportQuery, reportUrgencyFilter, reportSort]);

  useEffect(() => {
    if (adminPage > adminTotalPages) setAdminPage(adminTotalPages);
  }, [adminPage, adminTotalPages]);

  useEffect(() => {
    if (reportingPage > reportingTotalPages) setReportingPage(reportingTotalPages);
  }, [reportingPage, reportingTotalPages]);

  useEffect(() => {
    if (reportsPage > reportsTotalPages) setReportsPage(reportsTotalPages);
  }, [reportsPage, reportsTotalPages]);

  const loadAdminData = useCallback(async () => {
    setAdminLoading(true);
    try {
      const [casesRes, doctorsRes] = await Promise.all([
        fetch(`${API_BASE}/api/cases`, { headers: adminHeaders() }),
        fetch(`${API_BASE}/api/doctors`, { headers: adminHeaders() }),
      ]);
      if (!casesRes.ok || !doctorsRes.ok) throw new Error("Failed to load hospital dashboard data.");
      const casesPayload = await casesRes.json();
      const doctorsPayload = await doctorsRes.json();
      setCases(casesPayload.cases || []);
      setDoctors(doctorsPayload.doctors || []);
      setAdminLastSyncedAt(new Date().toISOString());
    } catch (e) {
      setAdminNotice({ type: "error", text: e.message });
    } finally {
      setAdminLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === "admin" || activeTab === "reporting") loadAdminData();
  }, [activeTab, loadAdminData]);

  // Auto-select the most-recent case when the reporting tab opens (if nothing is already linked)
  useEffect(() => {
    if (activeTab === "reporting" && cases.length > 0 && !selectedReportCaseId) {
      selectCaseForReport(cases[0]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cases, activeTab, selectedReportCaseId]);

  useEffect(() => {
    if (activeTab !== "reporting") return;
    let cancelled = false;
    const loadReports = async () => {
      try {
        const response = await fetch(`${API_BASE}/api/reports`, { headers: adminHeaders() });
        if (!response.ok) return;
        const payload = await response.json();
        if (!cancelled) {
          setReports(payload.reports || []);
          setReportsLastSyncedAt(new Date().toISOString());
        }
      } catch { /* silent */ }
    };
    loadReports();
    return () => { cancelled = true; };
  }, [activeTab]);

  const commandItems = useMemo(() => ([
    { id: "go-patient", label: "Go to Patient intake", run: () => setActiveTab("patient") },
    { id: "go-admin", label: "Go to Hospital admin", run: () => setActiveTab("admin") },
    { id: "go-reporting", label: "Go to Consultation report", run: () => setActiveTab("reporting") },
    { id: "refresh-admin", label: "Refresh admin queue", run: () => { setActiveTab("admin"); loadAdminData(); } },
    { id: "refresh-reports", label: "Refresh reports", run: () => setActiveTab("reporting") },
    {
      id: "focus-selected-case",
      label: selectedCaseId ? `Focus selected case (${selectedCaseId})` : "Focus selected case (none selected)",
      run: () => {
        if (!selectedCaseId) return;
        setActiveTab("admin");
        setTimelineCaseId(selectedCaseId);
        setTimelineOpen(true);
      },
    },
    {
      id: "generate-linked",
      label: reportForm.caseId ? `Generate report for linked case (${reportForm.caseId})` : "Generate report for linked case (none linked)",
      run: () => setActiveTab("reporting"),
    },
  ]), [loadAdminData, selectedCaseId, reportForm.caseId]);

  const filteredCommandItems = useMemo(() => {
    const q = commandQuery.trim().toLowerCase();
    if (!q) return commandItems;
    return commandItems.filter((x) => x.label.toLowerCase().includes(q));
  }, [commandItems, commandQuery]);

  useEffect(() => {
    const onKeyDown = (ev) => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "k") {
        ev.preventDefault();
        setCommandPaletteOpen(true);
      } else if (ev.key === "Escape") {
        setCommandPaletteOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!commandPaletteOpen) return;
    const id = window.setTimeout(() => commandInputRef.current?.focus(), 0);
    return () => window.clearTimeout(id);
  }, [commandPaletteOpen]);

  useEffect(() => {
    if (activeTab !== "patient") return;
    let cancelled = false;
    const loadContext = async () => {
      try {
        const response = await fetch(`${API_BASE}/api/open-data/context`);
        if (!response.ok) return;
        const payload = await response.json();
        if (!cancelled) setOpenDataContext(payload);
      } catch { /* optional */ }
    };
    loadContext();
    return () => { cancelled = true; };
  }, [activeTab]);

  const signOutPatient = () => {
    runTokenRef.current += 1;
    clearPatientIdentity();
    setPatientSession(null);
    setIdentityStep("landing");
    setForm({ fullName: "", age: "", symptoms: "", preferredTime: "" });
    setResult(null);
    setCaseId(null);
    setReferenceUuid(null);
    setCaseStatus(null);
    setPatientNotice("");
    setPatientLastUpdatedAt(null);
    setWorkflowPlayback({ status: "idle", revealed: [], currentStep: 0 });
    setError("");
  };

  const startNewCase = () => {
    runTokenRef.current += 1;
    setForm((prev) => ({ ...prev, symptoms: "", preferredTime: "" }));
    setResult(null);
    setCaseId(null);
    setReferenceUuid(null);
    setCaseStatus(null);
    setPatientNotice("");
    setPatientLastUpdatedAt(null);
    setWorkflowPlayback({ status: "idle", revealed: [], currentStep: 0 });
    setError("");
  };

  const beginVerifyFlow = () => setIdentityStep("handoff");

  const runSimulatedCallback = () => {
    setIdentityStep("callback");
    window.setTimeout(() => {
      const session = createVerifiedDemoIdentity();
      savePatientIdentity(session);
      setPatientSession(session);
      setIdentityStep("landing");
    }, 1400);
  };

  const chooseLimitedDemo = () => {
    const session = createLimitedDemoIdentity();
    savePatientIdentity(session);
    setPatientSession(session);
    setIdentityStep("landing");
  };

  const handleChange = (event) => {
    const { name, value } = event.target;
    setForm((prev) => ({ ...prev, [name]: value }));
  };

  const runTriage = async (event) => {
    event.preventDefault();
    runTokenRef.current += 1;
    const runToken = runTokenRef.current;
    setError("");
    setLoading(true);
    setResult(null);
    setCaseId(null);
    setReferenceUuid(null);
    setCaseStatus(null);
    setPatientNotice("");
    setPatientLastUpdatedAt(null);
    setWorkflowPlayback({ status: "idle", revealed: [], currentStep: 0 });

    const identityContext = patientSession
      ? {
          flow: patientSession.flow,
          maskedNationalId: patientSession.maskedNationalId,
          facility: patientSession.facility,
          maskedPhone: patientSession.maskedPhone,
          maskedEmail: patientSession.maskedEmail,
          displayName: patientSession.displayName,
        }
      : undefined;

    try {
      const response = await fetch(`${API_BASE}/api/triage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          age: Number(form.age),
          preferredTime: form.preferredTime || undefined,
          identityContext,
        }),
      });

      if (!response.ok) {
        const payload = await response.json();
        throw new Error(payload.error || "Unable to process triage.");
      }

      const payload = await response.json();
      if (runToken !== runTokenRef.current) return;
      setCaseId(payload.caseId || null);
      setReferenceUuid(payload.referenceUuid || null);
      setCaseStatus(payload.status || "agent_completed");
      setPatientLastUpdatedAt(new Date().toISOString());

      const normalizedResult = {
        patient: payload.patient,
        workflow: payload.workflow,
        summary: payload.summary,
        identityContext: payload.identityContext,
        status: payload.status || "agent_completed",
        auditTrail: [],
      };
      setResult(normalizedResult);

      const workflow = Array.isArray(normalizedResult.workflow) ? normalizedResult.workflow : [];
      if (!workflow.length) {
        setWorkflowPlayback({ status: "done", revealed: [], currentStep: 0 });
        return;
      }

      for (let index = 0; index < workflow.length; index += 1) {
        if (runToken !== runTokenRef.current) return;
        setWorkflowPlayback({ status: "running", revealed: workflow.slice(0, index + 1), currentStep: index + 1 });
        await sleep(STEP_REVEAL_DELAY_MS);
      }

      if (runToken === runTokenRef.current) {
        setWorkflowPlayback({ status: "done", revealed: workflow, currentStep: workflow.length });
      }
    } catch (apiError) {
      if (runToken === runTokenRef.current) {
        setError(apiError.message);
        setWorkflowPlayback({ status: "idle", revealed: [], currentStep: 0 });
      }
    } finally {
      if (runToken === runTokenRef.current) setLoading(false);
    }
  };

  useEffect(() => {
    if (!caseId || activeTab !== "patient") return undefined;
    let cancelled = false;

    const syncLatestCase = async () => {
      try {
        const response = await fetch(`${API_BASE}/api/cases/${caseId}`, { headers: adminHeaders() });
        if (!response.ok) return;
        const latest = await response.json();
        if (cancelled) return;

        setResult((prev) => {
          if (!prev) return prev;
          return {
            patient: latest.patient,
            workflow: latest.workflow,
            summary: latest.summary,
            identityContext: latest.identityContext || prev.identityContext,
            status: latest.status || prev.status,
            auditTrail: latest.auditTrail || prev.auditTrail || [],
          };
        });
        setReferenceUuid(latest.referenceUuid || null);
        if (latest.updatedAt) setPatientLastUpdatedAt(latest.updatedAt);

        if (latest.status !== caseStatus) {
          setCaseStatus(latest.status || null);
          if (latest.status === "human_override") {
            const latestOverrideStatus = getLatestOverrideNotificationStatus({ workflow: latest.workflow });
            const messageSuffix = latestOverrideStatus
              ? ` Override alert is ${latestOverrideStatus} via SMS/Email/WhatsApp.`
              : "";
            setPatientNotice(
              `Hospital has updated your appointment details. The summary below now reflects the latest assignment.${messageSuffix}`
            );
            const nextWorkflow = Array.isArray(latest.workflow) ? latest.workflow : [];
            setWorkflowPlayback({ status: "done", revealed: nextWorkflow, currentStep: nextWorkflow.length });
          }
        }
      } catch { /* silent polling */ }
    };

    syncLatestCase();
    const timer = window.setInterval(syncLatestCase, 8000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [activeTab, caseId, caseStatus]);

  const submitOverride = async (event) => {
    event.preventDefault();
    if (!selectedCaseId) return;
    setAdminNotice({ type: "", text: "" });
    try {
      const body = { actorName: overrideForm.actorName.trim(), reason: overrideForm.reason.trim() };
      if (overrideForm.assignedDoctorId) body.assignedDoctorId = overrideForm.assignedDoctorId;
      if (overrideForm.assignedSlot.trim()) {
        const rawSlot = overrideForm.assignedSlot.trim();
        body.assignedSlot = rawSlot.length === 16 ? `${rawSlot}:00` : rawSlot;
      }
      const response = await fetch(`${API_BASE}/api/cases/${selectedCaseId}`, {
        method: "PATCH",
        headers: adminHeaders(true),
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        const payload = await response.json();
        throw new Error(payload.error || "Override failed.");
      }
      setAdminNotice({ type: "success", text: "Override recorded. Audit trail updated." });
      setOverrideForm({ actorName: "", reason: "", assignedDoctorId: "", assignedSlot: "" });
      await loadAdminData();
    } catch (e) {
      setAdminNotice({ type: "error", text: e.message });
    }
  };

  const selectCaseForReport = (caseRecord) => {
    const inferredPatientEmail =
      caseRecord.identityContext?.flow === "demo_oidc_simulated"
        ? "patient-contact-from-mydigitalid@pending"
        : "";
    setSelectedReportCaseId(caseRecord.id);
    setReportForm((prev) => ({
      ...prev,
      caseId: caseRecord.id,
      patientName: caseRecord.patient?.fullName || prev.patientName,
      patientEmail: prev.patientEmail || inferredPatientEmail,
      doctorEmail: caseRecord.summary?.assignedDoctorEmail || prev.doctorEmail,
      urgencyLevelCode: caseRecord.summary?.urgencyLevelCode ?? null,
      urgencyLevel: caseRecord.summary?.urgencyLevel || "",
      conversationText: prev.conversationText.trim()
        ? prev.conversationText
        : `Doctor: Follow-up consultation for ${caseRecord.patient?.fullName || "patient"}.\nPatient: ${caseRecord.patient?.symptoms || "No symptoms provided."}\nDoctor: Plan review and management.`,
    }));
    setReportNotice({
      type: "success",
      text: `Loaded ${caseRecord.id}. Patient and case details are prefilled.`,
    });
  };

  const handleCaseRowAction = (action, caseRecord) => {
    if (!action || !caseRecord) return;
    if (action === "view") {
      setActiveTab("admin");
      setSelectedCaseId(caseRecord.id);
      return;
    }
    if (action === "generate") {
      setActiveTab("reporting");
      selectCaseForReport(caseRecord);
      return;
    }
    if (action === "override") {
      setActiveTab("admin");
      setSelectedCaseId(caseRecord.id);
      setAdminNotice({ type: "info", text: `Case ${caseRecord.id} selected. Complete the override form on the right panel.` });
      return;
    }
    if (action === "audit") {
      setActiveTab("admin");
      setSelectedCaseId(caseRecord.id);
      setTimelineCaseId(caseRecord.id);
      setTimelineOpen(true);
      setAdminNotice({ type: "info", text: `Audit timeline opened for ${caseRecord.id}.` });
    }
  };

  const openTimelineForCase = (caseRecord) => {
    if (!caseRecord?.id) return;
    setTimelineCaseId(caseRecord.id);
    setTimelineOpen(true);
  };

  const generateConsultationReport = async (event) => {
    event.preventDefault();
    setReportNotice({ type: "", text: "" });
    setReportResult(null);
    setReportLoading(true);
    try {
      // Resolve urgency: prefer reportForm value, fall back to live cases state,
      // fall back to selectedReportCaseId lookup — so urgency is never null if the
      // case is visible in the queue regardless of React state timing.
      const linkedId = reportForm.caseId.trim() || selectedReportCaseId || "";
      const caseInState = linkedId ? cases.find((c) => c.id === linkedId) : null;
      const resolvedUrgencyCode =
        reportForm.urgencyLevelCode ??
        caseInState?.summary?.urgencyLevelCode ??
        undefined;

      const response = await fetch(`${API_BASE}/api/reports/generate`, {
        method: "POST",
        headers: adminHeaders(true),
        body: JSON.stringify({
          ...reportForm,
          caseId: linkedId || undefined,
          attachedImageUrl: reportForm.attachedImageUrl.trim() || undefined,
          attachedAudioUrl: reportForm.attachedAudioUrl.trim() || undefined,
          urgencyLevelCode: resolvedUrgencyCode,
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Failed to generate report summary.");
      setReportResult(payload);
      setReportNotice({ type: "success", text: "Consultation summary generated. Awaiting doctor approval." });
      setReports((prev) => [payload, ...prev.filter((r) => r.id !== payload.id)]);
    } catch (e) {
      setReportNotice({ type: "error", text: e.message });
    } finally {
      setReportLoading(false);
    }
  };

  const approveAndSendReport = async () => {
    if (!reportResult?.id) return;
    if (!reportApprover.trim()) {
      setReportNotice({ type: "error", text: "Approver name is required before sending." });
      return;
    }
    setReportNotice({ type: "", text: "" });
    setReportLoading(true);
    try {
      const response = await fetch(`${API_BASE}/api/reports/${reportResult.id}/send`, {
        method: "POST",
        headers: adminHeaders(true),
        body: JSON.stringify({ approverName: reportApprover.trim() }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Failed to approve/send summary.");
      setReportResult(payload);
      setReports((prev) => [payload, ...prev.filter((r) => r.id !== payload.id)]);
      setReportNotice({ type: "success", text: "Doctor approval recorded and summary email dispatch simulated." });
    } catch (e) {
      setReportNotice({ type: "error", text: e.message });
    } finally {
      setReportLoading(false);
    }
  };

  const uploadConsultationFile = async (fileType) => {
    const file = fileType === "image" ? imageFile : audioFile;
    if (!file) {
      setReportNotice({ type: "error", text: `Please select a ${fileType} file first.` });
      return;
    }
    if (fileType === "image") setImageUploadLoading(true);
    if (fileType === "audio") setAudioUploadLoading(true);
    setReportNotice({ type: "", text: "" });
    try {
      const formData = new FormData();
      formData.append("fileType", fileType);
      formData.append("file", file);
      const response = await fetch(`${API_BASE}/api/uploads`, { method: "POST", body: formData });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || `Failed to upload ${fileType}.`);
      if (fileType === "image") {
        setReportForm((p) => ({ ...p, attachedImageUrl: payload.fileUrl }));
        setImageFile(null);
      } else {
        setReportForm((p) => ({ ...p, attachedAudioUrl: payload.fileUrl }));
        setAudioFile(null);
      }
      setReportNotice({ type: "success", text: `${fileType} uploaded successfully.` });
    } catch (e) {
      setReportNotice({ type: "error", text: e.message });
    } finally {
      if (fileType === "image") setImageUploadLoading(false);
      if (fileType === "audio") setAudioUploadLoading(false);
    }
  };

  const renderPatientIdentityWizard = () => {
    if (identityStep === "callback") {
      return (
        <section className="panel authPanel">
          <h2>Completing secure sign-in…</h2>
          <p className="placeholder">Do not close this window. Simulating OIDC token exchange.</p>
          <div className="spinner" aria-hidden />
          <p className="finePrint">
            Demo only: simulating authorization code exchange and session cookie creation.
          </p>
        </section>
      );
    }

    if (identityStep === "handoff") {
      return (
        <section className="panel authPanel">
          <h2>Verify your identity (demo)</h2>
          <p className="authLead">
            This screen mirrors a production <strong>OpenID Connect</strong> handoff. We do not collect
            passwords in this prototype.
          </p>
          <ul className="authBullets">
            <li>We request only what is needed to match you to a hospital context and explain notifications.</li>
            <li>Masked phone and email represent values <strong>on file</strong> after verification.</li>
            <li>Production requires MyDigital ID (or equivalent) <strong>relying-party onboarding</strong>.</li>
          </ul>
          <div className="authActions">
            <button type="button" className="secondary" onClick={() => setIdentityStep("landing")}>
              Back
            </button>
            <button type="button" onClick={runSimulatedCallback}>
              Continue
            </button>
          </div>
          <p className="finePrint">
            No official MyDigital ID branding is shown because this build is not a registered relying party.
          </p>
        </section>
      );
    }

    return (
      <section className="panel authPanel">
        <h2>Before triage</h2>
        <p className="authLead">
          Verified identity is how a government hospital can route notifications safely without asking you to
          retype phone and email every time.
        </p>
        <div className="authActions stacked">
          <button type="button" onClick={beginVerifyFlow}>
            Continue to verify identity (simulated OIDC)
          </button>
          <button type="button" className="secondary" onClick={chooseLimitedDemo}>
            Continue without verification (limited demo)
          </button>
        </div>
        <p className="finePrint">
          Hospital staff can use the <strong>Hospital admin</strong> tab anytime — no patient sign-in required
          for that demo path.
        </p>
      </section>
    );
  };

  // ─── Show landing page ───────────────────────────────────────────────────────
  if (showLanding) {
    return <LandingPage onEnter={() => setShowLanding(false)} />;
  }

  // ─── Main app ────────────────────────────────────────────────────────────────
  return (
    <main className="container">
      <header className="hero">
        <div className="hero__inner">
          <div className="hero__text">
            <p className="tag">Adaptive Malaysia Healthcare System · Prototype</p>
            <h1>MediQFlow AI</h1>
            <p className="subtitle">
              Patient intake with a <strong>simulated identity handoff</strong>, plus hospital operations: autonomous
              triage, scheduling, alerts, and staff override with audit trail.
            </p>
          </div>
          <div className="hero__actions">
            <button
              type="button"
              className="hero__backBtn"
              onClick={() => setCommandPaletteOpen(true)}
            >
              ⌘/Ctrl + K
            </button>
            <button
              type="button"
              className="hero__backBtn"
              onClick={() => setShowLanding(true)}
            >
              ← Back to overview
            </button>
          </div>
        </div>
      </header>

      <nav className="tabs" aria-label="Primary">
        <button
          type="button"
          className={activeTab === "patient" ? "tab active" : "tab"}
          onClick={() => setActiveTab("patient")}
        >
          <span className="tab__icon">&#9786;</span>
          Patient intake
        </button>
        <button
          type="button"
          className={activeTab === "admin" ? "tab active" : "tab"}
          onClick={() => setActiveTab("admin")}
        >
          <span className="tab__icon">&#9783;</span>
          Hospital admin
        </button>
        <button
          type="button"
          className={activeTab === "reporting" ? "tab active" : "tab"}
          onClick={() => setActiveTab("reporting")}
        >
          <span className="tab__icon">&#9741;</span>
          Consultation report
        </button>
      </nav>

      <section className="appStatusBar" aria-label="Workspace status">
        <div className="appStatusBar__item">
          <span>Active workspace</span>
          <strong>{activeTab === "patient" ? "Patient intake" : activeTab === "admin" ? "Hospital admin" : "Consultation report"}</strong>
        </div>
        <div className="appStatusBar__item">
          <span>Cases in queue</span>
          <strong>{cases.length}</strong>
        </div>
        <div className="appStatusBar__item">
          <span>Admin sync</span>
          <strong>{adminLastSyncedAt ? new Date(adminLastSyncedAt).toLocaleTimeString() : "Not synced yet"}</strong>
        </div>
        <div className="appStatusBar__item">
          <span>Reports sync</span>
          <strong>{reportsLastSyncedAt ? new Date(reportsLastSyncedAt).toLocaleTimeString() : "Not synced yet"}</strong>
        </div>
      </section>

      {/* ── Patient tab ── */}
      {activeTab === "patient" && !patientSession && renderPatientIdentityWizard()}

      {activeTab === "patient" && patientSession && (
        <>
          <section className="sessionBanner" role="status">
            <div>
              <strong>
                {patientSession.flow === "demo_oidc_simulated"
                  ? "Verified session (simulated)"
                  : "Limited demo session"}
              </strong>
              <p className="sessionMeta">
                {patientSession.flow === "demo_oidc_simulated" ? (
                  <>
                    <span>{patientSession.displayName}</span>
                    <span className="sep">·</span>
                    <span className="mono">ID {patientSession.maskedNationalId}</span>
                    <span className="sep">·</span>
                    <span>{patientSession.facility}</span>
                  </>
                ) : (
                  <span>{patientSession.sessionNote}</span>
                )}
              </p>
              <p className="sessionMeta caseContext">
                Current case: <strong>{caseId || "none selected"}</strong>
              </p>
            </div>
            <div className="sessionActions">
              <button type="button" className="secondary smallBtn" onClick={startNewCase}>
                New case
              </button>
              <button type="button" className="secondary smallBtn" onClick={signOutPatient}>
                Sign out
              </button>
            </div>
          </section>

          {patientSession.flow === "limited_demo" && (
            <div className="callout warn">
              <strong>Limited demo.</strong> Step 4 will mark patient notification as <code>queued</code>, not sent,
              until identity is verified in production.
            </div>
          )}

          <section className="panel">
            <h2>Patient intake</h2>
            <form onSubmit={runTriage} className="form">
              <div className="formRow">
                <label>
                  Full name
                  <input name="fullName" value={form.fullName} onChange={handleChange} placeholder="Nur Aisyah" />
                </label>
                <label>
                  Age
                  <input name="age" type="number" min="0" value={form.age} onChange={handleChange} placeholder="35" />
                </label>
              </div>
              <label>
                Symptoms and concerns
                <textarea
                  name="symptoms"
                  value={form.symptoms}
                  onChange={handleChange}
                  placeholder="Chest pain with shortness of breath since last night."
                  rows={4}
                />
              </label>
              <label>
                Preferred slot (optional)
                <input name="preferredTime" type="datetime-local" value={form.preferredTime} onChange={handleChange} />
              </label>
              <button disabled={!canSubmit || loading}>
                {loading ? "Running agent…" : "Run autonomous triage"}
              </button>
            </form>
            {error && <p className="error">{error}</p>}
            {caseId && (
              <p className="caseId">
                Case ID: <code>{caseId}</code> — visible in Hospital admin queue.
              </p>
            )}
          </section>

          <section className="panel">
            <h2>Agent workflow output</h2>
            {!result && (
              <p className="placeholder">
                Submit a patient case to run each autonomous step live. The appointment card appears after all steps complete.
              </p>
            )}

            {result && (
              <>
                <p className="lastUpdated mono">
                  Last updated:{" "}
                  {patientLastUpdatedAt ? new Date(patientLastUpdatedAt).toLocaleString() : "just now"}
                </p>
                <InlineNotice type="info" text={patientNotice} />
                {workflowPlayback.status === "running" && (
                  <div className="agentProgress">
                    <strong>Running step {workflowPlayback.currentStep} of {result.workflow?.length || 0}</strong>
                    <p>Showing reasoning and actions in sequence for visibility.</p>
                  </div>
                )}

                <div className="steps">
                  {workflowPlayback.revealed.map((step, idx) => (
                    <article
                      key={step.step}
                      className={
                        workflowPlayback.status === "running" && idx === workflowPlayback.revealed.length - 1
                          ? "stepCard isActive"
                          : "stepCard"
                      }
                    >
                      <div className="stepCard__header">
                        <span className="stepCard__num">{step.step}</span>
                        <h3>{step.name}</h3>
                      </div>

                      {step.step === 1 && (
                        <div className="workflowContent">
                          <div className="workflowMetricGrid">
                            <div>
                              <span>Urgency</span>
                              <UrgencyBadge code={step.output?.urgencyLevelCode} level={step.output?.urgencyLevel} />
                            </div>
                            <div><span>Score</span><strong>{step.output?.urgencyScore}</strong></div>
                            <div><span>Target response</span><strong>{formatResponseWindow(step.output?.targetResponseMins)}</strong></div>
                            <div><span>Suggested specialty</span><strong>{step.output?.suspectedSpecialty}</strong></div>
                          </div>
                          <p className="workflowRationale">{step.output?.rationale}</p>
                          <p className="workflowRationale">
                            <strong>AI augmentation:</strong> {step.output?.aiReasoning || "Not available"}
                          </p>
                          <p className="workflowRationale">
                            <strong>Final decision:</strong> {step.output?.finalDecisionSource || "deterministic_policy"}{" "}
                            | <strong>AI status:</strong> {step.output?.aiProviderStatus || "fallback"}
                          </p>
                        </div>
                      )}
                      {step.step === 2 && (
                        <div className="workflowContent">
                          <div className="workflowMetricGrid">
                            <div><span>Assigned doctor</span><strong>{step.output?.doctorName}</strong></div>
                            <div><span>Specialty</span><strong>{step.output?.specialty}</strong></div>
                            <div><span>Hospital</span><strong>{step.output?.hospital}</strong></div>
                            <div><span>Alternatives</span><strong>{step.output?.alternatives?.length || 0}</strong></div>
                          </div>
                          <p className="workflowRationale">{step.output?.rationale}</p>
                        </div>
                      )}
                      {step.step === 3 && (
                        <div className="workflowContent">
                          <div className="workflowMetricGrid">
                            <div><span>Assigned slot</span><strong>{step.output?.assignedSlot || "N/A"}</strong></div>
                            <div><span>Expected wait</span><strong>{formatResponseWindow(step.output?.expectedWaitMins)}</strong></div>
                          </div>
                          <p className="workflowRationale"><strong>Queue policy:</strong> {step.output?.queuePolicy}</p>
                          <p className="workflowRationale">{step.output?.rationale}</p>
                        </div>
                      )}
                      {step.step === 4 && (
                        <div className="workflowContent">
                          <ul className="workflowActionList">
                            {(Array.isArray(step.output) ? step.output : []).map((action, actionIdx) => (
                              <li key={`${action.type}-${actionIdx}`}>
                                <div className="workflowActionHead">
                                  <strong>{formatActionLabel(action.type)}</strong>
                                  <span className={action.status === "completed" ? "statusPill successPill" : "statusPill pendingPill"}>
                                    {action.status}
                                  </span>
                                </div>
                                <p>{action.details}</p>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </article>
                  ))}
                </div>

                {workflowPlayback.status !== "done" && (
                  <p className="resultLead">
                    Appointment confirmation will appear after the full sense-reason-decide-act cycle completes.
                  </p>
                )}

                {workflowPlayback.status === "done" && (
                  <>
                    <div className="confirmationCard" aria-labelledby="confirmation-title">
                      <div className="confirmationCard__top">
                        <div className="confirmationCard__titleRow">
                          <span className="confirmationCard__check" aria-hidden>&#10003;</span>
                          <h3 id="confirmation-title" className="confirmationCard__title">Appointment confirmed</h3>
                          <span className="confirmationCard__badge">Confirmed</span>
                        </div>
                        <p className="confirmationCard__id mono">ID: {referenceUuid || caseId || "—"}</p>
                        <div className="confirmationCard__grid">
                          <div className="confirmationCard__cell">
                            <span className="confirmationCard__label">Patient</span>
                            <span className="confirmationCard__value">{result.patient?.fullName || "—"}</span>
                          </div>
                          <div className="confirmationCard__cell">
                            <span className="confirmationCard__label">IC number</span>
                            <span className="confirmationCard__value mono">
                              {patientSession?.flow === "demo_oidc_simulated"
                                ? patientSession.demoIcFormatted || patientSession.maskedNationalId || "—"
                                : "— (not from verified record)"}
                            </span>
                          </div>
                          <div className="confirmationCard__cell">
                            <span className="confirmationCard__label">Doctor</span>
                            <span className="confirmationCard__value">{result.summary?.assignedDoctor || "—"}</span>
                          </div>
                          <div className="confirmationCard__cell">
                            <span className="confirmationCard__label">Specialty</span>
                            <span className="confirmationCard__value">{getWorkflowStepOutput(result, 2)?.specialty || "—"}</span>
                          </div>
                          <div className="confirmationCard__cell">
                            <span className="confirmationCard__label">Appointment date</span>
                            <span className="confirmationCard__value">{parseAppointmentSlot(result.summary?.assignedSlot).date}</span>
                          </div>
                          <div className="confirmationCard__cell">
                            <span className="confirmationCard__label">Appointment time</span>
                            <span className="confirmationCard__value">{parseAppointmentSlot(result.summary?.assignedSlot).time}</span>
                          </div>
                          <div className="confirmationCard__cell">
                            <span className="confirmationCard__label">Urgency level</span>
                            <span className="confirmationCard__value">
                              <UrgencyBadge
                                code={result.summary?.urgencyLevelCode}
                                level={result.summary?.urgencyLevel}
                              />
                            </span>
                          </div>
                          <div className="confirmationCard__cell span2">
                            <span className="confirmationCard__label">Symptoms</span>
                            <span className="confirmationCard__value confirmationCard__symptoms">
                              {result.patient?.symptoms?.trim() || "—"}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="confirmationCard__divider" />

                      <div className="confirmationCard__actions">
                        <div className="confirmationCard__actionsHead">
                          <span className="confirmationCard__robot" aria-hidden>[AI]</span>
                          <h4>Autonomous actions performed</h4>
                        </div>
                        <ul className="confirmationCard__actionList">
                          {buildAutonomousActionRows(result).map((row) => (
                            <li key={row.key}>
                              <span className="confirmationCard__actionCheck" aria-hidden>&#10003;</span>
                              <div>
                                <strong>{row.title}</strong>
                                {row.detail ? <p className="confirmationCard__actionDetail">{row.detail}</p> : null}
                              </div>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="confirmationCard__facility">
                        <div className="confirmationCard__facilityHead">
                          <span className="confirmationCard__pin" aria-hidden>[+]</span>
                          <div>
                            <strong>Recommended facility</strong>
                            <p className="confirmationCard__facilityLine">
                              {getWorkflowStepOutput(result, 2)?.hospital || "Hospital Kuala Lumpur"}, Kuala Lumpur
                            </p>
                            <p className="confirmationCard__facilityMeta">Departments available: 8</p>
                          </div>
                        </div>
                      </div>

                      <p className="confirmationCard__foot">
                        Patient-facing summary. Operational case reference: <code>{caseId}</code>.
                      </p>
                    </div>

                    <div className="patientRecordCard">
                      <div className="patientRecordHead">
                        <h3>Patient booking record (demo operations queue)</h3>
                        {hasOverrideUpdate && <span className="updateBadge">NEW UPDATE</span>}
                      </div>
                      <p className="patientRecordHint">Shows what happened to your booking and notification dispatch state.</p>
                      <div className="channelGrid">
                        {(() => {
                          const channel = notificationChannelState(result);
                          const overrideStatus = getLatestOverrideNotificationStatus(result);
                          return (
                            <>
                              <div className="channelCell"><span>SMS</span><strong>{channel.sms}</strong></div>
                              <div className="channelCell"><span>Email</span><strong>{channel.email}</strong></div>
                              <div className="channelCell"><span>WhatsApp</span><strong>{channel.whatsapp}</strong></div>
                              <div className="channelCell channelCellWide">
                                <span>Override notification</span>
                                <strong>{overrideStatus || "not triggered"}</strong>
                              </div>
                            </>
                          );
                        })()}
                      </div>
                      {/* Follow-up appointment block — appears after doctor approves the consultation report */}
                    {result.followUpScheduled && (
                      <div className="followUpScheduledBlock">
                        <div className="followUpScheduledBlock__header">
                          <div className="followUpScheduledBlock__titleRow">
                            <span className="followUpScheduledBlock__icon" aria-hidden>&#8635;</span>
                            <h4>Follow-up appointment scheduled</h4>
                            <span className="statusPill successPill">Notified</span>
                          </div>
                          <p className="followUpScheduledBlock__sub">
                            Your doctor has scheduled a follow-up and notified you via all registered channels.
                          </p>
                        </div>
                        <div className="channelGrid">
                          <div className="channelCell">
                            <span>Follow-up date</span>
                            <strong>{result.followUpScheduled.recommendedFollowUpDate}</strong>
                          </div>
                          <div className="channelCell">
                            <span>Days from initial triage</span>
                            <strong>{result.followUpScheduled.daysFromInitialTriage} days</strong>
                          </div>
                          <div className="channelCell">
                            <span>Urgency basis</span>
                            <UrgencyBadge
                              code={result.followUpScheduled.urgencyLevelCode}
                              level={result.followUpScheduled.urgencyLevel}
                            />
                          </div>
                          <div className="channelCell">
                            <span>Approved by</span>
                            <strong>{result.followUpScheduled.scheduledBy}</strong>
                          </div>
                          <div className="channelCell channelCellWide">
                            <span>Notification channels</span>
                            <strong>{(result.followUpScheduled.notificationChannels || []).map((c) => c.toUpperCase()).join(" · ")}</strong>
                          </div>
                        </div>
                      </div>
                    )}

                    <ul className="patientTimeline">
                        {(result.auditTrail || []).map((entry, idx) => (
                          <li key={`${entry.at || "time"}-${idx}`}
                            className={entry.action === "follow_up_scheduled" ? "patientTimeline__followUp" : ""}
                          >
                            <span className="mono">{entry.at ? new Date(entry.at).toLocaleString() : "—"}</span>
                            <strong>{formatAuditAction(entry.action)}</strong>
                            <p>
                              {entry.detail || "No additional detail."}
                              {entry.actor ? ` (actor: ${entry.actor})` : ""}
                            </p>
                          </li>
                        ))}
                        {(!result.auditTrail || result.auditTrail.length === 0) && (
                          <li>
                            <span className="mono">{new Date().toLocaleString()}</span>
                            <strong>Booking recorded</strong>
                            <p>Awaiting latest audit sync from hospital queue.</p>
                          </li>
                        )}
                      </ul>
                    </div>

                    {openDataContext?.kualaLumpur?.hospitals?.length > 0 && (
                      <div className="openDataBlock">
                        <h4>Kuala Lumpur government hospital data context</h4>
                        <p>
                          Sources: official open datasets from{" "}
                          <a href="https://storage.data.gov.my/healthcare/healthcare_staff.csv" target="_blank" rel="noreferrer">healthcare_staff.csv</a>{" "}
                          and{" "}
                          <a href="https://storage.data.gov.my/healthcare/hospital_beds.csv" target="_blank" rel="noreferrer">hospital_beds.csv</a>.
                        </p>
                        <p className="openDataMeta">
                          KL total staff: <strong>{openDataContext.kualaLumpur.staffTotalLatest ?? "N/A"}</strong>{" "}
                          (date: {openDataContext.kualaLumpur.dataDateStaff || "N/A"}) | KL total beds:{" "}
                          <strong>{openDataContext.kualaLumpur.bedsTotalLatest ?? "N/A"}</strong>{" "}
                          (date: {openDataContext.kualaLumpur.dataDateBeds || "N/A"})
                        </p>
                        <p className="openDataMeta">{openDataContext.kualaLumpur.estimationMethod}</p>
                        <div className="tableWrap">
                          <table className="queueTable compact">
                            <thead>
                              <tr>
                                <th>Hospital</th><th>District</th>
                                <th>Est. staff</th><th>Est. beds</th>
                              </tr>
                            </thead>
                            <tbody>
                              {openDataContext.kualaLumpur.hospitals.map((h) => (
                                <tr key={h.name}>
                                  <td>{h.name}</td><td>{h.district}</td>
                                  <td>{h.estimatedStaff ?? "N/A"}</td><td>{h.estimatedBeds ?? "N/A"}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </section>
        </>
      )}

      {/* ── Admin tab ── */}
      {activeTab === "admin" && (
        <>
          <section className="panel">
            <div className="adminHeader">
              <h2>Operations queue</h2>
              <button type="button" className="secondary" onClick={loadAdminData} disabled={adminLoading}>
                {adminLoading ? "Refreshing…" : "Refresh queue"}
              </button>
            </div>
            <InlineNotice type={adminNotice.type || "info"} text={adminNotice.text} />
            <div className="queueToolbar">
              <input
                value={adminQuery}
                onChange={(e) => setAdminQuery(e.target.value)}
                placeholder="Search by case ID, patient, or doctor"
                aria-label="Search operations queue"
              />
              <select value={adminUrgencyFilter} onChange={(e) => setAdminUrgencyFilter(e.target.value)} aria-label="Filter by urgency">
                <option value="all">All urgencies</option>
                <option value="1">L1 Emergency</option>
                <option value="2">L2 Urgent</option>
                <option value="3">L3 Semi-Urgent</option>
                <option value="4">L4 Routine</option>
                <option value="5">L5 Non-Urgent</option>
              </select>
              <select value={adminSort} onChange={(e) => setAdminSort(e.target.value)} aria-label="Sort operations queue">
                <option value="newest">Sort: Newest first</option>
                <option value="oldest">Sort: Oldest first</option>
                <option value="urgency_high">Sort: Highest urgency</option>
                <option value="urgency_low">Sort: Lowest urgency</option>
              </select>
            </div>
            {cases.length === 0 && !adminLoading && (
              <p className="placeholder">No cases yet. Run triage from Patient intake.</p>
            )}
            {adminLoading && <p className="placeholder">Loading…</p>}
            {cases.length > 0 && (
              <>
              <div className="tableWrap">
                <table className="queueTable stickyHead">
                  <thead>
                    <tr>
                      <th>Case</th><th>Patient</th><th>Urgency</th>
                      <th>Doctor</th><th>Slot</th><th>Status</th><th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedAdminCases.map((c) => (
                      <tr
                        key={c.id}
                        className={selectedCaseId === c.id ? "selected" : ""}
                        onClick={() => setSelectedCaseId(c.id)}
                        onKeyDown={(ev) => {
                          if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); setSelectedCaseId(c.id); }
                        }}
                        tabIndex={0}
                        role="button"
                      >
                        <td><code>{c.id}</code></td>
                        <td>{c.patient?.fullName}</td>
                        <td>
                          <UrgencyBadge code={c.summary?.urgencyLevelCode} level={c.summary?.urgencyLevel} />
                        </td>
                        <td>{c.summary?.assignedDoctor}</td>
                        <td className="mono">{c.summary?.assignedSlot}</td>
                        <td>
                          <span className={c.status === "human_override" ? "statusPill pendingPill" : "statusPill successPill"}>
                            {c.status}
                          </span>
                        </td>
                        <td onClick={(ev) => ev.stopPropagation()}>
                          <select
                            className="rowActionMenu"
                            defaultValue=""
                            onChange={(ev) => {
                              handleCaseRowAction(ev.target.value, c);
                              ev.target.value = "";
                            }}
                            aria-label={`Actions for ${c.id}`}
                          >
                            <option value="" disabled>Actions...</option>
                            <option value="view">View</option>
                            <option value="generate">Generate</option>
                            <option value="override">Override</option>
                            <option value="audit">Audit</option>
                          </select>
                        </td>
                      </tr>
                    ))}
                    {paginatedAdminCases.length === 0 && (
                      <tr>
                        <td colSpan={7} className="placeholder">No cases match current filters.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <TablePagination page={adminPage} totalPages={adminTotalPages} onChange={setAdminPage} />
              </>
            )}
          </section>

          <section className="panel">
            <div className="adminHeader">
              <h2>Case detail and staff override</h2>
              {selectedCase && (
                <button
                  type="button"
                  className="secondary"
                  onClick={() => openTimelineForCase(selectedCase)}
                >
                  Open timeline drawer
                </button>
              )}
            </div>
            {!selectedCase && (
              <p className="placeholder">Select a row in the queue to review audit and override.</p>
            )}
            {selectedCase && (
              <div className="adminDetail adminDetailGrid">
                <div className="adminDetailMain">
                  <div className="summary compact">
                    <div><span>Case</span><strong><code>{selectedCase.id}</code></strong></div>
                    <div><span>Patient</span><strong>{selectedCase.patient?.fullName}</strong></div>
                    <div>
                      <span>Urgency</span>
                      <UrgencyBadge code={selectedCase.summary?.urgencyLevelCode} level={selectedCase.summary?.urgencyLevel} />
                    </div>
                    <div><span>Status</span><strong>{selectedCase.status}</strong></div>
                    <div><span>Assigned doctor</span><strong>{selectedCase.summary?.assignedDoctor}</strong></div>
                    <div><span>Assigned slot</span><strong className="mono">{selectedCase.summary?.assignedSlot || "—"}</strong></div>
                    <div><span>Symptoms</span><strong className="wrap">{selectedCase.patient?.symptoms}</strong></div>
                    <div><span>Audit events</span><strong>{selectedCase.auditTrail?.length || 0}</strong></div>
                  </div>
                  <h3>Audit trail</h3>
                  <ul className="auditList">
                    {selectedCase.auditTrail?.map((entry, i) => (
                      <li key={`${entry.at}-${i}`}>
                        <span className="mono">{entry.at}</span> — <strong>{entry.actor}</strong>:{" "}
                        {entry.action}{entry.detail ? ` — ${entry.detail}` : ""}
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="adminDetailSide">
                  <h3>Human override (Responsible AI)</h3>
                  <form className="form overrideForm" onSubmit={submitOverride}>
                    <label>
                      Staff name
                      <input
                        value={overrideForm.actorName}
                        onChange={(e) => setOverrideForm((p) => ({ ...p, actorName: e.target.value }))}
                        placeholder="Pn. Siti, Klinik Pakar"
                        required
                      />
                    </label>
                    <label>
                      Reason (required for audit)
                      <input
                        value={overrideForm.reason}
                        onChange={(e) => setOverrideForm((p) => ({ ...p, reason: e.target.value }))}
                        placeholder="Patient referred to different specialty"
                        required
                      />
                    </label>
                    <label>
                      Reassign doctor (optional)
                      <select
                        value={overrideForm.assignedDoctorId}
                        onChange={(e) => setOverrideForm((p) => ({ ...p, assignedDoctorId: e.target.value }))}
                      >
                        <option value="">— keep current —</option>
                        {doctors.map((d) => (
                          <option key={d.id} value={d.id}>{d.name} ({d.specialty})</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      New appointment slot (optional)
                      <input
                        value={overrideForm.assignedSlot}
                        onChange={(e) => setOverrideForm((p) => ({ ...p, assignedSlot: e.target.value }))}
                        type="datetime-local"
                      />
                    </label>
                    <button type="submit">Record override</button>
                  </form>
                </div>
              </div>
            )}
          </section>
        </>
      )}

      {/* ── Reporting tab ── */}
      {activeTab === "reporting" && (
        <>
          <section className="panel">
            <h2>Consultation queue</h2>
            <p className="placeholder">
              Click a row to load the case into the form below. L1–L3 cases will auto-generate a follow-up appointment card.
            </p>
            <div className="queueToolbar">
              <input
                value={reportQuery}
                onChange={(e) => setReportQuery(e.target.value)}
                placeholder="Search by case ID, patient, or doctor"
                aria-label="Search consultation queue"
              />
              <select value={reportUrgencyFilter} onChange={(e) => setReportUrgencyFilter(e.target.value)} aria-label="Filter consultation queue by urgency">
                <option value="all">All urgencies</option>
                <option value="1">L1 Emergency</option>
                <option value="2">L2 Urgent</option>
                <option value="3">L3 Semi-Urgent</option>
                <option value="4">L4 Routine</option>
                <option value="5">L5 Non-Urgent</option>
              </select>
              <select value={reportSort} onChange={(e) => setReportSort(e.target.value)} aria-label="Sort consultation queue">
                <option value="newest">Sort: Newest first</option>
                <option value="oldest">Sort: Oldest first</option>
                <option value="urgency_high">Sort: Highest urgency</option>
                <option value="urgency_low">Sort: Lowest urgency</option>
              </select>
            </div>
            {cases.length === 0 ? (
              <p className="placeholder">No cases yet. Run patient intake first, then return here.</p>
            ) : (
              <>
                <div className="tableWrap">
                  <table className="queueTable stickyHead">
                    <thead>
                      <tr>
                        <th>Case</th><th>Patient</th><th>Urgency</th><th>Doctor</th><th>Slot</th><th>Select</th><th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedReportingCases.map((c) => (
                        <tr
                          key={c.id}
                          className={selectedReportCaseId === c.id ? "selected" : ""}
                          onClick={() => selectCaseForReport(c)}
                          onKeyDown={(ev) => {
                            if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); selectCaseForReport(c); }
                          }}
                          tabIndex={0}
                          role="button"
                        >
                          <td><code>{c.id}</code></td>
                          <td>{c.patient?.fullName}</td>
                          <td><UrgencyBadge code={c.summary?.urgencyLevelCode} level={c.summary?.urgencyLevel} /></td>
                          <td>{c.summary?.assignedDoctor}</td>
                          <td className="mono">{c.summary?.assignedSlot?.slice(0, 16)}</td>
                          <td>
                            {selectedReportCaseId === c.id
                              ? <span className="statusPill successPill">Loaded</span>
                              : <span style={{ color: "#94a3b8", fontSize: "0.78rem" }}>Click</span>}
                          </td>
                          <td onClick={(ev) => ev.stopPropagation()}>
                            <select
                              className="rowActionMenu"
                              defaultValue=""
                              onChange={(ev) => {
                                handleCaseRowAction(ev.target.value, c);
                                ev.target.value = "";
                              }}
                              aria-label={`Actions for ${c.id}`}
                            >
                              <option value="" disabled>Actions...</option>
                              <option value="view">View</option>
                              <option value="generate">Generate</option>
                              <option value="override">Override</option>
                              <option value="audit">Audit</option>
                            </select>
                          </td>
                        </tr>
                      ))}
                      {paginatedReportingCases.length === 0 && (
                        <tr>
                          <td colSpan={7} className="placeholder">No cases match current filters.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
                <TablePagination page={reportingPage} totalPages={reportingTotalPages} onChange={setReportingPage} />

                {/* Immediate feedback — shown in same panel so user doesn't need to scroll */}
                {selectedReportCaseId && (() => {
                  const sel = cases.find((c) => c.id === selectedReportCaseId);
                  if (!sel) return null;
                  const code = sel.summary?.urgencyLevelCode;
                  const needsFollowUp = code >= 1 && code <= 3;
                  return (
                    <div className={`callout ${needsFollowUp ? "followUpCallout" : "info"} queueCallout`}>
                      <strong>Case loaded:</strong> {sel.id} &mdash; {sel.patient?.fullName} &mdash;{" "}
                      <UrgencyBadge code={code} level={sel.summary?.urgencyLevel} />
                      {needsFollowUp
                        ? <> &mdash; <strong>Follow-up appointment card will be generated automatically.</strong></>
                        : " — No automatic follow-up for this urgency level."}
                      <br /><span style={{ fontSize: "0.8rem", opacity: 0.8 }}>Scroll down to the form and click Generate AI summary draft.</span>
                    </div>
                  );
                })()}
              </>
            )}
          </section>

          <section className="panel">
            <h2>Post-consultation summary agent</h2>

            {/* Linked-case urgency indicator */}
            {!reportForm.caseId ? (
              <div className="callout warn">
                <strong>No case linked.</strong> Click a row in the queue above to link a case.
                For L1–L3 cases a follow-up appointment card will automatically appear after you generate the summary.
              </div>
            ) : (
              (() => {
                const code = reportForm.urgencyLevelCode;
                const needsFollowUp = code >= 1 && code <= 3;
                return (
                  <div className={`callout ${needsFollowUp ? "followUpCallout" : "info"}`}>
                    Linked: <strong>{reportForm.caseId}</strong>
                    {reportForm.patientName ? ` — ${reportForm.patientName}` : ""}
                    {code ? (
                      <> — <UrgencyBadge code={code} level={reportForm.urgencyLevel} />
                        {needsFollowUp
                          ? " — Follow-up card will be generated automatically."
                          : " — No automatic follow-up for this urgency level."}
                      </>
                    ) : " — Urgency data unavailable (re-run triage if server restarted)."}
                  </div>
                );
              })()
            )}

            <form className="form" onSubmit={generateConsultationReport}>
              <div className="formRow">
                <label>
                  Linked case ID (optional)
                  <input
                    value={reportForm.caseId}
                    onChange={(e) => setReportForm((p) => ({ ...p, caseId: e.target.value }))}
                    placeholder="CASE-04B9D741"
                  />
                </label>
                <label>
                  Patient name
                  <input
                    required
                    value={reportForm.patientName}
                    onChange={(e) => setReportForm((p) => ({ ...p, patientName: e.target.value }))}
                    placeholder="Nur Aisyah"
                  />
                </label>
              </div>
              <div className="formRow">
                <label>
                  Patient email (for summary delivery)
                  <input
                    type="email"
                    value={reportForm.patientEmail}
                    onChange={(e) => setReportForm((p) => ({ ...p, patientEmail: e.target.value }))}
                    placeholder="patient@example.com"
                  />
                </label>
                <label>
                  Doctor email (for summary delivery)
                  <input
                    type="email"
                    value={reportForm.doctorEmail}
                    onChange={(e) => setReportForm((p) => ({ ...p, doctorEmail: e.target.value }))}
                    placeholder="doctor@hospital.gov.my"
                  />
                </label>
              </div>
              <label>
                Consultation transcript / notes
                <textarea
                  required
                  rows={6}
                  value={reportForm.conversationText}
                  onChange={(e) => setReportForm((p) => ({ ...p, conversationText: e.target.value }))}
                  placeholder="Doctor: Blood pressure improved. Patient reports occasional chest discomfort..."
                />
              </label>
              <label>
                Image URL (optional)
                <input
                  value={reportForm.attachedImageUrl}
                  onChange={(e) => setReportForm((p) => ({ ...p, attachedImageUrl: e.target.value }))}
                  placeholder="https://.../prescription.jpg"
                />
              </label>
              <div className="uploadRow">
                <input type="file" accept="image/*" onChange={(e) => setImageFile(e.target.files?.[0] || null)} />
                <button type="button" className="secondary" onClick={() => uploadConsultationFile("image")} disabled={imageUploadLoading}>
                  {imageUploadLoading ? "Uploading…" : "Upload image"}
                </button>
              </div>
              <label>
                Audio URL (optional)
                <input
                  value={reportForm.attachedAudioUrl}
                  onChange={(e) => setReportForm((p) => ({ ...p, attachedAudioUrl: e.target.value }))}
                  placeholder="https://.../consultation-audio.mp3"
                />
              </label>
              <div className="uploadRow">
                <input type="file" accept="audio/*" onChange={(e) => setAudioFile(e.target.files?.[0] || null)} />
                <button type="button" className="secondary" onClick={() => uploadConsultationFile("audio")} disabled={audioUploadLoading}>
                  {audioUploadLoading ? "Uploading…" : "Upload audio"}
                </button>
              </div>
              {/* Pre-flight urgency check — visible confirmation before submit */}
              {(() => {
                const linkedId = reportForm.caseId.trim() || selectedReportCaseId || "";
                const caseInState = linkedId ? cases.find((c) => c.id === linkedId) : null;
                const code = reportForm.urgencyLevelCode ?? caseInState?.summary?.urgencyLevelCode;
                const needsFollowUp = code >= 1 && code <= 3;
                return (
                  <div className={`callout ${code ? (needsFollowUp ? "followUpCallout" : "info") : "warn"}`}
                       style={{ marginBottom: "0.75rem", marginTop: "0.25rem" }}>
                    {code
                      ? <>Wired urgency: <strong>L{code}</strong> &mdash; <UrgencyBadge code={code} level={caseInState?.summary?.urgencyLevel || reportForm.urgencyLevel} />
                          {needsFollowUp ? " — Follow-up card will be generated." : " — No automatic follow-up."}</>
                      : <><strong>No urgency linked.</strong> Select a case from the queue above before generating so the follow-up system works.</>}
                  </div>
                );
              })()}
              <button disabled={reportLoading}>
                {reportLoading ? "Processing…" : "Generate AI summary draft"}
              </button>
            </form>
            <InlineNotice type={reportNotice.type || "info"} text={reportNotice.text} />
          </section>

          <section className="panel">
            <h2>Generated summary + approval</h2>
            {!reportResult && <p className="placeholder">Generate a report to preview the AI summary.</p>}
            {reportResult && (
              <>
                {/* ── Follow-up card — at the top so it's the first thing seen ── */}
                {reportResult.followUpAction?.required ? (
                  <div
                    className="followUpCard"
                    data-urgency={reportResult.followUpAction.urgencyLevelCode}
                  >
                    <div className="followUpCard__header">
                      <UrgencyBadge
                        code={reportResult.followUpAction.urgencyLevelCode}
                        level={reportResult.followUpAction.urgencyLevel}
                      />
                      <h3>Follow-up appointment required</h3>
                    </div>
                    <div className="followUpCard__body">
                      <div className="followUpCard__grid">
                        <div>
                          <span>Recommended date</span>
                          <strong>{reportResult.followUpAction.recommendedFollowUpDate}</strong>
                        </div>
                        <div>
                          <span>Days from today</span>
                          <strong>{reportResult.followUpAction.daysFromNow} days</strong>
                        </div>
                        <div>
                          <span>Notification channels</span>
                          <strong>SMS · Email · WhatsApp</strong>
                        </div>
                        <div>
                          <span>Status</span>
                          <strong>
                            {reportResult.followUpAction.status === "notification_dispatched"
                              ? "Dispatched (simulated)"
                              : "Pending doctor approval"}
                          </strong>
                        </div>
                      </div>
                      <p className="followUpCard__rationale">
                        {reportResult.followUpAction.rationale}
                      </p>
                    </div>
                    {reportResult.followUpAction.status === "notification_dispatched" ? (
                      <div className="followUpCard__sent">
                        Follow-up reminder dispatched to patient via SMS, email, and WhatsApp after
                        approval by <strong>{reportResult.followUpAction.approvedBy}</strong>.
                      </div>
                    ) : (
                      <div className="followUpCard__pending">
                        Patient notification will be dispatched automatically when the doctor approves below.
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="callout warn">
                    <strong>No follow-up card generated.</strong>{" "}
                    {reportResult.resolvedUrgencyCode
                      ? `Resolved urgency was L${reportResult.resolvedUrgencyCode} — follow-up is only automatic for L1–L3.`
                      : "Urgency level could not be determined — no case was linked or urgency data was missing. Go back to the queue, click an L1–L3 case row to link it, then regenerate."}
                  </div>
                )}

                <div className="summary">
                  <div><span>Report ID</span><strong>{reportResult.id}</strong></div>
                  <div><span>Status</span><strong>{reportResult.status}</strong></div>
                  <div><span>Patient</span><strong>{reportResult.patientName}</strong></div>
                  <div><span>Case</span><strong>{reportResult.caseId || "N/A"}</strong></div>
                  <div><span>AI provider status</span><strong>{reportResult.generatedSummary?.aiProviderStatus || "fallback"}</strong></div>
                </div>
                <div className="reportSummaryCard">
                  <h3>AI consultation summary</h3>
                  <p className="reportSummaryLead">{reportResult.generatedSummary?.summaryText}</p>
                  <div className="workflowMetricGrid">
                    <div><span>Triage context</span><strong>{reportResult.generatedSummary?.triageContext || "N/A"}</strong></div>
                    <div><span>Transcript</span><strong>{reportResult.generatedSummary?.sourceArtifacts?.transcriptIncluded ? "Included" : "Not provided"}</strong></div>
                    <div><span>Image</span><strong>{reportResult.generatedSummary?.sourceArtifacts?.imageAttached ? "Attached" : "None"}</strong></div>
                    <div><span>Audio</span><strong>{reportResult.generatedSummary?.sourceArtifacts?.audioAttached ? "Attached" : "None"}</strong></div>
                  </div>
                  <div className="reportLists">
                    <div>
                      <h4>Key findings</h4>
                      <ul>
                        {(reportResult.generatedSummary?.keyFindings || []).map((x, i) => <li key={`f-${i}`}>{x}</li>)}
                      </ul>
                    </div>
                    <div>
                      <h4>Medications</h4>
                      <ul>
                        {(reportResult.generatedSummary?.medicationsMentioned || []).length > 0
                          ? reportResult.generatedSummary.medicationsMentioned.map((x, i) => <li key={`m-${i}`}>{x}</li>)
                          : <li>No medication extracted.</li>}
                      </ul>
                    </div>
                  </div>
                  <div>
                    <h4>Follow-up plan</h4>
                    <ul>
                      {(reportResult.generatedSummary?.followUpPlan || []).map((x, i) => <li key={`p-${i}`}>{x}</li>)}
                    </ul>
                  </div>
                  <p className="finePrint">{reportResult.generatedSummary?.disclaimer}</p>
                </div>

                <label>
                  Approver name (doctor/staff)
                  <input
                    value={reportApprover}
                    onChange={(e) => setReportApprover(e.target.value)}
                    placeholder="Dr. Ahmad bin Osman"
                  />
                </label>
                <button
                  type="button"
                  className="secondary"
                  onClick={approveAndSendReport}
                  disabled={reportLoading || reportResult.status === "approved_and_notified"}
                >
                  {reportResult.status === "approved_and_notified"
                    ? "Approved & sent"
                    : reportResult.followUpAction?.required
                      ? "Approve, send summary + dispatch follow-up reminder (simulated)"
                      : "Approve and send summary email (simulated)"}
                </button>
              </>
            )}
          </section>

          <section className="panel">
            <h2>Recent consultation reports</h2>
            {reports.length === 0 ? (
              <p className="placeholder">No reports generated yet.</p>
            ) : (
              <>
              <div className="tableWrap">
                <table className="queueTable stickyHead">
                  <thead>
                    <tr>
                      <th>Report</th><th>Patient</th><th>Urgency</th><th>Follow-up date</th><th>Follow-up status</th><th>Report status</th><th>Updated</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedReports.map((r) => (
                      <tr key={r.id}>
                        <td><code>{r.id}</code></td>
                        <td>{r.patientName}</td>
                        <td>
                          {r.followUpAction?.urgencyLevelCode
                            ? <UrgencyBadge code={r.followUpAction.urgencyLevelCode} level={r.followUpAction.urgencyLevel} />
                            : <span style={{ color: "#94a3b8", fontSize: "0.8rem" }}>—</span>}
                        </td>
                        <td>
                          {r.followUpAction?.required
                            ? <strong style={{ fontSize: "0.86rem" }}>{r.followUpAction.recommendedFollowUpDate}</strong>
                            : <span style={{ color: "#94a3b8", fontSize: "0.8rem" }}>Not required</span>}
                        </td>
                        <td>
                          {r.followUpAction?.required ? (
                            <span className="followUpPill" data-dispatched={r.followUpAction.status === "notification_dispatched"}>
                              {r.followUpAction.status === "notification_dispatched" ? "Dispatched" : "Pending approval"}
                            </span>
                          ) : (
                            <span style={{ color: "#94a3b8", fontSize: "0.8rem" }}>—</span>
                          )}
                        </td>
                        <td>
                          <span className={r.status === "approved_and_notified" ? "statusPill successPill" : "statusPill pendingPill"}>
                            {r.status === "approved_and_notified" ? "Approved" : "Pending"}
                          </span>
                        </td>
                        <td className="mono">{r.updatedAt ? new Date(r.updatedAt).toLocaleString() : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <TablePagination page={reportsPage} totalPages={reportsTotalPages} onChange={setReportsPage} />
              </>
            )}
          </section>
        </>
      )}

      {timelineOpen && (
        <div className="drawerBackdrop" onClick={() => setTimelineOpen(false)} role="presentation">
          <aside className="timelineDrawer" onClick={(ev) => ev.stopPropagation()} aria-label="Case timeline drawer">
            <div className="timelineDrawer__header">
              <div>
                <h3>Case timeline</h3>
                <p className="placeholder">
                  {timelineCase ? `${timelineCase.id} — ${timelineCase.patient?.fullName}` : "No case selected"}
                </p>
              </div>
              <button type="button" className="secondary" onClick={() => setTimelineOpen(false)}>Close</button>
            </div>
            {timelineCase ? (
              <ul className="auditList timelineDrawer__list">
                {(timelineCase.auditTrail || []).map((entry, idx) => (
                  <li key={`${entry.at || "at"}-${idx}`}>
                    <span className="mono">{entry.at ? new Date(entry.at).toLocaleString() : "—"}</span> —{" "}
                    <strong>{entry.actor || "system"}</strong>: {formatAuditAction(entry.action)}
                    {entry.detail ? ` — ${entry.detail}` : ""}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="placeholder">Select a case from any queue and open timeline again.</p>
            )}
          </aside>
        </div>
      )}

      {commandPaletteOpen && (
        <div className="paletteBackdrop" onClick={() => setCommandPaletteOpen(false)} role="presentation">
          <div className="commandPalette" onClick={(ev) => ev.stopPropagation()} role="dialog" aria-modal="true" aria-label="Command palette">
            <input
              ref={commandInputRef}
              value={commandQuery}
              onChange={(e) => setCommandQuery(e.target.value)}
              placeholder="Type a command... (Esc to close)"
              className="commandPalette__input"
              onKeyDown={(ev) => {
                if (ev.key === "Enter" && filteredCommandItems[0]) {
                  filteredCommandItems[0].run();
                  setCommandPaletteOpen(false);
                  setCommandQuery("");
                }
              }}
            />
            <div className="commandPalette__list">
              {filteredCommandItems.length === 0 ? (
                <p className="placeholder">No command matches your query.</p>
              ) : (
                filteredCommandItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="commandPalette__item"
                    onClick={() => {
                      item.run();
                      setCommandPaletteOpen(false);
                      setCommandQuery("");
                    }}
                  >
                    {item.label}
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

export default App;
