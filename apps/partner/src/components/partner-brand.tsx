import { Logo } from "@acurexpress/ui";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";

/** Logo + "Partners" pill, linking home. The brand name stays real text.
 * `narrow`: a bar with more controls shows only the symbol on the smallest phones. */
export async function PartnerBrand({ narrow = false }: { narrow?: boolean }) {
  const t = await getTranslations("header");
  return (
    <Link
      href="/"
      className="inline-flex min-h-11 items-center gap-2 rounded-lg focus-visible:ring-2 focus-visible:ring-brand-blue focus-visible:outline-none"
    >
      <Logo className="shrink-0" textClassName={narrow ? "max-[375px]:sr-only" : undefined} />
      <span className="rounded-full bg-tint-blue px-2.5 py-0.5 text-xs font-bold text-deep-blue max-[399px]:sr-only">
        {" "}
        {t("partners")}
      </span>
    </Link>
  );
}
