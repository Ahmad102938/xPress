import { shopHoursSchema } from "@acurexpress/core";
import { createClient } from "@acurexpress/db/server";
import { PARTNER_DOCUMENTS_BUCKET, createSignedFileUrl } from "@acurexpress/db/storage";
import { parseRaw, toHours } from "@/portal/data/translate-shop";
import type { HoursVM } from "@/portal/data/types";
import { GateUnavailableError } from "@/features/gate/gate";

/**
 * C2a reads (docs/specs/clinic-c2a-record-and-team.md §6.4) for an active owner or clinic admin. The
 * guard already allowed the workspace; `not_found` here (e.g. removed a moment ago) shows not-found.
 */
export type TeamStatus =
  "invited" | "active" | "declined" | "cancelled" | "removed" | "left" | "transferred";

export interface TeamRow {
  id: string;
  name: string | null;
  email: string | null;
  role: "owner" | "clinic_admin" | "clinic_staff";
  status: TeamStatus;
  invitedAt: string | null;
  respondedAt: string | null;
  isMe: boolean;
}

export interface ClinicTeamVM {
  canManage: boolean;
  rows: TeamRow[];
}

export interface ClinicLifecycle {
  state: "open" | "paused" | "closed";
  pausedSide: "clinic" | "hcq" | null;
  pauseReason: string | null;
  closeReason: string | null;
}
function parseLifecycle(v: unknown): ClinicLifecycle {
  const l = v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  const state = l.state === "paused" || l.state === "closed" ? l.state : "open";
  return {
    state,
    pausedSide: l.paused_side === "clinic" || l.paused_side === "hcq" ? l.paused_side : null,
    pauseReason: typeof l.pause_reason === "string" ? l.pause_reason : null,
    closeReason: typeof l.close_reason === "string" ? l.close_reason : null,
  };
}

export interface ClinicProfileData {
  reference: string;
  role: "owner" | "clinic_admin" | "clinic_staff";
  /** OF1: the owner agreed to HCQ-funded offers at this clinic. */
  acceptsOffers: boolean;
  name: string;
  phone: string;
  address: string;
  description: string;
  email: string;
  facilities: string[];
  accessibility: string[];
  /** C11: the clinic's own tags, and the ones HCQ removed in the last 30 days (with the reason). */
  customFacilities: string[];
  customAccessibility: string[];
  tagRemovals: {
    group: "facilities" | "accessibility";
    tag: string;
    reason: string;
    removedAt: string;
  }[];
  appointmentInstructions: string;
  /** C2b-2 */
  licence: {
    number: string | null;
    authority: string | null;
    expiresOn: string | null;
    verifiedOn: string | null;
    status: "valid" | "due_soon" | "expired" | "no_expiry" | "unknown";
  };
  /** C2b-3b */
  /** C10a: pause or close state (null on older databases). */
  lifecycle: ClinicLifecycle;
  review: {
    state: "draft" | "in_review" | "changes_requested" | "approved" | "paused";
    reason: string | null;
    missing: ("description" | "hours" | "location" | "licence")[];
  };
  /** C2b-3a */
  addressParts: Record<"line1" | "line2" | "landmark" | "city" | "state_code" | "pincode", string>;
  pin: { lat: number; lng: number } | null;
  changes: {
    id: string;
    kind: "name" | "phone" | "licence" | "address" | "logo";
    proposed: Record<string, string | null>;
    status: "pending" | "approved" | "rejected" | "withdrawn";
    requestedAt: string | null;
    decisionReason: string | null;
  }[];
}

const STATUSES = new Set([
  "invited",
  "active",
  "declined",
  "cancelled",
  "removed",
  "left",
  "transferred",
]);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];

export function parseClinicTeam(raw: unknown): ClinicTeamVM {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const rows: TeamRow[] = [];
  for (const x of Array.isArray(r.rows) ? r.rows : []) {
    if (!x || typeof x !== "object") continue;
    const m = x as Record<string, unknown>;
    if (typeof m.id !== "string" || typeof m.status !== "string" || !STATUSES.has(m.status))
      continue;
    if (m.role !== "owner" && m.role !== "clinic_admin" && m.role !== "clinic_staff") continue;
    rows.push({
      id: m.id,
      name: str(m.name),
      email: str(m.email),
      role: m.role,
      status: m.status as TeamStatus,
      invitedAt: str(m.invited_at),
      respondedAt: str(m.responded_at),
      isMe: m.is_me === true,
    });
  }
  return { canManage: r.can_manage === true, rows };
}

