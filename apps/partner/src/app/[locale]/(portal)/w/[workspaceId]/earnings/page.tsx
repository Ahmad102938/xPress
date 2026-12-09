import { BarChart3, CalendarClock, CircleCheck, FileText, Hourglass, Wallet } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import type { StatementDetail } from "@/portal/data";
import * as f from "@/features/portal-shell/format";
import { ModulePlaceholder } from "@/features/portal-shell/module-placeholder";
import { portalMetadata } from "@/features/portal-shell/metadata";
import { PortalPage } from "@/features/portal-shell/portal-page";
import { Card } from "@/features/portal-shell/ui/card";
import { BarChart } from "@/features/portal-shell/ui/charts";
import { PageHeader } from "@/features/portal-shell/ui/page-header";
import { IllustrativeCaption } from "@/features/portal-shell/ui/sample-strip";
import { KpiRow } from "@/features/shared/dashboard-blocks";
import { PayoutCard } from "@/features/shared/payout-card";
import { StatementsTable } from "@/features/shared/statements-table";
import { getPartnerData } from "@/portal/data";
import { isSampleEnv } from "@/portal/env";

export const generateMetadata = portalMetadata("earnings");

export default function Page({ params }: PageProps<"/[locale]/w/[workspaceId]/earnings">) {
  return (
    <PortalPage params={params}>
      {async (ws) => {
        const data = await getPartnerData();
        const res = await data.getEarnings(ws);
        if (!res.available)
          return <ModulePlaceholder ws={ws} navKey="earnings" illustration="wallet" />;
        const vm = res.data;
        const details = (
          await Promise.all(vm.statements.map((s) => data.getStatement(ws, s.id)))
        ).flatMap((d) => (d.available ? [d.data] : [])) as StatementDetail[];
        const [t, tDash, format] = await Promise.all([
          getTranslations("portal.earnings"),
          getTranslations("portal.dash"),
          getFormatter(),
        ]);
        const illustrative = isSampleEnv();
        return (
          <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
            <PageHeader
              eyebrow={`${t("eyebrow")} · ${t("cycle", { cycle: vm.cycleLabel })}`}
              eyebrowIcon={Wallet}
              title={t("title")}
              description={t("intro")}
            />
            <KpiRow
              kpis={vm.kpis}
              icons={{
                thisWeek: Wallet,
                pendingSettlement: Hourglass,
                paidThisMonth: CircleCheck,
                nextSettlement: CalendarClock,
              }}
              illustrative={illustrative}
            />
            <div className="grid gap-5 lg:grid-cols-12">
              <div className="lg:col-span-8">
                <Card
                  title={t("chartTitle")}
                  description={t("chartSub")}
                  icon={BarChart3}
                  className="h-full"
                  action={illustrative ? <IllustrativeCaption /> : undefined}
                >
                  <BarChart
                    height={220}
                    caption={t("chartTitle")}
                    labelHeader={tDash("week")}
                    valueHeader={tDash("amount")}
                    data={vm.weekly.map((w) => ({
                      label: w.label,
                      value: w.amount,
                      display: f.rupees(format, w.amount),
                    }))}
                  />
                </Card>
              </div>
              <div className="lg:col-span-4">
                <PayoutCard maskedEnding={vm.payout.maskedEnding} />
              </div>
            </div>
            <Card
              title={t("statementsTitle")}
              icon={FileText}
              bodyClassName="p-3 sm:p-0 sm:pt-0"
              action={illustrative ? <IllustrativeCaption /> : undefined}
            >
              <StatementsTable rows={details} />
            </Card>
            <p className="text-sm text-body">{t("footnote")}</p>
          </div>
        );
      }}
    </PortalPage>
  );
}
