import { CircleHelp, Headset, Mail, Phone } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { company, displayValue, hidesPlaceholders } from "@/config/company";
import { Link } from "@/i18n/navigation";
import { portalMetadata } from "@/features/portal-shell/metadata";
import { PortalPage } from "@/features/portal-shell/portal-page";
import { Card, buttonClass } from "@/features/portal-shell/ui/card";
import { PageHeader } from "@/features/portal-shell/ui/page-header";
import { EmergencyLine } from "@/features/shared/dashboard-blocks";

export const generateMetadata = portalMetadata("help");

/** Help is static (company constants), so it shows in production too, and stays open when paused. */
export default function Page({ params }: PageProps<"/[locale]/w/[workspaceId]/help">) {
  return (
    <PortalPage frontDeskAllowed params={params} allowRestricted>
      {async (ws) => {
        const [t, tShell] = await Promise.all([
          getTranslations("portal.help"),
          getTranslations("portal.shell"),
        ]);
        const opts = { realWorkspace: hidesPlaceholders(ws) };
        const email = displayValue(company.partnerSupport.email, process.env, opts);
        const phone = displayValue(company.partnerSupport.phone, process.env, opts);
        return (
          <div className="grid grid-cols-[minmax(0,1fr)] gap-3.5 md:gap-5">
            <PageHeader title={t("title")} description={t("intro")} />
            <div className="grid gap-3.5 md:gap-5 lg:grid-cols-2">
              <Card title={t("contactTitle")} icon={Headset}>
                {email || phone ? (
                  <ul className="grid gap-3 text-sm">
                    {email && (
                      <li className="flex items-center gap-2 [overflow-wrap:anywhere] text-ink">
                        <Mail aria-hidden="true" className="size-5 shrink-0 text-brand-blue" />
                        {email.startsWith("TODO_HCQ") ? (
                          email
                        ) : (
                          <a
                            className="underline-offset-4 hover:underline"
                            href={`mailto:${email}`}
                          >
                            {email}
                          </a>
                        )}
                      </li>
                    )}
                    {phone && (
                      <li className="flex items-center gap-2 text-ink">
                        <Phone aria-hidden="true" className="size-5 shrink-0 text-brand-blue" />
                        {phone}
                      </li>
                    )}
                  </ul>
                ) : (
                  <p className="text-body">{tShell("supportPending")}</p>
                )}
                <p className="mt-3 text-sm text-body md:mt-4">
                  {t("reviewTime", { days: company.reviewWorkingDays })}
                </p>
              </Card>
              <Card title={t("faqTitle")} description={t("faqBody")} icon={CircleHelp}>
                <Link href="/#faq" className={buttonClass.secondary}>
                  {t("faqLink")}
                </Link>
              </Card>
            </div>
            <EmergencyLine />
          </div>
        );
      }}
    </PortalPage>
  );
}