export function parseClinicProfile(raw: unknown): ClinicProfileData | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (
    typeof r.reference !== "string" ||
    (r.role !== "owner" && r.role !== "clinic_admin" && r.role !== "clinic_staff")
  )
    return null;
  return {
    reference: r.reference,
    role: r.role,
    acceptsOffers: r.accepts_offers === true,
    name: str(r.name) ?? "",
    phone: str(r.phone) ?? "",
    address: str(r.address) ?? "",
    description: str(r.description) ?? "",
    email: str(r.email) ?? "",
    facilities: strings(r.facilities),
    accessibility: strings(r.accessibility),
    customFacilities: strings(r.custom_facilities),
    customAccessibility: strings(r.custom_accessibility),
    tagRemovals: parseTagRemovals(r.tag_removals),
    appointmentInstructions: str(r.appointment_instructions) ?? "",
    licence: parseLicence(r.licence),
    lifecycle: parseLifecycle(r.lifecycle),
    review: parseReview(r.review),
    addressParts: parseAddress(r.address_parts),
    pin: parsePin(r.pin),
    changes: parseChanges(r.changes),
  };
}

function parseTagRemovals(raw: unknown): ClinicProfileData["tagRemovals"] {
  return (Array.isArray(raw) ? raw : []).flatMap((x) => {
    const t = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    const group = t.group === "facilities" || t.group === "accessibility" ? t.group : null;
    const tag = str(t.tag);
    const reason = str(t.reason);
    const removedAt = str(t.removed_at);
    return group && tag && reason && removedAt ? [{ group, tag, reason, removedAt }] : [];
  });
}

const LICENCE = new Set(["valid", "due_soon", "expired", "no_expiry", "unknown"]);
function parseLicence(raw: unknown): ClinicProfileData["licence"] {
  const l = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    number: str(l.number),
    authority: str(l.authority),
    expiresOn: str(l.expires_on),
    verifiedOn: str(l.verified_on),
    status:
      typeof l.status === "string" && LICENCE.has(l.status)
        ? (l.status as ClinicProfileData["licence"]["status"])
        : "unknown",
  };
}

const STATES = new Set(["draft", "in_review", "changes_requested", "approved", "paused"]);
const STEPS = new Set(["description", "hours", "location", "licence"]);
function parseReview(raw: unknown): ClinicProfileData["review"] {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    state:
      typeof r.state === "string" && STATES.has(r.state)
        ? (r.state as ClinicProfileData["review"]["state"])
        : "draft",
    reason: str(r.reason),
    missing: (Array.isArray(r.missing) ? r.missing : []).filter(
      (x): x is ClinicProfileData["review"]["missing"][number] =>
        typeof x === "string" && STEPS.has(x),
    ),
  };
}

function parseAddress(raw: unknown): ClinicProfileData["addressParts"] {
  const a = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const get = (k: string) => str(a[k]) ?? "";
  return {
    line1: get("line1"),
    line2: get("line2"),
    landmark: get("landmark"),
    city: get("city"),
    state_code: get("state_code"),
    pincode: get("pincode"),
  };
}

function parsePin(raw: unknown): ClinicProfileData["pin"] {
  const p = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return typeof p.lat === "number" && typeof p.lng === "number" ? { lat: p.lat, lng: p.lng } : null;
}

const KINDS = new Set(["name", "phone", "licence", "address", "logo"]);
const CHANGE = new Set(["pending", "approved", "rejected", "withdrawn"]);
function parseChanges(raw: unknown): ClinicProfileData["changes"] {
  return (Array.isArray(raw) ? raw : []).flatMap((x) => {
    const c = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    if (typeof c.id !== "string" || !KINDS.has(String(c.kind)) || !CHANGE.has(String(c.status)))
      return [];
    const proposed = (c.proposed && typeof c.proposed === "object" ? c.proposed : {}) as Record<
      string,
      unknown
    >;
    return [
      {
        id: c.id,
        kind: c.kind as "name" | "phone" | "licence" | "address" | "logo",
        proposed: Object.fromEntries(
          Object.entries(proposed).map(([k, v]) => [k, typeof v === "number" ? String(v) : str(v)]),
        ),
        status: c.status as "pending" | "approved" | "rejected" | "withdrawn",
        requestedAt: str(c.requested_at),
        decisionReason: str(c.decision_reason),
      },
    ];
  });
}

async function read(
  fn: "clinic_team" | "my_clinic_profile" | "my_clinic_hours",
  workspaceId: string,
) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn, { p_workspace: workspaceId });
  if (error) {
    if (error.message === "not_found") return { found: false as const };
    throw new GateUnavailableError();
  }
  return { found: true as const, data };
}

export async function loadClinicTeam(workspaceId: string): Promise<ClinicTeamVM | null> {
  const res = await read("clinic_team", workspaceId);
  return res.found ? parseClinicTeam(res.data) : null;
}

