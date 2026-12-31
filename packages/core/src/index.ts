/** @acurexpress/core public API: pure, framework-free domain helpers shared by every app. */
export {
  LIMITS,
  SITE_SEND_BUDGET,
  type AuthSite,
  type LimitKind,
  type LimitName,
} from "./auth-limits";
export { flagDefinitions, getFlags, parseFlags, type FlagName, type Flags } from "./flags";
export { formatInr } from "./format";
export { BUSY_CODES, isBusy, withOneRetry, type RpcResult } from "./db-retry";
export {
  PARTNER_TYPE_SLUGS,
  STAFF_PERMISSIONS,
  STAFF_ROLE_KEYS,
  partnerPermission,
  partnerTypeFromSlug,
  partnerTypeSlug,
  type PartnerTypeSlug,
  type StaffPermission,
  type StaffRoleKey,
} from "./staff";
export type { BadgeType } from "./doctor";
export { maskPhone, normalizeIndianPhone } from "./phone";
export { maskEmail, normalizeEmail } from "./email";
export { safeReturnPath, sanitizeNextPath } from "./next-path";
export { firstName, greetingFor, type GreetingPart } from "./greeting";
export { SESSION_IDLE_DEFAULT_MINUTES, idleWarningLeadMs, parseMinutes } from "./session-config";
export {
  AUTH_METHOD_IDS,
  AUTH_METHOD_REGISTRY,
  parseAuthMethods,
  type AuthMethod,
  type AuthMethodId,
} from "./auth-methods";
export {
  ACCOUNT_SECURITY_ERRORS,
  AUTH_ERROR,
  PROFILE_ERRORS,
  SIGN_IN_ERRORS,
  isSilentSendSuccess,
  mapSupabaseAuthError,
  type AccountSecurityErrorKey,
  type AuthErrorContext,
  type AuthErrorKey,
  type ProfileErrorKey,
  type SignInErrorKey,
  type SupabaseAuthErrorLike,
} from "./auth-errors";
export {
  emailSchema,
  finishSignupInput,
  fullNameSchema,
  marketingSchema,
  otpCodeSchema,
  phoneSchema,
  sendEmailOtpInput,
  sendPhoneOtpInput,
  verifyOtpInput,
  type FinishSignupInput,
  type SendEmailOtpInput,
  type SendPhoneOtpInput,
  type VerifyOtpInput,
} from "./auth-schemas";
export {
  LEGAL_VERSIONS,
  PARTNER_LEGAL_DOCUMENTS,
  PATIENT_LEGAL_DOCUMENTS,
  blocksSignInForDraftLegal,
  hasPlaceholderLegalVersions,
  isPlaceholderLegalVersion,
  isStagingDeploy,
  type LegalDocument,
} from "./legal";
export {
  DEPENDENT_RELATIONSHIPS,
  PATIENT_PROFILE_ERROR,
  PROFILE_GENDERS,
  PROFILE_RELATIONSHIPS,
  addressInput,
  addressUpsertInput,
  contactPhoneSchema,
  dateOfBirthSchema,
  dependentInput,
  isMinor,
  istDate,
  mapPatientProfileError,
  profileUpdateInput,
  uuidSchema,
  type AddressInput,
  type DependentInput,
  type PatientProfileErrorKey,
  type ProfileGender,
  type ProfileRelationship,
} from "./patient-profile";

// Partner onboarding (docs/specs/partner-t3-applications.md)
export * from "./partner";

// Shared allow-list logger (docs/specs/partner-t2-shared-auth.md §6.3)
export {
  BASE_AUTH_EVENTS,
  createLogger,
  normaliseBlockedOrigin,
  type AuthLogFields,
  type AuthLogger,
} from "./log";
export { showDevDiagnostics } from "./diagnostics";

// L1 directory and pins (docs/specs/listing-l1-public-directory.md §5.1, §16.1)
export { geocodeIndia, GeocodeError, type GeocodeInput } from "./geocode";

// UI-R1 doctor verification period (docs/specs/partner-ui-r1-doctor-profile.md §9)
export { verificationPeriod, type VerificationPeriod } from "./verification-period";

// OF1 offers on clinic visits (docs/specs/offers-of1-discounts.md)
export {
  OFFER_MAX_SHARE_BPS,
  OFFER_REFERENCE,
  keptDiscount,
  publicOfferSchema,
  visitBookInput,
  visitMoveInput,
  visitOfferInput,
  type PublicOffer,
} from "./offers";
