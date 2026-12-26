import "server-only";
import type { Workspace } from "../types";
import { DOCUMENT_KINDS } from "../documents";
import type {
  AppointmentDetail,
  AvailabilityVM,
  ChecklistItem,
  ClinicContext,
  ClinicDashboardVM,
  ClinicProfileVM,
  ClinicServicesVM,
  ConsultationRow,
  DocumentRow,
  DoctorDashboardVM,
  DoctorProfileVM,
  EarningsSnapshot,
  EarningsVM,
  FeesVM,
  HcqMessage,
  HoursVM,
  LinkedClinic,
  NotificationItem,
  PartnerPortalData,
  RequestDetail,
  RequestRow,
  RosterDoctor,
  ScheduleVM,
  SettingsVM,
  ShopDashboardVM,
  ShopProfileVM,
  StatementDetail,
  StatementRow,
  WeekdayHours,
} from "./types";

/**
 * SAMPLE data for the partner portal (docs/specs/partner-portal-seed1.md §9.2). Non-production only:
 * reached through a dynamic import after isSampleEnv() is true, never imported statically.
 * Every name, phone, email and id is obviously fictional. No health details, no real brands, no
 * real registration or licence numbers, no fee rates or tax terms.
 */

// ---------------------------------------------------------------- sample workspaces

export const SAMPLE_WORKSPACES: readonly Workspace[] = [
  {
    id: "sample-shop",
    type: "shop",
    doctorMode: null,
    consultMode: null,
    businessName: "Sample Medical Shop",
    reference: "SAMPLE-01",
    state: "active",
    role: "owner",
    sample: true,
  },
  {
    id: "sample-clinic",
    type: "clinic",
    doctorMode: null,
    consultMode: null,
    businessName: "Sample Clinic",
    reference: "SAMPLE-02",
    state: "active",
    role: "owner",
    sample: true,
  },
  {
    id: "sample-doctor",
    type: "doctor",
    doctorMode: "online_only",
    consultMode: "online",
    businessName: "Dr. Sample Doctor",
    reference: "SAMPLE-03",
    state: "active",
    role: "owner",
    sample: true,
  },
  {
    id: "sample-doctor-linked",
    type: "doctor",
    doctorMode: "clinic_linked",
    consultMode: "at_clinic",
    businessName: "Dr. Sample Linked Doctor",
    reference: "SAMPLE-04",
    state: "active",
    role: "owner",
    sample: true,
  },
  {
    id: "sample-suspended",
    type: "shop",
    doctorMode: null,
    consultMode: null,
    businessName: "Sample Paused Shop",
    reference: "SAMPLE-05",
    state: "restricted",
    role: "owner",
    sample: true,
  },
];

export function sampleWorkspace(id: string): Workspace | null {
  return SAMPLE_WORKSPACES.find((w) => w.id === id) ?? null;
}

// ---------------------------------------------------------------- date helpers (IST)

