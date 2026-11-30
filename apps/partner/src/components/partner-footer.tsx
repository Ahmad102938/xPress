import { getTranslations } from "next-intl/server";
import { company, displayValue } from "@/config/company";
import { Link } from "@/i18n/navigation";

/** Legal placeholders and the partner support contact (TODO_HCQ values hidden in production). */
export async function PartnerFooter() {
  const t = await getTranslations("footer");
  const email = displayValue(company.partnerSupport.email);
  const phone = displayValue(company.partnerSupport.phone);
  return (
    <footer className="mt-16 border-t border-line bg-panel">
      <div className="mx-auto grid max-w-7xl gap-6 px-4 py-8 text-sm md:grid-cols-2">
        <nav aria-label={t("support")}>
          <ul className="flex flex-wrap gap-x-4 gap-y-2">
            {(["terms", "privacy", "partnerAgreement"] as const).map((slug) => (
              <li key={slug}>
                <Link
                  href={`/legal/${slug}`}
                  className="inline-flex min-h-11 items-center text-body underline-offset-4 hover:underline"
                >
                  {t(slug)}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div>
          <h2 className="font-semibold text-ink">{t("support")}</h2>
          {email || phone ? (
            <p className="mt-1 text-body">
              {email}
              {email && phone ? " · " : ""}
              {phone}
            </p>
          ) : (
            <p className="mt-1 text-body">{t("pending")}</p>
          )}
          <p className="mt-4 text-muted">{t("copyright", { company: company.legalName })}</p>
        </div>
      </div>
    </footer>
  );
}
