import { NextResponse, type NextRequest } from "next/server";
import { postSignInPath } from "@/features/gate/continue";
import { siteUrl } from "@/lib/site-url";

/** After a code sign-in: run the gate and go to the user's destination (never the Host header). */
export async function GET(request: NextRequest) {
  const target = await postSignInPath(request.nextUrl.searchParams.get("next"));
  return NextResponse.redirect(new URL(target, siteUrl()), { status: 303 });
}
