import Link from "next/link";
import { CircleCheck, CircleDashed, MapPin } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { cn } from "@acurexpress/ui";
import { card, textLink } from "@/lib/ui";
import { listingStatus } from "../data";

/**
 * "Patient directory" status (docs/specs/listing-l1-public-directory.md §16.7) for the application and
 * shop pages: listed or not, on the map or not, and each reason with who acts next. The database decides;
 * this only explains. Hidden when the application has no listing (never approved) or on any error.
 */
export async function DirectoryStatus({ applicationId }: { applicationId: string }) {
  const status = await listingStatus(applicationId);
  if (!status?.exists || !status.reference) return null;
  const t = await getTranslations("listings.status");
  const reasonText = (reason: string) => {
    if (reason === "shop_state") {
      const key = `shopState.${status.shop_state ?? "draft"}`;
      return t.has(key as never) ? t(key as never) : t("shopState.draft");
    }
    return t.has(`reasons.${reason}` as never) ? t(`reasons.${reason}` as never) : reason;
  };
  const listed = status.listed === true;
  const mapNeeded = listed && status.type !== "independent_doctor" && !status.on_map;
  return (
    <section aria-labelledby="directory-status-title" className={cn(card, "p-4 sm:p-5")}>
      <h2 id="directory-status-title" className="text-lg font-bold text-ink">
        {t("title")}
      </h2>
      <p
        className={cn(
          "mt-1 inline-flex items-center gap-1.5 text-sm font-semibold",
          listed ? "text-green-ink" : "text-warning",
        )}
      >
        {listed ? (
          <CircleCheck aria-hidden="true" className="size-4" />
        ) : (
          <CircleDashed aria-hidden="true" className="size-4" />
        )}
        {listed ? (status.on_map ? t("listedOnMap") : t("listed")) : t("notListed")}
      </p>
      {!listed && (status.reasons ?? []).length > 0 && (
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-body">
          {(status.reasons ?? []).map((r) => (
            <li key={r}>{reasonText(r)}</li>
          ))}
        </ul>
      )}
      {mapNeeded && (
        <p className="mt-2 flex items-start gap-1.5 text-sm text-body">
          <MapPin aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {t("pinNeeded")}
        </p>
      )}
      <Link href={`/listings/${status.reference}`} className={cn(textLink, "mt-2 text-sm")}>
        {t("open")}
      </Link>
    </section>
  );
}
