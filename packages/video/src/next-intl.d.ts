import type { UiMessages } from "@acurexpress/ui";
import type messages from "./messages/en.json";

declare module "next-intl" {
  interface AppConfig {
    Messages: typeof messages & UiMessages;
  }
}
