"use client";

import { useTransition } from "react";
import { Bell, CalendarCheck } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";
import { Link, useRouter } from "@/i18n/navigation";
import { buttonClass } from "@/features/portal-shell/ui/card";
import { markWorkspaceNoticesRead } from "./actions";
import type { WorkspaceNotice } from "./data";
import { appointmentHref, normaliseReference, type AppointmentSide } from "./links";

/** C7b-2: booking notices (no patient details: the visit reference and time only). */
export function WorkspaceNotices({
  workspaceId,
  side,
  items,
}: {
  workspaceId: string;
  /** C7c: notices about a visit link to that visit's page on this side. */
  side: AppointmentSide;
  items: WorkspaceNotice[];
}) {
  const t = useTranslations("portal.notices");
  const format = useFormatter();
  const router = useRouter();
  const [pending, start] = useTransition();
  const when = (iso: string | null) =>
    iso
      ? format.dateTime(new Date(iso), {
          dateStyle: "medium",
          timeStyle: "short",
          timeZone: "Asia/Kolkata",
        })
      : "";
  if (items.length === 0)
    return <p className="panel bg-panel p-4 text-body md:p-5">{t("empty")}</p>;
  return (
    <div className="grid gap-3">
      {items.some((n) => n.unread) && (
        <button
          type="button"
          className={cn(buttonClass.outline, "self-start")}
          disabled={pending}
          onClick={() =>
            start(async () => {
              await markWorkspaceNoticesRead({ workspaceId });
              router.refresh();
            })
          }
        >
          {t("markAll")}
        </button>
      )}
      <ul className="panel divide-y divide-line bg-panel">
        {items.map((n) => (
          <li
            key={n.id}
            className={cn("flex gap-3 px-4 py-3.5 sm:px-5", n.unread && "bg-tint-blue-soft")}
          >
            <span
              aria-hidden="true"
              className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-tint-blue text-brand-blue"
            >
              <CalendarCheck className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2">
                {n.kind.startsWith("appointment_") && normaliseReference(n.reference) ? (
                  <Link
                    href={appointmentHref(workspaceId, side, normaliseReference(n.reference)!)}
                    className="font-semibold text-brand-blue underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
                  >
                    {t(`kinds.${n.kind}`)}
                  </Link>
                ) : (
                  <span className="font-semibold text-ink">{t(`kinds.${n.kind}`)}</span>
                )}
                {n.unread && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-brand-blue px-2 py-0.5 text-xs font-semibold text-white">
                    <Bell aria-hidden="true" className="size-3" />
                    {t("unread")}
                  </span>
                )}
              </p>
              <p className="text-sm text-body">
                {[n.reference, n.startsAt ? t("visitAt", { when: when(n.startsAt) }) : null]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              <p className="mt-1 text-xs text-body">{when(n.createdAt)}</p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
