import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { safePartnerReturnPath } from "@acurexpress/core";
import { getAuthMethods } from "@/config/auth-methods";
import { Link } from "@/i18n/navigation";
import { AuthPage } from "./components/auth-page";
import { SignInPanel } from "./components/sign-in-panel";
import { stepUpOptions } from "./actions";

/** Shared body of /signup and /login (they differ only in heading and the link below the form). */
export async function SignInPageBody({
  mode,
  searchParams,
}: {
  mode: "signup" | "login";
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const t = await getTranslations("auth");
  return (
    <AuthPage title={mode === "signup" ? t("signupTitle") : t("loginTitle")}>
      <Suspense>
        <Panel searchParams={searchParams} />
      </Suspense>
      <p className="mt-4 text-sm text-body md:mt-6">
        {mode === "signup" ? t("haveAccount") : t("noAccount")}{" "}
        <Link
          href={mode === "signup" ? "/login" : "/signup"}
          className="font-semibold text-brand-blue underline-offset-4 hover:underline"
        >
          {mode === "signup" ? t("toLogin") : t("toSignup")}
        </Link>
      </p>
    </AuthPage>
  );
}

async function Panel({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const next = safePartnerReturnPath(typeof params.next === "string" ? params.next : undefined);
  const stepUp = params.step === "step_up" ? await stepUpOptions() : undefined;
  return (
    <SignInPanel
      methods={getAuthMethods()}
      next={next === "/" ? "/onboarding" : next}
      stepUp={stepUp}
    />
  );
}
