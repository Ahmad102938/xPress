import { Suspense } from "react";
import type { AppointmentSide } from "@/features/appointments/links";
import type { Workspace } from "@/portal/types";
import { currentUser } from "@/features/portal-shell/portal-shell";
import {
  DoctorAttention,
  DoctorClinics,
  DoctorFees,
  DoctorHero,
  DoctorSchedule,
  DoctorSetupStrip,
  DoctorStats,
  DoctorUpdates,
  DoctorWeek,
} from "./doctor-home";

/**
 * D2 (docs/specs/doctor-d2-dashboard.md §8): a real doctor's dashboard. A blue hero with today's calendar page and
 * the next visit; four counts overlapping it; the day's schedule beside what needs attention, the next 7 days and
 * the clinics and updates; then fees beside setup. Each part streams on its own, so one slow read never blocks the rest.
 * Phones get one column in reading order; wide screens two thirds / one third.
 */
export async function RealDoctorDashboard({ ws }: { ws: Workspace }) {
  return <PartnerDashboard ws={ws} side="doctor" />;
}

/** A card-shaped placeholder while a part streams in. */
export function Skeleton({ className }: { className: string }) {
  return (
    <div
      aria-hidden="true"
      className={`panel animate-pulse bg-panel motion-reduce:animate-none ${className}`}
    />
  );
}

/**
 * UI-R2 (docs/specs/partner-ui-r2-clinic.md §6): the one dashboard layout. A doctor and a clinic get the same
 * parts, each told its side; a clinic's quick overview links on to every detail page.
 */
export async function PartnerDashboard({ ws, side }: { ws: Workspace; side: AppointmentSide }) {
  const user = await currentUser();
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3.5 md:gap-5">
      <div>
        <Suspense
          fallback={
            <div className="h-44 animate-pulse rounded-2xl bg-brand-blue/80 motion-reduce:animate-none" />
          }
        >
          <DoctorHero
            ws={ws.id}
            side={side}
            userName={user.name || null}
            reference={ws.reference}
            role={ws.role}
          />
        </Suspense>
        <Suspense fallback={<Skeleton className="relative z-10 mt-3 h-28 sm:mx-4 sm:-mt-9" />}>
          <DoctorStats ws={ws.id} side={side} />
        </Suspense>
      </div>
      {/* Wide screens have no row gap here: "needs attention" brings its own margin, so the right column starts level
          with the schedule when there is nothing to attend to. */}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3.5 md:gap-5 lg:grid-cols-3 lg:grid-rows-[auto_1fr] lg:gap-y-0">
        <div className="min-w-0 empty:hidden lg:col-start-3 lg:row-start-1 lg:mb-5">
          <Suspense fallback={<Skeleton className="h-24" />}>
            <DoctorAttention ws={ws.id} side={side} />
          </Suspense>
        </div>
        <div className="min-w-0 lg:col-span-2 lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:flex lg:flex-col">
          <Suspense fallback={<Skeleton className="h-96" />}>
            <DoctorSchedule ws={ws.id} side={side} />
          </Suspense>
        </div>
        <div className="flex min-w-0 flex-col gap-3.5 md:gap-5 lg:col-start-3 lg:row-start-2">
          <Suspense fallback={<Skeleton className="h-40" />}>
            <DoctorWeek ws={ws.id} side={side} />
          </Suspense>
          <Suspense fallback={<Skeleton className="h-48" />}>
            <DoctorClinics ws={ws.id} side={side} />
          </Suspense>
          {/* Updates fill the rest of the right column, beside the schedule. */}
          <div className="relative min-w-0 lg:min-h-72 lg:flex-1">
            <Suspense fallback={<Skeleton className="h-48" />}>
              <DoctorUpdates ws={ws.id} side={side} />
            </Suspense>
          </div>
        </div>
      </div>
      {/* Fees and setup share the row; once setup is complete its card is gone and fees take the width. */}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3.5 md:gap-5 lg:auto-cols-fr lg:grid-flow-col">
        <div className="min-w-0">
          <Suspense fallback={<Skeleton className="h-48" />}>
            <DoctorFees ws={ws.id} side={side} />
          </Suspense>
        </div>
        <div className="min-w-0 empty:hidden">
          <Suspense fallback={<Skeleton className="h-12" />}>
            <DoctorSetupStrip ws={ws.id} side={side} />
          </Suspense>
        </div>
      </div>
    </div>
  );
}
