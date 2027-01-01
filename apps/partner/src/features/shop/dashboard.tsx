import {
  ArrowRight,
  Camera,
  CircleCheck,
  ClipboardList,
  FileBadge,
  Clock,
  Gauge,
  Inbox,
  BriefcaseMedical,
  MapPin,
  Package,
  Store,
  Wallet,
} from "lucide-react";
import { cookies } from "next/headers";
import { getFormatter, getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { RequestRow, ShopDashboardVM } from "@/portal/data";
import { workspaceHref } from "@/portal/nav";
import type { Workspace } from "@/portal/types";
import * as f from "@/features/portal-shell/format";
import { IdentityHeader } from "@/features/portal-shell/identity-header";
import { loadShopLogoPreviews } from "./logo";
import { currentUser } from "@/features/portal-shell/portal-shell";
import { FOLD_COOKIE, foldOpen, parseFoldPrefs } from "@/features/portal-shell/fold-pref";
import { Card } from "@/features/portal-shell/ui/card";
import { ExampleSection } from "@/features/portal-shell/ui/example-section";
import { ListingBanner } from "@/features/portal-shell/ui/listing-banner";
import { SetupChecklist } from "@/features/portal-shell/ui/setup-checklist";
import { Status } from "@/features/portal-shell/ui/status";
import { time12 } from "@/features/portal-shell/ui/time";
import {
  DocumentsSummaryCard,
  EarningsSnapshotCard,
  EmergencyLine,
  HelpCard,
  KpiRow,
  KpiTiles,
  MessagesCard,
} from "@/features/shared/dashboard-blocks";
import { completenessKpi, shopDashboardLayout, shopDashboardSections } from "./dashboard-sections";
import { EXAMPLE_EARNINGS_SNAPSHOT, EXAMPLE_KPIS, exampleRequests } from "./examples";
import { ProfileStateBanner } from "./profile-state-banner";
import { SubmitProfileButton } from "./submit-profile";
import { ShopStatusStrip } from "./status-strip";
import { ShopTodayCard } from "./today-card";

const CHECK_ICONS = {
  shopProfile: Store,
  address: MapPin,
  hours: Clock,
  services: BriefcaseMedical,
  stock: Package,
  payout: Wallet,
  documents: FileBadge,
  photo: Camera,
} as const;
const KPI_ICONS = {
  newRequests: Inbox,
  openRequests: Clock,
  completedWeek: CircleCheck,
  completeness: Gauge,
};

/** The shop's page on the patient site (S-UI1 §6.1); null when unlisted or the URL is not configured. */
function publicListingHref(ws: Workspace, vm: ShopDashboardVM): string | null {
  const base = process.env.NEXT_PUBLIC_PATIENT_URL?.trim().replace(/\/+$/, "");
  if (!base || !vm.profile?.directory?.listed) return null;
  return `${base}/shops/${encodeURIComponent(ws.reference)}`;
}

/**
 * One shop dashboard for sample and real shops (docs/specs/shop-ui-redesign.md §6.1). Each section is
 * real data, an empty state, or a labelled example for a feature not built for shops yet
 * (`shopDashboardSections`). A sample shop shows its sample data everywhere, without Example pills.
 */
export async function ShopDashboard({
  ws,
  vm,
  illustrative,
}: {
  ws: Workspace;
  vm: ShopDashboardVM;
  illustrative: boolean;
}) {
  const real = Boolean(vm.profile);
  const [t, format, user, logos, jar] = await Promise.all([
    getTranslations("portal"),
    getFormatter(),
    currentUser(),
    real && !ws.sample ? loadShopLogoPreviews(ws.id) : null,
    cookies(),
  ]);
  const folds = parseFoldPrefs(jar.get(FOLD_COOKIE)?.value);
  const sections = shopDashboardSections(vm, real);
  const profile = vm.profile;
  const required = vm.checklist.filter((c) => c.required !== false);
  const done = required.filter((c) => c.state === "done").length;
  const layout = shopDashboardLayout(profile?.state ?? null, done, required.length);
  const firstOpen = vm.checklist.find((c) => c.state !== "done");
  const continueHref = workspaceHref(ws.id, firstOpen?.href ?? "shop/profile");
  const completeness = completenessKpi(vm.checklist);
  const messages = real
    ? (vm.notifications ?? []).slice(0, 3).map((n) => ({
        id: n.id,
        kind: "notice" as const,
        title: n.title,
        body: n.body,
        date: f.istDateOf(n.at),
        unread: n.unread,
      }))
    : vm.messages;
  const now = new Date(f.nowMs());
  const todayCard = (
    <ShopTodayCard
      open={vm.today.open}
      from={vm.today.from}
      to={vm.today.to}
      temporarilyClosed={vm.today.temporarilyClosed}
      dateLabel={format.dateTime(new Date(), {
        weekday: "long",
        day: "numeric",
        month: "short",
      })}
      hoursHref={workspaceHref(ws.id, "shop/hours")}
      real={profile ? { shopId: ws.id, today: f.todayIso() } : undefined}
    />
  );
  const requestRows: RequestRow[] =
    sections.requests === "example" ? exampleRequests(now) : vm.recentRequests;

  const banner = profile ? (
    <ProfileStateBanner
      profile={profile}
      continueHref={continueHref}
      helpHref={workspaceHref(ws.id, "help")}
      progress={{ done, total: required.length }}
    />
  ) : (
    <ListingBanner
      state={vm.listing}
      stepsDone={vm.checklist.filter((c) => c.state === "done").length}
      stepsTotal={vm.checklist.length}
      continueHref={continueHref}
      helpHref={workspaceHref(ws.id, "help")}
    />
  );

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3.5 md:gap-5">
      <IdentityHeader
        ws={ws}
        userName={user.name || null}
        verifiedOn={profile?.verifiedOn}
        publicListingHref={publicListingHref(ws, vm)}
        logoUrl={logos?.current ?? null}
      />

      {layout.showChecklist || !profile ? (
        banner
      ) : (
        // Setup finished: one strip for approval, visibility and today's hours.
        <ShopStatusStrip
          listed={profile.directory ? profile.directory.listed : null}
          onMap={Boolean(profile.directory?.onMap)}
          open={vm.today.open}
          from={vm.today.from}
          to={vm.today.to}
          temporarilyClosed={vm.today.temporarilyClosed}
          hoursHref={workspaceHref(ws.id, "shop/hours")}
          real={{ shopId: ws.id, today: f.todayIso() }}
        />
      )}

      {layout.showChecklist && (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3.5 md:gap-5 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-8">
            <SetupChecklist
              title={t("dash.checklistTitle.shop")}
              subtitle={profile ? t("dash.checklistSubtitleShop") : t("dash.checklistSubtitle")}
              progressLabel={t("dash.checklistProgress", { percent: completeness.value ?? 0 })}
              recommendedLabel={profile ? t("checklist.recommended") : undefined}
              items={vm.checklist.map((c) => {
                // P1: the address step has its own wording on real shops; the Seed 1 key stays for samples.
                const key = profile && c.key === "address" ? "verifiedAddress" : c.key;
                return {
                  key: c.key,
                  label: f.loose(t)(`checklist.${key}.label`),
                  description: f.loose(t)(`checklist.${key}.description`),
                  done: c.state === "done",
                  href: workspaceHref(ws.id, c.href),
                  icon: CHECK_ICONS[c.key as keyof typeof CHECK_ICONS] ?? Store,
                  required: c.required,
                };
              })}
              fold={{
                id: "setup",
                initialOpen: foldOpen(folds, "setup", !layout.checklistComplete),
                summary: layout.checklistComplete
                  ? t("dash.checklistAllDone", { total: required.length })
                  : t("dash.checklistSome", { done, total: required.length }),
              }}
              footer={
                profile && layout.showSubmit ? (
                  <SubmitProfileButton
                    shopId={ws.id}
                    state={profile.state}
                    canSubmit={profile.canSubmit}
                  />
                ) : undefined
              }
            />
          </div>
          <div className="min-w-0 lg:col-span-4">{todayCard}</div>
        </div>
      )}

      {sections.kpis === "example" ? (
        <section aria-labelledby="kpi-title" className="grid gap-2.5">
          <h2 id="kpi-title" className="text-xs font-semibold tracking-wider text-body uppercase">
            {t("dash.kpiLabel")}
          </h2>
          <div className="grid grid-cols-[minmax(0,1fr)] gap-3.5 md:gap-5 lg:grid-cols-4">
            <ExampleSection className="lg:col-span-3">
              <KpiTiles kpis={EXAMPLE_KPIS} icons={KPI_ICONS} columns={3} />
            </ExampleSection>
            <KpiTiles kpis={[completeness]} icons={KPI_ICONS} columns={1} className="self-end" />
          </div>
        </section>
      ) : (
        <KpiRow kpis={vm.kpis} icons={KPI_ICONS} illustrative={illustrative && ws.sample} />
      )}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-3.5 md:gap-5 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-8">
          <MaybeExample example={sections.requests === "example"}>
            <RecentRequestsCard
              ws={ws}
              rows={requestRows}
              note={
                sections.requests === "example"
                  ? {
                      text: t("shop.dashboard.exampleRequestsNote"),
                      action:
                        profile && profile.state !== "approved"
                          ? { label: t("shop.dashboard.finishSetup"), href: continueHref }
                          : null,
                    }
                  : { text: t("shop.dashboard.liveNote"), action: null }
              }
            />
          </MaybeExample>
        </div>
        {sections.earnings !== "hidden" && (
          <div className="min-w-0 lg:col-span-4">
            {sections.earnings === "example" ? (
              <ExampleSection className="h-full">
                <EarningsSnapshotCard
                  earnings={EXAMPLE_EARNINGS_SNAPSHOT}
                  ws={ws}
                  illustrative={false}
                />
              </ExampleSection>
            ) : (
              vm.earnings && (
                <EarningsSnapshotCard
                  earnings={vm.earnings}
                  ws={ws}
                  illustrative={illustrative && ws.sample}
                />
              )
            )}
          </div>
        )}
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-3.5 md:gap-5 lg:grid-cols-3">
        <MessagesCard messages={messages} ws={ws} />
        <DocumentsSummaryCard documents={vm.documents} ws={ws} />
        <HelpCard ws={ws} />
      </div>
      <EmergencyLine />
    </div>
  );
}

