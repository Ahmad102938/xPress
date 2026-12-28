import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AuthFrame } from "@/components/auth-frame";
import { isEmailSignInEnabled } from "@/config/auth-methods";
import { LoginPanel } from "@/features/auth/components/login-panel";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("login");
  return { title: t("metaTitle") };
}

/** Staff sign-in. There is no sign-up page: access is by invitation only (S3). */
export default async function LoginPage() {
  const t = await getTranslations("login");
  return (
    <AuthFrame>
      {isEmailSignInEnabled() ? (
        <LoginPanel />
      ) : (
        <>
          <h1 className="text-[1.75rem] leading-tight font-extrabold tracking-tight text-ink sm:text-4xl">
            {t("title")}
          </h1>
          <p className="mt-2 text-body">{t("unavailable")}</p>
        </>
      )}
    </AuthFrame>
  );
}
