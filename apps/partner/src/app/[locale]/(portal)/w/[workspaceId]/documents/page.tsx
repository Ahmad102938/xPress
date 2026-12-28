import { CalendarClock, FileSignature, FileText, Lock } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import * as f from "@/features/portal-shell/format";
import { ModulePlaceholder } from "@/features/portal-shell/module-placeholder";
import { portalMetadata } from "@/features/portal-shell/metadata";
import { PortalPage } from "@/features/portal-shell/portal-page";
import { Card } from "@/features/portal-shell/ui/card";
import { PageHeader } from "@/features/portal-shell/ui/page-header";
import { Status } from "@/features/portal-shell/ui/status";
import { UploadVersionButton } from "@/features/shared/upload-version";
import { Link } from "@/i18n/navigation";
import { getPartnerData } from "@/portal/data";
import { isRealShop } from "@/portal/data/composite";
import { workspaceHref } from "@/portal/nav";

export const generateMetadata = portalMetadata("documents");

export default function Page({ params }: PageProps<"/[locale]/w/[workspaceId]/documents">) {
  return (
    <PortalPage params={params} navKey="documents">
      {async (ws) => {
        const res = await (await getPartnerData()).getDocuments(ws);
        if (!res.available)
          return <ModulePlaceholder ws={ws} navKey="documents" illustration="folder" />;
        const [tp, tKinds, format] = await Promise.all([
          getTranslations("portal.documentsPage"),
          getTranslations("portal.documents.kinds"),
          getFormatter(),
        ]);
        const t = tp;
        const kind = f.loose(tKinds);
        const vm = res.data;
        // P1 real shops (docs/specs/shop-partner-p1.md §14.3): renewals go through a change request.
        const real = isRealShop(ws);
        return (
          <div className="grid grid-cols-[minmax(0,1fr)] gap-3.5 md:gap-5">
            <PageHeader title={t("title")} description={real ? t("introReal") : t("intro")} />
            {vm.renewalDue && (
              <p
                role="note"
                className="flex items-start gap-2 rounded-xl border border-[#f3d8a0] bg-warning-bg p-4 text-sm text-[#7c3d06]"
              >
                <CalendarClock aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
                {t("renewal", {
                  document: kind(vm.renewalDue.kind),
                  date: f.date(format, vm.renewalDue.on),
                })}
              </p>
            )}
            <Card title={t("title")} icon={FileText} bodyClassName="p-0 sm:p-0">
              <ul className="divide-y divide-line">
                {vm.rows.map((d) => (
                  <li
                    key={d.kind}
                    className="grid gap-2 px-4 py-3.5 sm:px-5 md:grid-cols-[minmax(0,1.4fr)_auto_minmax(0,1fr)_minmax(0,1fr)_auto] md:items-center md:gap-4"
                  >
                    <p className="flex items-center gap-2 font-semibold text-ink">
                      <FileText aria-hidden="true" className="size-5 shrink-0 text-body" />
                      {kind(d.kind)}
                    </p>
                    <div>
                      <Status kind="document" value={d.status} />
                      {d.reason && (
                        <p className="mt-1 text-sm text-ink">
                          {t("needsUpdateReason", { reason: d.reason })}
                        </p>
                      )}
                    </div>
                    <p className="text-sm text-body">
                      <span className="md:sr-only">{t("columns.expiry")}: </span>
                      {d.expiresOn ? f.date(format, d.expiresOn) : "—"}
                    </p>
                    <p className="text-sm text-body">
                      <span className="md:sr-only">{t("columns.verified")}: </span>
                      {d.lastVerifiedOn ? f.date(format, d.lastVerifiedOn) : "—"}
                    </p>
                    {real ? (
                      <Link
                        href={`${workspaceHref(ws.id, "shop/profile")}#licence`}
                        className="inline-flex min-h-11 items-center justify-center rounded-lg bg-tint-blue px-4 text-sm font-semibold text-deep-blue hover:bg-tint-blue-soft focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none pointer-fine:min-h-10"
                      >
                        {t("renew")}
                      </Link>
                    ) : (
                      <UploadVersionButton label={t("uploadNew")} />
                    )}
                  </li>
                ))}
              </ul>
            </Card>
            {real && vm.gstinLast4 && (
              <Card title={t("gstinTitle")} icon={Lock}>
                <p className="font-mono text-base text-deep-blue">•••• {vm.gstinLast4}</p>
                <p className="mt-1 text-sm text-body">{t("gstinBody")}</p>
              </Card>
            )}
            <Card title={t("agreementTitle")} icon={FileSignature}>
              <dl className="grid gap-4 sm:grid-cols-2">
                <div>
                  <dt className="text-sm text-body">{t("agreementVersion")}</dt>
                  <dd className="font-semibold text-ink">{vm.agreement.version ?? "—"}</dd>
                </div>
                <div>
                  <dt className="text-sm text-body">{t("agreementSigned")}</dt>
                  <dd className="font-semibold text-ink">
                    {f.date(format, vm.agreement.signedOn)}
                  </dd>
                </div>
              </dl>
            </Card>
          </div>
        );
      }}
    </PortalPage>
  );
}
