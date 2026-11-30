import { CircleCheck, Lock } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { isProductionEnv } from "@/lib/site-url";
import { BrandMark } from "./brand-mark";
import { StagingTag } from "./staging-tag";

const FEATURES = ["invite", "audit", "timeout"] as const;

/**
 * Frame for the signed-out and pre-dashboard pages (sign in, welcome, two-step notice, no access).
 * lg+: a brand panel on the left (what staff access means, stated plainly) and the card on the
 * right. Phones: a deep-blue header with short chips, the card overlapping it.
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
    <div className="min-h-dvh lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      {/* Brand panel */}
      <section
        aria-label={t("featuresLabel")}
        className="relative overflow-hidden rounded-b-[2rem] bg-gradient-to-br from-deep-blue via-[#0b3bc4] to-brand-blue px-5 pt-6 pb-16 text-white lg:flex lg:min-h-dvh lg:flex-col lg:rounded-none lg:px-12 lg:py-12 xl:px-16"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 size-[28rem] rounded-full border border-white/10 lg:top-1/3 lg:-right-40 lg:size-[40rem]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-8 bottom-10 hidden size-72 rounded-full border border-dashed border-white/10 lg:block"
        />
        <div className="relative flex items-center gap-3">
          <BrandMark className="size-11 lg:size-14 lg:rounded-2xl" />
          <div className="min-w-0 flex-1">
            <p className="text-lg leading-tight font-bold lg:text-3xl">
              A-CureXpress<span className="lg:hidden"> Admin</span>
              <span className="ml-2 hidden rounded-md bg-white/15 px-2 py-0.5 align-middle text-xs font-semibold tracking-[0.12em] uppercase lg:inline">
                Admin
              </span>
            </p>
            <p className="mt-0.5 text-sm text-sky-100 lg:text-base">{t("tagline")}</p>
          </div>
          {staging && <StagingTag className="lg:hidden" />}
        </div>

        {/* Phones: short chips */}
        <ul className="relative mt-5 flex flex-wrap gap-2 lg:hidden">
          {FEATURES.map((key) => (
            <li
              key={key}
              className="inline-flex items-center gap-1.5 rounded-full bg-white/12 px-3 py-1.5 text-sm font-semibold ring-1 ring-white/15"
            >
              <CircleCheck aria-hidden="true" className="size-4 text-sky-300" />
              {t(`chips.${key}`)}
            </li>
          ))}
        </ul>

        {/* lg+: the full statements */}
        <ul className="relative mt-16 hidden max-w-xl space-y-4 lg:block">
          {FEATURES.map((key) => (
            <li
              key={key}
              className="flex gap-4 rounded-2xl bg-white/[0.08] p-5 ring-1 ring-white/10"
            >
              <span className="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-white/15">
                <CircleCheck aria-hidden="true" className="size-5 text-sky-200" />
              </span>
              <div>
                <p className="font-semibold">{t(`features.${key}.title`)}</p>
                <p className="mt-1 text-sm text-sky-100">{t(`features.${key}.body`)}</p>
              </div>
            </li>
          ))}
        </ul>

        <div className="relative mt-auto hidden items-center justify-between gap-4 pt-12 text-sm text-sky-100 lg:flex">
          {staging ? <StagingTag className="px-3 py-1" /> : <span />}
          <span>{tHeader("company")}</span>
        </div>
      </section>

      {/* Card side */}
      <div className="relative -mt-10 px-4 pb-10 lg:mt-0 lg:flex lg:min-h-dvh lg:flex-col lg:items-center lg:justify-center lg:px-10 lg:py-12">
        <main id="main" className="mx-auto w-full max-w-md">
          <div className="rounded-3xl border border-line bg-panel p-6 shadow-[0_8px_30px_rgb(15_27_51/0.08)] sm:p-8">
            {children}
          </div>
          {footer && (
            <div className="mt-6 space-y-2 text-center text-sm">
              <p className="text-body">{t("trouble")}</p>
              <p className="inline-flex items-center gap-1.5 text-body">
                <Lock aria-hidden="true" className="size-3.5" />
                {t("monitored")}
              </p>
            </div>
          )}
          <p className="mt-6 text-center text-xs text-body lg:hidden">{tHeader("company")}</p>
        </main>
      </div>
    </div>
  );
}

/** The tinted icon tile at the top of an auth card. */
export function CardIcon({ children }: { children: React.ReactNode }) {
  return (
    <span
      aria-hidden="true"
      className="inline-flex size-14 items-center justify-center rounded-2xl bg-tint-blue text-brand-blue"
    >
      {children}
    </span>
  );
}
