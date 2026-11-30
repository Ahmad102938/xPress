/**
 * CSP violation report parsing shared by every app (docs/specs/signed-in-home.md item 26): the old
 * `application/csp-report` body and the Reporting API list. Returns only the directive and the
 * blocked URL; callers log the origin only.
 */

export interface Violation {
  directive?: string;
  blocked?: string;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function str(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

export function parseViolations(body: unknown): Violation[] {
  const legacy = asRecord(asRecord(body)?.["csp-report"]);
  if (legacy) {
    return [
      {
        directive: str(legacy["effective-directive"]) ?? str(legacy["violated-directive"]),
        blocked: str(legacy["blocked-uri"]),
      },
    ];
  }
  if (Array.isArray(body)) {
    return body.slice(0, 10).flatMap((item) => {
      const report = asRecord(item);
      const payload = asRecord(report?.body);
      if (report?.type !== "csp-violation" || !payload) return [];
      return [{ directive: str(payload.effectiveDirective), blocked: str(payload.blockedURL) }];
    });
  }
  return [];
}

export const CSP_REPORT_MAX_BYTES = 8 * 1024;
