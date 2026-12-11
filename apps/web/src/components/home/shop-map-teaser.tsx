import { Info, Map } from "lucide-react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { Button } from "@acurexpress/ui";
import { Link } from "@/i18n/navigation";
import { HomeShopsMap } from "@/features/directory/components/home-shops-map";

/**
 * Home "Medical shops near you" (docs/specs/listing-l2-partner-pins.md §4.3): the list of listed shops
 * beside the real Google map of their confirmed pins (HomeShopsMap). The illustrated teaser below stays
 * as the fallback while loading, when no shop is listed nearby, or on error (hard rule 7: verified
 * coordinates only). Rendered only when the shop network is on.
 */
export function ShopMapTeaser() {
  const t = useTranslations("shopsMap");
  return (
    <HomeShopsMap
      fallback={
        <section
          aria-labelledby="shops-map-title"
          className="grid grid-cols-1 overflow-hidden rounded-xl bg-tint-cream md:grid-cols-2"
          data-testid="shops-map-section"
        >
          <Image
            src="/images/map-teaser.svg"
            alt={t("imageAlt")}
            width={640}
            height={320}
            className="aspect-2/1 h-auto w-full object-cover"
          />
          <div className="flex flex-col justify-center gap-3 p-4 md:p-6">
            <h2 id="shops-map-title" className="text-lg font-bold md:text-xl">
              {t("title")}
            </h2>
            <p className="text-sm text-body">{t("body")}</p>
            <p className="flex items-start gap-1.5 rounded-md bg-warning-bg p-2 text-[13px] text-warning">
              <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
              {t("stockNote")}
            </p>
            <Button asChild className="w-fit">
              <Link href="/shops">
                <Map aria-hidden="true" />
                {t("cta")}
              </Link>
            </Button>
          </div>
        </section>
      }
    />
  );
}
