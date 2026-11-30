import { nextAppConfig } from "@acurexpress/config/eslint";
import { defineConfig } from "eslint/config";

/**
 * The admin app never imports the service-role client directly: its only service-role calls go
 * through @acurexpress/db/auth (the shared limiter, the email step-up attestation and staff sign-in;
 * docs/specs/admin-foundation.md §9.4).
 */
export const ADMIN_RESTRICTED_IMPORTS = [
  {
    name: "@acurexpress/db/admin",
    message:
      "The admin app may not use the service-role client. Use @acurexpress/db/auth (docs/specs/admin-foundation.md §9.4).",
  },
];

export default defineConfig(nextAppConfig({ restrictedImports: ADMIN_RESTRICTED_IMPORTS }));
