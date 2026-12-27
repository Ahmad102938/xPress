import { createClient } from "@acurexpress/db/server";
import { GateUnavailableError } from "@/features/gate/gate";

/** C3a: the doctor's own profile (credentials read-only from the application). */
export interface DoctorProfileData {
  reference: string;
  fullName: string;
  qualifications: string;
  speciality: string;
  registrationNumber: string;
  stateCouncil: string;
  consultMode: "online" | "at_clinic" | "both" | null;
  registrationVerified: boolean;
  biography: string;
  languages: string[];
  yearsExperience: number | null;
  /** C3b-1 */
  verification: {
    state:
      "registered" | "verified" | "expired" | "revoked" | "checks_lapsed" | "credentials_changed";
    validUntil: string | null;
    /** UI-R1: the day HCQ verified (start of the period), for the progress bar. */
    verifiedOn: string | null;
    revokeReason: string | null;
  };
  bookingEnabled: boolean;
  /** C3b-2: the signed agreement on file, and reviewed change requests (pending + last 5 decided). */
  agreementUploadedOn: string | null;
  changes: DoctorChange[];
}

export type DoctorChangeKind = "name" | "registration" | "qualifications" | "consult_mode";
export interface DoctorChange {
  id: string;
  kind: DoctorChangeKind;
  proposed: Record<string, string>;
  status: "pending" | "approved" | "rejected" | "withdrawn";
  decisionReason: string | null;
  /** D2 redesign: when the doctor asked and when HCQ decided (for Updates). */
  requestedAt?: string | null;
  decidedAt?: string | null;
}

const VSTATES = new Set([
  "registered",
  "verified",
  "expired",
  "revoked",
  "checks_lapsed",
  "credentials_changed",
]);
const KINDS = new Set(["name", "registration", "qualifications", "consult_mode"]);
const CSTATUS = new Set(["pending", "approved", "rejected", "withdrawn"]);

function parseChanges(v: unknown): DoctorChange[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((x): DoctorChange[] => {
    const c = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    if (typeof c.id !== "string" || typeof c.kind !== "string" || !KINDS.has(c.kind)) return [];
    if (typeof c.status !== "string" || !CSTATUS.has(c.status)) return [];
    const p = (c.proposed && typeof c.proposed === "object" ? c.proposed : {}) as Record<
      string,
      unknown
    >;
    return [
      {
        id: c.id,
        kind: c.kind as DoctorChangeKind,
        proposed: Object.fromEntries(
          Object.entries(p).filter((e): e is [string, string] => typeof e[1] === "string"),
        ),
        status: c.status as DoctorChange["status"],
        decisionReason: typeof c.decision_reason === "string" ? c.decision_reason : null,
        requestedAt: typeof c.requested_at === "string" ? c.requested_at : null,
        decidedAt: typeof c.decided_at === "string" ? c.decided_at : null,
      },
    ];
  });
}

const str = (v: unknown): string => (typeof v === "string" ? v : "");

export function parseDoctorProfile(raw: unknown): DoctorProfileData | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.reference !== "string") return null;
  const mode = r.consult_mode;
  return {
    reference: r.reference,
    fullName: str(r.full_name),
    qualifications: str(r.qualifications),
    speciality: str(r.speciality),
    registrationNumber: str(r.registration_number),
    stateCouncil: str(r.state_council),
    consultMode: mode === "online" || mode === "at_clinic" || mode === "both" ? mode : null,
    registrationVerified: r.registration_verified === true,
    biography: str(r.biography),
    languages: Array.isArray(r.languages)
      ? r.languages.filter((x): x is string => typeof x === "string")
      : [],
    yearsExperience: typeof r.years_experience === "number" ? r.years_experience : null,
    verification: (() => {
      const v = (
        r.verification && typeof r.verification === "object" ? r.verification : {}
      ) as Record<string, unknown>;
      return {
        state:
          typeof v.state === "string" && VSTATES.has(v.state)
            ? (v.state as DoctorProfileData["verification"]["state"])
            : "registered",
        validUntil: typeof v.valid_until === "string" ? v.valid_until : null,
        verifiedOn: typeof v.verified_on === "string" ? v.verified_on : null,
        revokeReason: typeof v.revoke_reason === "string" ? v.revoke_reason : null,
      };
    })(),
    bookingEnabled: r.booking_enabled === true,
    agreementUploadedOn:
      r.agreement && typeof r.agreement === "object"
        ? str((r.agreement as Record<string, unknown>).uploaded_on) || null
        : null,
    changes: parseChanges(r.changes),
  };
}

export async function loadDoctorProfile(workspaceId: string): Promise<DoctorProfileData | null> {
  const supabase = await createClient();
  const { data, error } = await (
    supabase.rpc as unknown as (
      fn: string,
      args: Record<string, unknown>,
    ) => PromiseLike<{ data: unknown; error: { message?: string } | null }>
  )("my_doctor_profile", { p_workspace: workspaceId });
  if (error) {
    if (error.message === "not_found") return null;
    throw new GateUnavailableError();
  }
  return parseDoctorProfile(data);
}

/** UI-R1: what the preview shows about where the doctor consults (from C5a/C5b timings and L1 listing). */
export interface DoctorPreviewPlaces {
  /** Live clinic links, with the doctor's fee there (null: not set yet). */
  clinics: { reference: string; name: string; feePaise: number | null }[];
  /** Online, only when the doctor offers it (no online booking exists yet). */
  online: { feePaise: number | null } | null;
  /** The doctor's page on the patient site; null when unlisted or the site URL is not configured. */
  publicUrl: string | null;
}
