import Link from "next/link";
import { BadgeCheck, CalendarCheck, Hash, MapPin, Pill, TriangleAlert } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { cn } from "@acurexpress/ui";
import { card, textLink } from "@/lib/ui";
import { formatDay } from "../format";
import type { LicenceStatus, ShopDetail } from "../schema";
import { EscalatedLabel, LicenceLabel, ShopStateLabel } from "./shop-status";

/** The worst licence status of the shop: expired, then due soon, then valid. */
export function worstLicence(detail: Pick<ShopDetail, "licences">): LicenceStatus {
  const statuses = detail.licences.map((l) => l.status);
  if (statuses.includes("expired")) return "expired";
  if (statuses.includes("due_soon")) return "due_soon";
  return "valid";
}

/**
 * Shop page header (docs/specs/shop-partner-p1.md §13.2): name, reference, effective state, licence
 * badge, "Verified on" or "Registered partner", the application link and the account deletion notice
 * (D3). Built like the A2 application header.
 */
export async function ShopHeader({ detail }: { detail: ShopDetail }) {
  const t = await getTranslations("shops.detail");
  const tTypes = await getTranslations("partnerTypes");
  const place = [detail.address.city, detail.address.state_code].filter(Boolean).join(", ");
  return (
    <header className={cn(card, "overflow-hidden")}>
      <div className="flex flex-wrap items-start gap-4 border-b border-line bg-gradient-to-r from-tint-blue-soft to-panel p-5 sm:p-6">
        <span
          aria-hidden="true"
          className="inline-flex size-12 shrink-0 items-center justify-center rounded-2xl bg-brand-blue text-white shadow-sm"
        >
          <Pill className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold tracking-wide text-body uppercase">
            {tTypes("shop")}
          </p>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="text-2xl font-bold tracking-tight break-words text-ink sm:text-[28px]">
              {detail.display_name || "—"}
            </h1>
            <ShopStateLabel state={detail.effective_state} className="text-sm" />
            <LicenceLabel status={worstLicence(detail)} className="text-sm" />
            {detail.escalated_at && <EscalatedLabel className="text-sm" />}
          </div>
          <p className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-body">
            <span className="inline-flex items-center gap-1.5">
              <Hash aria-hidden="true" className="size-4" />
              <span className="font-mono">{t("reference", { reference: detail.reference })}</span>
            </span>
            {place && (
              <span className="inline-flex items-center gap-1.5">
                <MapPin aria-hidden="true" className="size-4" />
                {place}
              </span>
            )}
            <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
              {detail.verified_on ? (
                <>
                  <BadgeCheck aria-hidden="true" className="size-4 text-green-ink" />
                  {t("verifiedOn", { date: formatDay(detail.verified_on) })}
                </>
              ) : (
                <>
                  <CalendarCheck aria-hidden="true" className="size-4 text-body" />
                  {t("registered")}
                </>
              )}
            </span>
          </p>
          {detail.state_reason && (
            <p className="mt-2 text-sm whitespace-pre-line text-ink">
              {t("stateReason", { reason: detail.state_reason })}
            </p>
          )}
        </div>
        <Link href={`/queues/shop/${detail.application.id}`} className={textLink}>
          {t("applicationLink")}
        </Link>
      </div>
      {detail.escalated_at && (
        <p
          role="note"
          className="border-b border-line bg-tint-cream px-5 py-3 text-sm break-words whitespace-pre-line text-ink sm:px-6"
        >
          {t("escalated", {
            name:
              detail.escalated_by?.kind === "staff" && detail.escalated_by.name
                ? detail.escalated_by.name
                : t("actorUnknown"),
            reason: detail.escalation_reason ?? "",
          })}
          {!detail.can_decide_escalated && (
            <span className="mt-1 block font-semibold">{t("seniorOnly")}</span>
          )}
        </p>
      )}
      {detail.owner_deletion_requested && (
        <p
          role="note"
          className="flex items-start gap-2 border-b border-line bg-warning-bg px-5 py-3 text-sm font-semibold text-ink sm:px-6"
        >
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {t("deletionNotice")}
        </p>
      )}
    </header>
  );
}
