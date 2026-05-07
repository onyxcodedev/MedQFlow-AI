const STORAGE_KEY = "amh-demo-patient-identity";

export function loadPatientIdentity() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (data.v !== 1) return null;
    return data;
  } catch {
    return null;
  }
}

export function savePatientIdentity(payload) {
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, ...payload }));
}

export function clearPatientIdentity() {
  sessionStorage.removeItem(STORAGE_KEY);
}

/** Simulates a successful OIDC-style callback with hospital-record-style masked contacts. */
export function createVerifiedDemoIdentity() {
  const now = new Date().toISOString();
  return {
    flow: "demo_oidc_simulated",
    displayName: "Nur Aisyah",
    /** Illustrative MYKAD-style value for UI mockups only; production uses verified JPN fields. */
    demoIcFormatted: "801235-08-5647",
    maskedNationalId: "••••••8812",
    facility: "Hospital Kuala Lumpur (demo)",
    maskedPhone: "+60 •••• 7821",
    maskedEmail: "n••••@patient.demo",
    verifiedAt: now,
    sessionNote:
      "Simulated OIDC callback. Production uses MyDigital ID (or equivalent) relying-party onboarding.",
  };
}

/** User chose to skip verify — triage still runs; notifications stay defensible. */
export function createLimitedDemoIdentity() {
  return {
    flow: "limited_demo",
    displayName: null,
    maskedNationalId: null,
    facility: null,
    maskedPhone: null,
    maskedEmail: null,
    verifiedAt: null,
    sessionNote:
      "No verified identity in this browser session. Use the verify path to show the full notification story.",
  };
}
