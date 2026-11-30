import { headers } from "next/headers";
import { clientIp, limiterKey, within } from "@acurexpress/db/auth";
import { CSP_REPORT_MAX_BYTES, parseViolations } from "@acurexpress/db/security";
import { partnerLog } from "@/lib/log";

/**
 * CSP violation reports for the partner site (same rules as the patient site: up to 8 KB, limited
 * per IP, only the directive and the blocked origin are logged, always 204).
 */
const NO_CONTENT = () => new Response(null, { status: 204 });

export async function POST(request: Request) {
  const type = request.headers.get("content-type") ?? "";
  if (!type.includes("application/csp-report") && !type.includes("application/reports+json"))
    return NO_CONTENT();
  if (Number(request.headers.get("content-length") ?? "0") > CSP_REPORT_MAX_BYTES)
    return NO_CONTENT();
  const allowed = await within([
    { limit: "cspReportPerIp", key: limiterKey("cspReportPerIp", clientIp(await headers())) },
  ]);
  if (allowed !== true) return NO_CONTENT();
  let body: unknown;
  try {
    const text = await request.text();
    if (text.length > CSP_REPORT_MAX_BYTES) return NO_CONTENT();
    body = JSON.parse(text);
  } catch {
    return NO_CONTENT();
  }
  for (const violation of parseViolations(body)) {
    partnerLog("csp.report", {
      outcome: "ok",
      ...(violation.directive ? { directive: violation.directive } : {}),
      ...(violation.blocked ? { blockedOrigin: violation.blocked } : {}),
    });
  }
  return NO_CONTENT();
}
