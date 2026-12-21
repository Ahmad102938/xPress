import { ArrowRight, CircleCheck, Clock, Eye, MapPin, Navigation, Phone } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { ProgressRing } from "@/features/portal-shell/ui/setup-checklist";
import { StatusBadge } from "@/features/portal-shell/ui/status-badge";
import { time12 } from "@/features/portal-shell/ui/time";
import { ShopPhotoTile } from "./profile-form";

/**
 * S-UI1 (docs/specs/shop-ui-redesign.md §6.2): "How patients see you", built only from the shop's own
 * profile and today's hours. No distance, delivery time or rating: the patient site computes distance
 * on the device, and nothing else is claimed.
 */
export function PatientPreviewCard({
  name,
  locality,
  city,
  description,
  openNow,
  from,
  to,
  listed,
  photoUrl = null,
  onMap = null,
}: {
  /** S-UI1b: 60 s preview link of the shop photo; the initial shows until then. */
  photoUrl?: string | null;
  /** Whether HCQ has placed the public map pin (null when unknown). */
  onMap?: boolean | null;
  name: string;
  locality: string;
  city: string;
  description: string;
  openNow: boolean;
  from: string | null;
  to: string | null;
  /** null when the directory status is unknown (before L1). */
  listed: boolean | null;
}) {
  const t = useTranslations("portal.shop.profile");
  const place = [locality, city].filter(Boolean).join(", ");
  return (
    <section aria-labelledby="patient-preview-title" className="panel min-w-0 bg-panel p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          id="patient-preview-title"
          className="flex items-center gap-1.5 text-xs font-bold tracking-wide text-body uppercase"
        >
          <Eye aria-hidden="true" className="size-4" />
          {t("asideTitle")}
        </h2>
        {listed !== null && (
          <StatusBadge
            tone={listed ? "success" : "neutral"}
            label={listed ? t("asideListed") : t("asideNotListed")}
          />
        )}
      </div>
      <div className="mt-3 overflow-hidden rounded-xl border border-line">
        <ShopPhotoTile
          url={photoUrl}
          name={name}
          caption={photoUrl ? t("photoCurrent") : t("asidePhotoNone")}
          className="rounded-none"
        />
        <div className="p-4">
          <p className="text-base font-semibold break-words text-ink">{name || "—"}</p>
          <p
            className={`mt-0.5 flex flex-wrap items-center gap-x-1.5 text-sm ${openNow ? "text-green-ink" : "text-body"}`}
          >
            <Clock aria-hidden="true" className="size-4 shrink-0" />
            <span className="font-semibold">
              {openNow ? t("asideOpenNow") : t("asideClosedNow")}
            </span>
            {openNow && from && to && (
              <span className="whitespace-nowrap tabular-nums">
                · {time12(from)} – {time12(to)}
              </span>
            )}
          </p>
          {place && (
            <p className="flex items-center gap-1 text-sm break-words text-body">
              <MapPin aria-hidden="true" className="size-4 shrink-0" />
              {place}
            </p>
          )}
          {description && <p className="mt-2 line-clamp-3 text-sm text-body">{description}</p>}
          {onMap !== null && (
            <p className="mt-3 rounded-lg bg-page px-3 py-2 text-xs text-body">
              {onMap ? t("asideMapOn") : t("asideMapOff")}
            </p>
          )}
          <div aria-hidden="true" className="mt-3 grid grid-cols-2 gap-2">
            <span className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-tint-blue text-sm font-semibold text-deep-blue">
              <Navigation className="size-4" />
              {t("asideDirections")}
            </span>
            <span className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-tint-blue text-sm font-semibold text-deep-blue">
              <Phone className="size-4" />
              {t("asideCall")}
            </span>
          </div>
          <p className="sr-only">{t("asidePreviewOnly")}</p>
        </div>
      </div>
      <p className="mt-3 text-xs text-body">{t("asideHint")}</p>
    </section>
  );
}

/** Profile completeness from the required checklist, listing the steps still open as links. */
export function CompletenessCard({
  percent,
  open,
}: {
  percent: number;
  open: { key: string; label: string; href: string }[];
}) {
  const t = useTranslations("portal.shop.profile");
  return (
    <section aria-labelledby="completeness-title" className="panel min-w-0 bg-panel p-4 sm:p-5">
      <div className="flex items-center gap-4">
        <ProgressRing value={percent} label={`${t("completeness")}: ${percent}%`} />
        <div className="min-w-0">
          <h2 id="completeness-title" className="font-bold text-ink">
            {t("completeness")}
          </h2>
        </div>
      </div>
      {open.length === 0 ? (
        <p className="mt-3 flex items-center gap-2 text-sm text-green-ink">
          <CircleCheck aria-hidden="true" className="size-4" />
          {t("completenessDone")}
        </p>
      ) : (
        <ul className="mt-3 grid gap-2">
          {open.map((s) => (
            <li key={s.key}>
              <Link
                href={s.href}
                className="flex min-h-11 items-center justify-between gap-2 rounded-xl bg-page px-3 text-sm font-semibold text-ink hover:bg-tint-blue-soft focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
              >
                <span className="min-w-0 break-words">{s.label}</span>
                <ArrowRight aria-hidden="true" className="size-4 shrink-0 text-brand-blue" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
