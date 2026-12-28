import { RefreshCw } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { workspaceHref } from "@/portal/nav";

/*
 * Shared bits for the dashboard parts (doctor-home.tsx). UI-R2: the D1 clinic cards that used to live here were
 * replaced by the shared parts with `side="clinic"` (docs/specs/partner-ui-r2-clinic.md §6).
 */

export const ist = { timeZone: "Asia/Kolkata" } as const;

/** §10.4: a card whose read failed says so and offers a reload; the rest of the page is unaffected. */
export async function CardError({ ws }: { ws: string }) {
  const t = await getTranslations("portal.clinicDashboard");
  return (
    <p className="flex flex-wrap items-center gap-x-2 px-4 pb-3.5 text-sm text-body sm:px-5 md:pb-5">
      {t("loadError")}
      <Link
        href={workspaceHref(ws, "")}
        className="inline-flex min-h-11 items-center gap-1 rounded-md text-sm font-semibold text-brand-blue underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
      >
        <RefreshCw aria-hidden="true" className="size-4" />
        {t("retry")}
      </Link>
    </p>
  );
}
