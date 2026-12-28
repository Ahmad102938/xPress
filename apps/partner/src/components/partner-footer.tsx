import { Logo } from "@acurexpress/ui";
import { getTranslations } from "next-intl/server";
import { company, displayValue } from "@/config/company";
import { Link } from "@/i18n/navigation";

/** Legal links and the partner support contact (TODO_HCQ values hidden in production). */
export async function PartnerFooter() {
  const t = await getTranslations("footer");
  const email = displayValue(company.partnerSupport.email);
  const phone = displayValue(company.partnerSupport.phone);
  return (
    <footer className="border-t border-line bg-panel">
      <div className="mx-auto grid max-w-7xl gap-5 px-4 py-6 text-sm sm:px-6 md:grid-cols-[minmax(0,1fr)_auto] md:gap-8 md:py-10">
        <div>
          <Logo />
          <h2 className="mt-3 font-semibold text-ink md:mt-4">{t("support")}</h2>
          {email || phone ? (
            <p className="mt-1 text-body">
              {email}
              {email && phone ? " · " : ""}
              {phone}
            </p>
          ) : (
            <p className="mt-1 text-body">{t("pending")}</p>
          )}
        </div>
        <nav aria-label={t("legal")}>
          <ul className="flex flex-wrap gap-x-6 gap-y-1">
            {(["terms", "privacy", "partnerAgreement"] as const).map((slug) => (
              <li key={slug}>
                <Link
                  href={`/legal/${slug}`}
                  className="inline-flex min-h-11 items-center text-body underline-offset-4 hover:text-ink hover:underline"
                >
                  {t(slug)}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
      <p className="border-t border-line px-4 py-4 text-center text-xs text-body">
        {t("copyright", { company: company.legalName })}
      </p>
    </footer>
  );
}
