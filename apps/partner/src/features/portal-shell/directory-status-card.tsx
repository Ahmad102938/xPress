import { MapPin, Search } from "lucide-react";
import { getTranslations } from "next-intl/server";
import type { ListingStatus } from "@/portal/listing-status";
import { Card } from "./ui/card";
import { Status } from "./ui/status";

/** Reason codes with partner wording (C1 §2); anything else reads as "being checked". */
export const DIRECTORY_REASONS = [
  "not_approved",
  "no_consent",
  "deletion_requested",
  "hidden",
  "registration_unverified",
  // C2a / C2b-3b
  "owner_action",
  "clinic_profile",
] as const;

export function reasonKey(code: string): (typeof DIRECTORY_REASONS)[number] | "unknown" {
  return (DIRECTORY_REASONS as readonly string[]).includes(code)
    ? (code as (typeof DIRECTORY_REASONS)[number])
    : "unknown";
}

/**
 * C1 (docs/specs/clinic-c1-truthful-workspace.md S4): whether patients can find this clinic or doctor in
 * the public directory, from the database only. `null` = no status yet: no listed/not-listed claim.
 */
export async function DirectoryStatusCard({
  status,
  type,
}: {
  status: ListingStatus | null;
  type: "clinic" | "doctor";
}) {
  const t = await getTranslations("portal.directoryStatus");
  const reasons = status ? [...new Set(status.reasons.map(reasonKey))] : [];
  return (
    <Card
      id="directory-status"
      title={t("title")}
      icon={Search}
      action={
        status ? <Status kind="listing" value={status.listed ? "live" : "not_visible"} /> : null
      }
    >
      <div className="grid gap-3 px-4 pb-4 text-sm sm:px-5 sm:pb-5">
        {!status ? (
          <p className="text-body">{t("pending")}</p>
        ) : status.listed ? (
          <p className="text-body">{t(type === "clinic" ? "listedClinic" : "listedDoctor")}</p>
        ) : (
          <>
            <p className="text-body">{t("notListed")}</p>
            <ul className="grid list-disc gap-1 pl-5 text-ink">
              {reasons.map((r) => (
                <li key={r}>{t(`reasons.${r}`)}</li>
              ))}
            </ul>
          </>
        )}
        {status && type === "clinic" && (
          <p className="flex items-center gap-2 text-body">
            <MapPin aria-hidden="true" className="size-4 shrink-0 text-brand-blue" />
            {t(status.onMap ? "onMap" : "notOnMap")}
          </p>
        )}
        {status && (
          <p className="text-xs text-body">{t("reference", { reference: status.reference })}</p>
        )}
      </div>
    </Card>
  );
}
