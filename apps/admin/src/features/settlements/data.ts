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
  amountDuePaise: number;
  statement: {
    id: string;
    status: "issued" | "settled";
    settledOn: string | null;
    bankReference: string | null;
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
          amountDuePaise: num(o.amount_due_paise),
          statement:
            s && typeof s.id === "string"
              ? {
                  id: s.id,
                  status: s.status === "settled" ? "settled" : "issued",
                  settledOn: str(s.settled_on),
                  bankReference: str(s.bank_reference),
                }
              : null,
        },
      ];
    }),
  };
}

/** CSV cell: quoted, a leading = + - @ neutralised (formula injection). */
export function csvCell(value: string | number): string {
  let v = String(value);
  if (/^[=+\-@]/.test(v)) v = `'${v}`;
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
    "Fees collected at clinic (INR)",
    "Platform fee rate (%)",
    "Platform fee (INR)",
    "Due to HCQ (INR)",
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
      rupees(r.amountDuePaise),
      r.statement?.status ?? "not issued",
      r.statement?.settledOn ?? "",
      r.statement?.bankReference ?? "",
    ]
      .map(csvCell)
      .join(","),
  );
  return [head.map(csvCell).join(","), ...rows].join("\r\n") + "\r\n";
}