function istDate(offsetDays = 0): string {
  const now = new Date(Date.now() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(now);
}
function minutesAgo(minutes: number): string {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

// ---------------------------------------------------------------- shared fixtures

const MESSAGES: HcqMessage[] = [
  {
    id: "MSG-0001",
    kind: "notice",
    title: "Holiday hours reminder",
    body: "Please add your holiday opening hours so patients see the right times.",
    date: istDate(-1),
    unread: true,
  },
  {
    id: "MSG-0002",
    kind: "guideline",
    title: "Partner guidelines updated",
    body: "The partner guidelines have a new version. You can read it from Help and support.",
    date: istDate(-9),
    unread: false,
  },
];

function documentsFor(ws: Workspace): DocumentRow[] {
  const statuses: DocumentRow["status"][] = [
    "verified",
    "verified",
    "pending_review",
    "needs_update",
    "verified",
  ];
  return DOCUMENT_KINDS[ws.type].map((kind, i) => ({
    kind,
    status: statuses[i % statuses.length]!,
    expiresOn:
      kind.includes("licence") || kind.includes("registration") ? istDate(45 + i * 200) : null,
    lastVerifiedOn: statuses[i % statuses.length] === "verified" ? istDate(-30) : null,
  }));
}

const WEEKLY_AMOUNTS = [3900, 4400, 4100, 5200, 4700, 5000, 4600, 4850];
function weekly(): { label: string; amount: number }[] {
  return WEEKLY_AMOUNTS.map((amount, i) => ({ label: `W${i + 1}`, amount }));
}

function earningsSnapshot(): EarningsSnapshot {
  return {
    thisWeek: 4850,
    nextSettlementOn: istDate(5),
    cycleLabel: "Weekly",
    weekly: weekly().slice(-6),
  };
}

function hours(sunday = false): WeekdayHours[] {
  return Array.from({ length: 7 }, (_, day) => ({
    day,
    open: day < 6 || sunday,
    from: "09:00",
    to: day === 5 ? "20:00" : "21:00",
    breaks: day === 2 ? [{ from: "13:30", to: "14:00" }] : [],
  }));
}

// ---------------------------------------------------------------- shop

const REQUESTS: RequestRow[] = [
  {
    id: "REQ-0008",
    type: "booking_help",
    status: "new",
    receivedAt: minutesAgo(15),
    preferred: { day: istDate(0), from: "16:00", to: "17:00" },
  },
  {
    id: "REQ-0007",
    type: "customer_support",
    status: "new",
    receivedAt: minutesAgo(60),
    preferred: { day: istDate(0), from: "17:30", to: "18:00" },
  },
  {
    id: "REQ-0006",
    type: "order_coordination",
    status: "new",
    receivedAt: minutesAgo(180),
    preferred: null,
  },
  {
    id: "REQ-0005",
    type: "booking_help",
    status: "accepted",
    receivedAt: minutesAgo(300),
    preferred: { day: istDate(1), from: "10:00", to: "11:00" },
  },
  {
    id: "REQ-0004",
    type: "customer_support",
    status: "in_progress",
    receivedAt: minutesAgo(26 * 60),
    preferred: { day: istDate(-1), from: "14:00", to: "15:00" },
  },
  {
    id: "REQ-0003",
    type: "order_coordination",
    status: "in_progress",
    receivedAt: minutesAgo(2 * 1440),
    preferred: null,
  },
  {
    id: "REQ-0002",
    type: "booking_help",
    status: "completed",
    receivedAt: minutesAgo(3 * 1440),
    preferred: { day: istDate(-3), from: "18:00", to: "18:30" },
  },
  {
    id: "REQ-0001",
    type: "customer_support",
    status: "declined",
    receivedAt: minutesAgo(4 * 1440),
    preferred: null,
  },
];

function requestDetail(row: RequestRow): RequestDetail {
  const order = ["received", "accepted", "in_progress", "completed"] as const;
  const reached =
    row.status === "new"
      ? 0
      : row.status === "accepted"
        ? 1
        : row.status === "in_progress"
          ? 2
          : row.status === "completed"
            ? 3
            : 0;
  return {
    ...row,
    customer: { firstNameInitial: "Sample C.", maskedPhone: "+91 00000 •••••" },
    note: "Please help me confirm a convenient time to visit.",
    timeline: order.map((step, i) => ({ step, at: i <= reached ? row.receivedAt : null })),
  };
}

const SHOP_CHECKLIST: ChecklistItem[] = [
  { key: "shopProfile", state: "done", href: "shop/profile" },
  { key: "address", state: "done", href: "shop/profile#address" },
  { key: "hours", state: "done", href: "shop/hours" },
  { key: "services", state: "needs_setup", href: "shop/services" },
  { key: "stock", state: "needs_setup", href: "shop/profile#stock" },
  { key: "payout", state: "needs_setup", href: "earnings#payout" },
];

function shopDashboard(ws: Workspace): ShopDashboardVM {
  return {
    type: "shop",
    listing: "not_visible",
    checklist: SHOP_CHECKLIST,
    today: { open: true, from: "09:00", to: "21:00", temporarilyClosed: false },
    kpis: [
      {
        key: "newRequests",
        value: 3,
        format: "count",
        delta: { value: 1, format: "count", tone: "up", key: "lastTwoHours" },
        caption: { key: "newRequests" },
      },
      { key: "openRequests", value: 5, format: "count", caption: { key: "openRequests" } },
      {
        key: "completedWeek",
        value: 12,
        format: "count",
        delta: { value: 4, format: "count", tone: "up", key: "vsLastWeek" },
        caption: { key: "completedWeek" },
      },
      {
        key: "completeness",
        value: 50,
        format: "percent",
        progress: 50,
        caption: { key: "actionsLeft", count: 3 },
      },
    ],
    recentRequests: REQUESTS.slice(0, 4),
    earnings: earningsSnapshot(),
    messages: MESSAGES,
    documents: documentsFor(ws),
  };
}

function shopProfile(): ShopProfileVM {
  return {
    type: "shop",
    name: "Sample Medical Shop",
    description:
      "A sample neighbourhood medical shop that helps customers with bookings and general questions.",
    hasPhoto: false,
    primaryPhone: "+91 00000 00000",
    primaryPhoneVerified: true,
    alternatePhone: "",
    email: "shop@example.com",
    address: {
      street: "Shop 1, Sample Market Road",
      locality: "Sample Nagar",
      city: "Bhopal",
      state: "Madhya Pradesh",
      pincode: "462001",
    },
    addressConfirmed: false,
    services: [
      { key: "booking_assistance", enabled: true },
      { key: "customer_support", enabled: true },
      { key: "order_coordination", enabled: false },
      { key: "other_approved", enabled: false },
    ],
    stockMode: "confirm_with_shop",
    licences: [
      {
        kind: "drug_licence",
        number: "SAMPLE-LIC-0001",
        status: "verified",
        lastVerifiedOn: istDate(-30),
        expiresOn: istDate(240),
      },
      {
        kind: "shop_registration",
        number: "SAMPLE-REG-0001",
        status: "verified",
        lastVerifiedOn: istDate(-30),
        expiresOn: null,
      },
      {
        kind: "gstin",
        number: null,
        status: "pending_review",
        lastVerifiedOn: null,
        expiresOn: null,
      },
    ],
    gstinRequired: false,
    completeness: 50,
  };
}

// ---------------------------------------------------------------- clinic

const ROSTER: RosterDoctor[] = [
  {
    id: "DOC-0001",
    name: "Dr. Sample One",
    initials: "S1",
    qualifications: "MBBS, MD",
    speciality: "General medicine",
    languages: ["English", "Hindi"],
    experienceYears: 12,
    verification: "verified",
    link: "active",
    modes: ["offline", "online"],
  },
  {
    id: "DOC-0002",
    name: "Dr. Sample Two",
    initials: "S2",
    qualifications: "MBBS",
    speciality: "Paediatrics",
    languages: ["Hindi"],
    experienceYears: 7,
    verification: "registered",
    link: "active",
    modes: ["offline"],
  },
  {
    id: "DOC-0003",
    name: "Dr. Sample Three",
    initials: "S3",
    qualifications: "MBBS, MS",
    speciality: "Eye care",
    languages: ["English", "Hindi"],
    experienceYears: 9,
    verification: "registered",
    link: "active",
    modes: ["offline"],
  },
  {
    id: "DOC-0004",
    name: "Dr. Sample Four",
    initials: "S4",
    qualifications: "MBBS",
    speciality: "Skin care",
    languages: ["English"],
    experienceYears: 4,
    verification: "pending_review",
    link: "pending",
    modes: [],
  },
  {
    id: "DOC-0005",
    name: "Dr. Sample Five",
    initials: "S5",
    qualifications: "MBBS",
    speciality: "General medicine",
    languages: ["Hindi"],
    experienceYears: 15,
    verification: "registered",
    link: "ended",
    modes: [],
  },
];

const APPOINTMENTS: AppointmentDetail[] = [
  ["BK-0001", "Dr. Sample One", "offline", "10:00", "checked_in"],
  ["BK-0002", "Dr. Sample One", "offline", "10:45", "confirmed"],
  ["BK-0003", "Dr. Sample Two", "online", "11:30", "confirmed"],
  ["BK-0004", "Dr. Sample Three", "offline", "16:00", "pending_payment"],
  ["BK-0005", "Dr. Sample Two", "offline", "17:15", "requested"],
  ["BK-0006", "Dr. Sample One", "online", "18:00", "reschedule_requested"],
].map(([id, doctorName, mode, time, status]) => ({
  id: id!,
  doctorName: doctorName!,
  mode: mode as "offline" | "online",
  day: istDate(0),
  time: time!,
  status: status as AppointmentDetail["status"],
  fee: 400,
  timeline: [
    { status: "requested", at: minutesAgo(1440) },
    ...(status === "requested"
      ? []
      : [{ status: status as AppointmentDetail["status"], at: minutesAgo(60) }]),
  ],
}));

const CLINIC_CHECKLIST: ChecklistItem[] = [
  { key: "clinicProfile", state: "done", href: "clinic/profile" },
  { key: "address", state: "done", href: "clinic/profile#address" },
  { key: "hours", state: "done", href: "clinic/schedule" },
  { key: "specialities", state: "done", href: "clinic/services" },
  { key: "facilities", state: "needs_setup", href: "clinic/profile#facilities" },
  { key: "bookingModes", state: "done", href: "clinic/services#modes" },
  { key: "cancellation", state: "needs_setup", href: "clinic/services#cancellation" },
  { key: "addDoctors", state: "done", href: "clinic/doctors" },
];

function clinicDashboard(ws: Workspace): ClinicDashboardVM {
  const active = ROSTER.filter((d) => d.link === "active").length;
  const pending = ROSTER.filter((d) => d.link === "pending").length;
  return {
    type: "clinic",
    listing: "live",
    checklist: CLINIC_CHECKLIST,
    kpis: [
      {
        key: "appointmentsToday",
        value: APPOINTMENTS.length,
        format: "count",
        caption: { key: "bookedToday" },
      },
      { key: "upcomingWeek", value: 24, format: "count", caption: { key: "upcomingWeek" } },
      {
        key: "doctorsLinked",
        value: active,
        format: "count",
        caption: { key: "pendingDoctors", count: pending },
      },
      {
        key: "completeness",
        value: 75,
        format: "percent",
        progress: 75,
        caption: { key: "actionsLeft", count: 2 },
      },
    ],
    todayAppointments: APPOINTMENTS.slice(0, 4),
    bookingModes: { offline: true, online: true },
    roster: ROSTER.filter((d) => d.link !== "ended"),
    earnings: earningsSnapshot(),
    messages: MESSAGES,
    documents: documentsFor(ws),
  };
}

function clinicProfile(): ClinicProfileVM {
  return {
    type: "clinic",
    name: "Sample Clinic",
    description: "A sample outpatient clinic with general and children's consultations.",
    hasPhoto: false,
    phone: "+91 00000 00000",
    email: "clinic@example.com",
    address: {
      street: "First floor, Sample Complex",
      locality: "Sample Colony",
      city: "Bhopal",
      state: "Madhya Pradesh",
      pincode: "462001",
    },
    addressConfirmed: true,
    status: "active",
    facilities: ["wheelchair", "waiting_area", "drinking_water"],
    facilitiesNote: "",
    instructions: "Please arrive 10 minutes before your appointment.",
    completeness: 75,
  };
}

function schedule(): ScheduleVM {
  return {
    clinicHours: hours(),
    doctors: ROSTER.filter((d) => d.link === "active").map((d, i) => ({
      doctorId: d.id,
      doctorName: d.name,
      slots: [0, 2, 4].map((day) => ({
        day: day + (i % 2),
        from: i === 2 ? "17:00" : "10:00",
        to: i === 2 ? "20:00" : "13:00",
        mode: d.modes[0] ?? "offline",
      })),
      leave: i === 1 ? [{ from: istDate(7), to: istDate(9) }] : [],
    })),
    conflicts: [{ doctorName: "Dr. Sample Three", day: 5, from: "20:00", to: "21:30" }],
  };
}

function clinicServices(): ClinicServicesVM {
  return {
    type: "clinic",
    services: ["General consultation", "Children's consultation", "Eye check-up"],
    specialities: ["General medicine", "Paediatrics", "Eye care"],
    bookingModes: { offline: true, online: true },
    instructions: "Please arrive 10 minutes before your appointment.",
    cancellation: {
      text: "Cancel or reschedule from the app before the window closes.",
      hoursBefore: 4,
    },
    usesCheckIn: true,
    areas: ["Bhopal", "462001", "462003"],
  };
}

// ---------------------------------------------------------------- doctor

const LINKED: LinkedClinic[] = [
  {
    id: "CLN-0001",
    name: "Sample Clinic",
    city: "Bhopal",
    link: "active",
    schedule: "Mon, Wed, Fri · 10:00–13:00",
    fee: 400,
  },
  {
    id: "CLN-0002",
    name: "Sample Care Centre",
    city: "Bhopal",
    link: "active",
    schedule: "Tue, Thu · 17:00–20:00",
    fee: 450,
  },
  {
    id: "CLN-0003",
    name: "Sample Health Point",
    city: "Bhopal",
    link: "pending",
    schedule: "—",
    fee: null,
  },
];

function contextsFor(ws: Workspace): ClinicContext[] {
  if (ws.doctorMode !== "clinic_linked") return [];
  return LINKED.filter((c) => c.link === "active").map((c) => ({ id: c.id, name: c.name }));
}

function consultations(ws: Workspace): ConsultationRow[] {
  const linked = ws.doctorMode === "clinic_linked";
  const rows: ConsultationRow[] = [
    {
      id: "BK-0101",
      mode: "video",
      day: istDate(0),
      time: "09:30",
      status: "completed",
      patient: "Sample A.",
      context: "online",
      joinable: false,
    },
    {
      id: "BK-0102",
      mode: "video",
      day: istDate(0),
      time: "15:30",
      status: "ready",
      patient: "Sample B.",
      context: "online",
      joinable: true,
    },
    {
      id: "BK-0103",
      mode: "audio",
      day: istDate(0),
      time: "16:15",
      status: "booked",
      patient: "Sample C.",
      context: "online",
      joinable: false,
    },
    {
      id: "BK-0104",
      mode: "message",
      day: istDate(0),
      time: "17:00",
      status: "booked",
      patient: "Sample D.",
      context: "online",
      joinable: false,
    },
    {
      id: "BK-0105",
      mode: "video",
      day: istDate(1),
      time: "11:00",
      status: "booked",
      patient: "Sample E.",
      context: "online",
      joinable: false,
    },
    {
      id: "BK-0106",
      mode: "audio",
      day: istDate(2),
      time: "12:30",
      status: "booked",
      patient: "Sample F.",
      context: "online",
      joinable: false,
    },
    {
      id: "BK-0099",
      mode: "video",
      day: istDate(-1),
      time: "10:00",
      status: "completed",
      patient: "Sample G.",
      context: "online",
      joinable: false,
    },
  ];
  if (linked) {
    rows.push(
      {
        id: "BK-0107",
        mode: "offline",
        day: istDate(0),
        time: "10:30",
        status: "completed",
        patient: "Sample H.",
        context: "CLN-0001",
        joinable: false,
      },
      {
        id: "BK-0108",
        mode: "offline",
        day: istDate(0),
        time: "11:15",
        status: "booked",
        patient: "Sample J.",
        context: "CLN-0001",
        joinable: false,
      },
      {
        id: "BK-0109",
        mode: "offline",
        day: istDate(0),
        time: "18:00",
        status: "booked",
        patient: "Sample K.",
        context: "CLN-0002",
        joinable: false,
      },
    );
  }
  return rows;
}

const DOCTOR_CHECKLIST: ChecklistItem[] = [
  { key: "doctorProfile", state: "done", href: "doctor/profile" },
  { key: "registration", state: "done", href: "doctor/profile#registration" },
  { key: "modes", state: "done", href: "doctor/fees" },
  { key: "fees", state: "done", href: "doctor/fees#follow-up" },
  { key: "availability", state: "needs_setup", href: "doctor/availability" },
  { key: "agreement", state: "needs_setup", href: "earnings#payout" },
];

function doctorDashboard(ws: Workspace): DoctorDashboardVM {
  const rows = consultations(ws);
  const today = rows.filter((r) => r.day === istDate(0));
  const linked = ws.doctorMode === "clinic_linked";
  return {
    type: "doctor",
    status: "registered",
    bookingsEnabled: true,
    checklist: DOCTOR_CHECKLIST,
    kpis: [
      {
        key: "consultationsToday",
        value: today.length,
        format: "count",
        caption: {
          key: "completedCount",
          count: today.filter((r) => r.status === "completed").length,
        },
      },
      { key: "upcomingWeek", value: 14, format: "count", caption: { key: "upcomingWeek" } },
      { key: "earningsWeek", value: 6200, format: "rupees", caption: { key: "beforeStatement" } },
      {
        key: "completeness",
        value: 80,
        format: "percent",
        progress: 80,
        caption: { key: "actionsLeft", count: 2 },
      },
    ],
    contexts: contextsFor(ws),
    todayConsultations: today,
    week: Array.from({ length: 7 }, (_, day) => ({
      day,
      slots:
        day === 6
          ? []
          : [
              { from: "14:00", to: "18:00", context: "online" },
              ...(linked && day % 2 === 0
                ? [{ from: "10:00", to: "13:00", context: "CLN-0001" }]
                : []),
              ...(linked && day % 2 === 1
                ? [{ from: "17:00", to: "20:00", context: "CLN-0002" }]
                : []),
            ],
    })),
    leave: [{ id: "LV-0001", from: istDate(10), to: istDate(12), note: "Personal leave" }],
    modes: [
      { mode: "video", enabled: true, fee: 500, durationMinutes: 15 },
      { mode: "audio", enabled: true, fee: 350, durationMinutes: 15 },
      { mode: "message", enabled: false, fee: null, durationMinutes: null },
    ],
    followUp: { days: 5, fee: 0 },
    linkedClinics: linked ? LINKED : [],
    earnings: earningsSnapshot(),
    messages: MESSAGES,
    documents: documentsFor(ws),
  };
}

function doctorProfile(ws: Workspace): DoctorProfileVM {
  return {
    type: "doctor",
    name: ws.businessName ?? "Dr. Sample Doctor",
    hasPhoto: false,
    qualifications: [
      { degree: "MBBS", institution: "Sample Medical College", year: "2010" },
      { degree: "MD (General medicine)", institution: "Sample Institute", year: "2014" },
    ],
    speciality: "General medicine",
    languages: ["English", "Hindi"],
    experienceYears: 12,
    biography: "A sample biography for layout preview only.",
    registration: {
      number: "SAMPLE-REG-0002",
      authority: "Sample State Medical Council",
      status: "registered",
    },
    agreement: { version: "SAMPLE-v1", signedOn: istDate(-20), status: "signed" },
    completeness: 80,
  };
}

function availability(ws: Workspace): AvailabilityVM {
  const online = {
    id: "online",
    name: "Online",
    slotMinutes: 15,
    capacity: 1,
    weekly: hours().map((h) => ({ ...h, from: "14:00", to: "18:00", breaks: [] })),
  };
  const clinics =
    ws.doctorMode === "clinic_linked"
      ? LINKED.filter((c) => c.link === "active").map((c, i) => ({
          id: c.id,
          name: c.name,
          slotMinutes: 15,
          capacity: 2,
          weekly: hours().map((h) => ({
            ...h,
            open: h.day % 2 === i % 2 && h.day < 6,
            from: i === 0 ? "10:00" : "17:00",
            to: i === 0 ? "13:00" : "20:00",
            breaks: [],
          })),
        }))
      : [];
  return {
    contexts: [online, ...clinics],
    leave: [{ id: "LV-0001", from: istDate(10), to: istDate(12), note: "Personal leave" }],
    conflicts:
      ws.doctorMode === "clinic_linked"
        ? [{ day: 1, from: "17:00", to: "18:00", contexts: ["Online", "Sample Care Centre"] }]
        : [],
  };
}

function fees(ws: Workspace): FeesVM {
  return {
    modes: doctorDashboard(ws).modes,
    followUp: { days: 5, fee: 0 },
    clinicFees:
      ws.doctorMode === "clinic_linked"
        ? LINKED.filter((c) => c.link === "active").map((c) => ({
            clinicId: c.id,
            clinicName: c.name,
            fee: c.fee,
          }))
        : [],
  };
}

// ---------------------------------------------------------------- shared

const STATEMENTS: StatementRow[] = [0, 1, 2, 3, 4].map((i) => {
  const gross = [4850, 4650, 4500, 4100, 4700][i]!;
  const deductions = [240, 230, 225, 205, 235][i]!;
  return {
    id: `STMT-000${5 - i}`,
    periodFrom: istDate(-7 * (i + 1)),
    periodTo: istDate(-7 * i - 1),
    gross,
    deductions,
    adjustments: 0,
    net: gross - deductions,
    status: i === 0 ? "pending" : i === 1 ? "approved" : "paid",
    paidOn: i >= 2 ? istDate(-7 * i + 2) : null,
  };
});

function statementDetail(row: StatementRow): StatementDetail {
  return {
    ...row,
    lines: [
      { label: "Sample gross amount", amount: row.gross },
      { label: "Sample deduction line", amount: -row.deductions },
      { label: "Sample adjustment line", amount: row.adjustments },
    ],
  };
}

function earnings(): EarningsVM {
  return {
    cycleLabel: "Weekly",
    kpis: [
      {
        key: "thisWeek",
        value: 4850,
        format: "rupees",
        delta: { value: 5, format: "percent", tone: "up", key: "vsLastWeek" },
      },
      { key: "pendingSettlement", value: 4610, format: "rupees" },
      { key: "paidThisMonth", value: 12145, format: "rupees" },
      { key: "nextSettlement", value: null, format: "date", date: istDate(5) },
    ],
    weekly: weekly(),
    payout: { maskedEnding: "0000" },
    statements: STATEMENTS,
  };
}

const NOTIFICATIONS: NotificationItem[] = [
  {
    id: "NT-0006",
    kind: "requests",
    title: "New request",
    body: "REQ-0008 is waiting for you.",
    at: minutesAgo(15),
    unread: true,
    today: true,
  },
  {
    id: "NT-0005",
    kind: "bookings",
    title: "Booking confirmed",
    body: "BK-0002 is confirmed for today.",
    at: minutesAgo(90),
    unread: true,
    today: true,
  },
  {
    id: "NT-0004",
    kind: "settlements",
    title: "Statement ready",
    body: "STMT-0005 is ready to view.",
    at: minutesAgo(240),
    unread: false,
    today: true,
  },
  {
    id: "NT-0003",
    kind: "expiry",
    title: "Document renewal",
    body: "A document expires in 45 days.",
    at: minutesAgo(2 * 1440),
    unread: false,
    today: false,
  },
  {
    id: "NT-0002",
    kind: "application",
    title: "Application approved",
    body: "Your business is registered on A-CureXpress.",
    at: minutesAgo(6 * 1440),
    unread: false,
    today: false,
  },
  {
    id: "NT-0001",
    kind: "security",
    title: "New sign-in",
    body: "A new sign-in to your partner account.",
    at: minutesAgo(8 * 1440),
    unread: false,
    today: false,
  },
];

function settings(): SettingsVM {
  return {
    account: { name: "Sample Owner", email: "owner@example.com", phone: "+91 00000 00000" },
    emailNotifications: (
      ["application", "requests", "bookings", "settlements", "expiry", "security"] as const
    ).map((key) => ({ key, enabled: key !== "requests" })),
  };
}

// ---------------------------------------------------------------- implementation

const ok = <T>(data: T) => Promise.resolve({ available: true as const, data });
const none = () => Promise.resolve({ available: false as const });

export const sampleData: PartnerPortalData = {
  getShellSummary: (ws) =>
    Promise.resolve({
      counts: {
        newRequests: REQUESTS.filter((r) => r.status === "new").length,
        pendingDoctors: ROSTER.filter((d) => d.link === "pending").length,
        consultationsToday: consultations(ws).filter(
          (r) => r.day === istDate(0) && r.status !== "completed",
        ).length,
        appointmentUpdates: consultations(ws).filter(
          (r) => r.day === istDate(0) && r.status !== "completed",
        ).length,
      },
      unreadNotifications: NOTIFICATIONS.filter((n) => n.unread).length,
      listing: ws.state === "restricted" ? "paused" : ws.type === "clinic" ? "live" : "not_visible",
    }),
  getDashboard: (ws) =>
    ok(
      ws.type === "shop"
        ? shopDashboard(ws)
        : ws.type === "clinic"
          ? clinicDashboard(ws)
          : doctorDashboard(ws),
    ),
  getProfile: (ws) =>
    ok(
      ws.type === "shop"
        ? shopProfile()
        : ws.type === "clinic"
          ? clinicProfile()
          : doctorProfile(ws),
    ),
  getHours: (ws) =>
    ws.type === "doctor"
      ? none()
      : ok<HoursVM>({
          weekly: hours(),
          specialDays: [
            {
              id: "SD-0001",
              date: istDate(20),
              note: "Festival holiday",
              closed: true,
              from: null,
              to: null,
            },
            {
              id: "SD-0002",
              date: istDate(33),
              note: "Half day",
              closed: false,
              from: "10:00",
              to: "14:00",
            },
          ],
          temporarilyClosed: { on: false, from: null, to: null, note: "" },
        }),
  getServices: (ws) =>
    ws.type === "shop"
      ? ok({ type: "shop" as const, services: shopProfile().services })
      : ws.type === "clinic"
        ? ok(clinicServices())
        : none(),
  getRequests: (ws) => (ws.type === "shop" ? ok(REQUESTS) : none()),
  getRequest: (ws, id) => {
    const row = ws.type === "shop" ? REQUESTS.find((r) => r.id === id) : undefined;
    return row ? ok(requestDetail(row)) : none();
  },
  getRoster: (ws) => (ws.type === "clinic" ? ok(ROSTER) : none()),
  getSchedule: (ws) => (ws.type === "clinic" ? ok(schedule()) : none()),
  getAppointments: (ws) => (ws.type === "clinic" ? ok(APPOINTMENTS) : none()),
  getAvailability: (ws) => (ws.type === "doctor" ? ok(availability(ws)) : none()),
  getConsultations: (ws) => (ws.type === "doctor" ? ok(consultations(ws)) : none()),
  getFees: (ws) => (ws.type === "doctor" ? ok(fees(ws)) : none()),
  getLinkedClinics: (ws) =>
    ws.type === "doctor" ? ok(ws.doctorMode === "clinic_linked" ? LINKED : []) : none(),
  getEarnings: () => ok(earnings()),
  getStatement: (_ws, id) => {
    const row = STATEMENTS.find((s) => s.id === id);
    return row ? ok(statementDetail(row)) : none();
  },
  getDocuments: (ws) =>
    ok({
      rows: documentsFor(ws),
      renewalDue: { kind: DOCUMENT_KINDS[ws.type][1]!, on: istDate(45) },
      agreement: { version: "SAMPLE-v1", signedOn: istDate(-20) },
    }),
  getNotifications: () => ok(NOTIFICATIONS),
  getSettings: () => ok(settings()),
};
