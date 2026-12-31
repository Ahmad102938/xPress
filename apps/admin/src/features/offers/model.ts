/** OF1 (docs/specs/offers-of1-discounts.md): what an offer is on screen, and the form's values. Pure: also used by client code. */
export const OFFER_TABS = ["running", "waiting", "draft", "ended"] as const;
export type OfferTab = (typeof OFFER_TABS)[number];
export const OFFER_STATES = ["draft", "waiting", "active", "paused", "ended", "discarded"] as const;
export type OfferState = (typeof OFFER_STATES)[number];
export const OFFER_PHASES = [
  "draft",
  "waiting",
  "live",
  "scheduled",
  "used_up",
  "finished",
  "paused",
  "ended",
  "discarded",
] as const;
export type OfferPhase = (typeof OFFER_PHASES)[number];

export interface Offer {
  id: string;
  reference: string;
  state: OfferState;
  phase: OfferPhase;
  version: number;
  name: string;
  titleEn: string;
  titleHi: string;
  lineEn: string | null;
  lineHi: string | null;
  kind: "code" | "automatic";
  code: string | null;
  amountPaise: number | null;
  percent: number | null;
  maxDiscountPaise: number | null;
  startsAt: string;
  endsAt: string;
  minFeePaise: number;
  firstVisitOnly: boolean;
  maxUses: number;
  maxUsesPerAccount: number;
  budgetPaise: number;
  clinicBudgetPaise: number;
  onSite: boolean;
  specialities: string[];
  cities: string[];
  clinics: { reference: string; name: string }[];
  doctors: { reference: string; name: string }[];
  uses: number;
  committedPaise: number;
  createdBy: string | null;
  approvedBy: string | null;
  rejectReason: string | null;
  canDecide: boolean;
}
export interface OfferClinic {
  id: string;
  reference: string;
  name: string;
  booked: number;
  completed: number;
  noShows: number;
  unmarked: number;
  owedPaise: number;
}
export interface OfferSettings {
  open: boolean;
  waiting: number;
  maxShareBps: number;
  approvalBudgetPaise: number;
  clinicsAccepting: number;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" ? v : null);
const oneOf = <T extends string>(list: readonly T[], v: unknown): T | null =>
  list.find((x) => x === v) ?? null;
const words = (v: unknown): string[] =>
  (Array.isArray(v) ? v : []).filter((x): x is string => typeof x === "string");
const partners = (v: unknown) =>
  (Array.isArray(v) ? v : []).flatMap((x) => {
    const reference = str(obj(x).reference);
    return reference ? [{ reference, name: str(obj(x).name) ?? reference }] : [];
  });

export const parseTab = (v: unknown): OfferTab => oneOf(OFFER_TABS, v) ?? "running";
export const parsePage = (v: unknown): number =>
  typeof v === "string" && /^\d{1,3}$/.test(v) ? Math.max(1, Number(v)) : 1;

/** null: a row this version cannot show safely. */
export function parseOffer(raw: unknown): Offer | null {
  const r = obj(raw);
  const id = str(r.id);
  const reference = str(r.reference);
  const state = oneOf(OFFER_STATES, r.state);
  const phase = oneOf(OFFER_PHASES, r.phase);
  const kind = oneOf(["code", "automatic"] as const, r.kind);
  const version = num(r.version);
  if (!id || !reference || !state || !phase || !kind || version === null) return null;
  return {
    id,
    reference,
    state,
    phase,
    version,
    name: str(r.name) ?? "",
    titleEn: str(r.title_en) ?? "",
    titleHi: str(r.title_hi) ?? "",
    lineEn: str(r.line_en),
    lineHi: str(r.line_hi),
    kind,
    code: str(r.code),
    amountPaise: num(r.amount_paise),
    percent: num(r.percent),
    maxDiscountPaise: num(r.max_discount_paise),
    startsAt: str(r.starts_at) ?? "",
    endsAt: str(r.ends_at) ?? "",
    minFeePaise: num(r.min_fee_paise) ?? 0,
    firstVisitOnly: r.first_visit_only === true,
    maxUses: num(r.max_uses) ?? 0,
    maxUsesPerAccount: num(r.max_uses_per_account) ?? 0,
    budgetPaise: num(r.budget_paise) ?? 0,
    clinicBudgetPaise: num(r.clinic_budget_paise) ?? 0,
    onSite: r.on_site === true,
    specialities: words(r.specialities),
    cities: words(r.cities),
    clinics: partners(r.clinics),
    doctors: partners(r.doctors),
    uses: num(r.uses) ?? 0,
    committedPaise: num(r.committed_paise) ?? 0,
    createdBy: str(r.created_by),
    approvedBy: str(r.approved_by),
    rejectReason: str(r.reject_reason),
    canDecide: r.can_decide === true,
  };
}

export function parseOfferSettings(raw: unknown): OfferSettings {
  const r = obj(raw);
  return {
    open: r.open === true,
    waiting: num(r.waiting) ?? 0,
    maxShareBps: num(r.max_share_bps) ?? 0,
    approvalBudgetPaise: num(r.approval_budget_paise) ?? 0,
    clinicsAccepting: num(r.clinics_accepting) ?? 0,
  };
}

/** ₹1,50,000 (paise in, no decimals unless needed). */
export const inr = (paise: number): string =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: paise % 100 === 0 ? 0 : 2,
  }).format(paise / 100);

