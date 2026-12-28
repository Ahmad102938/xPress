import type { Metadata } from "next";
import { UserRoundCheck } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { AuthFrame, CardIcon } from "@/components/auth-frame";
import { WelcomeForm } from "@/features/auth/components/welcome-form";
import { requireInvited } from "@/features/gate/require-staff";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("welcome");
  return { title: t("metaTitle") };
}

export default async function WelcomePage() {
  await requireInvited();
  const t = await getTranslations("welcome");
  return (
    <AuthFrame footer={false}>
      <CardIcon>
        <UserRoundCheck className="size-7" />
      </CardIcon>
      <h1 className="text-[1.75rem] leading-tight font-extrabold tracking-tight text-ink sm:text-4xl">
        {t("title")}
      </h1>
      <p className="mt-2 text-body">{t("body")}</p>
      <WelcomeForm />
    </AuthFrame>
  );
}
