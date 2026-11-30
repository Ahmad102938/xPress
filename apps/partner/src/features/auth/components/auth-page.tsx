import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";

/** Split layout for the sign-in pages: form left, benefit panel right (stacked on mobile). */
export async function AuthPage({ title, children }: { title: string; children: ReactNode }) {
  const t = await getTranslations("auth");
  return (
    <div className="mx-auto grid max-w-5xl gap-8 px-4 py-10 md:grid-cols-2 md:py-16">
      <div className="panel p-6">
        <h1 className="text-2xl font-extrabold text-ink">{title}</h1>
        <p className="mt-2 text-sm text-body">{t("separate")}</p>
        <div className="mt-6">{children}</div>
      </div>
      <aside className="rounded-lg bg-tint-blue p-6">
        <h2 className="text-lg font-bold text-ink">{t("benefitsTitle")}</h2>
        <ul className="mt-3 list-disc space-y-2 pl-5 text-body">
          <li>{t("benefit1")}</li>
          <li>{t("benefit2")}</li>
          <li>{t("benefit3")}</li>
        </ul>
      </aside>
    </div>
  );
}
