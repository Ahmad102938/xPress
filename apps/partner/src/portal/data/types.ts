import type { Workspace } from "../types";

/**
 * View models for the partner portal (docs/specs/partner-portal-seed1.md §9). Every page reads one of
 * these through PartnerPortalData; Seed 2 replaces the sample and empty implementations with
 * Supabase-backed ones without changing these shapes. Text that is data (names, notes, message
 * bodies) is data; every label is an i18n key resolved by the UI. No fee rates, tax terms or
 * deduction names are hard-coded anywhere: statement lines carry their own labels (D9).
 */

/** Local time "HH:MM" (24h, Indian Standard Time). The UI shows 12-hour. */
export type Time = string;
/** ISO date "YYYY-MM-DD". */
export type IsoDate = string;
/** ISO timestamp. */
export type IsoDateTime = string;
/** Whole rupees. */
export type Rupees = number;

export type ListingState = "not_visible" | "live" | "paused";

export interface ChecklistItem {
  key: string;
  state: "done" | "needs_setup";
  /** P1: false shows the "Recommended" tag (docs/specs/shop-partner-p1.md §14.1). Absent = required. */
  required?: boolean;
  /** Path after /w/{id}, optionally with #anchor. */
  href: string;
}

export interface Kpi {
  key: string;
  value: number | null;
  format: "count" | "percent" | "rupees" | "date";
  /** For format "date". */
  date?: IsoDate;
  delta?: { value: number; format: "count" | "percent"; tone: "up" | "down" | "flat"; key: string };
  /** i18n key for the caption under the value, with optional count. */
  caption?: { key: string; count?: number };
  progress?: number;
  series?: number[];
}

export interface HcqMessage {
  id: string;
  kind: "notice" | "guideline";
  title: string;
  body: string;
  date: IsoDate;
  unread: boolean;
}

export type DocumentStatus =
  "verified" | "pending_review" | "needs_update" | "expired" | "due_soon";

export interface DocumentRow {
  /** i18n key under portal.documents.kinds. Same list as the landing "What you will need". */
  kind: string;
  status: DocumentStatus;
  expiresOn: IsoDate | null;
  lastVerifiedOn: IsoDate | null;
  /** P3: HCQ's reason when it asked for a renewed copy (status needs_update). */
  reason?: string | null;
}

export interface EarningsSnapshot {
  thisWeek: Rupees;
  nextSettlementOn: IsoDate | null;
  cycleLabel: string;
  weekly: { label: string; amount: Rupees }[];
}

export interface ShellSummary {
  counts: {
    newRequests: number;
    pendingDoctors: number;
    consultationsToday: number;
    appointmentUpdates: number;
  };
  unreadNotifications: number;
  listing: ListingState | null;
}

// ---------------------------------------------------------------- shop

export type RequestType = "booking_help" | "customer_support" | "order_coordination";
export type RequestStatus = "new" | "accepted" | "in_progress" | "completed" | "declined";

export interface RequestRow {
  id: string;
  type: RequestType;
  status: RequestStatus;
  receivedAt: IsoDateTime;
  preferred: { day: IsoDate; from: Time; to: Time } | null;
}

export interface RequestDetail extends RequestRow {
  customer: { firstNameInitial: string; maskedPhone: string };
  /** Generic, non-health note. */
  note: string | null;
  timeline: {
    step: "received" | "accepted" | "in_progress" | "completed";
    at: IsoDateTime | null;
  }[];
}

export interface WeekdayHours {
  /** 0 = Monday … 6 = Sunday. */
  day: number;
  open: boolean;
  from: Time;
  to: Time;
  breaks: { from: Time; to: Time }[];
}

export interface SpecialDay {
  id: string;
  date: IsoDate;
  note: string;
  closed: boolean;
  from: Time | null;
  to: Time | null;
}

export interface HoursVM {
  weekly: WeekdayHours[];
  specialDays: SpecialDay[];
  /** `to: null` while `on` = "Until I reopen" (P1, U6). */
  temporarilyClosed: { on: boolean; from: IsoDate | null; to: IsoDate | null; note: string };
  /** P1 real shops: the database limits (docs/specs/shop-partner-p1.md §8.2). */
  limits?: { maxIntervalsPerDay: number; maxSpecialDays: number; horizonDays: number };
}