/** The form: everything as typed. Rupees, IST times, one reference or word per line or comma. */
export interface OfferForm {
  name: string;
  titleEn: string;
  titleHi: string;
  lineEn: string;
  lineHi: string;
  kind: "code" | "automatic";
  code: string;
  valueKind: "amount" | "percent";
  amount: string;
  percent: string;
  maxDiscount: string;
  startsAt: string;
  endsAt: string;
  minFee: string;
  firstVisitOnly: boolean;
  maxUses: string;
  maxUsesPerAccount: string;
  budget: string;
  clinicBudget: string;
  onSite: boolean;
  clinics: string;
  doctors: string;
  specialities: string;
  cities: string;
}

const IST_MS = 5.5 * 3_600_000;
/** An instant as an IST value for a datetime-local input. */
export const toIstInput = (iso: string | number | Date): string => {
  const ms = new Date(iso).getTime();
  return Number.isNaN(ms) ? "" : new Date(ms + IST_MS).toISOString().slice(0, 16);
};
const rupeesText = (paise: number | null): string => (paise ? String(paise / 100) : "");

export function emptyOfferForm(now: Date): OfferForm {
  return {
    name: "",
    titleEn: "",
    titleHi: "",
    lineEn: "",
    lineHi: "",
    kind: "code",
    code: "",
    valueKind: "amount",
    amount: "",
    percent: "",
    maxDiscount: "",
    startsAt: toIstInput(now),
    endsAt: toIstInput(new Date(now.getTime() + 30 * 86_400_000)),
    minFee: "",
    firstVisitOnly: false,
    maxUses: "",
    maxUsesPerAccount: "1",
    budget: "",
    clinicBudget: "",
    onSite: false,
    clinics: "",
    doctors: "",
    specialities: "",
    cities: "",
  };
}

export function offerToForm(o: Offer): OfferForm {
  return {
    name: o.name,
    titleEn: o.titleEn,
    titleHi: o.titleHi,
    lineEn: o.lineEn ?? "",
    lineHi: o.lineHi ?? "",
    kind: o.kind,
    code: o.code ?? "",
    valueKind: o.percent !== null ? "percent" : "amount",
    amount: rupeesText(o.amountPaise),
    percent: o.percent !== null ? String(o.percent) : "",
    maxDiscount: rupeesText(o.maxDiscountPaise),
    startsAt: toIstInput(o.startsAt),
    endsAt: toIstInput(o.endsAt),
    minFee: rupeesText(o.minFeePaise),
    firstVisitOnly: o.firstVisitOnly,
    maxUses: String(o.maxUses),
    maxUsesPerAccount: String(o.maxUsesPerAccount),
    budget: rupeesText(o.budgetPaise),
    clinicBudget: rupeesText(o.clinicBudgetPaise),
    onSite: o.onSite,
    clinics: o.clinics.map((c) => c.reference).join(", "),
    doctors: o.doctors.map((d) => d.reference).join(", "),
    specialities: o.specialities.join(", "),
    cities: o.cities.join(", "),
  };
}

