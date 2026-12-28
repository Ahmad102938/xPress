"use client";

import { useState } from "react";
import { CalendarDays, Info, UserPlus } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@acurexpress/ui";
import { Link } from "@/i18n/navigation";
import type { RosterDoctor } from "@/portal/data";
import { useNotConnected } from "@/features/portal-shell/not-connected";
import { buttonClass } from "@/features/portal-shell/ui/card";
import { ConfirmDialog } from "@/features/portal-shell/ui/confirm-dialog";
import { EmptyState } from "@/features/portal-shell/ui/empty-state";
import { Field, inputClass } from "@/features/portal-shell/ui/fields";
import { TabPanel, Tabs } from "@/features/portal-shell/ui/tabs";
import { RosterItem } from "./rows";

type Tab = "active" | "pending" | "ended";

/** Clinic doctors (brief §10 Clinic › Doctors). Add and removal are requests to HCQ (notConnected). */
export function DoctorsView({
  roster,
  scheduleHref,
}: {
  roster: RosterDoctor[];
  scheduleHref: string;
}) {
  const t = useTranslations("portal.clinic.doctors");
  const [tab, setTab] = useState<Tab>("active");
  const list = roster.filter((d) => d.link === tab);
  return (
    <div className="mt-3.5 grid grid-cols-[minmax(0,1fr)] gap-4 md:mt-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs
          idBase="docs"
          label={t("tabs")}
          value={tab}
          onChange={setTab}
          tabs={(["active", "pending", "ended"] as const).map((v) => ({
            value: v,
            label: t(v === "active" ? "tabActive" : v === "pending" ? "tabPending" : "tabEnded"),
            count: roster.filter((d) => d.link === v).length,
          }))}
        />
        <AddDoctorDialog />
      </div>
      <p className="flex items-start gap-2 rounded-xl bg-tint-blue-soft p-3 text-sm text-ink ring-1 ring-line">
        <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-brand-blue" />
        {t("verifyNote")}
      </p>
      <TabPanel idBase="docs" value={tab}>
        {list.length === 0 ? (
          <div className="panel bg-panel">
            <EmptyState compact illustration="folder" title={t(`empty.${tab}`)} />
          </div>
        ) : (
          <ul className="grid gap-3">
            {list.map((d) => (
              <li key={d.id}>
                <RosterItem
                  d={d}
                  action={
                    d.link === "active" ? (
                      <div className="flex w-full flex-wrap gap-2 sm:w-auto sm:flex-col">
                        <Link
                          href={`${scheduleHref}#doctor-${d.id}`}
                          className={buttonClass.secondary}
                        >
                          <CalendarDays aria-hidden="true" className="size-4" />
                          {t("viewSchedule")}
                        </Link>
                        <ConfirmDialog
                          trigger={
                            <button type="button" className={buttonClass.outline}>
                              {t("requestRemoval")}
                            </button>
                          }
                          title={t("removalTitle", { name: d.name })}
                          description={t("removalBody")}
                          confirmLabel={t("requestRemoval")}
                          reasonLabel={t("removalReason")}
                        />
                      </div>
                    ) : undefined
                  }
                />
              </li>
            ))}
          </ul>
        )}
      </TabPanel>
    </div>
  );
}

function AddDoctorDialog() {
  const t = useTranslations("portal.clinic.doctors");
  const tUi = useTranslations("portal.ui");
  const notConnected = useNotConnected();
  const [open, setOpen] = useState(false);
  const [v, setV] = useState({ name: "", contact: "", message: "" });
  const [tried, setTried] = useState(false);
  const nameErr = tried && !v.name.trim() ? t("nameRequired") : null;
  const contactErr = tried && !v.contact.trim() ? t("contactRequired") : null;
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) {
          setV({ name: "", contact: "", message: "" });
          setTried(false);
        }
      }}
    >
      <DialogTrigger className={buttonClass.primary}>
        <UserPlus aria-hidden="true" className="size-5" />
        {t("requestAdd")}
      </DialogTrigger>
      <DialogContent closeLabel={tUi("close")} className="max-w-lg">
        <DialogTitle>{t("requestAddTitle")}</DialogTitle>
        <DialogDescription>{t("verifyNote")}</DialogDescription>
        <div className="grid gap-4">
          <Field label={t("doctorName")} required error={nameErr}>
            {({ id, describedBy, invalid }) => (
              <input
                id={id}
                className={inputClass}
                value={v.name}
                aria-invalid={invalid || undefined}
                aria-describedby={describedBy}
                onChange={(e) => setV({ ...v, name: e.target.value })}
              />
            )}
          </Field>
          <Field label={t("contact")} required error={contactErr}>
            {({ id, describedBy, invalid }) => (
              <input
                id={id}
                className={inputClass}
                value={v.contact}
                aria-invalid={invalid || undefined}
                aria-describedby={describedBy}
                onChange={(e) => setV({ ...v, contact: e.target.value })}
              />
            )}
          </Field>
          <Field label={t("message")} optionalLabel={tUi("optional")}>
            {({ id }) => (
              <textarea
                id={id}
                rows={3}
                maxLength={300}
                className={`${inputClass} py-3`}
                value={v.message}
                onChange={(e) => setV({ ...v, message: e.target.value })}
              />
            )}
          </Field>
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={() => setOpen(false)} className={buttonClass.outline}>
            {tUi("cancel")}
          </button>
          <button
            type="button"
            className={buttonClass.primary}
            onClick={() => {
              setTried(true);
              if (!v.name.trim() || !v.contact.trim()) return;
              setOpen(false);
              notConnected();
            }}
          >
            {t("send")}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
