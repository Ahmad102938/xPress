import { createClient } from "@acurexpress/db/server";

/** C8a (docs/specs/clinic-c8a-weekly-statements.md §6): one finished week of clinic statements. */
export interface SettlementRow {
  clinic: { id: string; reference: string; name: string };
  visits: number;
  unmarked: number;
  noShows: number;
  feesPaise: number;
  feeBps: number;
  platformFeePaise: number;
  /** OF1: discounts HCQ repays, those lost because nobody marked the visit, and corrections (positive: to the clinic). */
  offersPaise: number;
  unmarkedOffersPaise: number;
  adjustmentsPaise: number;
  amountDuePaise: number;
  dueTo: "hcq" | "partner";
  statement: {
    id: string;
    status: "issued" | "settled";
    settledOn: string | null;
    bankReference: string | null;
    /** OF1: HCQ's payment to the clinic, recorded and waiting for a second person. */
    payout: { on: string; reference: string; by: string | null; canConfirm: boolean } | null;
  } | null;
}
export interface SettlementWeek {
  weekStart: string;
  canIssue: boolean;
  feeBps: number;
  rows: SettlementRow[];
}
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const num = (v: unknown): number => (typeof v === "number" ? v : Number(v ?? 0) || 0);

function payoutOf(v: unknown) {
  const p = obj(v);
  const on = str(p.on);
  const reference = str(p.reference);
  return on && reference
    ? { on, reference, by: str(p.by), canConfirm: p.can_confirm === true }
    : null;
}

/** OF1: one visit behind a statement. The database never sends the patient. */
export interface SettlementVisit {
  id: string;
  reference: string;
  startsAt: string;
  status: "confirmed" | "checked_in" | "completed" | "no_show";
  doctor: string;
  feePaise: number;
  discountPaise: number;
  offer: string | null;
  excluded: string | null;
  issued: boolean;
  adjustments: { amountPaise: number; reason: string; counted: boolean }[];
}
const VISIT_STATES = ["confirmed", "checked_in", "completed", "no_show"] as const;

export function parseSettlementVisits(raw: unknown): SettlementVisit[] {
  return (Array.isArray(raw) ? raw : []).flatMap((x): SettlementVisit[] => {
    const v = obj(x);
    const status = VISIT_STATES.find((s) => s === v.status);
    const id = str(v.id);
    if (!id || !status) return [];
    return [
      {
        id,
        reference: str(v.reference) ?? "",
        startsAt: str(v.starts_at) ?? "",
        status,
        doctor: str(v.doctor) ?? "",
        feePaise: num(v.fee_paise),
        discountPaise: num(v.discount_paise),
        offer: str(v.offer),
        excluded: str(v.excluded),
        issued: v.issued !== false,
        adjustments: (Array.isArray(v.adjustments) ? v.adjustments : []).map((a) => ({
          amountPaise: num(obj(a).amount_paise),
          reason: str(obj(a).reason) ?? "",
          counted: obj(a).counted === true,
        })),
      },
    ];
  });
}

/** null: they could not be read. */
export async function settlementVisits(
  weekStart: string,
  clinicId: string,
): Promise<SettlementVisit[] | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_settlement_visits", {
    p_week_start: weekStart,
    p_clinic: clinicId,
  });
  return error ? null : parseSettlementVisits(data);
}

/** Today in IST as YYYY-MM-DD. */
export function istToday(now = new Date()): string {
  return new Date(now.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);
}

/** Mondays of finished weeks, newest first (IST). */
export function finishedWeeks(count = 8, today = new Date()): string[] {
  const ist = new Date(today.getTime() + 5.5 * 3_600_000);
  const day = (ist.getUTCDay() + 6) % 7; // Monday = 0
  const monday = new Date(
    Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() - day),
  );
  return Array.from({ length: count }, (_, i) =>
    new Date(monday.getTime() - (i + 1) * 7 * 86_400_000).toISOString().slice(0, 10),
  );
}

