"use client";

import type { ComponentProps } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@acurexpress/ui";
import { cardClass } from "@/features/directory/clinic/chips";
import { DoctorAvatar } from "@/features/directory/clinic/doctor-avatar";
import { Link } from "@/i18n/navigation";
import { useVisitTime } from "./visit-summary";

/**
 * Signed out: who the visit is with, and the way in. Free times are not shown here. A day and time already chosen
 * come back in the address after sign-in, where they are checked again.
 */
export function SignInCard({
  doctor,
  clinic,
  startsAt,
  login,
}: {
  doctor: string;
  clinic: string;
  startsAt: string | null;
  login: ComponentProps<typeof Link>["href"];
}) {
  const t = useTranslations("booking");
  const when = useVisitTime();
  return (
    <section aria-labelledby="booking-sign-in" className={`${cardClass} max-w-2xl p-4 md:p-6`}>
      <div className="flex items-center gap-3 border-b border-line pb-3 md:pb-4">
        <DoctorAvatar name={doctor} className="size-12" />
        <div className="min-w-0">
          <p className="font-semibold break-words text-ink">{doctor}</p>
          <p className="text-[15px] break-words text-body">{clinic}</p>
        </div>
      </div>
      <h2
        id="booking-sign-in"
        className="mt-3 text-base leading-6 font-bold text-ink md:mt-4 md:text-lg"
      >
        {t("signInTitle")}
      </h2>
      <p className="mt-1 text-body">{t("signInBody")}</p>
      {startsAt && (
        <p className="mt-3 rounded-lg bg-tint-blue px-3 py-2.5 text-[15px] text-ink">
          {t("signInKept", { when: when(startsAt) })}
        </p>
      )}
      <Button asChild size="lg" className="mt-3 w-full sm:w-auto md:mt-4">
        <Link href={login}>{t("signIn")}</Link>
      </Button>
    </section>
  );
}
