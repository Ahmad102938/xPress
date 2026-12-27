import { isBusy } from "@acurexpress/core";
import { createClient } from "@acurexpress/db/server";

/**
 * C2b-2 admin Clinics area (docs/specs/clinic-c2b2-reviewed-changes-and-admin.md §3-§4): typed reads of
 * admin_clinic_list and admin_clinic_get. Permissions are checked in the database.
 */
export const CLINIC_ERROR_KEYS = [
  "not_authenticated",
  "not_authorised",
  "not_found",
  "not_editable",
  "invalid_input",
  "reason_required",
  "already_decided",
  "own_record",
  "stale_request",
  "rate_limited",
  "invalid_transition",
  "file_unavailable",
  // C10b ownership transfer
  "already_open",
  "has_own_application",
  "deletion_requested",
  // BP0a B5: a lost lock race, rolled back; try again
  "busy",
  "unavailable",
] as const;
export type ClinicErrorKey = (typeof CLINIC_ERROR_KEYS)[number];

export function toClinicError(
  error: { message?: string; code?: string } | null | undefined,
): ClinicErrorKey {
  if (isBusy(error)) return "busy";
  const key = error?.message ?? "";
  return (CLINIC_ERROR_KEYS as readonly string[]).includes(key)
    ? (key as ClinicErrorKey)
    : "unavailable";
}

export type LicenceStatus = "valid" | "due_soon" | "expired" | "no_expiry" | "unknown";

export interface ClinicListRow {
  id: string;
  workspaceId: string;
  reference: string;
  name: string;
  city: string | null;
  applicationStatus: string;
  teamSize: number;
  pending: number;
  licenceStatus: LicenceStatus;
  licenceVerified: boolean;
  /** C2b-3b */
  profileState: string;
  /** C10a */
  lifecycle: "open" | "paused" | "closed";
}

export interface ClinicLicence {
  number: string | null;
  authority: string | null;
  expiresOn: string | null;
  verifiedOn: string | null;
  status: LicenceStatus;
}

export interface ClinicChange {
  id: string;
  kind: "name" | "phone" | "licence" | "address" | "logo";
  proposed: Record<string, string | null>;
  current: Record<string, string | null>;
  status: "pending" | "approved" | "rejected" | "withdrawn";
  requestedAt: string;
  requestedBy: string | null;
  decidedAt: string | null;
  decidedBy: string | null;
  decisionReason: string | null;
}

export interface ClinicDetail {
  id: string;
  workspaceId: string;
  reference: string;
  name: string;
  phone: string | null;
  applicationName: string | null;
  applicationStatus: string;
  city: string | null;
  description: string | null;
  licence: ClinicLicence;
  /** C2b-3b */
  review: { state: string; reason: string | null; missing: string[] };
  canDecide: boolean;
  /** C10b: the open ownership proposal and the active clinic admins who could become owner. */
  ownerTransfer: {
    id: string;
    toName: string | null;
    oldOwnerStays: boolean;
    reason: string;
    expiresAt: string;
  } | null;
  transferCandidates: { userId: string; name: string | null }[];
  /** C10a */
  lifecycle: {
    state: "open" | "paused" | "closed";
    pausedSide: "clinic" | "hcq" | null;
    pauseReason: string | null;
    closeReason: string | null;
  };
  ownerDeletionRequested: boolean;
  team: { name: string | null; role: "owner" | "clinic_admin" | "clinic_staff"; status: string }[];
  changes: ClinicChange[];
  /** C11 (docs/specs/clinic-c11-tags-and-photos.md §5.5, §6.6): fixed option keys, the clinic's own tags, HCQ removals. */
  facilities: string[];
  accessibility: string[];
  customFacilities: string[];
  customAccessibility: string[];
  tagRemovals: ClinicTagRemoval[];
  photos: ClinicPhotoRow[];
}

