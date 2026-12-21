"use client";

import { useTransition } from "react";
import { Bell, CalendarCheck } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";
import { useRouter } from "@/i18n/navigation";
import { buttonClass } from "@/features/portal-shell/ui/card";
import { markWorkspaceNoticesRead } from "./actions";
import type { WorkspaceNotice } from "./data";

/** C7b-2: booking notices (no patient details: the visit reference and time only). */
export function WorkspaceNotices({
  workspaceId,
  items,
}: {
  workspaceId: string;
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
  if (items.length === 0) return <p className="panel bg-panel p-5 text-body">{t("empty")}</p>;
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
                <span className="font-semibold text-ink">{t(`kinds.${n.kind}`)}</span>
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
