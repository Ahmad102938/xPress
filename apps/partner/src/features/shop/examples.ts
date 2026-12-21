// EXAMPLE DATA — shown only inside sections labelled Example (docs/specs/shop-ui-redesign.md §6.7).
// Values are plainly fake: EX- ids, round amounts, no names, no phone numbers. Never imported by a
// data source (portal/data/*); the sample source (sample.ts) is a different thing and never imported here.
import type {
  EarningsSnapshot,
  EarningsVM,
  Kpi,
  RequestDetail,
  ShopServicesVM,
  StatementDetail,
} from "@/portal/data";

export const EXAMPLE_KPIS: Kpi[] = [
  { key: "newRequests", value: 3, format: "count", caption: { key: "newRequests" } },
  { key: "openRequests", value: 5, format: "count", caption: { key: "openRequests" } },
  { key: "completedWeek", value: 12, format: "count", caption: { key: "completedWeek" } },
];

const HIDDEN = { firstNameInitial: "—", maskedPhone: "—" };

/** The four example requests, received `minutesAgo` before `now`. */
export function exampleRequests(now: Date): RequestDetail[] {
  const at = (minutesAgo: number) => new Date(now.getTime() - minutesAgo * 60_000).toISOString();
  const day = at(0).slice(0, 10);
  return [
    {
      id: "EX-0001",
      type: "booking_help",
      status: "new",
      receivedAt: at(15),
      preferred: { day, from: "16:00", to: "17:00" },
      customer: HIDDEN,
      note: null,
      timeline: [
        { step: "received", at: at(15) },
        { step: "accepted", at: null },
        { step: "in_progress", at: null },
        { step: "completed", at: null },
      ],
    },
    {
      id: "EX-0002",
      type: "customer_support",
      status: "in_progress",
      receivedAt: at(60),
      preferred: null,
      customer: HIDDEN,
      note: null,
      timeline: [
        { step: "received", at: at(60) },
        { step: "accepted", at: at(50) },
        { step: "in_progress", at: at(40) },
        { step: "completed", at: null },
      ],
    },
    {
      id: "EX-0003",
      type: "order_coordination",
      status: "accepted",
      receivedAt: at(180),
      preferred: null,
      customer: HIDDEN,
      note: null,
      timeline: [
        { step: "received", at: at(180) },
        { step: "accepted", at: at(170) },
        { step: "in_progress", at: null },
        { step: "completed", at: null },
      ],
    },
    {
      id: "EX-0004",
      type: "booking_help",
      status: "completed",
      receivedAt: at(1440),
      preferred: null,
      customer: HIDDEN,
      note: null,
      timeline: [
        { step: "received", at: at(1440) },
        { step: "accepted", at: at(1430) },
        { step: "in_progress", at: at(1400) },
        { step: "completed", at: at(1300) },
      ],
    },
  ];
}

/** Static copy for tests and places without a clock; pages use exampleRequests(now). */
export const EXAMPLE_REQUESTS: RequestDetail[] = exampleRequests(new Date("2026-01-01T12:00:00Z"));

const WEEKLY = [3000, 3500, 3200, 4000, 3800, 4200, 4100, 4800].map((amount, i) => ({
  label: `W${i + 1}`,
  amount,
}));

export const EXAMPLE_EARNINGS_SNAPSHOT: EarningsSnapshot = {
  thisWeek: 4800,
  nextSettlementOn: null,
  cycleLabel: "weekly",
  weekly: WEEKLY.slice(-6),
};

export const EXAMPLE_EARNINGS: EarningsVM = {
  cycleLabel: "weekly",
  kpis: [
    { key: "thisWeek", value: 4800, format: "rupees" },
    { key: "pendingSettlement", value: 4800, format: "rupees" },
    { key: "paidThisMonth", value: 16000, format: "rupees" },
    { key: "nextSettlement", value: null, format: "date" },
  ],
  weekly: WEEKLY,
  payout: { maskedEnding: "0000" },
  statements: [],
};

function statement(n: number, from: string, to: string, gross: number): StatementDetail {
  const deductions = gross / 20;
  return {
    id: `EX-STMT-${n}`,
    periodFrom: from,
    periodTo: to,
    gross,
    deductions,
    adjustments: 0,
    net: gross - deductions,
    status: n === 4 ? "pending" : "paid",
    paidOn: n === 4 ? null : to,
    lines: [
      { label: "Example gross amount", amount: gross },
      { label: "Example deduction", amount: -deductions },
    ],
  };
}

export const EXAMPLE_STATEMENTS: StatementDetail[] = [
  statement(4, "2026-01-22", "2026-01-28", 4800),
  statement(3, "2026-01-15", "2026-01-21", 4000),
  statement(2, "2026-01-08", "2026-01-14", 4200),
  statement(1, "2026-01-01", "2026-01-07", 3800),
];
EXAMPLE_EARNINGS.statements = EXAMPLE_STATEMENTS;

export const EXAMPLE_SERVICES: ShopServicesVM = {
  type: "shop",
  services: [
    { key: "booking_assistance", enabled: true },
    { key: "customer_support", enabled: true },
    { key: "order_coordination", enabled: false },
    { key: "other_approved", enabled: false },
  ],
};