export async function loadClinicProfile(workspaceId: string): Promise<ClinicProfileData | null> {
  const res = await read("my_clinic_profile", workspaceId);
  return res.found ? parseClinicProfile(res.data) : null;
}

/** C2b-1: the clinic's hours, in the same view model as a shop's (shared hours form). */
export async function loadClinicHours(workspaceId: string): Promise<HoursVM | null> {
  const res = await read("my_clinic_hours", workspaceId);
  return res.found ? toHours(parseRaw(shopHoursSchema, res.data)) : null;
}

/**
 * C2b-3c: 60-second preview links for the current logo and a pending logo request, signed with the member's
 * own session (storage policy clinic_logo_read_member). Null when there is none or on any failure.
 */
export async function loadClinicLogoPreviews(
  workspaceId: string,
): Promise<{ current: string | null; pending: string | null }> {
  try {
    const supabase = await createClient();
    const { data, error } = await (
      supabase.rpc as unknown as (
        fn: string,
        args: Record<string, unknown>,
      ) => PromiseLike<{ data: unknown; error: unknown }>
    )("my_clinic_logo_files", { p_workspace: workspaceId });
    if (error || !data || typeof data !== "object") return { current: null, pending: null };
    const r = data as Record<string, { path?: unknown } | null>;
    const sign = async (entry: { path?: unknown } | null | undefined) =>
      entry && typeof entry.path === "string"
        ? createSignedFileUrl(supabase, PARTNER_DOCUMENTS_BUCKET, entry.path)
        : null;
    const [current, pending] = await Promise.all([sign(r.current), sign(r.pending)]);
    return { current, pending };
  } catch {
    return { current: null, pending: null };
  }
}

/** C10b (docs/specs/clinic-c10b-ownership-transfer.md §8): an open ownership proposal the caller may see. */
export interface OwnerTransfer {
  id: string;
  toName: string | null;
  mine: boolean;
  oldOwnerStays: boolean;
  expiresAt: string;
  agreementVersion: string | null;
  listingVersion: string | null;
}

export async function loadOwnerTransfer(workspaceId: string): Promise<OwnerTransfer | null> {
  const supabase = await createClient();
  const { data, error } = await (
    supabase.rpc as unknown as (
      fn: string,
      args: Record<string, unknown>,
    ) => PromiseLike<{ data: unknown; error: { message?: string } | null }>
  )("my_clinic_owner_transfer", { p_workspace: workspaceId });
  if (error || !data || typeof data !== "object") return null;
  const t = data as Record<string, unknown>;
  const to = t.to && typeof t.to === "object" ? (t.to as Record<string, unknown>) : {};
  if (typeof t.id !== "string") return null;
  return {
    id: t.id,
    toName: typeof to.name === "string" ? to.name : null,
    mine: t.mine === true,
    oldOwnerStays: t.old_owner_stays === true,
    expiresAt: typeof t.expires_at === "string" ? t.expires_at : "",
    agreementVersion: typeof t.agreement_version === "string" ? t.agreement_version : null,
    listingVersion: typeof t.listing_version === "string" ? t.listing_version : null,
  };
}

/** C11 (docs/specs/clinic-c11-tags-and-photos.md §6.4): one gallery photo as the clinic sees it. */
export interface ClinicPhoto {
  id: string;
  position: number;
  /** Hidden by HCQ: the image is never served to the clinic; the reason is shown instead. */
  hidden: boolean;
  hiddenReason: string | null;
  /** False when hidden, deleted, or the stored file is gone: no image to show. */
  available: boolean;
  createdAt: string | null;
}

export function parseClinicPhotos(raw: unknown): ClinicPhoto[] {
  return (Array.isArray(raw) ? raw : [])
    .flatMap((x) => {
      const p = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
      if (typeof p.id !== "string" || typeof p.position !== "number") return [];
      return [
        {
          id: p.id,
          position: p.position,
          hidden: p.hidden === true,
          hiddenReason: str(p.hidden_reason),
          available: p.available === true,
          createdAt: str(p.created_at),
        },
      ];
    })
    .sort((a, b) => a.position - b.position);
}

/** C11: the clinic's photos for its owner and clinic admins; null when the list can't be read (panel hidden). */
export async function loadClinicPhotos(workspaceId: string): Promise<ClinicPhoto[] | null> {
  try {
    const supabase = await createClient();
    const { data, error } = await (
      supabase.rpc as unknown as (
        fn: string,
        args: Record<string, unknown>,
      ) => PromiseLike<{ data: unknown; error: unknown }>
    )("my_clinic_photos", { p_workspace: workspaceId });
    return error ? null : parseClinicPhotos(data);
  } catch {
    return null;
  }
}
