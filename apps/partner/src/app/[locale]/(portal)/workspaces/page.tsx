import type { Metadata } from "next";
import { Suspense } from "react";
import { ChevronRight, FlaskConical } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { cn, Logo } from "@acurexpress/ui";
import { toShellWorkspace } from "@/features/portal-shell/portal-shell";
import { PageSkeleton } from "@/features/portal-shell/portal-page";
import type { ShellWorkspace } from "@/features/portal-shell/types";
import { WorkspaceTile } from "@/features/portal-shell/workspace-switcher";
import { StatusBadge } from "@/features/portal-shell/ui/status-badge";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { listWorkspaces } from "@/portal/guard";
import { partnerGate } from "@/features/gate/gate";
import { Invitations } from "@/features/clinic-team/invitations";
import { workspaceHref } from "@/portal/nav";
import { workspaceTypeLabel } from "@/features/portal-shell/type-label";

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/workspaces">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "portal.meta" });
  return { title: t("chooser"), robots: { index: false, follow: false } };
}

/** The workspace chooser (spec §6.3): the caller's real workspaces, then design samples outside production. */
export default function WorkspacesPage({ params }: PageProps<"/[locale]/workspaces">) {
  return (
    <div className="min-h-dvh">
      <header className="border-b border-line bg-panel">
        <div className="mx-auto flex h-16 max-w-3xl items-center px-4">
          <Logo />
        </div>
      </header>
      <main id="main" className="mx-auto max-w-3xl px-4 py-5 md:py-8">
        <Suspense fallback={<PageSkeleton />}>
          <Body params={params} />
        </Suspense>
      </main>
    </div>
  );
}

async function Body({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("portal");
  const lists = await listWorkspaces();
  // C2a: open clinic invitations (the gate is cached for this request).
  const gate = await partnerGate();
  const invitations = gate.kind === "signed_in" ? gate.team.invitations : [];
  const real = await Promise.all(lists.real.map(toShellWorkspace));
  const samples = await Promise.all(lists.samples.map(toShellWorkspace));
  return (
    <>
      <h1 className="text-xl font-bold text-ink sm:text-2xl">{t("chooser.title")}</h1>
      <p className="mt-1 text-sm text-body">{t("chooser.intro")}</p>
      {invitations.length > 0 && <Invitations invitations={invitations} />}
      <h2 className="mt-5 text-sm font-bold tracking-wide text-body uppercase md:mt-8">
        {t("switcher.yourBusinesses")}
      </h2>
      {real.length > 0 ? (
        <ul className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-3">
          {real.map((ws) => (
            <Card
              key={ws.id}
              ws={ws}
              approved={t("chooser.status")}
              label={t("chooser.open", { name: ws.name })}
              type={workspaceTypeLabel(t, ws)}
            />
          ))}
        </ul>
      ) : (
        <p className="panel mt-3 p-4 text-body md:p-5">{t("chooser.none")}</p>
      )}
      {samples.length > 0 && (
        <>
          <h2 className="mt-5 flex items-center gap-2 text-sm font-bold tracking-wide text-body uppercase md:mt-8">
            <FlaskConical aria-hidden="true" className="size-4" />
            {t("switcher.samples")}
          </h2>
          <p className="mt-1 text-sm text-body">{t("chooser.samplesIntro")}</p>
          <ul className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
            {samples.map((ws) => (
              <Card
                key={ws.id}
                ws={ws}
                label={t("chooser.open", { name: ws.name })}
                type={workspaceTypeLabel(t, ws)}
              />
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function Card({
  ws,
  label,
  type,
  approved,
}: {
  ws: ShellWorkspace;
  label: string;
  type: string;
  approved?: string;
}) {
  return (
    <li>
      <Link
        href={workspaceHref(ws.id, ws.type)}
        aria-label={label}
        className={cn(
          "panel flex min-h-20 items-center gap-4 p-4 hover:border-[#cbd5e1] hover:bg-tint-blue-soft focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none",
        )}
      >
        <WorkspaceTile ws={ws} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-base font-semibold text-ink">{ws.name}</span>
          <span className="block text-sm text-body">{type}</span>
          <span className="mt-1 flex flex-wrap items-center gap-2 text-sm">
            <span className="font-medium text-deep-blue">{ws.reference}</span>
            {approved && <StatusBadge tone="success" label={approved} />}
          </span>
        </span>
        <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-body" />
      </Link>
    </li>
  );
}
