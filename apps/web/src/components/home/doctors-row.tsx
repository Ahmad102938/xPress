import { useTranslations } from "next-intl";
import { DirectoryHomeRow } from "@/features/directory/components/home-row";

/** Real doctors on A-CureXpress near the saved place (docs/specs/listing-l1-public-directory.md §6.4). */
export function DoctorsRow() {
  const t = useTranslations("doctors");
  return (
    <DirectoryHomeRow
      type="independent_doctor"
      id="doctors-title"
      title={t("title")}
      className="panel p-3 md:p-4"
    />
  );
}
