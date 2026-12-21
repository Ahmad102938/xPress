import { NextResponse, type NextRequest } from "next/server";
import { requireStaff } from "@/features/gate/require-staff";
import { finishedWeeks, settlementCsv, settlementWeek } from "@/features/settlements/data";

/** C8a: the week's statements as CSV for HCQ finance (settings.manage). No patient data. */
export async function GET(request: NextRequest) {
  await requireStaff("settings.manage");
  const week = request.nextUrl.searchParams.get("week") ?? "";
  if (!finishedWeeks(26).includes(week)) return new NextResponse("Not found", { status: 404 });
  const data = await settlementWeek(week);
  if (!data) return new NextResponse("Unavailable", { status: 503 });
  return new NextResponse(settlementCsv(data), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="acurexpress-statements-${week}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
