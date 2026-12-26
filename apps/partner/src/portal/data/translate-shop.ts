import {
  parseShopPayload,
  type ShopDashboardRaw as DashboardRaw,
  type ShopHoursRaw as HoursRaw,
  type ShopLicenceRaw as LicenceRaw,
  type ShopNotificationRaw as NotificationRaw,
  type ShopProfileRaw as ProfileRaw,
} from "@acurexpress/core";
import type {
  ChecklistItem,
  DocumentRow,
  DocumentsVM,
  HoursVM,
  LicenceRow,
  NotificationItem,
  ShellSummary,
  ShopChangeKind,
  ShopDashboardVM,
  ShopProfileState,
  ShopProfileVM,
  WeekdayHours,
} from "./types";

/**
 * The only place where P1 database values become Seed 1 view-model values (docs/specs/shop-partner-p1.md
 * §14.1, translation table). Pure functions: the raw shapes are parsed with the zod schemas in @acurexpress/core first (a payload that does
 * not match fails closed to the load-error state), then mapped. Labels are i18n, passed in as `t`.
 */
export type Translate = (key: string, values?: Record<string, string>) => string;

export type { DashboardRaw, HoursRaw, NotificationRaw, ProfileRaw };

/** Parses or throws (the page then shows its load-error state, never sample data). */
export function parseRaw<T>(schema: Parameters<typeof parseShopPayload<T>>[0], raw: unknown): T {
  const parsed = parseShopPayload(schema, raw);
  if (parsed === null) throw new Error("shop_data_unparsable");
  return parsed;
}

// ---------------------------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------------------------

const CHECKLIST_KEY: Record<string, string> = {
  shop_profile: "shopProfile",
  address: "address",
  hours: "hours",
  documents: "documents",
  photo: "photo",
};
const CHECKLIST_HREF: Record<string, string> = {
  shopProfile: "shop/profile#basic",
  address: "shop/profile#address",
  hours: "shop/hours",
  documents: "documents",
  photo: "shop/profile#basic",
};

export function toChecklist(steps: DashboardRaw["checklist"]): ChecklistItem[] {
  return steps.map((step) => {
    const key = CHECKLIST_KEY[step.key] ?? step.key;
    return {
      key,
      state: step.done ? "done" : "needs_setup",
      required: step.required,
      href: CHECKLIST_HREF[key] ?? "shop",
    };
  });
}

/**
 * P3: needs_update when HCQ asked for a renewed copy (with its reason); otherwise valid → verified
 * when HCQ verified it, else pending_review; due_soon and expired as they are.
 */
export function toDocumentRow(l: LicenceRaw): DocumentRow {
  if (l.needs_update === true)
    return {
      kind: l.kind,
      status: "needs_update",
      expiresOn: l.expires_on,
      lastVerifiedOn: l.last_verified_on,
      reason: l.rejection_reason ?? null,
    };
  return {
    kind: l.kind,
    status: l.status === "valid" ? (l.last_verified_on ? "verified" : "pending_review") : l.status,
    expiresOn: l.expires_on,
    lastVerifiedOn: l.last_verified_on,
  };
}

export function toLicenceRows(licences: LicenceRaw[], gstinLast4: string | null): LicenceRow[] {
  const rows: LicenceRow[] = licences.map((l) => ({
    kind: l.kind,
    number: l.number,
    status: toDocumentRow(l).status,
    lastVerifiedOn: l.last_verified_on,
    expiresOn: l.expires_on,
    reason: toDocumentRow(l).reason ?? null,
  }));
  if (gstinLast4)
    rows.push({
      kind: "gstin",
      number: `•••• ${gstinLast4}`,
      status: "verified",
      lastVerifiedOn: null,
      expiresOn: null,
    });
  return rows;
}