export type ClinicPhotoState = "new" | "reviewed" | "hidden" | "deleting" | "removed" | "deleted";
export interface ClinicPhotoRow {
  id: string;
  position: number;
  state: ClinicPhotoState;
  uploadedBy: string | null;
  createdAt: string;
  reviewedAt: string | null;
  hiddenAt: string | null;
  hiddenReason: string | null;
  removedAt: string | null;
}
export interface ClinicTagRemoval {
  group: "facilities" | "accessibility";
  tag: string;
  reason: string;
  removedAt: string;
  removedBy: string | null;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
function parseOwnerTransfer(v: unknown): ClinicDetail["ownerTransfer"] {
  const t = obj(v);
  if (typeof t.id !== "string") return null;
  return {
    id: t.id,
    toName: str(obj(t.to).name),
    oldOwnerStays: t.old_owner_stays === true,
    reason: str(t.reason) ?? "",
    expiresAt: str(t.expires_at) ?? "",
  };
}
const lifecycleState = (v: unknown): "open" | "paused" | "closed" =>
  v === "paused" || v === "closed" ? v : "open";
const strMap = (v: unknown): Record<string, string | null> =>
  Object.fromEntries(
    Object.entries(obj(v)).map(([k, x]) => [k, typeof x === "number" ? String(x) : str(x)]),
  );
const STATUSES = new Set(["valid", "due_soon", "expired", "no_expiry", "unknown"]);
const licenceStatus = (v: unknown): LicenceStatus =>
  typeof v === "string" && STATUSES.has(v) ? (v as LicenceStatus) : "unknown";

const strings = (v: unknown): string[] =>
  (Array.isArray(v) ? v : []).filter((x): x is string => typeof x === "string");
const PHOTO_STATES = new Set(["new", "reviewed", "hidden", "deleting", "removed", "deleted"]);

/** C11: the photo rows of admin_clinic_get; unknown states and malformed rows are dropped. */
export function parseClinicPhotos(raw: unknown): ClinicPhotoRow[] {
  return (Array.isArray(raw) ? raw : []).flatMap((x) => {
    const p = obj(x);
    if (typeof p.id !== "string" || !PHOTO_STATES.has(String(p.state))) return [];
    return [
      {
        id: p.id,
        position: Number(p.position ?? 0),
        state: p.state as ClinicPhotoState,
        uploadedBy: str(p.uploaded_by),
        createdAt: str(p.created_at) ?? "",
        reviewedAt: str(p.reviewed_at),
        hiddenAt: str(p.hidden_at),
        hiddenReason: str(p.hidden_reason),
        removedAt: str(p.removed_at),
      },
    ];
  });
}

function parseTagRemovals(raw: unknown): ClinicTagRemoval[] {
  return (Array.isArray(raw) ? raw : []).flatMap((x) => {
    const r = obj(x);
    if ((r.group !== "facilities" && r.group !== "accessibility") || typeof r.tag !== "string")
      return [];
    return [
      {
        group: r.group,
        tag: r.tag,
        reason: str(r.reason) ?? "",
        removedAt: str(r.removed_at) ?? "",
        removedBy: str(r.removed_by),
      },
    ];
  });
}

export function parseClinicList(raw: unknown): ClinicListRow[] {
  return (Array.isArray(raw) ? raw : []).flatMap((x) => {
    const r = obj(x);
    if (typeof r.id !== "string" || typeof r.reference !== "string") return [];
    return [
      {
        id: r.id,
        workspaceId: str(r.workspace_id) ?? "",
        reference: r.reference,
        name: str(r.name) ?? r.reference,
        city: str(r.city),
        applicationStatus: str(r.application_status) ?? "approved",
        teamSize: Number(r.team_size ?? 0),
        pending: Number(r.pending ?? 0),
        licenceStatus: licenceStatus(r.licence_status),
        licenceVerified: r.licence_verified === true,
        profileState: str(r.profile_state) ?? "draft",
        lifecycle: lifecycleState(r.lifecycle),
      },
    ];
  });
}

export function parseClinicDetail(raw: unknown): ClinicDetail | null {
  const r = obj(raw);
  if (typeof r.id !== "string" || typeof r.reference !== "string") return null;
  const l = obj(r.licence);
  const KINDS = new Set(["name", "phone", "licence", "address", "logo"]);
  const CHANGE = new Set(["pending", "approved", "rejected", "withdrawn"]);
  return {
    id: r.id,
    workspaceId: str(r.workspace_id) ?? "",
    reference: r.reference,
    name: str(r.name) ?? r.reference,
    phone: str(r.phone),
    applicationName: str(r.application_name),
    applicationStatus: str(r.application_status) ?? "approved",
    city: str(r.city),
    description: str(r.description),
    licence: {
      number: str(l.number),
      authority: str(l.authority),
      expiresOn: str(l.expires_on),
      verifiedOn: str(l.verified_on),
      status: licenceStatus(l.status),
    },
    review: {
      state: str(obj(r.review).state) ?? "draft",
      reason: str(obj(r.review).reason),
      missing: (Array.isArray(obj(r.review).missing)
        ? (obj(r.review).missing as unknown[])
        : []
      ).filter((x): x is string => typeof x === "string"),
    },
    canDecide: r.can_decide === true,
    ownerTransfer: parseOwnerTransfer(r.owner_transfer),
    transferCandidates: (Array.isArray(r.transfer_candidates) ? r.transfer_candidates : []).flatMap(
      (x) => {
        const c = obj(x);
        return typeof c.user_id === "string" ? [{ userId: c.user_id, name: str(c.name) }] : [];
      },
    ),
    lifecycle: {
      state: lifecycleState(obj(r.lifecycle).state),
      pausedSide:
        obj(r.lifecycle).paused_side === "clinic" || obj(r.lifecycle).paused_side === "hcq"
          ? (obj(r.lifecycle).paused_side as "clinic" | "hcq")
          : null,
      pauseReason: str(obj(r.lifecycle).pause_reason),
      closeReason: str(obj(r.lifecycle).close_reason),
    },
    ownerDeletionRequested: r.owner_deletion_requested === true,
    team: (Array.isArray(r.team) ? r.team : []).flatMap((x) => {
      const m = obj(x);
      return m.role === "owner" || m.role === "clinic_admin" || m.role === "clinic_staff"
        ? [{ name: str(m.name), role: m.role, status: str(m.status) ?? "" }]
        : [];
    }),
    changes: (Array.isArray(r.changes) ? r.changes : []).flatMap((x) => {
      const c = obj(x);
      if (typeof c.id !== "string" || !KINDS.has(String(c.kind)) || !CHANGE.has(String(c.status)))
        return [];
      return [
        {
          id: c.id,
          kind: c.kind as ClinicChange["kind"],
          proposed: strMap(c.proposed),
          current: strMap(c.current),
          status: c.status as ClinicChange["status"],
          requestedAt: str(c.requested_at) ?? "",
          requestedBy: str(c.requested_by),
          decidedAt: str(c.decided_at),
          decidedBy: str(c.decided_by),
          decisionReason: str(c.decision_reason),
        },
      ];
    }),
    facilities: strings(r.facilities),
    accessibility: strings(r.accessibility),
    customFacilities: strings(r.custom_facilities),
    customAccessibility: strings(r.custom_accessibility),
    tagRemovals: parseTagRemovals(r.tag_removals),
    photos: parseClinicPhotos(r.photos),
  };
}

export async function clinicList(
  q: string | null,
): Promise<ClinicListRow[] | { error: ClinicErrorKey }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_clinic_list", q ? { p_q: q } : {});
  if (error) return { error: toClinicError(error) };
  return parseClinicList(data);
}

export async function clinicDetail(id: string): Promise<ClinicDetail | { error: ClinicErrorKey }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_clinic_get", { p_partner: id });
  if (error) return { error: toClinicError(error) };
  return parseClinicDetail(data) ?? { error: "unavailable" };
}
