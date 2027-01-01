"use client";

import { useState } from "react";
import { Stethoscope } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { workspaceHref } from "@/portal/nav";
import { Card, buttonClass, nameLink } from "@/features/portal-shell/ui/card";
import { ConfirmDialog } from "@/features/portal-shell/ui/confirm-dialog";
import { proposeSchedule, withdrawSchedule } from "./actions";
import type { ClinicTimings, LinkPlace } from "./data";
import { SlotPreviewPanel, VisitsSwitch, useRupees } from "./fee-slots";
import { VersionBlock, WeekForm, useTimingDone } from "./week-parts";

/**
 * C5a (docs/specs/clinic-c5a-doctor-timings.md §5, §7): each linked doctor's timings at this clinic; the clinic
 * proposes, the doctor accepts.
 */
export function ClinicTimingsView({
  workspaceId,
  data,
}: {
  workspaceId: string;
  data: ClinicTimings;
}) {
  const tt = useTranslations("portal.timings");
  return (
    <section aria-labelledby="doctor-timings-title" className="mt-4 grid gap-4 md:mt-6">
      <div>
        <h2 id="doctor-timings-title" className="text-lg font-bold text-ink">
          {tt("clinicTitle")}
        </h2>
        <p className="text-sm text-body">{tt("clinicIntro")}</p>
      </div>
      {data.doctors.length === 0 ? (
        <p className="text-body">{tt("noDoctors")}</p>
      ) : (
        data.doctors.map((d) => (
          <DoctorCard key={d.linkId} workspaceId={workspaceId} place={d} data={data} />
        ))
      )}
    </section>
  );
}

function DoctorCard({
  workspaceId,
  place,
  data,
}: {
  workspaceId: string;
  place: LinkPlace;
  data: ClinicTimings;
}) {
  const tt = useTranslations("portal.timings");
  const format = useFormatter();
  const done = useTimingDone();
  const [editing, setEditing] = useState(false);
  const rupees = useRupees();
  const p = place;
  const date = (v: string) => format.dateTime(new Date(v), { dateStyle: "medium" });
  return (
    <Card
      title={
        <Link href={workspaceHref(workspaceId, "clinic/doctors")} className={nameLink}>
          {p.doctor.name}
        </Link>
      }
      icon={Stethoscope}
      description={[p.doctor.reference, p.doctor.speciality].filter(Boolean).join(" · ")}
    >
      <div className="grid gap-3">
        {!p.modeOffered && <p className="text-sm text-ink">{tt("doctorNotAtClinic")}</p>}
        <p className="text-sm text-ink">
          {p.feePaise === null ? tt("noFeeYet") : tt("feeAtClinic", { fee: rupees(p.feePaise) })}
        </p>
        {p.modeOffered && (
          <VisitsSwitch
            workspaceId={workspaceId}
            linkId={p.linkId}
            off={p.visitsOff}
            doctorName={p.doctor.name}
          />
        )}
        {p.outsideClinicHours && <p className="text-sm text-ink">{tt("outsideHoursClinic")}</p>}
        {p.leave.length > 0 && (
          <p className="text-sm text-ink">
            {tt("onLeave", {
              dates: p.leave
                .map((l) =>
                  l.startsOn === l.endsOn
                    ? date(l.startsOn)
                    : `${date(l.startsOn)} – ${date(l.endsOn)}`,
                )
                .join(", "),
            })}
          </p>
        )}
        {p.current ? (
          <VersionBlock label={tt("current")} version={p.current} />
        ) : (
          <p className="text-sm text-body">{tt("noClinicTimings")}</p>
        )}
        {p.upcoming.map((v) => (
          <VersionBlock key={v.id} label={tt("upcoming")} version={v} />
        ))}
        {p.proposed && (
          <VersionBlock label={tt("waitingForDoctor")} version={p.proposed}>
            <div>
              <ConfirmDialog
                trigger={
                  <button type="button" className={buttonClass.outline}>
                    {tt("withdraw")}
                    <span className="sr-only">: {p.doctor.name}</span>
                  </button>
                }
                title={tt("withdrawTitle")}
                description={tt("withdrawBody")}
                confirmLabel={tt("withdraw")}
                onConfirm={async () =>
                  done(
                    await withdrawSchedule({ workspaceId, versionId: p.proposed!.id }),
                    tt("withdrawn"),
                  )
                }
              />
            </div>
          </VersionBlock>
        )}
        {!p.proposed && p.lastDeclined?.declineReason && (
          <p className="text-sm text-ink">
            {tt("declinedReason", { reason: p.lastDeclined.declineReason })}
          </p>
        )}
        {p.modeOffered &&
          (editing ? (
            <WeekForm
              idBase={`${p.linkId}-propose`}
              initial={p.proposed?.week ?? p.current?.week ?? null}
              slotMinutes={p.current?.slotMinutes ?? data.slotMinutesDefault}
              maxIntervals={data.maxIntervalsPerDay}
              leadDays={data.leadDays}
              sendLabel={tt("sendProposal")}
              onCancel={() => setEditing(false)}
              onSend={async (v) => {
                const ok = done(
                  await proposeSchedule({ workspaceId, linkId: p.linkId, ...v }),
                  tt("proposalSent"),
                );
                if (ok) setEditing(false);
                return ok;
              }}
            />
          ) : (
            <button type="button" className={buttonClass.outline} onClick={() => setEditing(true)}>
              {tt("propose")}
              <span className="sr-only">: {p.doctor.name}</span>
            </button>
          ))}
        <SlotPreviewPanel workspaceId={workspaceId} linkId={p.linkId} side="clinic" />
      </div>
    </Card>
  );
}
