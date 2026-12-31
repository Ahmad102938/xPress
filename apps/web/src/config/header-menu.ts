import type { Flags } from "@acurexpress/core";

/**
 * DP2: the header's menu row (and the phone menu on a doctor's page). Only pages that exist; a page behind a flag shows
 * while its flag is on.
 */
export type HeaderMenuKey = "doctors" | "clinics" | "medicines" | "shops" | "appointments";
export interface HeaderMenuItem {
  key: HeaderMenuKey;
  href: string;
}

export function headerMenu(flags: Pick<Flags, "medicineSales" | "shopNetwork">): HeaderMenuItem[] {
  return [
    { key: "doctors", href: "/doctors" },
    { key: "clinics", href: "/clinics" },
    ...(flags.medicineSales ? [{ key: "medicines", href: "/medicines" } as const] : []),
    ...(flags.shopNetwork ? [{ key: "shops", href: "/shops" } as const] : []),
    { key: "appointments", href: "/appointments" },
  ];
}
