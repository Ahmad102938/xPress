/**
 * Message namespaces sent to the browser; everything else stays on the server. Every namespace a
 * client component reads must be listed (client-namespaces.test.ts checks the source).
 */
export const CLIENT_NAMESPACES = [
  "authUi",
  "auth",
  "header",
  "onboarding",
  "documents",
  "errors",
  "fieldErrors",
  "states",
  "partnerTypes",
  "review",
  "status",
  "portal",
  "feedback",
] as const;
