import { nextAppConfig } from "@acurexpress/config/eslint";
import { defineConfig } from "eslint/config";

/**
 * The partner app never imports the service-role client directly: its only service-role calls go
 * through @acurexpress/db/auth (the shared limiter and the email step-up attestation;
 * docs/specs/partner-t2-shared-auth.md §7).
 */
export const PARTNER_RESTRICTED_IMPORTS = [
  {
    name: "@acurexpress/db/admin",
    message:
      "The partner app may not use the service-role client. Use @acurexpress/db/auth (docs/specs/partner-t2-shared-auth.md §7).",
  },
];

export default defineConfig(nextAppConfig({ restrictedImports: PARTNER_RESTRICTED_IMPORTS }));
