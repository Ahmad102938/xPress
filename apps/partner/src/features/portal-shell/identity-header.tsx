import { CalendarCheck, ExternalLink } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import { firstName } from "@acurexpress/core";
import { RegisteredPartnerBadge } from "@acurexpress/ui";
import type { Workspace } from "@/portal/types";
import * as f from "./format";
import { StatusBadge } from "./ui/status-badge";
import { LogoImage } from "@/features/shop/logo-image";
import { workspaceTypeLabel } from "@/features/portal-shell/type-label";

/**
 * Dashboard identity header: real name, type, application reference and status (brief §10). Real
 * workspaces show "Registered partner" only, never "Verified" (spec §9.3).
 */
export async function IdentityHeader({
  ws,
  userName,
  verifiedOn,
  publicListingHref,
  logoUrl,
}: {
  ws: Workspace;
  userName: string | null;
  /**
   * P1 real shops (docs/specs/shop-partner-p1.md §7.1): partner_verified_on. When set, "Verified on
   * <date>" as plain text (never the Verified shield); otherwise "Registered partner", as before.
   */
  verifiedOn?: string | null;
  /** S-UI1: the shop's page on the patient site, when it is listed (opens in a new tab). */
  publicListingHref?: string | null;
  /** S-UI1b: a real shop's logo (60 s signed link); shown beside the greeting only when there is one. */
  logoUrl?: string | null;
}) {
  const t = await getTranslations("portal");
  const format = await getFormatter();
  const name = ws.businessName ?? t("identity.fallbackName");
  const typeLabel = workspaceTypeLabel(t, ws);
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="flex min-w-0 items-start gap-3">
        {logoUrl && (
          <span className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-tint-blue ring-1 ring-line">
            <LogoImage url={logoUrl} name={name} className="size-full" initialClassName="text-lg" />
          </span>
        )}
        <div className="min-w-0">
          <h1 className="text-xl font-bold tracking-tight text-ink sm:text-2xl">
            {userName
              ? t("identity.hello", { name: firstName(userName) ?? userName })
              : t("identity.helloNoName")}
          </h1>
          <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-sm text-body">
            <span className="font-semibold text-ink">{name}</span>
            <span aria-hidden="true">·</span>
            <span>{typeLabel}</span>
            <span aria-hidden="true">·</span>
            <span className="font-medium text-deep-blue">
              {t("identity.reference", { ref: ws.reference })}
            </span>
            {/* C2a: a clinic admin sees their role (owners keep the existing line). */}
            {(ws.role === "clinic_admin" || ws.role === "clinic_staff") && (
              <>
                <span aria-hidden="true">·</span>
                <span>{t(`teamRoles.${ws.role}`)}</span>
              </>
            )}
            {verifiedOn ? (
              <span className="inline-flex items-center gap-1 font-semibold text-ink">
                <CalendarCheck aria-hidden="true" className="size-4 text-green-ink" />
                {t("profileState.verifiedOn", { date: f.date(format, verifiedOn) })}
              </span>
            ) : (
              <RegisteredPartnerBadge
                label={t("identity.registered")}
                hint={t("identity.registeredHint")}
              />
            )}
            <StatusBadge tone="success" label={t("status.application.approved")} />
          </p>
        </div>
      </div>
      {publicListingHref && (
        <a
          href={publicListingHref}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 self-start rounded-lg border border-line bg-panel px-4 text-sm font-semibold text-deep-blue hover:bg-tint-blue-soft focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
        >
          {t("identity.viewListing")}
          <ExternalLink aria-hidden="true" className="size-4" />
          <span className="sr-only">{t("identity.viewListingNew")}</span>
        </a>
      )}
    </div>
  );
}