export interface ShopDashboardVM {
  type: "shop";
  listing: ListingState;
  checklist: ChecklistItem[];
  today: { open: boolean; from: Time | null; to: Time | null; temporarilyClosed: boolean };
  kpis: Kpi[];
  recentRequests: RequestRow[];
  earnings: EarningsSnapshot | null;
  messages: HcqMessage[];
  documents: DocumentRow[];
  /** P1 real shops only: the profile review state (docs/specs/shop-partner-p1.md §14.1, §14.3). */
  profile?: ShopProfileState;
  /** P1 real shops only: the latest notifications (rendered in the messages card). */
  notifications?: NotificationItem[];
}

/** Effective profile state of a P1 shop record ("suspended" never reaches the owner's pages). */
export type ProfileStateKey = "draft" | "in_review" | "changes_requested" | "approved" | "paused";

export interface ShopProfileState {
  state: ProfileStateKey;
  reason: string | null;
  /** "Verified on <date>" when set, else "Registered partner" (§7.1). */
  verifiedOn: IsoDate | null;
  canSubmit: boolean;
  /** P2: the review is with a senior HCQ reviewer (never the reason). */
  escalated?: boolean;
  /** L1: whether the shop is in the patient directory (and on its map); absent before L1. */
  directory?: { listed: boolean; onMap: boolean } | null;
}

export type ShopChangeKind =
  "display_name" | "primary_phone" | "logo" | "address" | "drug_licence" | "shop_registration";

export interface ShopChangeState {
  kind: ShopChangeKind;
  open: {
    id: string;
    proposed: Record<string, unknown>;
    createdAt: IsoDateTime;
    /** P2: with a senior HCQ reviewer. */
    escalated?: boolean;
  } | null;
  lastDecided: {
    status: "approved" | "rejected" | "withdrawn";
    reason: string | null;
    at: IsoDateTime | null;
  } | null;
}

/** P1 real shops: what the change-request panels need (docs/specs/shop-partner-p1.md §14.1). */
export interface ShopProfileReal {
  reference: string;
  profile: ShopProfileState;
  changes: ShopChangeState[];
  limits: { maxPendingChanges: number };
  address: {
    address_line1: string;
    address_line2: string | null;
    landmark: string | null;
    city: string;
    state_code: string;
    pincode: string;
  };
  licences: {
    kind: "drug_licence" | "shop_registration";
    number: string | null;
    issuingAuthority: string | null;
    issuedOn: IsoDate | null;
    expiresOn: IsoDate | null;
  }[];
}

export interface ShopServicesVM {
  type: "shop";
  services: {
    key: "booking_assistance" | "customer_support" | "order_coordination" | "other_approved";
    enabled: boolean;
  }[];
}

export type LicenceStatus = DocumentStatus;
export interface LicenceRow {
  kind: "drug_licence" | "shop_registration" | "gstin";
  number: string | null;
  status: LicenceStatus;
  lastVerifiedOn: IsoDate | null;
  expiresOn: IsoDate | null;
  /** P3: HCQ's reason when it asked for a renewed copy (status needs_update). */
  reason?: string | null;
}

export interface ShopProfileVM {
  type: "shop";
  name: string;
  description: string;
  hasPhoto: boolean;
  primaryPhone: string;
  primaryPhoneVerified: boolean;
  alternatePhone: string;
  email: string;
  address: { street: string; locality: string; city: string; state: string; pincode: string };
  addressConfirmed: boolean;
  services: ShopServicesVM["services"];
  stockMode: "confirm_with_shop" | "updated_manually";
  licences: LicenceRow[];
  /** TODO(Seed 2): from app_settings partner_gstin_required_shop. Default optional. */
  gstinRequired: boolean;
  completeness: number;
  /** P1 real shops only (§14.1). Absent for sample workspaces. */
  real?: ShopProfileReal;
}

// ---------------------------------------------------------------- clinic

export type BookingStatus =
  | "requested"
  | "pending_payment"
  | "confirmed"
  | "checked_in"
  | "completed"
  | "reschedule_requested"
  | "cancelled"
  | "rejected"
  | "no_show";

export type VerificationLevel = "pending_review" | "registered" | "verified";

