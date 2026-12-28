import type { Metadata } from "next";
import { KeyRound } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { AuthFrame, CardIcon } from "@/components/auth-frame";
import { SignOutButton } from "@/features/auth/components/sign-out-button";
import { loadStaffState } from "@/features/gate/require-staff";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("mfa");
  return { title: t("metaTitle") };
}

/** Shown when staff_mfa_required = 1 and the session is not aal2 (no enrollment screens in A1). */
export default async function MfaRequiredPage() {
  const state = await loadStaffState();
  if (state.state !== "mfa_required") redirect("/");
  const t = await getTranslations("mfa");
  return (
    <AuthFrame>
      <CardIcon>
        <KeyRound className="size-7" />
      </CardIcon>
      <h1 className="text-[1.75rem] leading-tight font-extrabold tracking-tight text-ink sm:text-4xl">
        {t("title")}
      </h1>
      <p className="mt-2 text-body">{t("body")}</p>
      <div className="mt-4 md:mt-6">
        <SignOutButton className="w-full" />
      </div>
    </AuthFrame>
  );
}
