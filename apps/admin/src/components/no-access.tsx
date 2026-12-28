import Link from "next/link";
import { Lock } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { SignOutButton } from "@/features/auth/components/sign-out-button";
import { secondaryButton } from "@/lib/ui";
import { AuthFrame, CardIcon } from "./auth-frame";

/** The same generic page for every "no access" case (S3): not staff, deactivated, no permission. */
export async function NoAccess() {
  const t = await getTranslations("noAccess");
  return (
    <AuthFrame>
      <CardIcon>
        <Lock className="size-7" />
      </CardIcon>
      <h1 className="text-[1.75rem] leading-tight font-extrabold tracking-tight text-ink sm:text-4xl">
        {t("title")}
      </h1>
      <p className="mt-2 text-body">{t("body")}</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 md:mt-6">
        <Link href="/" className={secondaryButton}>
          {t("home")}
        </Link>
        <SignOutButton />
      </div>
    </AuthFrame>
  );
}