function toProfileState(
  raw: Pick<DashboardRaw, "effective_state" | "state_reason" | "verified_on"> & {
    escalated?: boolean;
    listing?: { listed: boolean; on_map: boolean } | null;
  },
  canSubmit: boolean,
): ShopProfileState {
  // A suspended record never reaches the owner (functions raise not_found); fail closed anyway.
  if (raw.effective_state === "suspended") throw new Error("shop_suspended");
  return {
    state: raw.effective_state,
    reason: raw.state_reason,
    verifiedOn: raw.verified_on,
    canSubmit,
    escalated: raw.escalated === true,
    directory: raw.listing ? { listed: raw.listing.listed, onMap: raw.listing.on_map } : null,
  };
}

/** IST calendar date of an instant. */
export function istDate(at: string | Date): string {
  const date = typeof at === "string" ? new Date(at) : at;
  return new Date(date.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

export function toNotification(
  n: NotificationRaw,
  shop: string,
  t: Translate,
  now: Date = new Date(),
): NotificationItem {
  const changeKind = typeof n.params.change_kind === "string" ? n.params.change_kind : null;
  const values = {
    shop,
    field: changeKind ? t(`portal.shop.changes.kinds.${changeKind}`) : "",
  };
  return {
    id: n.id ?? "licence_due",
    // licence_due (computed) and the P3 licence_verified / licence_rejected notices
    kind: n.kind.startsWith("licence_") ? "licence" : "profile",
    title: t(`portal.notifications.kinds.${n.kind}.title`, values),
    body: t(`portal.notifications.kinds.${n.kind}.body`, values),
    at: n.created_at,
    unread: n.id === null || n.read_at === null,
    today: istDate(n.created_at) === istDate(now),
  };
}

// ---------------------------------------------------------------------------------------------
// View models
// ---------------------------------------------------------------------------------------------

export function toShellSummary(unread: number): ShellSummary {
  return {
    counts: { newRequests: 0, pendingDoctors: 0, consultationsToday: 0, appointmentUpdates: 0 },
    unreadNotifications: unread,
    listing: null,
  };
}

export function toShopDashboard(
  raw: DashboardRaw,
  shop: string,
  t: Translate,
  now: Date = new Date(),
): ShopDashboardVM {
  const intervals = raw.today.intervals ?? [];
  const closed = raw.today.source === "temporary_closure";
  return {
    type: "shop",
    listing: "not_visible",
    checklist: toChecklist(raw.checklist),
    today: {
      open: raw.today.is_open,
      from: closed ? null : (intervals[0]?.[0] ?? null),
      to: closed ? null : (intervals[intervals.length - 1]?.[1] ?? null),
      temporarilyClosed: closed,
    },
    kpis: [],
    recentRequests: [],
    earnings: null,
    messages: [],
    documents: raw.licences.map(toDocumentRow),
    profile: toProfileState(raw, raw.can_submit),
    notifications: raw.notifications.map((n) => toNotification(n, shop, t, now)),
  };
}

export function toShopProfile(
  raw: ProfileRaw,
  stateName: (code: string) => string,
  completeness: number,
): ShopProfileVM {
  const a = raw.address;
  return {
    type: "shop",
    name: raw.display_name,
    description: raw.description ?? "",
    hasPhoto: raw.logo?.state === "uploaded",
    primaryPhone: raw.primary_phone,
    primaryPhoneVerified: false,
    alternatePhone: raw.alternate_phone ?? "",
    email: raw.business_email ?? "",
    address: {
      street: a.address_line1,
      locality: [a.address_line2, a.landmark].filter(Boolean).join(", "),
      city: a.city,
      state: a.state_code ? stateName(a.state_code) : "",
      pincode: a.pincode,
    },
    addressConfirmed: true,
    services: [],
    stockMode: "confirm_with_shop",
    licences: toLicenceRows(raw.licences, raw.gstin_last4),
    gstinRequired: false,
    completeness,
    real: {
      reference: raw.reference,
      profile: toProfileState(raw, false),
      changes: raw.changes.map((c) => ({
        kind: c.kind as ShopChangeKind,
        open: c.open
          ? {
              id: c.open.id,
              proposed: c.open.proposed,
              createdAt: c.open.created_at,
              escalated: c.open.escalated === true,
            }
          : null,
        lastDecided: c.last_decided
          ? {
              status: c.last_decided.status,
              reason: c.last_decided.decision_reason,
              at: c.last_decided.decided_at,
            }
          : null,
      })),
      limits: { maxPendingChanges: raw.limits.max_pending_changes },
      address: a,
      licences: raw.licences.map((l) => ({
        kind: l.kind,
        number: l.number,
        issuingAuthority: l.issuing_authority,
        issuedOn: l.issued_on,
        expiresOn: l.expires_on,
      })),
    },
  };
}

/** Percentage of required checklist steps done (ShopProfileVM.completeness). */
export function completenessOf(steps: DashboardRaw["checklist"]): number {
  const required = steps.filter((s) => s.required);
  if (required.length === 0) return 100;
  return Math.round((required.filter((s) => s.done).length / required.length) * 100);
}

const DEFAULT_OPEN = { from: "09:00", to: "21:00" };

/** ISO day i + 1 ↔ Seed 1 day i (0 = Monday). Breaks are the gaps between intervals. */
export function weekToSeed(week: Record<string, [string, string][]> | null): WeekdayHours[] {
  return Array.from({ length: 7 }, (_, day) => {
    const intervals = week?.[String(day + 1)] ?? [];
    if (intervals.length === 0) return { day, open: false, ...DEFAULT_OPEN, breaks: [] };
    return {
      day,
      open: true,
      from: intervals[0]![0],
      to: intervals[intervals.length - 1]![1],
      breaks: intervals.slice(1).map((current, i) => ({ from: intervals[i]![1], to: current[0] })),
    };
  });
}

/** The other direction: [from, b1.from], [b1.to, b2.from], …, [bn.to, to]; closed days are []. */
export function seedToWeek(weekly: WeekdayHours[]): Record<string, [string, string][]> {
  const out: Record<string, [string, string][]> = {};
  for (let day = 0; day < 7; day += 1) {
    const d = weekly.find((w) => w.day === day);
    if (!d || !d.open) {
      out[String(day + 1)] = [];
      continue;
    }
    const breaks = [...d.breaks].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
    const intervals: [string, string][] = [];
    let start = d.from;
    for (const b of breaks) {
      intervals.push([start, b.from]);
      start = b.to;
    }
    intervals.push([start, d.to]);
    out[String(day + 1)] = intervals;
  }
  return out;
}

export function toHours(raw: HoursRaw): HoursVM {
  return {
    weekly: weekToSeed(raw.week),
    specialDays: raw.special_days.map((s) => ({
      id: s.id,
      date: s.on_date,
      note: s.label,
      closed: s.closed,
      from: s.closed ? null : (s.intervals[0]?.[0] ?? null),
      to: s.closed ? null : (s.intervals[0]?.[1] ?? null),
    })),
    temporarilyClosed: raw.closure
      ? {
          on: true,
          from: raw.closure.starts_on,
          to: raw.closure.ends_on,
          note: raw.closure.note ?? "",
        }
      : { on: false, from: null, to: null, note: "" },
    limits: {
      maxIntervalsPerDay: raw.limits.max_intervals_per_day,
      maxSpecialDays: raw.limits.max_special_days,
      horizonDays: raw.limits.horizon_days,
    },
  };
}

export function toDocuments(raw: ProfileRaw): DocumentsVM {
  const rows = raw.licences.map(toDocumentRow);
  const due = raw.licences
    .filter((l) => (l.status === "due_soon" || l.status === "expired") && l.expires_on)
    .sort((a, b) => (a.expires_on! < b.expires_on! ? -1 : 1))[0];
  return {
    rows,
    renewalDue: due ? { kind: due.kind, on: due.expires_on! } : null,
    agreement: raw.agreement
      ? { version: raw.agreement.version, signedOn: raw.agreement.signed_on }
      : { version: null, signedOn: null },
    gstinLast4: raw.gstin_last4,
  };
}