export async function settlementWeek(weekStart: string): Promise<SettlementWeek | null> {
  const supabase = await createClient();
  const { data, error } = await (
    supabase.rpc as unknown as (
      fn: string,
      args: Record<string, unknown>,
    ) => PromiseLike<{ data: unknown; error: unknown }>
  )("admin_settlement_week", { p_week_start: weekStart });
  if (error) return null;
  const r = obj(data);
  return {
    weekStart: str(r.week_start) ?? weekStart,
    canIssue: r.can_issue === true,
    feeBps: num(r.fee_bps),
    rows: (Array.isArray(r.rows) ? r.rows : []).flatMap((x): SettlementRow[] => {
      const o = obj(x);
      const c = obj(o.clinic);
      if (typeof c.id !== "string") return [];
      const s = o.statement ? obj(o.statement) : null;
      return [
        {
          clinic: { id: c.id, reference: str(c.reference) ?? "", name: str(c.name) ?? "" },
          visits: num(o.visits),
          unmarked: num(o.unmarked),
          noShows: num(o.no_shows),
          feesPaise: num(o.fees_paise),
          feeBps: num(o.fee_bps),
          platformFeePaise: num(o.platform_fee_paise),
          offersPaise: num(o.offers_paise),
          unmarkedOffersPaise: num(o.unmarked_offers_paise),
          adjustmentsPaise: num(o.adjustments_paise),
          amountDuePaise: num(o.amount_due_paise),
          dueTo: o.due_to === "partner" ? "partner" : "hcq",
          statement:
            s && typeof s.id === "string"
              ? {
                  id: s.id,
                  status: s.status === "settled" ? "settled" : "issued",
                  settledOn: str(s.settled_on),
                  bankReference: str(s.bank_reference),
                  payout: payoutOf(s.payout),
                }
              : null,
        },
      ];
    }),
  };
}

/** CSV cell: quoted, a leading = + - @ neutralised (formula injection); a plain negative number stays a number. */
export function csvCell(value: string | number): string {
  let v = String(value);
  if (/^[=+\-@]/.test(v) && !/^-\d+(\.\d+)?$/.test(v)) v = `'${v}`;
  return `"${v.replace(/"/g, '""')}"`;
}
export const rupees = (paise: number) => (paise / 100).toFixed(2);

export function settlementCsv(week: SettlementWeek): string {
  const head = [
    "Week starting",
    "Clinic",
    "Reference",
    "Completed visits",
    "Unmarked visits",
    "No-shows",
    "Doctors' fees before offers (INR)",
    "Platform fee rate (%)",
    "Platform fee (INR)",
    "Offers repaid by HCQ (INR)",
    "Offers not repaid, visit not marked (INR)",
    "Adjustments in the clinic's favour (INR)",
    "Clinic owes HCQ (INR)",
    "HCQ owes clinic (INR)",
    "Status",
    "Settled on",
    "Bank reference",
  ];
  const rows = week.rows.map((r) =>
    [
      week.weekStart,
      r.clinic.name,
      r.clinic.reference,
      r.visits,
      r.unmarked,
      r.noShows,
      rupees(r.feesPaise),
      (r.feeBps / 100).toFixed(2),
      rupees(r.platformFeePaise),
      rupees(r.offersPaise),
      rupees(r.unmarkedOffersPaise),
      rupees(r.adjustmentsPaise),
      rupees(r.dueTo === "hcq" ? r.amountDuePaise : 0),
      rupees(r.dueTo === "partner" ? r.amountDuePaise : 0),
      r.statement?.status ?? "not issued",
      r.statement?.settledOn ?? "",
      r.statement?.bankReference ?? "",
    ]
      .map(csvCell)
      .join(","),
  );
  return [head.map(csvCell).join(","), ...rows].join("\r\n") + "\r\n";
}
