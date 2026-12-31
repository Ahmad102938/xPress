"use client";

import { useEffect, useId, useRef, useState } from "react";
import { LoaderCircle, TicketPercent } from "lucide-react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import type { PublicOffer } from "@acurexpress/core";
import { Button } from "@acurexpress/ui";
import { offerTitle } from "./price-lines";
import type { VisitPrice } from "./price";

/**
 * OF1 §5: the offer at the check step. The automatic offer is already on; a code can replace it, and the better price
 * always wins. It only asks and shows: every price and refusal comes from the database.
 */
export function OfferBlock({
  price,
  codes,
  pending,
  failed,
  disabled,
  onCode,
}: {
  price: VisitPrice;
  codes: PublicOffer[];
  /** A code is being checked. */
  pending: boolean;
  /** The last check got no answer. */
  failed: boolean;
  /** Something else is being sent. */
  disabled: boolean;
  /** null: take the code off. */
  onCode: (code: string | null) => void;
}) {
  const t = useTranslations("offers");
  const locale = useLocale();
  const format = useFormatter();
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [empty, setEmpty] = useState(false);
  const opened = useRef(false);
  useEffect(() => {
    if (open && opened.current) field.current?.focus();
    opened.current = false;
  }, [open]);

  const { offer } = price;
  const byCode = offer?.kind === "code";
  const rupees = (paise: number) =>
    format.number(paise / 100, { style: "currency", currency: "INR", maximumFractionDigits: 0 });
  const others = codes.filter((c) => c.reference !== offer?.reference);
  const busy = pending || disabled;
  const send = (value: string) => {
    if (busy) return;
    if (!value.trim()) {
      setEmpty(true);
      field.current?.focus();
      return;
    }
    setEmpty(false);
    onCode(value.trim());
  };
  const error = empty
    ? t("enterCode")
    : failed
      ? t("failed")
      : price.refused
        ? t(`refused.${price.refused}`)
        : null;

  return (
    <section aria-labelledby={`${id}-title`} className="mt-3.5 border-t border-line pt-3 md:mt-5">
      <h3 id={`${id}-title`} className="text-[15px] font-semibold text-ink md:text-base">
        {t("title")}
      </h3>
      {offer && (
        <div className="mt-2 flex items-start gap-2.5 rounded-lg bg-tint-teal p-3">
          <TicketPercent aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-green-ink" />
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-semibold break-words text-ink">{offerTitle(offer, locale)}</p>
            <p className="text-ink">
              {byCode && offer.code
                ? t("codeApplied", { code: offer.code, amount: rupees(price.discountPaise) })
                : t("applied", { amount: rupees(price.discountPaise) })}
            </p>
            {!price.reserved && <p className="text-body">{t("checkedAgain")}</p>}
          </div>
          {byCode && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="-my-1 min-h-11 shrink-0"
              disabled={busy}
              onClick={() => {
                setCode("");
                onCode(null);
              }}
            >
              {t("remove")}
              <span className="sr-only">: {offer.code}</span>
            </Button>
          )}
        </div>
      )}
      <p role="status" className="mt-2 text-sm font-medium text-ink empty:hidden">
        {price.betterKept ? t("betterKept") : null}
      </p>
      {!open && !byCode ? (
        <Button
          type="button"
          variant="link"
          className="min-h-11 px-0"
          onClick={() => {
            opened.current = true;
            setOpen(true);
          }}
        >
          {t("haveCode")}
        </Button>
      ) : byCode ? null : (
        <div className="mt-2 grid gap-1.5">
          <label htmlFor={`${id}-code`} className="text-sm font-medium text-ink">
            {t("codeLabel")}
          </label>
          <div className="flex gap-2">
            <input
              ref={field}
              id={`${id}-code`}
              value={code}
              maxLength={20}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              aria-invalid={error !== null}
              aria-describedby={error ? `${id}-error` : undefined}
              onChange={(e) => {
                setCode(e.target.value.toUpperCase());
                setEmpty(false);
              }}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                send(code);
              }}
              className="h-11 min-w-0 flex-1 rounded-lg border border-input bg-panel px-3 text-base text-ink uppercase aria-invalid:border-destructive"
            />
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              disabled={busy}
              onClick={() => send(code)}
            >
              {pending && (
                <LoaderCircle
                  aria-hidden="true"
                  className="animate-spin motion-reduce:animate-none"
                />
              )}
              {pending ? t("checking") : t("apply")}
            </Button>
          </div>
        </div>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-1.5 text-sm font-medium text-destructive">
          {error}
        </p>
      )}
      {(open || !offer) && others.length > 0 && !byCode && (
        <ul aria-label={t("codes")} className="mt-2 grid gap-2">
          {others.map((c) => (
            <li
              key={c.reference}
              className="flex items-center justify-between gap-3 rounded-lg border border-line px-3 py-1.5"
            >
              <p className="min-w-0 text-sm">
                <span className="block font-semibold break-words text-ink">{c.code}</span>
                <span className="block text-body">{offerTitle(c, locale)}</span>
              </p>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="min-h-11 shrink-0"
                disabled={busy}
                onClick={() => {
                  setCode(c.code ?? "");
                  send(c.code ?? "");
                }}
              >
                {t("use")}
                <span className="sr-only">: {c.code}</span>
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
