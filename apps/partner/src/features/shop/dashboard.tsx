import {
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
  Info,
  Store,
  Wallet,
  ArrowRight,
} from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { ShopDashboardVM } from "@/portal/data";
import { workspaceHref } from "@/portal/nav";
import type { Workspace } from "@/portal/types";
import * as f from "@/features/portal-shell/format";
import { IdentityHeader } from "@/features/portal-shell/identity-header";
import { currentUser } from "@/features/portal-shell/portal-shell";
import { Card } from "@/features/portal-shell/ui/card";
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
  MessagesCard,
} from "@/features/shared/dashboard-blocks";
import { ProfileStateBanner } from "./profile-state-banner";
import { SubmitProfileButton } from "./submit-profile";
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

export async function ShopDashboard({
  ws,
  vm,
  illustrative,
}: {
  ws: Workspace;
  vm: ShopDashboardVM;
  illustrative: boolean;
}) {
  const [t, format, user] = await Promise.all([
    getTranslations("portal"),
    getFormatter(),
    currentUser(),
  ]);
  const done = vm.checklist.filter((c) => c.state === "done").length;
  const firstOpen = vm.checklist.find((c) => c.state !== "done");
  if (vm.profile) return <RealShopDashboard ws={ws} vm={vm} userName={user.name || null} />;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <IdentityHeader ws={ws} userName={user.name || null} />
      <ListingBanner
        state={vm.listing}
        stepsDone={done}
        stepsTotal={vm.checklist.length}
        continueHref={workspaceHref(ws.id, firstOpen?.href ?? "shop/profile")}
        helpHref={workspaceHref(ws.id, "help")}
      />
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <SetupChecklist
            title={t("dash.checklistTitle.shop")}
            subtitle={t("dash.checklistSubtitle")}
            progressLabel={t("dash.checklistProgress", {
              percent: Math.round((done / vm.checklist.length) * 100),
            })}
            items={vm.checklist.map((c) => ({
              key: c.key,
              label: f.loose(t)(`checklist.${c.key}.label`),
              description: f.loose(t)(`checklist.${c.key}.description`),
              done: c.state === "done",
              href: workspaceHref(ws.id, c.href),
              icon: CHECK_ICONS[c.key as keyof typeof CHECK_ICONS] ?? Store,
            }))}
          />
        </div>
        <div className="lg:col-span-4">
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
          />
        </div>
      </div>
      <KpiRow kpis={vm.kpis} icons={KPI_ICONS} illustrative={illustrative} />
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <Card
            title={t("shop.dashboard.recentRequests")}
            description={t("shop.dashboard.recentRequestsSub")}
            icon={ClipboardList}
            className="h-full"
            action={
              <Link
                href={workspaceHref(ws.id, "shop/requests")}
                className="inline-flex min-h-11 items-center gap-1 font-semibold text-brand-blue underline-offset-4 hover:underline"
              >
                {t("shop.dashboard.viewAllRequests")}
                <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
            }
          >
            <ul className="divide-y divide-line">
              {vm.recentRequests.map((r) => (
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
                      {r.preferred && ` · ${time12(r.preferred.from)} – ${time12(r.preferred.to)}`}
                    </p>
                  </div>
                  <Status kind="request" value={r.status} />
                  <Link
                    href={`${workspaceHref(ws.id, "shop/requests")}?id=${encodeURIComponent(r.id)}`}
                    aria-label={`${t("ui.open")} ${r.id}`}
                    className="inline-flex min-h-11 items-center rounded-xl px-3 font-semibold text-brand-blue hover:bg-tint-blue"
                  >
                    {t("ui.open")}
                  </Link>
                </li>
              ))}
            </ul>
            <p className="mt-3 rounded-xl bg-page p-3 text-sm text-body">
              {t("shop.dashboard.liveNote")}
            </p>
          </Card>
        </div>
        <div className="lg:col-span-4">
          {vm.earnings && (
            <EarningsSnapshotCard earnings={vm.earnings} ws={ws} illustrative={illustrative} />
          )}
        </div>
      </div>
      <div className="grid gap-5 lg:grid-cols-3">
        <MessagesCard messages={vm.messages} ws={ws} />
        <DocumentsSummaryCard documents={vm.documents} ws={ws} />
        <HelpCard ws={ws} />
      </div>
      <EmergencyLine />
    </div>
  );
}

