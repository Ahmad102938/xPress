import Link from "next/link";
import { EyeOff, MapPinned, MapPin } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { cn } from "@acurexpress/ui";
import { card } from "@/lib/ui";

/** Dashboard "Listings" card (L1 §5.2): pins to confirm and hidden listings. Counts only. */
export async function ListingsCard({
  counts,
}: {
  counts: { pins: number; hidden: number; requests: number };
}) {
  const t = await getTranslations("listings.card");
  const rows = [
    { key: "pins", value: counts.pins, Icon: MapPinned, href: "/listings?view=pins" },
    { key: "hidden", value: counts.hidden, Icon: EyeOff, href: "/listings?view=hidden" },
    // L2: partners asking to move their map pin
    { key: "requests", value: counts.requests, Icon: MapPin, href: "/listings/requests" },
  ] as const;
  return (
    <section aria-labelledby="listings-card-title" className={cn(card, "mt-4 p-4 sm:p-6 md:mt-6")}>
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-tint-blue text-brand-blue"
        >
          <MapPin className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="listings-card-title" className="text-lg font-bold">
            {t("title")}
          </h2>
          <p className="text-sm text-body">{t("body")}</p>
        </div>
      </div>
      <ul className="mt-3 grid grid-cols-3 gap-2 md:mt-4">
        {rows.map(({ key, value, Icon, href }) => (
          <li key={key}>
            <Link
              href={href}
              className="flex h-full min-h-11 flex-col justify-between rounded-lg bg-tint-blue-soft px-3 py-2 ring-1 ring-line hover:bg-tint-blue focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
            >
              <span className="inline-flex items-start gap-1.5 text-xs leading-tight font-semibold text-body">
                <Icon aria-hidden="true" className="size-3.5 shrink-0 max-sm:hidden" />
                {t(key)}
              </span>
              <span className="text-2xl font-extrabold text-ink tabular-nums">{value}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
