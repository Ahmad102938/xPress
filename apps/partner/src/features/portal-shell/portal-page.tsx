import { Suspense } from "react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { CircleHelp, PauseCircle } from "lucide-react";
import { Link, redirect } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { isRealShop } from "@/portal/data/composite";
import { usedSampleData } from "@/portal/data/source-marker";
import { isSampleEnv } from "@/portal/env";
import { getAuthorizedWorkspace } from "@/portal/guard";
import { SampleDataStrip } from "./ui/sample-strip";
import { workspaceHref } from "@/portal/nav";
import type { Workspace, WorkspaceType } from "@/portal/types";

/**
 * Wraps every portal page: runs the guard inside <Suspense> (spec §6.4) and, for a restricted
 * workspace, shows the paused notice instead of any tool (only Help stays open).
 */
export type PortalParams = Promise<{ locale: string; workspaceId: string }>;

export function PortalPage({
  params,
  expectedType,
  allowRestricted = false,
  frontDeskAllowed = false,
  children,
}: {
  params: PortalParams;
  expectedType?: WorkspaceType;
  allowRestricted?: boolean;
  /** C7b-1: pages a Clinic Staff (front desk) member may open; every other page sends them to Appointments. */
  frontDeskAllowed?: boolean;
  children: (ws: Workspace) => Promise<React.ReactNode> | React.ReactNode;
}) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Guarded
        params={params}
        expectedType={expectedType}
        allowRestricted={allowRestricted}
        frontDeskAllowed={frontDeskAllowed}
      >
        {children}
      </Guarded>
    </Suspense>
  );
}

async function Guarded({
  params,
  expectedType,
  allowRestricted,
  frontDeskAllowed,
  children,
}: {
  params: PortalParams;
  expectedType?: WorkspaceType;
  allowRestricted: boolean;
  frontDeskAllowed: boolean;
  children: (ws: Workspace) => Promise<React.ReactNode> | React.ReactNode;
}) {
  const { locale, workspaceId } = await params;
  setRequestLocale(locale as Locale);
  const ws = await getAuthorizedWorkspace(workspaceId, expectedType);
  if (ws.role === "clinic_staff" && !frontDeskAllowed)
    redirect({ href: workspaceHref(ws.id, "clinic/appointments"), locale: locale as Locale });
  if (ws.state === "restricted" && !allowRestricted) return <RestrictedNotice ws={ws} />;
  const page = await children(ws);
  // P1 (docs/specs/shop-partner-p1.md §14.1, U2): a real shop's page that still reads the Seed 1 source
  // outside production shows the sample strip above its header (the marker records each answer's source).
  const strip = isRealShop(ws) && isSampleEnv() && usedSampleData();
  return (
    <>
      {strip && (
        <div className="-mx-4 -mt-4 mb-4 md:-mx-6 md:-mt-6 xl:-mx-8">
          <SampleDataStrip />
        </div>
      )}
      {page}
    </>
  );
}

export async function RestrictedNotice({ ws }: { ws: Workspace }) {
  const t = await getTranslations("portal.restricted");
  return (
    <section className="panel mx-auto max-w-2xl p-6 sm:p-8" aria-labelledby="restricted-title">
      <span
        aria-hidden="true"
        className="inline-flex size-10 items-center justify-center rounded-2xl bg-[#fdecec] text-[#a1121a]"
      >
        <PauseCircle className="size-6" />
      </span>
      <h1 id="restricted-title" className="mt-4 text-2xl font-extrabold text-ink">
        {t("title")}
      </h1>
      <p className="mt-2 text-base text-body">{t("body")}</p>
      <Link
        href={workspaceHref(ws.id, "help")}
        className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand-blue px-5 font-semibold text-white hover:bg-deep-blue focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:ring-offset-2 focus-visible:outline-none"
      >
        <CircleHelp aria-hidden="true" className="size-5" />
        {t("help")}
      </Link>
    </section>
  );
}

export function PageSkeleton() {
  return (
    <div aria-busy="true" className="space-y-4">
      <div className="h-8 w-72 max-w-full animate-pulse rounded-lg bg-line motion-reduce:animate-none" />
      <div className="h-4 w-96 max-w-full animate-pulse rounded bg-line motion-reduce:animate-none" />
      <div className="grid gap-4 md:grid-cols-2">
        <div className="h-40 animate-pulse rounded-2xl bg-panel motion-reduce:animate-none" />
        <div className="h-40 animate-pulse rounded-2xl bg-panel motion-reduce:animate-none" />
      </div>
    </div>
  );
}
