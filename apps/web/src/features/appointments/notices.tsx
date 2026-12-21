"use client";

import { useTransition } from "react";
import { Bell } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { Button, cn } from "@acurexpress/ui";
import { useRouter } from "@/i18n/navigation";
import { markNoticesRead } from "./actions";
import type { PatientNotice } from "./data";

/** C7b-2: updates about the account's visits (cancelled by the clinic or doctor, or needing attention). */
export function PatientNotices({ items }: { items: PatientNotice[] }) {
  const t = useTranslations("appointments.updates");
  const format = useFormatter();
  const router = useRouter();
  const [pending, start] = useTransition();
  if (items.length === 0) return null;
  const when = (iso: string) =>
    format.dateTime(new Date(iso), {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Asia/Kolkata",
    });
  return (
    <section
      aria-labelledby="appointment-updates"
      className="panel grid gap-2 border border-line p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="appointment-updates" className="flex items-center gap-2 font-bold text-ink">
          <Bell aria-hidden="true" className="size-4 text-brand-blue" />
          {t("title")}
        </h2>
        {items.some((n) => n.unread) && (
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={pending}
            onClick={() =>
              start(async () => {
                await markNoticesRead();
                router.refresh();
              })
            }
          >
            {t("markRead")}
          </Button>
        )}
      </div>
      <ul className="grid gap-2">
        {items.map((n) => (
          <li
            key={n.id}
            className={cn("rounded-md p-3 text-sm", n.unread ? "bg-tint-blue-soft" : "bg-panel")}
          >
            <p className="font-semibold text-ink">
              {t(`kinds.${n.kind}`, {
                doctor: n.doctorName,
                clinic: n.clinicName,
                when: when(n.startsAt),
              })}
            </p>
            <p className="text-body">{t(`next.${n.kind}`)}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
