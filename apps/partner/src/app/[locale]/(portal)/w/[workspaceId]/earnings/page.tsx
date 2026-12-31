import { BarChart3, CalendarClock, CircleCheck, FileText, Hourglass, Wallet } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import type { EarningsVM, StatementDetail } from "@/portal/data";
import * as f from "@/features/portal-shell/format";
import { ModulePlaceholder } from "@/features/portal-shell/module-placeholder";
import { portalMetadata } from "@/features/portal-shell/metadata";
import { PortalPage } from "@/features/portal-shell/portal-page";
import { Card } from "@/features/portal-shell/ui/card";
import { BarChart } from "@/features/portal-shell/ui/charts";
import { PageHeader } from "@/features/portal-shell/ui/page-header";
import { IllustrativeCaption } from "@/features/portal-shell/ui/sample-strip";
import { KpiRow, KpiTiles } from "@/features/shared/dashboard-blocks";
import { ExamplePill, ExampleSection } from "@/features/portal-shell/ui/example-section";
import { EXAMPLE_EARNINGS, EXAMPLE_STATEMENTS } from "@/features/shop/examples";
import { isRealShop } from "@/portal/data/composite";
import { PayoutCard } from "@/features/shared/payout-card";
import { StatementsTable } from "@/features/shared/statements-table";
import { getPartnerData } from "@/portal/data";
import { loadClinicStatements, loadDoctorWeeks } from "@/features/appointments/data";
import { EarningsView } from "@/features/appointments/earnings-view";
import { notFound } from "next/navigation";
import { isSampleEnv } from "@/portal/env";

export const generateMetadata = portalMetadata("earnings");

const EARNINGS_ICONS = {
  thisWeek: Wallet,
  pendingSettlement: Hourglass,
  paidThisMonth: CircleCheck,
  nextSettlement: CalendarClock,
};

export default function Page({ params }: PageProps<"/[locale]/w/[workspaceId]/earnings">) {
  return (
    <PortalPage params={params}>
      {async (ws) => {
        // C8a: real clinics and doctors see their own figures; never payout bank details (Q-C8.6).
        if (!ws.sample && (ws.type === "clinic" || ws.type === "doctor")) {
          const te = await getTranslations("portal.earnings");
          const [statements, weeks] = await Promise.all([
            ws.type === "clinic" ? loadClinicStatements(ws.id) : Promise.resolve([]),
            ws.type === "doctor" ? loadDoctorWeeks(ws.id) : Promise.resolve([]),
          ]);
          if (statements === null || weeks === null) notFound();
          return (
            <div className="grid grid-cols-[minmax(0,1fr)] gap-3.5 md:gap-5">
              <PageHeader eyebrowIcon={Wallet} title={te("title")} description={te("intro")} />
              <EarningsView
                workspaceId={ws.id}
                side={ws.type}
                statements={statements}
                weeks={weeks}
              />
            </div>
          );
        }
        // S-UI1 §6.6: shop earnings are not built yet; a real shop sees the labelled example.
        const example = isRealShop(ws);
        let vm: EarningsVM;
        let details: StatementDetail[];
        if (example) {
          vm = EXAMPLE_EARNINGS;
          details = EXAMPLE_STATEMENTS;
        } else {
          const data = await getPartnerData();
          const res = await data.getEarnings(ws);
          if (!res.available)
            return <ModulePlaceholder ws={ws} navKey="earnings" illustration="wallet" />;
          vm = res.data;
          details = (
            await Promise.all(vm.statements.map((s) => data.getStatement(ws, s.id)))
          ).flatMap((d) => (d.available ? [d.data] : [])) as StatementDetail[];
        }
        const [t, tDash, format] = await Promise.all([
          getTranslations("portal.earnings"),
          getTranslations("portal.dash"),
          getFormatter(),
        ]);
        const illustrative = isSampleEnv() && ws.sample;
        const caption = example ? (
          <ExamplePill />
        ) : illustrative ? (
          <IllustrativeCaption />
        ) : undefined;
        return (
          <div className="grid grid-cols-[minmax(0,1fr)] gap-3.5 md:gap-5">
            <PageHeader
              eyebrow={`${t("eyebrow")} · ${t("cycle", { cycle: vm.cycleLabel })}`}
              eyebrowIcon={Wallet}
              title={t("title")}
              description={t("intro")}
            />
            {example ? (
              <ExampleSection note>
                <KpiTiles kpis={vm.kpis} icons={EARNINGS_ICONS} />
              </ExampleSection>
            ) : (
              <KpiRow kpis={vm.kpis} icons={EARNINGS_ICONS} illustrative={illustrative} />
            )}
            <div className="grid grid-cols-[minmax(0,1fr)] gap-3.5 md:gap-5 lg:grid-cols-12">
              <div className="min-w-0 lg:col-span-8">
                <Card
                  title={t("chartTitle")}
                  description={t("chartSub")}
                  icon={BarChart3}
                  className="h-full"
                  action={caption}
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
              <div className="min-w-0 lg:col-span-4">
                <PayoutCard maskedEnding={vm.payout.maskedEnding} example={example} />
              </div>
            </div>
            <Card
              title={t("statementsTitle")}
              icon={FileText}
              bodyClassName="p-3 sm:p-0 sm:pt-0"
              action={caption}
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