function MaybeExample({ example, children }: { example: boolean; children: React.ReactNode }) {
  return example ? <ExampleSection className="h-full">{children}</ExampleSection> : children;
}

async function RecentRequestsCard({
  ws,
  rows,
  note,
}: {
  ws: Workspace;
  rows: RequestRow[];
  note: { text: string; action: { label: string; href: string } | null };
}) {
  const [t, format] = await Promise.all([getTranslations("portal"), getFormatter()]);
  const requestsHref = workspaceHref(ws.id, "shop/requests");
  return (
    <Card
      title={t("shop.dashboard.recentRequests")}
      description={t("shop.dashboard.recentRequestsSub")}
      icon={ClipboardList}
      className="h-full"
      action={
        <Link
          href={requestsHref}
          className="inline-flex min-h-11 items-center gap-1 font-semibold text-brand-blue underline-offset-4 hover:underline"
        >
          {t("shop.dashboard.viewAllRequests")}
          <ArrowRight aria-hidden="true" className="size-4" />
        </Link>
      }
    >
      <ul className="divide-y divide-line">
        {rows.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3">
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2">
                <span className="font-bold text-ink tabular-nums">{r.id}</span>
                <span className="rounded-full bg-tint-blue px-2 py-0.5 text-xs font-semibold text-deep-blue">
                  {t(`shop.requests.types.${r.type}`)}
                </span>
              </p>
              <p className="mt-0.5 text-sm text-body">
                {f.ago(format, r.receivedAt, f.nowMs())}
                {r.preferred && (
                  <span className="whitespace-nowrap">
                    {` · ${time12(r.preferred.from)} – ${time12(r.preferred.to)}`}
                  </span>
                )}
              </p>
            </div>
            <Status kind="request" value={r.status} />
            <Link
              href={`${requestsHref}?id=${encodeURIComponent(r.id)}`}
              aria-label={`${t("ui.open")} ${r.id}`}
              className="inline-flex min-h-11 items-center rounded-xl px-3 font-semibold text-brand-blue hover:bg-tint-blue"
            >
              {t("ui.open")}
            </Link>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-page p-3 text-sm text-body">
        <p className="min-w-0">{note.text}</p>
        {note.action && (
          <Link
            href={note.action.href}
            className="inline-flex min-h-11 items-center gap-1 font-semibold text-brand-blue underline-offset-4 hover:underline"
          >
            {note.action.label}
            <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        )}
      </div>
    </Card>
  );
}
