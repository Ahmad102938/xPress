import { CalendarCheck } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import { firstName } from "@acurexpress/core";
import { RegisteredPartnerBadge } from "@acurexpress/ui";
import type { Workspace } from "@/portal/types";
import * as f from "./format";
import { StatusBadge } from "./ui/status-badge";

/**
 * Dashboard identity header: real name, type, application reference and status (brief §10). Real
 * workspaces show "Registered partner" only, never "Verified" (spec §9.3).
 */
export async function IdentityHeader({
  ws,
  userName,
  verifiedOn,
}: {
  ws: Workspace;
  userName: string | null;
  /**
   * P1 real shops (docs/specs/shop-partner-p1.md §7.1): partner_verified_on. When set, "Verified on
   * <date>" as plain text (never the Verified shield); otherwise "Registered partner", as before.
   */
  verifiedOn?: string | null;
}) {
  const t = await getTranslations("portal");
  const format = await getFormatter();
  const name = ws.businessName ?? t("identity.fallbackName");
  const typeLabel = `${t(`types.${ws.type}`)}${ws.doctorMode ? ` · ${t(`doctorMode.${ws.doctorMode}`)}` : ""}`;
  return (
    <div>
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
        {ws.role === "clinic_admin" && (
          <>
            <span aria-hidden="true">·</span>
            <span>{t("teamRoles.clinic_admin")}</span>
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
  );
}
