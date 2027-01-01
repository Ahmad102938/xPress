import en from "./en.json";
import hi from "./hi.json";

/** Strings of the shared call screen (namespace `videoCall`); each app merges them into its next-intl messages. */
export const videoMessages = { en, hi } as const;
export type VideoMessages = typeof en;
