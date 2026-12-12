import { getTranslations } from "next-intl/server";
import { card } from "@/lib/ui";
import { linkList } from "../data";
import { LinksList } from "./links-list";

/** C4: the links of one clinic or doctor, on its admin page. */
export async function PartnerLinks({
  partnerId,
  reasonMinChars,
}: {
  partnerId: string;
  reasonMinChars: number;
}) {
  const t = await getTranslations("links");
  const rows = await linkList(null, partnerId);
  return (
    <section aria-labelledby="partner-links-title" className={card}>
      <h2 id="partner-links-title" className="px-4 pt-4 text-lg font-bold text-ink sm:px-5 sm:pt-5">
        {t("sectionTitle")}
      </h2>
      {"error" in rows ? (
        <p className="p-4 text-sm text-body sm:p-5">{t("loadError")}</p>
      ) : (
        <LinksList links={rows} reasonMinChars={reasonMinChars} />
      )}
    </section>
  );
}
