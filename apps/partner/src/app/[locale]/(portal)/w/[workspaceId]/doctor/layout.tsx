import { Suspense } from "react";
import { PageSkeleton } from "@/features/portal-shell/portal-page";
import { getAuthorizedWorkspace } from "@/portal/guard";

/** Doctor pages only: a workspace of another type is sent to its own dashboard (spec §6.2). */
export default function DoctorLayout({
  children,
  params,
}: LayoutProps<"/[locale]/w/[workspaceId]/doctor">) {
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
  await getAuthorizedWorkspace(workspaceId, "doctor");
  return <>{children}</>;
}