export interface AppointmentRow {
  id: string;
  doctorName: string;
  mode: "offline" | "online";
  day: IsoDate;
  time: Time;
  status: BookingStatus;
  clinicId?: string;
}

export interface AppointmentDetail extends AppointmentRow {
  fee: Rupees | null;
  timeline: { status: BookingStatus; at: IsoDateTime }[];
}

export interface RosterDoctor {
  id: string;
  name: string;
  initials: string;
  qualifications: string;
  speciality: string;
  languages: string[];
  experienceYears: number;
  verification: VerificationLevel;
  link: "active" | "pending" | "ended";
  modes: ("offline" | "online")[];
}

export interface ClinicDashboardVM {
  type: "clinic";
  listing: ListingState;
  checklist: ChecklistItem[];
  kpis: Kpi[];
  todayAppointments: AppointmentRow[];
  bookingModes: { offline: boolean; online: boolean };
  roster: RosterDoctor[];
  earnings: EarningsSnapshot | null;
  messages: HcqMessage[];
  documents: DocumentRow[];
}

export interface ClinicProfileVM {
  type: "clinic";
  name: string;
  description: string;
  hasPhoto: boolean;
  phone: string;
  email: string;
  address: { street: string; locality: string; city: string; state: string; pincode: string };
  addressConfirmed: boolean;
  status: "draft" | "pending_verification" | "active" | "paused";
  facilities: string[];
  facilitiesNote: string;
  instructions: string;
  completeness: number;
}

export interface DoctorWeek {
  doctorId: string;
  doctorName: string;
  slots: { day: number; from: Time; to: Time; mode: "offline" | "online" }[];
  leave: { from: IsoDate; to: IsoDate }[];
}

export interface ScheduleVM {
  clinicHours: WeekdayHours[];
  doctors: DoctorWeek[];
  conflicts: { doctorName: string; day: number; from: Time; to: Time }[];
}

export interface ClinicServicesVM {
  type: "clinic";
  services: string[];
  specialities: string[];
  bookingModes: { offline: boolean; online: boolean };
  instructions: string;
  cancellation: { text: string; hoursBefore: number };
  usesCheckIn: boolean;
  areas: string[];
}

// ---------------------------------------------------------------- doctor

export type DoctorStatus = "pending_approval" | "registered" | "verified" | "suspended_expired";
export type ConsultMode = "video" | "audio" | "message";
export type ConsultStatus = "booked" | "ready" | "in_consultation" | "completed";

export interface ConsultationRow {
  id: string;
  mode: ConsultMode | "offline";
  day: IsoDate;
  time: Time;
  status: ConsultStatus;
  patient: string; // first name + initial only (D5)
  /** "online" or a linked clinic id. */
  context: string;
  joinable: boolean;
}

export interface ClinicContext {
  id: string;
  name: string;
}

export interface LeaveItem {
  id: string;
  from: IsoDate;
  to: IsoDate;
  note: string;
}

export interface ModeFee {
  mode: ConsultMode;
  enabled: boolean;
  fee: Rupees | null;
  durationMinutes: number | null;
}

export interface FollowUpPolicy {
  days: number | null;
  fee: Rupees | null;
}

export interface LinkedClinic {
  id: string;
  name: string;
  city: string;
  link: "active" | "pending" | "ended";
  schedule: string;
  fee: Rupees | null;
}

export interface DoctorDashboardVM {
  type: "doctor";
  status: DoctorStatus;
  bookingsEnabled: boolean;
  checklist: ChecklistItem[];
  kpis: Kpi[];
  contexts: ClinicContext[];
  todayConsultations: ConsultationRow[];
  week: { day: number; slots: { from: Time; to: Time; context: string }[] }[];
  leave: LeaveItem[];
  modes: ModeFee[];
  followUp: FollowUpPolicy;
  linkedClinics: LinkedClinic[];
  earnings: EarningsSnapshot | null;
  messages: HcqMessage[];
  documents: DocumentRow[];
}

export interface DoctorProfileVM {
  type: "doctor";
  name: string;
  hasPhoto: boolean;
  qualifications: { degree: string; institution: string; year: string }[];
  speciality: string;
  languages: string[];
  experienceYears: number | null;
  biography: string;
  registration: { number: string; authority: string; status: DoctorStatus };
  agreement: { version: string | null; signedOn: IsoDate | null; status: "signed" | "pending" };
  completeness: number;
}

