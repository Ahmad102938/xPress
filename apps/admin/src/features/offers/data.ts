import { createClient } from "@acurexpress/db/server";
import { clinicList } from "@/features/clinics/data";
import { doctorList } from "@/features/doctors/data";
import { linkList } from "@/features/links/data";
import { buildTargets, type OfferTargets } from "./targets";
import {
  parseOffer,
  parseOfferSettings,
  type Offer,
  type OfferClinic,
  type OfferSettings,
  type OfferTab,
} from "./model";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});
const num = (v: unknown): number => (typeof v === "number" ? v : 0);

/** OF1 (docs/specs/offers-of1-discounts.md): one page of offers. null: the list could not be read. */
export async function offerList(
  tab: OfferTab,
  page: number,
): Promise<{ rows: Offer[]; more: boolean; settings: OfferSettings } | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_offers", { p_tab: tab, p_page: page });
  if (error) return null;
  const r = obj(data);
  return {
    rows: (Array.isArray(r.rows) ? r.rows : []).flatMap((x) => parseOffer(x) ?? []),
    more: r.more === true,
    settings: parseOfferSettings(r),
  };
}

/** "missing": no such offer; null: it could not be read. */
export async function offerDetail(
  id: string,
): Promise<{ offer: Offer; clinics: OfferClinic[]; maxShareBps: number } | "missing" | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_offer", { p_id: id });
  if (error) return error.message === "not_found" ? "missing" : null;
  const offer = parseOffer(data);
  if (!offer) return null;
  const r = obj(data);
  return {
    offer,
    maxShareBps: num(r.max_share_bps),
    clinics: (Array.isArray(r.by_clinic) ? r.by_clinic : []).flatMap((x): OfferClinic[] => {
      const c = obj(x);
      return typeof c.id === "string"
        ? [
            {
              id: c.id,
              reference: String(c.reference ?? ""),
              name: String(c.name ?? ""),
              booked: num(c.booked),
              completed: num(c.completed),
              noShows: num(c.no_shows),
              unmarked: num(c.unmarked),
              owedPaise: num(c.owed_paise),
            },
          ]
        : [];
    }),
  };
}

/** What the form's pickers list. null: they could not be read. */
export async function offerTargets(): Promise<OfferTargets | null> {
  const [clinics, doctors, links] = await Promise.all([
    clinicList(null),
    doctorList(null),
    linkList("active", null),
  ]);
  if ("error" in clinics || "error" in doctors) return null;
  return buildTargets(clinics, doctors, "error" in links ? null : links);
}
