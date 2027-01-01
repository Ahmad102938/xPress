"use client";

import { useState } from "react";
import { Building2, CalendarOff, Video } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { workspaceHref } from "@/portal/nav";
import { todayIso } from "@/features/portal-shell/format";
import { Card, buttonClass, nameLink } from "@/features/portal-shell/ui/card";
import { ConfirmDialog } from "@/features/portal-shell/ui/confirm-dialog";
import { Field, inputClass } from "@/features/portal-shell/ui/fields";
import { addLeave, removeLeave, respondSchedule, saveOnlineSchedule } from "./actions";
import type { DoctorTimings, LinkPlace } from "./data";
import { FeeField, SlotPreviewPanel } from "./fee-slots";
import { VersionBlock, WeekForm, useTimingDone } from "./week-parts";

/**
 * C5a (docs/specs/clinic-c5a-doctor-timings.md §5, §7): the doctor's online timings, each clinic's timings
 * (accept or decline a proposal) and leave days.
 */
export function DoctorTimingsView({
  workspaceId,
  data,
}: {
  workspaceId: string;
  data: DoctorTimings;
}) {
  const tt = useTranslations("portal.timings");
  const done = useTimingDone();
  const [editing, setEditing] = useState(false);
  const o = data.online;
  return (
    <div className="mt-3.5 grid gap-3.5 md:mt-5 md:gap-5 lg:grid-cols-12">
      <div className="grid min-w-0 content-start gap-3.5 md:gap-5 lg:col-span-8">
        <Card title={tt("onlineTitle")} icon={Video}>
          <div className="grid gap-3">
            {!o.modeOffered ? (
              <p className="text-body">{tt("onlineNotOffered")}</p>
            ) : (
              <>
                {o.current ? (
                  <VersionBlock label={tt("current")} version={o.current} />
                ) : (
                  <p className="text-body">{tt("noOnline")}</p>
                )}
                {o.upcoming.map((v) => (
                  <VersionBlock key={v.id} label={tt("upcoming")} version={v} />
                ))}
                {editing ? (
                  <WeekForm
                    idBase={`${workspaceId}-online`}
                    initial={o.current?.week ?? null}
                    slotMinutes={o.current?.slotMinutes ?? data.slotMinutesDefault}
                    maxIntervals={data.maxIntervalsPerDay}
                    leadDays={data.leadDays}
                    sendLabel={tt("saveOnline")}
                    onCancel={() => setEditing(false)}
                    onSend={async (v) => {
                      const ok = done(
                        await saveOnlineSchedule({ workspaceId, ...v }),
                        tt("savedOnline"),
                      );
                      if (ok) setEditing(false);
                      return ok;
                    }}
                  />
                ) : (
                  <button
                    type="button"
                    className={buttonClass.outline}
                    onClick={() => setEditing(true)}
                  >
                    {tt("editOnline")}
                  </button>
                )}
                <FeeField
                  workspaceId={workspaceId}
                  linkId={null}
                  feePaise={o.feePaise}
                  outside={o.feeOutsideLimits}
                  limits={data.feeLimits}
                />
                <SlotPreviewPanel workspaceId={workspaceId} linkId={null} side="doctor" />
              </>
            )}
          </div>
        </Card>
        {data.clinics.length === 0 ? (
          <Card title={tt("clinicsTitle")} icon={Building2}>
            <p className="text-body">{tt("noClinics")}</p>
          </Card>
        ) : (
          data.clinics.map((c) => (
            <ClinicCard
              key={c.linkId}
              workspaceId={workspaceId}
              place={c}
              limits={data.feeLimits}
            />
          ))
        )}
      </div>
      <div className="grid min-w-0 content-start gap-3.5 md:gap-5 lg:col-span-4">
        <LeaveCard workspaceId={workspaceId} leave={data.leave} />
      </div>
    </div>
  );
}

