import { ShieldCheck } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { isProductionEnv } from "@/lib/site-url";

/** Deep blue bar with the product name and, outside production, the amber Staging tag (§9.6). */
export async function TopBar({ children }: { children?: React.ReactNode }) {
  const t = await getTranslations("header");
  return (
    <header className="bg-deep-blue text-white">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-center gap-3">
          <ShieldCheck aria-hidden="true" className="size-5" />
          <span className="text-base font-bold">{t("product")}</span>
          {!isProductionEnv() && (
            <span className="rounded-full bg-amber px-2.5 py-0.5 text-xs font-bold text-on-amber">
              {t("staging")}
            </span>
          )}
        </div>
        {children}
      </div>
    </header>
  );
}
