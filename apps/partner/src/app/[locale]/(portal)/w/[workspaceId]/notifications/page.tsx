import {
  BadgeCheck,
  Bell,
  CalendarCheck,
  ClipboardCheck,
  ClipboardList,
  FileClock,
  ShieldAlert,
  Wallet,
} from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import { cn } from "@acurexpress/ui";
import type { NotificationItem } from "@/portal/data";
import * as f from "@/features/portal-shell/format";
import { ModulePlaceholder } from "@/features/portal-shell/module-placeholder";
import { portalMetadata } from "@/features/portal-shell/metadata";
import { PortalPage } from "@/features/portal-shell/portal-page";
import { EmptyState } from "@/features/portal-shell/ui/empty-state";
import { PageHeader } from "@/features/portal-shell/ui/page-header";
import { MarkAllRead } from "@/features/shared/mark-all-read";
import { getPartnerData } from "@/portal/data";
import { loadWorkspaceNotices } from "@/features/appointments/data";
import { WorkspaceNotices } from "@/features/appointments/notices";
import { isRealShop } from "@/portal/data/composite";

export const generateMetadata = portalMetadata("notifications");

const ICONS = {
  application: ClipboardCheck,
  requests: ClipboardList,
  bookings: CalendarCheck,
  settlements: Wallet,
  expiry: FileClock,
  security: ShieldAlert,
  // P1 real shops (docs/specs/shop-partner-p1.md §8.7).
  profile: BadgeCheck,
  licence: FileClock,
} as const;

export default function Page({ params }: PageProps<"/[locale]/w/[workspaceId]/notifications">) {
  return (
    <PortalPage frontDeskAllowed params={params}>
      {async (ws) => {
        // C7b-2: real clinic and doctor workspaces show their booking notices.
        if (!ws.sample && (ws.type === "clinic" || ws.type === "doctor")) {
          const [items, tn] = await Promise.all([
            loadWorkspaceNotices(ws.id),
            getTranslations("portal.notificationsPage"),
          ]);
          return (
            <div className="grid grid-cols-[minmax(0,1fr)] gap-3.5 md:gap-5">
              <PageHeader title={tn("title")} description={tn("intro")} />
              <WorkspaceNotices
                workspaceId={ws.id}
                side={ws.type === "clinic" ? "clinic" : "doctor"}
                items={items ?? []}
              />
            </div>
          );
        }
        const res = await (await getPartnerData()).getNotifications(ws);
        if (!res.available)
          return <ModulePlaceholder ws={ws} navKey="notifications" illustration="mailbox" />;
        const [t, format] = await Promise.all([
          getTranslations("portal.notificationsPage"),
          getFormatter(),
        ]);
        const now = f.nowMs();
        const group = (title: string, items: NotificationItem[]) =>
          items.length > 0 && (
            <section aria-labelledby={`n-${title}`} className="panel bg-panel">
              <h2
                id={`n-${title}`}
                className="px-4 pt-3 text-xs font-bold tracking-wide text-body uppercase sm:px-5 md:pt-4"
              >
                {title}
              </h2>
              <ul className="mt-2 divide-y divide-line">
                {items.map((n) => {
                  const Icon = ICONS[n.kind];
                  return (
                    <li
                      key={n.id}
                      className={cn(
                        "flex gap-3 px-4 py-3.5 sm:px-5",
                        n.unread && "bg-tint-blue-soft",
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-tint-blue text-brand-blue"
                      >
                        <Icon className="size-5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-ink">{n.title}</span>
                          {n.unread && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-brand-blue px-2 py-0.5 text-xs font-semibold text-white">
                              <Bell aria-hidden="true" className="size-3" />
                              {t("unread")}
                            </span>
                          )}
                        </p>
                        <p className="text-sm text-body">{n.body}</p>
                        <p className="mt-1 text-sm text-body">
                          {t(`kinds.${n.kind}`)} · {f.ago(format, n.at, now)}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        return (
          <div className="grid grid-cols-[minmax(0,1fr)] gap-3.5 md:gap-5">
            <PageHeader
              title={t("title")}
              description={t("intro")}
              actions={
                res.data.some((n) => n.unread) ? (
                  <MarkAllRead label={t("markAll")} shopId={isRealShop(ws) ? ws.id : undefined} />
                ) : undefined
              }
            />
            {res.data.length === 0 ? (
              <div className="panel bg-panel">
                <EmptyState illustration="mailbox" title={t("emptyTitle")} body={t("emptyBody")} />
              </div>
            ) : (
              <>
                {group(
                  t("today"),
                  res.data.filter((n) => n.today),
                )}
                {group(
                  t("earlier"),
                  res.data.filter((n) => !n.today),
                )}
              </>
            )}
          </div>
        );
      }}
    </PortalPage>
  );
}
