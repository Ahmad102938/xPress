import { libraryConfig } from "@acurexpress/config/eslint";
import { defineConfig } from "eslint/config";

export default defineConfig([
  ...libraryConfig(),
  {
    // The one place that may use the LiveKit server SDK (the secret). The other files stay under the shared ban.
    files: ["src/server/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [{ group: ["**/apps/**", "@/*", "@acurexpress/*/src/**"] }] },
      ],
    },
  },
]);