/**
 * A real shop's dashboard (docs/specs/shop-partner-p1.md §14.3): the profile state banner replaces the
 * listing banner (U1); the P1 checklist with a Recommended tag and the Submit button; the Today card
 * saves the closure; the messages card lists the latest notifications; request KPIs, recent requests and
 * the earnings snapshot are hidden and the grid closes up (D8, U3).
 */
async function RealShopDashboard({
  ws,
  vm,
  userName,
}: {
  ws: Workspace;
  vm: ShopDashboardVM;
  userName: string | null;
}) {
  const [t, format] = await Promise.all([getTranslations("portal"), getFormatter()]);
  const profile = vm.profile!;
  const required = vm.checklist.filter((c) => c.required !== false);
  const done = required.filter((c) => c.state === "done").length;
  const firstOpen = vm.checklist.find((c) => c.state !== "done");
  const messages = (vm.notifications ?? []).slice(0, 3).map((n) => ({
    id: n.id,
    kind: "notice" as const,
    title: n.title,
    body: n.body,
    date: f.istDateOf(n.at),
    unread: n.unread,
  }));
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <IdentityHeader ws={ws} userName={userName} verifiedOn={profile.verifiedOn} />
      <ProfileStateBanner
        profile={profile}
        continueHref={workspaceHref(ws.id, firstOpen?.href ?? "shop/profile")}
        helpHref={workspaceHref(ws.id, "help")}
      />
      {profile.directory && (
        <p
          role="status"
          className="flex items-start gap-2 rounded-xl border border-line bg-panel p-4 text-sm text-ink"
        >
          {profile.directory.listed ? (
            <Store aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-green-ink" />
          ) : (
            <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-body" />
          )}
          <span>
            {profile.directory.listed
              ? profile.directory.onMap
                ? t("shop.directory.listedOnMap")
                : t("shop.directory.listed")
              : t("shop.directory.notListed")}
          </span>
        </p>
      )}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-8">
          <SetupChecklist
            title={t("dash.checklistTitle.shop")}
            subtitle={t("dash.checklistSubtitleShop")}
            progressLabel={t("dash.checklistProgress", {
              percent: required.length ? Math.round((done / required.length) * 100) : 100,
            })}
            recommendedLabel={t("checklist.recommended")}
            items={vm.checklist.map((c) => ({
              key: c.key,
              // P1: the address step has its own wording; the Seed 1 key stays for samples.
              label: f.loose(t)(
                `checklist.${c.key === "address" ? "verifiedAddress" : c.key}.label`,
              ),
              description: f.loose(t)(
                `checklist.${c.key === "address" ? "verifiedAddress" : c.key}.description`,
              ),
              done: c.state === "done",
              href: workspaceHref(ws.id, c.href),
              icon: CHECK_ICONS[c.key as keyof typeof CHECK_ICONS] ?? Store,
              required: c.required,
            }))}
            footer={
              <SubmitProfileButton
                shopId={ws.id}
                state={profile.state}
                canSubmit={profile.canSubmit}
              />
            }
          />
        </div>
        <div className="min-w-0 lg:col-span-4">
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
            real={{ shopId: ws.id, today: f.todayIso() }}
          />
        </div>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-3">
        <MessagesCard messages={messages} ws={ws} />
        <DocumentsSummaryCard documents={vm.documents} ws={ws} />
        <HelpCard ws={ws} />
      </div>
      <EmergencyLine />
    </div>
  );
}
