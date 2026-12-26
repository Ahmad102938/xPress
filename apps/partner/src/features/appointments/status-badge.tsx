import { useTranslations } from "next-intl";
import { cn } from "@acurexpress/ui";
import type { PartnerAppointment } from "./data";

/** C7c: one look for a visit's status in rows and on the detail page (text, never colour alone). */
export function StatusBadge({ status }: { status: PartnerAppointment["status"] }) {
  const t = useTranslations("portal.appointments");
  return (
    <span
      className={cn(
        "inline-flex rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap",
        status === "confirmed" && "bg-tint-blue-soft text-deep-blue",
        status === "checked_in" && "bg-tint-blue text-deep-blue",
        status === "completed" && "bg-tint-green text-green-ink",
        status === "no_show" && "bg-warning-bg text-ink",
        status === "cancelled" && "bg-page text-body",
      )}
    >
      {t(`status.${status}`)}
    </span>
  );
}
