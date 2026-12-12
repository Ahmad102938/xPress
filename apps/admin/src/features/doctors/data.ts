import { createClient } from "@acurexpress/db/server";

/** C3a admin Doctors area (docs/specs/doctor-c3a-record-and-profile.md): typed reads; permissions in the database. */
export const DOCTOR_ERROR_KEYS = [
  "not_authorised",
  "not_found",
  "invalid_input",
  "checklist_incomplete",
  "already_verified",
  "own_record",
  "invalid_field",
  "reason_required",
  "rate_limited",
  "not_editable",
  // C3b-2
  "agreement_missing",
  "agreement_not_opened",
  "change_pending",
  "proof_not_opened",
  "stale_request",
  "already_decided",
  "file_unavailable",
  "unavailable",
] as const;
export type DoctorErrorKey = (typeof DOCTOR_ERROR_KEYS)[number];

export function toDoctorError(error: { message?: string } | null): DoctorErrorKey {
  const m = error?.message ?? "";
  if (m.startsWith("invalid_field:")) return "invalid_field";
  return (DOCTOR_ERROR_KEYS as readonly string[]).includes(m)
    ? (m as DoctorErrorKey)
    : "unavailable";
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

export interface DoctorListRow {
  id: string;
  reference: string;
  name: string;
  speciality: string | null;
  consultMode: string | null;
  applicationStatus: string;
  registrationVerified: boolean;
  /** C3b-1 */
  verified: boolean;
  /** C3b-2 */
  pendingChanges: number;
}

export interface DoctorVerification {
  state:
    "registered" | "verified" | "expired" | "revoked" | "checks_lapsed" | "credentials_changed";
  validUntil: string | null;
  agreementVersion: string | null;
  verifiedOn: string | null;
  revokeReason: string | null;
  /** C3b-2: the agreement file the last verification confirmed. */
  agreementFileId: string | null;
}

export type DoctorChangeKind = "name" | "registration" | "qualifications" | "consult_mode";
export interface DoctorChange {
  id: string;
  kind: DoctorChangeKind;
  proposed: Record<string, string>;
  current: Record<string, string>;
  fileId: string | null;
  status: "pending" | "approved" | "rejected" | "withdrawn";
  requestedAt: string;
  requestedBy: string | null;
  decidedAt: string | null;
  decidedBy: string | null;
  decisionReason: string | null;
}

export interface DoctorDetail extends DoctorListRow {
  workspaceId: string;
  qualifications: string | null;
  registrationNumber: string | null;
  stateCouncil: string | null;
  biography: string | null;
  languages: string[];
  yearsExperience: number | null;
  deletionRequested: boolean;
  verification: DoctorVerification;
  missingChecks: string[];
  bookingEnabled: boolean;
  canDecide: boolean;
  /** C3b-2 */
  agreement: { fileId: string; uploadedOn: string | null; intact: boolean } | null;
  changes: DoctorChange[];
}

const strings = (v: unknown): Record<string, string> =>
  Object.fromEntries(
    Object.entries(obj(v)).filter((e): e is [string, string] => typeof e[1] === "string"),
  );
const KINDS = new Set(["name", "registration", "qualifications", "consult_mode"]);
const CSTATUS = new Set(["pending", "approved", "rejected", "withdrawn"]);
function changes(v: unknown): DoctorChange[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((x): DoctorChange[] => {
    const c = obj(x);
    if (typeof c.id !== "string" || typeof c.kind !== "string" || !KINDS.has(c.kind)) return [];
    if (typeof c.status !== "string" || !CSTATUS.has(c.status)) return [];
    return [
      {
        id: c.id,
        kind: c.kind as DoctorChangeKind,
        proposed: strings(c.proposed),
        current: strings(c.current),
        fileId: str(c.file_id),
        status: c.status as DoctorChange["status"],
        requestedAt: str(c.requested_at) ?? "",
        requestedBy: str(c.requested_by),
        decidedAt: str(c.decided_at),
        decidedBy: str(c.decided_by),
        decisionReason: str(c.decision_reason),
      },
    ];
  });
}

function row(r: Obj): DoctorListRow | null {
  if (typeof r.id !== "string" || typeof r.reference !== "string") return null;
  return {
    id: r.id,
    reference: r.reference,
    name: str(r.name) ?? r.reference,
    speciality: str(r.speciality),
    consultMode: str(r.consult_mode),
    applicationStatus: str(r.application_status) ?? "approved",
    registrationVerified: r.registration_verified === true,
    verified: r.verified === true,
    pendingChanges: typeof r.pending_changes === "number" ? r.pending_changes : 0,
  };
}

const STATES = new Set([
  "registered",
  "verified",
  "expired",
  "revoked",
  "checks_lapsed",
  "credentials_changed",
]);
function verification(v: unknown): DoctorVerification {
  const o = obj(v);
  return {
    state:
      typeof o.state === "string" && STATES.has(o.state)
        ? (o.state as DoctorVerification["state"])
        : "registered",
    validUntil: str(o.valid_until),
    agreementVersion: str(o.agreement_version),
    verifiedOn: str(o.verified_on),
    revokeReason: str(o.revoke_reason),
    agreementFileId: str(o.agreement_file_id),
  };
}

export async function doctorList(
  q: string | null,
): Promise<DoctorListRow[] | { error: DoctorErrorKey }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_doctor_list", q ? { p_q: q } : {});
  if (error) return { error: toDoctorError(error) };
  return (Array.isArray(data) ? data : []).flatMap((x) => {
    const r = row(obj(x));
    return r ? [r] : [];
  });
}

export async function doctorDetail(id: string): Promise<DoctorDetail | { error: DoctorErrorKey }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_doctor_get", { p_partner: id });
  if (error) return { error: toDoctorError(error) };
  const r = obj(data);
  const base = row(r);
  if (!base) return { error: "unavailable" };
  return {
    ...base,
    workspaceId: str(r.workspace_id) ?? "",
    qualifications: str(r.qualifications),
    registrationNumber: str(r.registration_number),
    stateCouncil: str(r.state_council),
    biography: str(r.biography),
    languages: Array.isArray(r.languages)
      ? r.languages.filter((x): x is string => typeof x === "string")
      : [],
    yearsExperience: typeof r.years_experience === "number" ? r.years_experience : null,
    deletionRequested: r.owner_deletion_requested === true,
    verification: verification(r.verification),
    missingChecks: Array.isArray(r.missing_checks)
      ? r.missing_checks.filter((x): x is string => typeof x === "string")
      : [],
    bookingEnabled: r.booking_enabled === true,
    canDecide: r.can_decide === true,
    agreement: (() => {
      const a = obj(r.agreement);
      return typeof a.file_id === "string"
        ? { fileId: a.file_id, uploadedOn: str(a.uploaded_on), intact: a.intact === true }
        : null;
    })(),
    changes: changes(r.changes),
  };
}
