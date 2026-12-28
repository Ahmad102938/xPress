import { SectionHeader } from "@/components/ui/section-header";
import { CalendarCheck, Search, Stethoscope, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";

const steps: { key: "find" | "book" | "consult"; icon: LucideIcon; tone: string }[] = [
  { key: "find", icon: Search, tone: "bg-brand-blue text-white" },
  { key: "book", icon: CalendarCheck, tone: "bg-brand-green text-white" },
  { key: "consult", icon: Stethoscope, tone: "bg-amber text-on-amber" },
];

export function HowItWorks() {
  const t = useTranslations("howItWorks");
  return (
    <section aria-labelledby="how-title" className="panel p-3 md:p-6">
      <SectionHeader id="how-title" title={t("title")} accent="amber" />
      <ol className="grid gap-2 md:grid-cols-3 md:gap-6">
        {steps.map(({ key, icon: Icon, tone }, i) => (
          <li
            key={key}
            className="relative flex items-center gap-3 rounded-lg bg-tint-blue-soft p-3 md:items-start md:p-4"
          >
            <span
              className={`relative flex size-10 shrink-0 items-center justify-center rounded-full shadow-md md:size-12 ${tone}`}
            >
              <Icon aria-hidden="true" className="size-5" />
              <span className="absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full bg-ink text-[13px] font-bold text-white ring-2 ring-panel md:size-6">
                {i + 1}
              </span>
            </span>
            <div>
              <h3 className="text-[15px] font-bold md:text-base">{t(`${key}.title`)}</h3>
              <p className="text-sm text-body">{t(`${key}.body`)}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
