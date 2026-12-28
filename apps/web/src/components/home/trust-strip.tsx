import { Building2, Lock, MapPinned, ShieldCheck, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { TrustStat } from "@/components/brand/trust-stat";
import { trustStats, type TrustStatKey } from "@/lib/mock";

const tones: Record<TrustStatKey, "blue" | "green" | "amber" | "navy"> = {
  verifiedDoctors: "blue",
  listedClinics: "green",
  pilotDistricts: "amber",
  privacy: "navy",
};

const icons: Record<TrustStatKey, LucideIcon> = {
  verifiedDoctors: ShieldCheck,
  listedClinics: Building2,
  pilotDistricts: MapPinned,
  privacy: Lock,
};

export function TrustStrip() {
  const t = useTranslations("trust");
  const hasPlaceholders = trustStats.some((stat) => stat.isPlaceholder);

  return (
    <section aria-labelledby="trust-title" className="rounded-xl bg-tint-blue p-3 md:p-4 md:px-6">
      <h2 id="trust-title" className="sr-only">
        {t("label")}
      </h2>
      <ul className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
        {trustStats.map((stat) => (
          <li key={stat.key}>
            <TrustStat
              icon={icons[stat.key]}
              tone={tones[stat.key]}
              value={stat.value}
              label={t(stat.key)}
              detail={stat.key === "privacy" ? t("privacyDetail") : undefined}
              isPlaceholder={stat.isPlaceholder}
            />
          </li>
        ))}
      </ul>
      {hasPlaceholders && (
        <p className="mt-2.5 text-[13px] text-body md:mt-3">{t("placeholderNote")}</p>
      )}
    </section>
  );
}
