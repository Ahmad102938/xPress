"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { parseIncompleteKey } from "@acurexpress/core";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
  Button,
  ErrorSummary,
  useFeedback,
} from "@acurexpress/ui";
import { OtpStep } from "@acurexpress/ui/auth";
import { sendSubmitReverifyCode, verifySubmitReverifyCode } from "@/features/auth/actions";
import { submitApplication, withdrawApplication } from "@/features/onboarding/actions";
import { useRouter } from "@/i18n/navigation";

/**
 * Consents, the recent sign-in re-verify (email code to the account's own email), Submit, and
 * Withdraw (docs/specs/partner-t5-screens.md §9). The database re-checks everything.
 */
export function SubmitPanel({
  applicationId,
  businessName,
  agreementVersion,
  listingVersion,
  recentSignIn,
  maskedEmail,
  disabled,
  issues,
}: {
  /** Field-level problems computed on the server (partnerSubmitIssues), each linking to its field. */
  issues: { section: string; message: string; href: string }[];
  applicationId: string;
  businessName: string | null;
  agreementVersion: string;
  listingVersion: string;
  recentSignIn: boolean;
  maskedEmail: string | null;
  disabled: boolean;
}) {
  const t = useTranslations("review");
  const tErrors = useTranslations("errors");
  const tOnb = useTranslations("onboarding.withdraw");
  const tDocs = useTranslations("documents.types");
  const tReverify = useTranslations("auth.reverify");
  const [agree, setAgree] = useState(false);
  const [listing, setListing] = useState(false);
  const [recent, setRecent] = useState(recentSignIn);
  const [codeSent, setCodeSent] = useState(false);
  const [missing, setMissing] = useState<string[]>([]);
  const feedback = useFeedback();
  // Failures that aren't about a field: a toast with the reason (and the code for developers).
  const setError = (key: string | null, raw?: string) => {
    if (!key) return;
    feedback.toast({
      variant: "error",
      title: t("failedTitle"),
      description: key,
      details: raw ? { code: raw } : null,
    });
  };
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  const errorText = (key: string) => {
    const k = key as Parameters<typeof tErrors>[0];
    return tErrors.has(k) ? tErrors(k) : tErrors("unavailable");
  };

  const submit = () =>
    startTransition(async () => {
      setMissing([]);
      const result = await submitApplication({ applicationId, agreementVersion, listingVersion });
      if (result.ok) return router.push("/onboarding/status");
      if (result.error === "incomplete" && "missing" in result) return setMissing(result.missing);
      if (result.error === "reauth_required") setRecent(false);
      if (result.error === "consent_version_mismatch") return window.location.reload();
      if (result.error === "not_editable") return router.push("/onboarding/status");
      setError(errorText(result.error), result.error);
    });

  /** One missing key from the database → the precise field items, or a section/document link. */
  const missingItems = (key: string): { message: string; href: string }[] => {
    const parsed = parseIncompleteKey(key);
    if (parsed.kind === "section") {
      const precise = issues.filter((i) => i.section === parsed.key);
      if (precise.length > 0) return precise;
    }
    const link = missingLink(key);
    return [{ message: link.label, href: link.href }];
  };

  const missingLink = (key: string) => {
    const parsed = parseIncompleteKey(key);
    if (parsed.kind === "pending_uploads")
      return { href: "/onboarding/documents", label: t("pendingUploads") };
    if (parsed.kind === "document" || parsed.kind === "replace") {
      const doc = tDocs.has(parsed.docType as Parameters<typeof tDocs>[0])
        ? tDocs(parsed.docType as Parameters<typeof tDocs>[0])
        : parsed.docType;
      return {
        href: "/onboarding/documents",
        label: parsed.kind === "replace" ? t("replace", { doc }) : doc,
      };
    }
    const section = parsed.key as Parameters<typeof t>[0];
    const name = t.has(`sectionNames.${parsed.key}` as Parameters<typeof t>[0])
      ? t(`sectionNames.${parsed.key}` as Parameters<typeof t>[0])
      : String(section);
    return { href: "/onboarding", label: t("missingSection", { section: name }) };
  };

  return (
    <section className="panel mt-4 p-4 md:mt-6 md:p-6">
      <label className="flex min-h-11 items-start gap-3 text-body">
        <input
          type="checkbox"
          className="mt-1 size-5"
          checked={agree}
          onChange={(e) => setAgree(e.target.checked)}
        />
        <span>
          {t("agreement", { version: agreementVersion })}{" "}
          <a
            href="/legal/partnerAgreement"
            target="_blank"
            rel="noopener"
            className="font-semibold text-brand-blue underline"
          >
            {t("agreementLink")}
          </a>
        </span>
      </label>
      <label className="mt-2 flex min-h-11 items-start gap-3 text-body">
        <input
          type="checkbox"
          className="mt-1 size-5"
          checked={listing}
          onChange={(e) => setListing(e.target.checked)}
        />
        <span>{t("listing", { version: listingVersion })}</span>
      </label>

      {!recent && (
        <div className="mt-3 rounded-md border border-line p-4 md:mt-4">
          <p className="font-semibold text-ink">{t("reverifyNeeded")}</p>
          {!codeSent ? (
            <Button
              type="button"
              variant="outline"
              className="mt-3 min-h-11"
              disabled={pending}
              onClick={() =>
                startTransition(async () => {
                  const result = await sendSubmitReverifyCode();
                  if (result.ok) setCodeSent(true);
                  else setError(errorText(result.error), result.error);
                })
              }
            >
              {tReverify("send")}
            </Button>
          ) : (
            <OtpStep
              maskedDestination={maskedEmail ?? ""}
              pending={pending}
              error={null}
              onVerify={(code) =>
                startTransition(async () => {
                  const result = await verifySubmitReverifyCode({ code });
                  if (result.ok) setRecent(true);
                  else setError(errorText(result.error), result.error);
                })
              }
              onResend={() => startTransition(async () => void (await sendSubmitReverifyCode()))}
            />
          )}
        </div>
      )}
      {recent && !recentSignIn && (
        <p className="mt-3 text-sm text-green-ink" role="status">
          {t("confirmed")}
        </p>
      )}

      {missing.length > 0 ? (
        <ErrorSummary
          className="mt-3 md:mt-4"
          title={t("incompleteTitle")}
          items={missing.flatMap(missingItems)}
        />
      ) : (
        issues.length > 0 && (
          <ErrorSummary
            focusOnShow={false}
            className="mt-3 border-[#f3d8a0] bg-warning-bg text-[#7c3d06] md:mt-4"
            title={t("beforeSubmitTitle")}
            items={issues}
          />
        )
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 md:mt-6">
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button type="button" variant="ghost" className="min-h-11">
              {tOnb("button")}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogTitle>{tOnb("title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {tOnb("body", { business: businessName ?? tOnb("unnamed") })}
            </AlertDialogDescription>
            <div className="mt-3 flex justify-end gap-2 md:mt-4">
              <AlertDialogCancel className="min-h-11">{tOnb("cancel")}</AlertDialogCancel>
              <AlertDialogAction
                className="min-h-11"
                onClick={() =>
                  startTransition(async () => {
                    const result = await withdrawApplication({ applicationId });
                    if (result.ok) router.push("/onboarding/start");
                    else setError(errorText(result.error), result.error);
                  })
                }
              >
                {tOnb("confirm")}
              </AlertDialogAction>
            </div>
          </AlertDialogContent>
        </AlertDialog>
        <Button
          type="button"
          size="lg"
          className="min-h-11"
          disabled={disabled || pending || !agree || !listing || !recent}
          onClick={submit}
        >
          {pending ? t("submitting") : t("submit")}
        </Button>
      </div>
    </section>
  );
}
