import { CircleCheck, Lock, ShieldCheck, Store, Building2, Stethoscope } from "lucide-react";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";

const STEPS = ["account", "business", "documents", "review"] as const;
const BENEFITS = [
  { title: "benefit1", body: "benefit1Body" },
  { title: "benefit2", body: "benefit2Body" },
  { title: "benefit3", body: "benefit3Body" },
] as const;

/**
 * Sign-in pages (/signup, /login): the form card, and beside it why to join and where this step
 * sits in the four-step application. Stacked on phones with the form first.
 */
export async function AuthPage({ title, children }: { title: string; children: ReactNode }) {
  const t = await getTranslations("auth");
  return (
    <div className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)] items-start gap-5 px-4 py-5 sm:px-6 md:gap-8 md:py-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-12">
      <div className="rounded-3xl border border-line bg-panel p-4 shadow-[0_8px_30px_rgb(15_27_51/0.06)] sm:p-8">
        <p className="inline-flex items-center gap-1.5 rounded-full bg-tint-blue px-3 py-1 text-xs font-bold text-deep-blue">
          <ShieldCheck aria-hidden="true" className="size-3.5" />
          {t("badge")}
        </p>
        <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-ink sm:text-3xl md:mt-4">
          {title}
        </h1>
        <p className="mt-2 text-body">{t("separate")}</p>
        <div className="mt-4 md:mt-6">{children}</div>
        <p className="mt-4 flex items-center gap-2 rounded-xl bg-tint-blue-soft px-4 py-3 text-sm text-body md:mt-6">
          <Lock aria-hidden="true" className="size-4 shrink-0 text-green-ink" />
          {t("privacy")}
        </p>
      </div>

      <aside className="rounded-3xl bg-gradient-to-br from-tint-blue to-tint-blue-soft p-4 sm:p-8">
        <div
          aria-hidden="true"
          className="flex items-center justify-center gap-3 rounded-2xl bg-panel p-4 shadow-sm md:p-6"
        >
          {[Store, Building2, Stethoscope].map((Icon, index) => (
            <span
              key={index}
              className="inline-flex size-12 items-center justify-center rounded-xl bg-tint-blue text-brand-blue"
            >
              <Icon className="size-6" />
            </span>
          ))}
          <span className="mx-1 h-0.5 w-8 rounded-full bg-line" />
          <span className="inline-flex size-14 items-center justify-center rounded-2xl border-4 border-brand-blue bg-panel text-brand-green">
            <CircleCheck className="size-7" />
          </span>
        </div>
        <h2 className="mt-5 text-lg font-bold text-ink md:mt-8">{t("benefitsTitle")}</h2>
        <ul className="mt-3 space-y-3 md:mt-4 md:space-y-4">
          {BENEFITS.map(({ title, body }) => (
            <li key={title} className="flex items-start gap-3">
              <CircleCheck aria-hidden="true" className="mt-0.5 size-6 shrink-0 text-brand-green" />
              <div>
                <p className="font-semibold text-ink">{t(title)}</p>
                <p className="text-sm text-body">{t(body)}</p>
              </div>
            </li>
          ))}
        </ul>
        <nav
          aria-label={t("steps.label")}
          className="mt-5 border-t border-line pt-4 md:mt-8 md:pt-6"
        >
          <p className="text-sm font-semibold text-brand-blue">{t("stepNow")}</p>
          <ol className="mt-3 grid grid-cols-4 gap-2 md:mt-4">
            {STEPS.map((step, index) => (
              <li
                key={step}
                aria-current={index === 0 ? "step" : undefined}
                className="flex flex-col items-center gap-2 text-center"
              >
                <span
                  className={
                    index === 0
                      ? "inline-flex size-10 items-center justify-center rounded-full bg-deep-blue font-bold text-white"
                      : "inline-flex size-10 items-center justify-center rounded-full bg-panel font-bold text-body ring-1 ring-line"
                  }
                >
                  {index + 1}
                </span>
                <span
                  className={
                    index === 0
                      ? "text-xs font-semibold text-deep-blue sm:text-sm"
                      : "text-xs text-body sm:text-sm"
                  }
                >
                  {t(`steps.${step}`)}
                </span>
              </li>
            ))}
          </ol>
        </nav>
      </aside>
    </div>
  );
}
