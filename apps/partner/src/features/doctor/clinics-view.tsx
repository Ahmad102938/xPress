"use client";

import { Building2, Link2 } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import type { LinkedClinic } from "@/portal/data";
import * as f from "@/features/portal-shell/format";
import { buttonClass } from "@/features/portal-shell/ui/card";
import { ConfirmDialog } from "@/features/portal-shell/ui/confirm-dialog";
import { EmptyState } from "@/features/portal-shell/ui/empty-state";
import { SoonRow } from "@/features/portal-shell/ui/soon";
import { Status } from "@/features/portal-shell/ui/status";

/** Linked clinics (brief §10 Doctor › Linked clinics). Link requests are "Soon" (D7). */
export function ClinicsView({ clinics }: { clinics: LinkedClinic[] }) {
  const t = useTranslations("portal.doctor.clinics");
  const tDash = useTranslations("portal.doctor.dashboard");
  const format = useFormatter();
  return (
    <div className="mt-3.5 grid gap-4 md:mt-5">
      {clinics.length === 0 ? (
        <div className="panel bg-panel">
          <EmptyState
            illustration="storefront"
            title={tDash("onlineOnlyTitle")}
            body={tDash("onlineOnlyBody")}
          />
        </div>
      ) : (
        <ul className="grid gap-3">
          {clinics.map((c) => (
            <li key={c.id} className="panel flex flex-wrap items-center gap-4 bg-panel p-4 sm:p-5">
              <span
                aria-hidden="true"
                className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-tint-blue text-brand-blue"
              >
                <Building2 className="size-6" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-semibold text-ink">{c.name}</span>
                  <Status kind="link" value={c.link} />
                </p>
                <p className="text-sm text-body">
                  {c.city} · {c.schedule}
                </p>
                <p className="text-sm text-body">
                  {c.fee !== null ? t("fee", { fee: f.rupees(format, c.fee) }) : t("noFee")}
                </p>
              </div>
              {c.link === "active" && (
                <ConfirmDialog
                  trigger={
                    <button type="button" className={buttonClass.outline}>
                      {t("endLink")}
                    </button>
                  }
                  title={t("endTitle", { clinic: c.name })}
                  description={t("endBody")}
                  confirmLabel={t("endLink")}
                  reasonLabel={t("endReason")}
                />
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="panel bg-panel p-2">
        <SoonRow icon={Link2} label={t("requestLink")} description={t("requestLinkBody")} />
      </div>
    </div>
  );
}
