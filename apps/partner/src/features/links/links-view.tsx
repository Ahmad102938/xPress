"use client";

import { useState } from "react";
import { ExternalLink, Link2, UserPlus } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useFeedback } from "@acurexpress/ui";
import { useRouter } from "@/i18n/navigation";
import { Card, buttonClass, nameLink } from "@/features/portal-shell/ui/card";
import { ConfirmDialog } from "@/features/portal-shell/ui/confirm-dialog";
import { Field, inputClass } from "@/features/portal-shell/ui/fields";
import { StatusBadge, type Tone } from "@/features/portal-shell/ui/status-badge";
import type { ShopActionResult } from "@/features/shop/result";
import {
  endLink,
  requestClinicLink,
  requestDoctorLink,
  respondLink,
  withdrawLink,
} from "./actions";
import type { LinkState, PartnerLink, PartnerLinks } from "./data";

const patientSite = process.env.NEXT_PUBLIC_PATIENT_URL?.trim().replace(/\/+$/, "");
const TONE: Record<LinkState, Tone> = {
  pending_party: "info",
  pending_hcq: "info",
  active: "success",
  declined: "neutral",
  withdrawn: "neutral",
  rejected: "danger",
  ended: "neutral",
  expired: "neutral",
};

/**
 * C4 (docs/specs/clinic-c4-doctor-links.md §6, §8): a clinic's doctors or a doctor's clinics. Ask to link,
 * answer incoming requests, withdraw our own, end an active link; past links stay listed.
 */
export function LinksView({
  workspaceId,
  data,
  bookingOpen = false,
}: {
  workspaceId: string;
  data: PartnerLinks;
  /** BP0a B1: HCQ's booking switch (server-read, per request). */
  bookingOpen?: boolean;
}) {
  const t = useTranslations("portal.links");
  const tErr = useTranslations("portal.shop.errors");
  const format = useFormatter();
  const router = useRouter();
  const { toast } = useFeedback();
  const s = data.side;

  const done = (result: ShopActionResult, success: string): boolean => {
    if (!result.ok) {
      const key = result.error === "not_found" ? `notFound.${s}` : null;
      toast({
        variant: "error",
        title: t("errorTitle"),
        description: key
          ? t(key as never)
          : tErr.has(result.error as never)
            ? tErr(result.error as never)
            : tErr("unavailable"),
      });
      return false;
    }
    toast({ variant: "success", title: success });
    router.refresh();
    return true;
  };

  const incoming = data.links.filter((l) => l.state === "pending_party" && !l.sentByUs);
  const sent = data.links.filter(
    (l) => (l.state === "pending_party" && l.sentByUs) || l.state === "pending_hcq",
  );
  const active = data.links.filter((l) => l.state === "active");
  const past = data.links.filter(
    (l) => !["pending_party", "pending_hcq", "active"].includes(l.state),
  );
  const date = (v: string | null) =>
    v ? format.dateTime(new Date(v), { dateStyle: "medium" }) : "";

  const row = (l: PartnerLink, actions?: React.ReactNode) => (
    <li key={l.id} className="grid gap-2 py-3">
      <div className="flex flex-wrap items-center gap-2">
        {
          // The public page exists for an active link's other side; it opens beside the workspace.
          l.state === "active" && patientSite ? (
            <p className="min-w-0 font-semibold [overflow-wrap:anywhere]">
              <a
                href={`${patientSite}/${s === "clinic" ? "doctors" : "clinics"}/${encodeURIComponent(l.other.reference)}`}
                target="_blank"
                rel="noopener noreferrer"
                className={nameLink}
              >
                {l.other.name}
                <ExternalLink aria-hidden="true" className="ml-1 inline size-4 align-[-2px]" />
                <span className="sr-only"> {t("publicPage")}</span>
              </a>
            </p>
          ) : (
            <p className="min-w-0 font-semibold [overflow-wrap:anywhere] text-ink">
              {l.other.name}
            </p>
          )
        }
        <StatusBadge tone={TONE[l.state]} label={t(`states.${l.state}`)} />
      </div>
      <p className="text-sm text-body">
        {[l.other.reference, l.other.detail].filter(Boolean).join(" · ")}
      </p>
      {l.state === "active" && (
        <p className="text-sm text-ink">
          {bookingOpen && l.canTakeBookings
            ? t("bookableNow")
            : l.bookable
              ? t("bookable")
              : t("notBookable")}
        </p>
      )}
      {l.state === "rejected" && l.decisionReason && (
        <p className="text-sm text-ink">{t("hcqReason", { reason: l.decisionReason })}</p>
      )}
      {l.state === "ended" && (
        <p className="text-sm text-body">
          {t(`endedBy.${l.endedSide ?? "hcq"}`, { date: date(l.endedAt) })}
          {l.endReason ? ` ${t("endReason", { reason: l.endReason })}` : ""}
        </p>
      )}
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </li>
  );

  const section = (
    title: string,
    items: PartnerLink[],
    render: (l: PartnerLink) => React.ReactNode,
  ) =>
    items.length > 0 && (
      <section className="grid gap-1">
        <h3 className="text-sm font-bold text-ink">{title}</h3>
        <ul className="divide-y divide-line">{items.map(render)}</ul>
      </section>
    );

  return (
    <div className="grid gap-3.5 md:gap-5 lg:grid-cols-12">
      <div className="grid min-w-0 content-start gap-3.5 md:gap-5 lg:col-span-8">
        <Card title={t(`title.${s}`)} icon={Link2}>
          <div className="grid gap-4">
            {data.links.length === 0 && <p className="text-body">{t(`empty.${s}`)}</p>}
            {section(t("incoming"), incoming, (l) =>
              row(
                l,
                <>
                  <button
                    type="button"
                    className={buttonClass.primary}
                    onClick={async () =>
                      done(
                        await respondLink({ workspaceId, id: l.id, accept: true }),
                        t("accepted"),
                      )
                    }
                  >
                    {t("accept")}
                    <span className="sr-only">: {l.other.name}</span>
                  </button>
                  <ConfirmDialog
                    trigger={
                      <button type="button" className={buttonClass.outline}>
                        {t("decline")}
                        <span className="sr-only">: {l.other.name}</span>
                      </button>
                    }
                    title={t("declineTitle")}
                    description={t("declineBody")}
                    confirmLabel={t("decline")}
                    onConfirm={async () =>
                      done(
                        await respondLink({ workspaceId, id: l.id, accept: false }),
                        t("declined"),
                      )
                    }
                  />
                </>,
              ),
            )}
            {section(t("sent"), sent, (l) =>
              row(
                l,
                <ConfirmDialog
                  trigger={
                    <button type="button" className={buttonClass.outline}>
                      {t("withdraw")}
                      <span className="sr-only">: {l.other.name}</span>
                    </button>
                  }
                  title={t("withdrawTitle")}
                  description={t("withdrawBody")}
                  confirmLabel={t("withdraw")}
                  onConfirm={async () =>
                    done(await withdrawLink({ workspaceId, id: l.id }), t("withdrawn"))
                  }
                />,
              ),
            )}
            {section(t(`active.${s}`), active, (l) =>
              row(
                l,
                <ConfirmDialog
                  trigger={
                    <button type="button" className={buttonClass.outline}>
                      {t("end")}
                      <span className="sr-only">: {l.other.name}</span>
                    </button>
                  }
                  title={t("endTitle")}
                  description={t("endBody")}
                  confirmLabel={t("end")}
                  reasonLabel={t("endReasonLabel")}
                  onConfirm={async (reason) =>
                    done(await endLink({ workspaceId, id: l.id, reason }), t("ended"))
                  }
                />,
              ),
            )}
            {section(t("past"), past, (l) => row(l))}
          </div>
        </Card>
      </div>
      <div className="grid min-w-0 content-start gap-3.5 md:gap-5 lg:col-span-4">
        <RequestCard workspaceId={workspaceId} side={s} onDone={done} />
      </div>
    </div>
  );
}

