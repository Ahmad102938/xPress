import { uiMessages } from "@acurexpress/ui";
import { getRequestConfig } from "next-intl/server";
import en from "./messages/en.json";

// The admin app is English only (docs/specs/admin-foundation.md S8): no locale routing.
export default getRequestConfig(async () => ({
  locale: "en",
  timeZone: "Asia/Kolkata",
  messages: { ...uiMessages.en, ...en },
}));