function ClinicCard({
  workspaceId,
  place,
  limits,
}: {
  workspaceId: string;
  place: LinkPlace;
  limits: { min: number; max: number };
}) {
  const tt = useTranslations("portal.timings");
  const done = useTimingDone();
  const p = place;
  return (
    <Card
      title={
        <Link href={workspaceHref(workspaceId, "doctor/clinics")} className={nameLink}>
          {p.clinic.name}
        </Link>
      }
      icon={Building2}
      description={p.clinic.reference}
    >
      <div className="grid gap-3">
        {!p.modeOffered && <p className="text-sm text-ink">{tt("clinicNotOffered")}</p>}
        {p.outsideClinicHours && <p className="text-sm text-ink">{tt("outsideHoursFlag")}</p>}
        {!p.live && <p className="text-sm text-ink">{tt("notBookable")}</p>}
        {p.current ? (
          <VersionBlock label={tt("current")} version={p.current} />
        ) : (
          <p className="text-sm text-body">{tt("noClinicTimings")}</p>
        )}
        {p.upcoming.map((v) => (
          <VersionBlock key={v.id} label={tt("upcoming")} version={v} />
        ))}
        {p.proposed && (
          <VersionBlock label={tt("proposedByClinic")} version={p.proposed}>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={buttonClass.primary}
                onClick={async () =>
                  done(
                    await respondSchedule({
                      workspaceId,
                      versionId: p.proposed!.id,
                      accept: true,
                      reason: "",
                    }),
                    tt("accepted"),
                  )
                }
              >
                {tt("accept")}
                <span className="sr-only">: {p.clinic.name}</span>
              </button>
              <ConfirmDialog
                trigger={
                  <button type="button" className={buttonClass.outline}>
                    {tt("decline")}
                    <span className="sr-only">: {p.clinic.name}</span>
                  </button>
                }
                title={tt("declineTitle")}
                description={tt("declineBody")}
                confirmLabel={tt("decline")}
                reasonLabel={tt("reasonLabel")}
                onConfirm={async (reason) =>
                  done(
                    await respondSchedule({
                      workspaceId,
                      versionId: p.proposed!.id,
                      accept: false,
                      reason,
                    }),
                    tt("declined"),
                  )
                }
              />
            </div>
          </VersionBlock>
        )}
        {p.visitsOff && <p className="text-sm text-ink">{tt("visitsOffByClinic")}</p>}
        {p.modeOffered && (
          <FeeField
            workspaceId={workspaceId}
            linkId={p.linkId}
            feePaise={p.feePaise}
            outside={p.feeOutsideLimits}
            limits={limits}
          />
        )}
        <SlotPreviewPanel workspaceId={workspaceId} linkId={p.linkId} side="doctor" />
      </div>
    </Card>
  );
}

function LeaveCard({ workspaceId, leave }: { workspaceId: string; leave: DoctorTimings["leave"] }) {
  const tt = useTranslations("portal.timings");
  const format = useFormatter();
  const done = useTimingDone();
  const today = todayIso();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const date = (v: string) => format.dateTime(new Date(v), { dateStyle: "medium" });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!from || !to || from < today || to < from) return setError(tt("leaveInvalid"));
    setError(null);
    setBusy(true);
    try {
      if (done(await addLeave({ workspaceId, startsOn: from, endsOn: to }), tt("leaveAdded"))) {
        setFrom("");
        setTo("");
      }
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title={tt("leaveTitle")} icon={CalendarOff} description={tt("leaveIntro")}>
      <div className="grid gap-3">
        {leave.length === 0 ? (
          <p className="text-sm text-body">{tt("noLeave")}</p>
        ) : (
          <ul className="grid gap-2">
            {leave.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="text-ink">
                  {l.startsOn === l.endsOn
                    ? date(l.startsOn)
                    : `${date(l.startsOn)} – ${date(l.endsOn)}`}
                </span>
                <button
                  type="button"
                  className={buttonClass.outline}
                  onClick={async () =>
                    done(await removeLeave({ workspaceId, id: l.id }), tt("leaveRemoved"))
                  }
                >
                  {tt("removeLeave")}
                  <span className="sr-only">: {date(l.startsOn)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <form noValidate onSubmit={submit} className="grid gap-3">
          <Field label={tt("leaveFrom")} required error={error}>
            {({ id, describedBy, invalid }) => (
              <input
                id={id}
                type="date"
                min={today}
                className={inputClass}
                value={from}
                aria-invalid={invalid || undefined}
                aria-describedby={describedBy}
                onChange={(e) => {
                  setFrom(e.target.value);
                  if (!to || to < e.target.value) setTo(e.target.value);
                }}
              />
            )}
          </Field>
          <Field label={tt("leaveTo")} required>
            {({ id, describedBy }) => (
              <input
                id={id}
                type="date"
                min={from || today}
                className={inputClass}
                value={to}
                aria-describedby={describedBy}
                onChange={(e) => setTo(e.target.value)}
              />
            )}
          </Field>
          <button type="submit" className={buttonClass.primary} disabled={busy}>
            {tt("addLeave")}
          </button>
        </form>
      </div>
    </Card>
  );
}
