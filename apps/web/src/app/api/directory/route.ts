import { NextResponse, type NextRequest } from "next/server";
import { getFlags } from "@acurexpress/core";
import { DIRECTORY_TYPES, type DirectoryType } from "@acurexpress/db/directory";
import { parseCursor, parseListParams } from "@/features/directory/links";
import {
  cachedOnlineDoctors,
  cachedSearch,
  directoryGate,
  nearestTo,
} from "@/features/directory/server";

/**
 * GET /api/directory (docs/specs/listing-l1-public-directory.md §6.2): one page of public listings for
 * "load more" and the Home rows. Same rate limit as the pages; public data only, cached 60 s.
 */
export async function GET(request: NextRequest) {
  const sp = Object.fromEntries(request.nextUrl.searchParams.entries());
  const type = sp.type as DirectoryType;
  if (
    !(DIRECTORY_TYPES as readonly string[]).includes(type) ||
    (type === "shop" && !getFlags().shopNetwork)
  )
    return NextResponse.json({ error: "invalid_input" }, { status: 400 });
  const p = parseListParams(sp);
  if (!p.pin && !p.city) return NextResponse.json({ error: "invalid_input" }, { status: 400 });
  const limit = Math.min(Math.max(Number.parseInt(sp.limit ?? "20", 10) || 20, 1), 20);
  const gate = await directoryGate();
  if (gate === "limited") return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  const page =
    gate === "ok"
      ? await cachedSearch({
          type,
          pincode: p.pin,
          city: p.city,
          query: p.q,
          openNow: p.open,
          after: parseCursor(p.after),
          limit,
        })
      : null;
  if (!page) return NextResponse.json({ error: "unavailable" }, { status: 503 });
  // L1.1 §16: on the first page, online doctors (doctors) or the nearest listed places (empty shops/clinics).
  const extra: Record<string, unknown> = {};
  if (!p.after && type === "independent_doctor") {
    const near = new Set(page.rows.map((row) => row.reference));
    extra.online = ((await cachedOnlineDoctors(p.q)) ?? [])
      .filter((row) => !near.has(row.reference))
      .slice(0, limit);
  } else if (!p.after && page.rows.length === 0) {
    extra.nearest = (await nearestTo(type, p.pin)).slice(0, limit);
  }
  return NextResponse.json(
    { ...page, ...extra },
    { headers: { "Cache-Control": "public, max-age=60" } },
  );
}
