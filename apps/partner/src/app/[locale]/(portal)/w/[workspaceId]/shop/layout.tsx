import { Suspense } from "react";
import { PageSkeleton } from "@/features/portal-shell/portal-page";
import { getAuthorizedWorkspace } from "@/portal/guard";

/** Shop pages only: a workspace of another type is sent to its own dashboard (spec §6.2). */
export default function ShopLayout({
  children,
  params,
}: LayoutProps<"/[locale]/w/[workspaceId]/shop">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <TypeGuard params={params}>{children}</TypeGuard>
    </Suspense>
  );
}

async function TypeGuard({
  params,
  children,
}: {
  params: Promise<{ workspaceId: string }>;
  children: React.ReactNode;
}) {
  const { workspaceId } = await params;
  await getAuthorizedWorkspace(workspaceId, "shop");
  return <>{children}</>;
}
