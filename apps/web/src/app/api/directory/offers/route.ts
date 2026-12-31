import { NextResponse } from "next/server";
import { getFlags } from "@acurexpress/core";
import { bookingOpen } from "@/features/booking/open";
import { cachedSiteOffers, directoryGate } from "@/features/directory/server";

/**
 * GET /api/directory/offers (docs/specs/offers-of1-discounts.md §5): offers HCQ shows on the site, for the Home row. Public
 * data, cached 60 s, behind the directory's visitor limit. Empty while offers or booking are off.
 */
export async function GET() {
  if (!getFlags().offers || !getFlags().clinicBooking) return NextResponse.json({ offers: [] });
  const gate = await directoryGate();
  if (gate === "limited") return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  if (gate !== "ok") return NextResponse.json({ error: "unavailable" }, { status: 503 });
  const offers = (await bookingOpen()) ? await cachedSiteOffers(null) : [];
  return NextResponse.json({ offers }, { headers: { "Cache-Control": "public, max-age=60" } });
}
