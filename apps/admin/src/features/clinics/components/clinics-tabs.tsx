import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { cn } from "@acurexpress/ui";

/** C2b-2: Applications | Clinics on the clinic queue and the Clinics pages (same pattern as ShopsTabs). */
export async function ClinicsTabs({
  current,
}: {
  current: "applications" | "clinics" | "links" | "appointments";
}) {
  const t = await getTranslations("clinics.tabs");
  const tabs = [
    ["applications", "/queues/clinic"],
    ["clinics", "/clinics"],
    ["links", "/clinics/links"], // C4
    ["appointments", "/clinics/appointments"], // C7a
  ] as const;
  return (
    <nav aria-label={t("label")} className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      <ul className="flex min-w-max gap-1 border-b border-line">
        {tabs.map(([key, href]) => (
          <li key={key}>
            <Link
              href={href}
              aria-current={key === current ? "page" : undefined}
              className={cn(
                "relative inline-flex min-h-11 items-center gap-2 rounded-t-lg px-3 text-sm font-semibold text-body hover:bg-tint-blue-soft hover:text-ink focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none",
                key === current &&
                  "text-brand-blue after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-brand-blue",
              )}
            >
              {t(key)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
