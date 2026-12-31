import { useFormatter, useTranslations } from "next-intl";
import { useVisitWords } from "@/features/appointments/booking/slot-picker";
import { slotDate } from "@/features/appointments/booking/slots";
import { TIME_FORMAT } from "../clinic/time";
import { dayOffset } from "./model";

/** "3:30 PM today", "10:00 AM tomorrow" or "Thu 31 Dec, 10:00 AM", in IST. */
export function useWhen(now: Date): (iso: string) => string {
  const t = useTranslations("directory.doctor");
  const format = useFormatter();
  const words = useVisitWords();
  return (iso) => {
    const date = new Date(iso);
    const time = format.dateTime(date, TIME_FORMAT);
    const offset = dayOffset(iso, now);
    if (offset === 0) return t("whenToday", { time });
    if (offset === 1) return t("whenTomorrow", { time });
    return t("whenDay", { day: words.day(slotDate(iso)), time });
  };
}

export function useRupees(): (paise: number) => string {
  const format = useFormatter();
  return (paise) =>
    format.number(paise / 100, { style: "currency", currency: "INR", maximumFractionDigits: 0 });
}
