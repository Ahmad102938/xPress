import { Suspense } from "react";
import { connection } from "next/server";
import { PortalShell, PortalShellSkeleton } from "@/features/portal-shell/portal-shell";
import { loadWorkspace } from "@/portal/guard";

/**
 * Every /w/[workspaceId] page: the guard (no type expectation) and the shell. Per request only: the
 * workspace id is not known at build time, and the nonce CSP needs dynamic rendering, so no
 * fallback shell may be prerendered (await connection() before anything renders).
 */
export const instant = false;

export default async function WorkspaceLayout({
  children,
  params,
}: LayoutProps<"/[locale]/w/[workspaceId]">) {
  await connection();
  return (
    <Suspense fallback={<PortalShellSkeleton />}>
      <Shell params={params}>{children}</Shell>
    </Suspense>
  );
}

async function Shell({
  params,
  children,
}: {
  params: Promise<{ workspaceId: string }>;
  children: React.ReactNode;
}) {
  const { workspaceId } = await params;
  const ws = await loadWorkspace(workspaceId);
  return <PortalShell ws={ws}>{children}</PortalShell>;
}
