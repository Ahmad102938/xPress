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
  // L2 partner map pin (docs/specs/listing-l2-partner-pins.md §4.1)
  "mapLocation",
  // UI-R1: the shared VerifiedBadge / RegisteredBadge (@acurexpress/ui) in the doctor profile's client components.
  "badges",
  // VID1: the shared call screen (@acurexpress/video) on the doctor's consultation page.
  "videoCall",
] as const;
