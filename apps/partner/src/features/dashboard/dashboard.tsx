import { Suspense } from "react";
import type { Workspace } from "@/portal/types";
import { IdentityHeader } from "@/features/portal-shell/identity-header";
import { currentUser } from "@/features/portal-shell/portal-shell";
import { DoctorsCard, MoneyCard, NeedsYouCard, SetupCard, TodayCard, UpdatesCard } from "./cards";

export function Skeleton({ className }: { className: string }) {
  return (
    <div
      aria-hidden="true"
      className={`panel animate-pulse bg-panel motion-reduce:animate-none ${className}`}
    />
  );
}

/**
 * D1 (docs/specs/clinic-d1-dashboard.md): a real clinic's dashboard. Each card streams on its own so a slow or
 * failed read never blocks the rest. One column on phones; two from `lg`.
 */
export async function RealClinicDashboard({ ws }: { ws: Workspace }) {
  const user = await currentUser();
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <IdentityHeader ws={ws} userName={user.name || null} />
      <Suspense fallback={<Skeleton className="h-14" />}>
        <NeedsYouCard ws={ws.id} />
      </Suspense>
      <Suspense fallback={<Skeleton className="h-96" />}>
        <TodayCard ws={ws.id} side="clinic" />
      </Suspense>
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-2">
        <Suspense fallback={<Skeleton className="h-72" />}>
          <DoctorsCard ws={ws.id} />
        </Suspense>
        <Suspense fallback={<Skeleton className="h-72" />}>
          <SetupCard ws={ws.id} />
        </Suspense>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-2">
        <Suspense fallback={<Skeleton className="h-48" />}>
          <MoneyCard ws={ws.id} />
        </Suspense>
        <Suspense fallback={<Skeleton className="h-48" />}>
          <UpdatesCard ws={ws.id} side="clinic" />
        </Suspense>
      </div>
    </div>
  );
}
