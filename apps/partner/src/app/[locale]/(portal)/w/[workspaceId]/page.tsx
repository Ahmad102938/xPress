import { Suspense } from "react";
import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { getAuthorizedWorkspace } from "@/portal/guard";
import { workspaceHref } from "@/portal/nav";

/** /w/[id] → the workspace type's dashboard. */
export default function WorkspaceIndex({ params }: PageProps<"/[locale]/w/[workspaceId]">) {
  return (
    <Suspense>
      <Go params={params} />
    </Suspense>
  );
}

async function Go({ params }: { params: Promise<{ workspaceId: string }> }): Promise<null> {
  const { workspaceId } = await params;
  const ws = await getAuthorizedWorkspace(workspaceId);
  return redirect({ href: workspaceHref(ws.id, ws.type), locale: await getLocale() });
}