/** The form fields that can carry an error, by the database's field name. */
export const OFFER_FIELD: Record<string, keyof OfferForm> = {
  name: "name",
  title_en: "titleEn",
  title_hi: "titleHi",
  line_en: "lineEn",
  line_hi: "lineHi",
  kind: "kind",
  code: "code",
  amount_paise: "amount",
  percent: "percent",
  max_discount_paise: "maxDiscount",
  starts_at: "startsAt",
  ends_at: "endsAt",
  min_fee_paise: "minFee",
  max_uses: "maxUses",
  max_uses_per_account: "maxUsesPerAccount",
  budget_paise: "budget",
  clinic_budget_paise: "clinicBudget",
  clinics: "clinics",
  doctors: "doctors",
  specialities: "specialities",
  cities: "cities",
};

const WHOLE = /^\d{1,8}$/;
const list = (v: string): string[] =>
  v
    .split(/[\n,]/)
    .map((x) => x.trim())
    .filter(Boolean);

/**
 * The values for the database, or the first field that is not a number or a time. Every rule (limits, lengths, which clinics
 * exist) is the database's; this only turns text into values, so nothing is guessed: "12.5" is refused, not rounded.
 */
export function offerFields(
  f: OfferForm,
): { ok: true; fields: Record<string, unknown> } | { ok: false; field: keyof OfferForm } {
  const percentage = f.valueKind === "percent";
  const numbers: [keyof OfferForm, boolean][] = [
    percentage ? ["percent", true] : ["amount", true],
    ...(percentage ? ([["maxDiscount", true]] as [keyof OfferForm, boolean][]) : []),
    ["minFee", false],
    ["maxUses", true],
    ["maxUsesPerAccount", true],
    ["budget", true],
    ["clinicBudget", true],
  ];
  const value: Partial<Record<keyof OfferForm, number>> = {};
  for (const [key, required] of numbers) {
    const text = String(f[key]).trim();
    if (!text && !required) continue;
    if (!WHOLE.test(text)) return { ok: false, field: key };
    value[key] = Number(text);
  }
  const time = (v: string) => {
    const ms = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v) ? Date.parse(`${v}:00+05:30`) : NaN;
    return Number.isNaN(ms) ? null : new Date(ms).toISOString();
  };
  const startsAt = time(f.startsAt);
  const endsAt = time(f.endsAt);
  if (!startsAt) return { ok: false, field: "startsAt" };
  if (!endsAt) return { ok: false, field: "endsAt" };
  const paise = (k: keyof OfferForm) => (value[k] === undefined ? null : value[k]! * 100);
  return {
    ok: true,
    fields: {
      name: f.name,
      title_en: f.titleEn,
      title_hi: f.titleHi,
      line_en: f.lineEn,
      line_hi: f.lineHi,
      kind: f.kind,
      code: f.kind === "code" ? f.code : null,
      amount_paise: percentage ? null : paise("amount"),
      percent: percentage ? value.percent : null,
      max_discount_paise: percentage ? paise("maxDiscount") : null,
      starts_at: startsAt,
      ends_at: endsAt,
      min_fee_paise: paise("minFee") ?? 0,
      first_visit_only: f.firstVisitOnly,
      max_uses: value.maxUses,
      max_uses_per_account: value.maxUsesPerAccount,
      budget_paise: paise("budget"),
      clinic_budget_paise: paise("clinicBudget"),
      on_site: f.onSite,
      clinics: list(f.clinics),
      doctors: list(f.doctors),
      specialities: list(f.specialities),
      cities: list(f.cities),
    },
  };
}

export const OFFER_ERROR_KEYS = [
  "stale_request",
  "not_editable",
  "code_taken",
  "second_person",
  "reason_required",
  "not_found",
  "not_authorised",
  "flag_off",
] as const;
export type OfferErrorKey = (typeof OFFER_ERROR_KEYS)[number] | "check_field" | "unavailable";
/** A known key, or the form field a database refusal points at. Raw database errors never reach the page. */
export function toOfferError(message: unknown): { error: OfferErrorKey; field?: keyof OfferForm } {
  const m = typeof message === "string" ? message : "";
  if (m.startsWith("invalid_field:")) {
    const field = OFFER_FIELD[m.slice(14)];
    return field ? { error: "check_field", field } : { error: "unavailable" };
  }
  return { error: OFFER_ERROR_KEYS.find((k) => k === m) ?? "unavailable" };
}