export interface AvailabilityVM {
  contexts: {
    id: string;
    name: string;
    slotMinutes: number;
    capacity: number;
    weekly: WeekdayHours[];
  }[];
  leave: LeaveItem[];
  conflicts: { day: number; from: Time; to: Time; contexts: string[] }[];
}

export interface FeesVM {
  modes: ModeFee[];
  followUp: FollowUpPolicy;
  clinicFees: { clinicId: string; clinicName: string; fee: Rupees | null }[];
}

// ---------------------------------------------------------------- shared

export interface StatementRow {
  id: string;
  periodFrom: IsoDate;
  periodTo: IsoDate;
  gross: Rupees;
  deductions: Rupees;
  adjustments: Rupees;
  net: Rupees;
  status: "pending" | "approved" | "paid";
  paidOn: IsoDate | null;
}

export interface StatementDetail extends StatementRow {
  /** Labelled lines from the data only (D9). */
  lines: { label: string; amount: Rupees }[];
}

export interface EarningsVM {
  cycleLabel: string;
  kpis: Kpi[];
  weekly: { label: string; amount: Rupees }[];
  payout: { maskedEnding: string | null };
  statements: StatementRow[];
}

export interface DocumentsVM {
  rows: DocumentRow[];
  renewalDue: { kind: string; on: IsoDate } | null;
  agreement: { version: string | null; signedOn: IsoDate | null };
  /** P1 real shops: the last 4 GSTIN characters, shown masked and read-only (D7). */
  gstinLast4?: string | null;
}

export type NotificationKind =
  | "application"
  | "requests"
  | "bookings"
  | "settlements"
  | "expiry"
  | "security"
  | "profile"
  | "licence";

export interface NotificationItem {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  at: IsoDateTime;
  unread: boolean;
  today: boolean;
}

export interface SettingsVM {
  account: { name: string; email: string; phone: string };
  /** Seed 1 email preferences: the P1 in-app kinds (profile, licence) are not email settings. */
  emailNotifications: { key: Exclude<NotificationKind, "profile" | "licence">; enabled: boolean }[];
}

/** One empty-or-filled envelope for module pages: `available: false` renders the empty state. */
export type Section<T> = { available: true; data: T } | { available: false };

export type DashboardVM = ShopDashboardVM | ClinicDashboardVM | DoctorDashboardVM;
export type ProfileVM = ShopProfileVM | ClinicProfileVM | DoctorProfileVM;

export interface PartnerPortalData {
  /** Counts for the nav badges and the bell; the listing state for the dashboards. */
  getShellSummary(ws: Workspace): Promise<ShellSummary>;
  getDashboard(ws: Workspace): Promise<Section<DashboardVM>>;
  getProfile(ws: Workspace): Promise<Section<ProfileVM>>;
  getHours(ws: Workspace): Promise<Section<HoursVM>>;
  getServices(ws: Workspace): Promise<Section<ShopServicesVM | ClinicServicesVM>>;
  getRequests(ws: Workspace): Promise<Section<RequestRow[]>>;
  getRequest(ws: Workspace, id: string): Promise<Section<RequestDetail>>;
  getRoster(ws: Workspace): Promise<Section<RosterDoctor[]>>;
  getSchedule(ws: Workspace): Promise<Section<ScheduleVM>>;
  getAppointments(ws: Workspace): Promise<Section<AppointmentDetail[]>>;
  getAvailability(ws: Workspace): Promise<Section<AvailabilityVM>>;
  getConsultations(ws: Workspace): Promise<Section<ConsultationRow[]>>;
  getFees(ws: Workspace): Promise<Section<FeesVM>>;
  getLinkedClinics(ws: Workspace): Promise<Section<LinkedClinic[]>>;
  getEarnings(ws: Workspace): Promise<Section<EarningsVM>>;
  getStatement(ws: Workspace, id: string): Promise<Section<StatementDetail>>;
  getDocuments(ws: Workspace): Promise<Section<DocumentsVM>>;
  getNotifications(ws: Workspace): Promise<Section<NotificationItem[]>>;
  getSettings(ws: Workspace): Promise<Section<SettingsVM>>;
}
