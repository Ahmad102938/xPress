import { ClipboardList, Lock, Timer, UserRoundCheck } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { cn, Rings } from "@acurexpress/ui";
import { isProductionEnv } from "@/lib/site-url";
import { BrandMark } from "./brand-mark";
import { StagingTag } from "./staging-tag";

const FEATURES = [
  { key: "invite", icon: UserRoundCheck },
  { key: "audit", icon: ClipboardList },
  { key: "timeout", icon: Timer },
] as const;

/**
 * Frame for the signed-out and pre-dashboard pages (sign in, welcome, two-step notice, no access).
 * It always fills the screen. Phones and tablets: the brand panel takes the spare height and the
 * form is a full-width sheet at the bottom. lg+: brand panel on the left, form panel on the right.
 * The three access rules sit on the dashed route used on the partner site.
 * Every statement here is true of the current product: no certifications are claimed.
 */
export async function AuthFrame({
  children,
  footer = true,
}: {
  children: React.ReactNode;
  footer?: boolean;
}) {
  const t = await getTranslations("login");
  const tHeader = await getTranslations("header");
  const staging = !isProductionEnv();
  return (
    <div className="flex min-h-dvh flex-col bg-panel lg:grid lg:grid-cols-2">
      {/* Brand panel */}
      <section
        aria-label={t("featuresLabel")}
        className="relative flex flex-1 flex-col overflow-hidden bg-gradient-to-br from-deep-blue via-[#0b3bc4] to-brand-blue px-4 pt-3.5 pb-14 text-white sm:px-10 sm:pt-8 lg:px-12 lg:py-10 xl:px-16"
      >
        <Rings />
        <div className="relative flex items-center gap-2.5 sm:gap-3">
          <BrandMark className="size-11 lg:size-12" />
          <p className="min-w-0 flex-1 text-base leading-tight font-bold sm:text-lg lg:text-xl">
            <span className="whitespace-nowrap">A-CureXpress</span> Admin
          </p>
          {staging && <StagingTag />}
        </div>

        <div className="relative my-auto pt-4 md:pt-6 lg:py-10">
          {/* Shown when the screen has the height for it, and always on desktop. */}
          <p className="mb-5 hidden max-w-md text-[2rem] leading-[1.15] font-extrabold tracking-tight text-balance sm:text-[2.75rem] md:mb-9 lg:mb-12 lg:block xl:text-5xl [@media(min-height:860px)]:block">
            {t("tagline")}
          </p>

          {/* Phones and tablets: three stops across. Desktop: down the panel, with the details. */}
          <ul className="grid grid-cols-3 gap-2 lg:grid-cols-1 lg:gap-0">
            {FEATURES.map(({ key, icon: Icon }, index) => {
              const last = index === FEATURES.length - 1;
              return (
                <li
                  key={key}
                  className="relative flex flex-col items-center text-center lg:flex-row lg:items-start lg:gap-5 lg:pb-9 lg:text-left lg:last:pb-0"
                >
                  {!last && (
                    <span
                      aria-hidden="true"
                      className="absolute top-6 left-[calc(50%+1.5rem)] w-[calc(100%-2.5rem)] border-t-2 border-dashed border-white/45 lg:top-14 lg:bottom-0 lg:left-7 lg:-ml-px lg:block lg:w-0 lg:border-t-0 lg:border-l-2"
                    />
                  )}
                  <span
                    aria-hidden="true"
                    className="relative inline-flex size-12 shrink-0 items-center justify-center rounded-2xl bg-white text-deep-blue shadow-lg lg:inline-flex lg:size-14"
                  >
                    <Icon className="size-5.5 lg:size-6" />
                  </span>
                  <p className="mt-2.5 text-[13px] leading-snug font-semibold sm:text-base lg:hidden">
                    {t(`chips.${key}`)}
                  </p>
                  <div className="hidden pt-1 lg:block">
                    <p className="text-lg font-bold">{t(`features.${key}.title`)}</p>
                    <p className="mt-1 max-w-sm text-pretty text-white/90">
                      {t(`features.${key}.body`)}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <p className="relative hidden text-sm text-white/90 lg:block">{tHeader("company")}</p>
      </section>

      {/* Form panel: a bottom sheet on phones and tablets, the right half on desktop */}
      <div className="relative -mt-7 flex flex-col rounded-t-[1.75rem] bg-panel px-4 pt-7 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-10 sm:pt-10 lg:mt-0 lg:min-h-dvh lg:rounded-none lg:px-12 lg:py-10">
        <main id="main" className="mx-auto w-full max-w-md lg:my-auto">
          {children}
        </main>
        <div
          className={cn(
            "mx-auto mt-7 w-full max-w-md space-y-2 text-sm text-body",
            footer ? "border-t border-line pt-3.5 md:pt-5" : "lg:hidden",
          )}
        >
          {footer && (
            <>
              <p>{t("trouble")}</p>
              <p className="flex items-start gap-1.5">
                <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                {t("monitored")}
              </p>
            </>
          )}
          <p className="text-xs lg:hidden">{tHeader("company")}</p>
        </div>
      </div>
    </div>
  );
}

/** The tinted icon tile at the top of an auth card. */
export function CardIcon({ children }: { children: React.ReactNode }) {
  return (
    <span
      aria-hidden="true"
      className="mb-3.5 inline-flex size-14 items-center justify-center rounded-2xl bg-tint-blue text-brand-blue md:mb-5"
    >
      {children}
    </span>
  );
}
