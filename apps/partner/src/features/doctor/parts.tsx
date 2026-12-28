import { Building2, MessageSquareLock, Phone, Video } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";
import type { ConsultationRow } from "@/portal/data";
import { Status } from "@/features/portal-shell/ui/status";
import { time12 } from "@/features/portal-shell/ui/time";
import { JoinButton } from "./join-button";

const MODE_ICON = {
  video: Video,
  audio: Phone,
  message: MessageSquareLock,
  offline: Building2,
} as const;

export function ConsultModeChip({ mode }: { mode: ConsultationRow["mode"] }) {
  const t = useTranslations("portal.consultModes");
  const Icon = MODE_ICON[mode];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap",
        mode === "offline" ? "bg-tint-blue text-deep-blue" : "bg-[#e6f7f7] text-[#0b5e5d]",
      )}
    >
      <Icon aria-hidden="true" className="size-3.5" />
      {t(mode)}
    </span>
  );
}

/** One consultation row: time, booking id, mode, patient (first name + initial), status, Join. */
export function ConsultItem({
  c,
  contextName,
  onOpen,
}: {
  c: ConsultationRow;
  contextName?: string;
  onOpen?: React.ReactNode;
}) {
  const ready = c.status === "ready";
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl p-3 ring-1 sm:flex-nowrap",
        ready ? "bg-tint-green/60 ring-[#bbe5c8]" : "bg-tint-blue-soft ring-line",
      )}
    >
      <span
        className={cn(
          "inline-flex min-w-16 shrink-0 flex-col items-center rounded-lg px-2 py-1.5 text-center ring-1 sm:min-w-20",
          ready ? "bg-brand-blue text-white ring-brand-blue" : "bg-panel text-ink ring-line",
        )}
      >
        <span className="text-sm font-bold tabular-nums">
          {time12(c.time).replace(/ (AM|PM)$/, "")}
        </span>
        <span className={cn("text-xs font-semibold", ready ? "text-white/90" : "text-body")}>
          {time12(c.time).slice(-2)}
        </span>
      </span>
      <div className="min-w-0 flex-1 basis-32">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-bold text-ink">{c.patient}</span>
          <span className="text-sm text-body tabular-nums">{c.id}</span>
          <ConsultModeChip mode={c.mode} />
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <Status kind="consult" value={c.status} />
          {contextName && <span className="text-sm text-body">{contextName}</span>}
        </div>
      </div>
      <div className="flex items-center gap-2 empty:hidden max-sm:w-full max-sm:pl-[4.75rem]">
        {c.mode !== "offline" && c.status !== "completed" && <JoinButton joinable={c.joinable} />}
        {onOpen}
      </div>
    </div>
  );
}