function RequestCard({
  workspaceId,
  side,
  onDone,
}: {
  workspaceId: string;
  side: "clinic" | "doctor";
  onDone: (r: ShopActionResult, success: string) => boolean;
}) {
  const t = useTranslations("portal.links");
  const [reference, setReference] = useState("");
  const [registration, setRegistration] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const prefix = side === "clinic" ? "DOC" : "CLN";
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    const ref = reference.trim().toUpperCase();
    if (!new RegExp(`^${prefix}-[A-Z0-9]{4,12}$`).test(ref))
      next.reference = t(`referenceInvalid.${side}`);
    const reg = registration.replace(/\s/g, "");
    if (side === "clinic" && (reg.length < 3 || reg.length > 60))
      next.registration = t("registrationInvalid");
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    try {
      const result =
        side === "clinic"
          ? await requestDoctorLink({
              workspaceId,
              doctorReference: ref,
              registrationNumber: registration,
            })
          : await requestClinicLink({ workspaceId, clinicReference: ref });
      if (onDone(result, t("requested"))) {
        setReference("");
        setRegistration("");
      }
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title={t(`requestTitle.${side}`)} icon={UserPlus} description={t(`requestIntro.${side}`)}>
      <form noValidate onSubmit={submit} className="grid gap-3">
        <Field
          label={t(`reference.${side}`)}
          hint={t(`referenceHint.${side}`)}
          required
          error={errors.reference ?? null}
        >
          {({ id, describedBy, invalid }) => (
            <input
              id={id}
              className={inputClass}
              value={reference}
              autoCapitalize="characters"
              aria-invalid={invalid || undefined}
              aria-describedby={describedBy}
              aria-required="true"
              onChange={(e) => setReference(e.target.value)}
            />
          )}
        </Field>
        {side === "clinic" && (
          <Field
            label={t("registration")}
            hint={t("registrationHint")}
            required
            error={errors.registration ?? null}
          >
            {({ id, describedBy, invalid }) => (
              <input
                id={id}
                className={inputClass}
                value={registration}
                aria-invalid={invalid || undefined}
                aria-describedby={describedBy}
                aria-required="true"
                onChange={(e) => setRegistration(e.target.value)}
              />
            )}
          </Field>
        )}
        <p className="text-xs text-body">{t("approvalNote")}</p>
        <button type="submit" className={buttonClass.primary} disabled={busy}>
          {busy ? t("sending") : t("send")}
        </button>
      </form>
    </Card>
  );
}
