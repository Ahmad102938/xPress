import Link from "next/link";
import { CircleCheck, CircleX } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { getFlags } from "@acurexpress/core";
import { InlineAlert } from "@acurexpress/ui";
import { card, nameLink } from "@/lib/ui";
import { doctorBookingState } from "../booking-state";

/**
 * BP0a B10.2: why patients can or cannot book this doctor, per active clinic link, in the order booking
 * checks it. Status is always text plus an icon, never colour alone.
 */
export async function BookingStatePanel({ partnerId }: { partnerId: string }) {
  const [t, tReasons, state] = await Promise.all([
    getTranslations("doctors.detail.booking"),
    getTranslations("listings.reasons"),
    doctorBookingState(partnerId),
  ]);
  const reason = (r: string) => (tReasons.has(r as never) ? tReasons(r as never) : r);
  const flagOn = getFlags().clinicBooking;
  return (
    <section aria-labelledby="booking-state-title" className={`${card} p-4 sm:p-5`}>
      <h2 id="booking-state-title" className="text-lg font-bold text-ink">
        {t("title")}
      </h2>
      {state === null ? (
        <InlineAlert variant="error" className="mt-3">
          {t("loadError")}
        </InlineAlert>
      ) : (
        <>
          <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
            <Fact
              label={t("globalLabel")}
              ok={state.globalOpen}
              text={state.globalOpen ? t("globalOpen") : t("globalClosed")}
            />
            <Fact label={t("flagLabel")} ok={flagOn} text={flagOn ? t("flagOn") : t("flagOff")} />
            <Fact
              label={t("switchLabel")}
              ok={state.bookingEnabled}
              text={state.bookingEnabled ? t("switchOn") : t("switchOff")}
            />
            <Fact
              label={t("modeLabel")}
              ok={state.mode !== "online"}
              text={t(`mode.${state.mode}`)}
            />
          </dl>
          {state.doctorReasons.length > 0 && (
            <div className="mt-3 text-sm text-ink">
              <p className="font-semibold">{t("doctorHidden")}</p>
              <ul className="mt-1 list-disc pl-5">
                {state.doctorReasons.map((r) => (
                  <li key={r}>{reason(r)}</li>
                ))}
              </ul>
            </div>
          )}
          {state.places.length === 0 ? (
            <p className="mt-3 text-sm text-ink md:mt-4">{t("noPlaces")}</p>
          ) : (
            <ul className="mt-3 divide-y divide-line border-t border-line md:mt-4">
              {state.places.map((p) => (
                <li key={p.clinicReference} className="py-3 text-sm">
                  <p className="flex items-start gap-2 font-semibold text-ink">
                    {p.bookable ? (
                      <CircleCheck
                        aria-hidden="true"
                        className="mt-0.5 size-4 shrink-0 text-green-ink"
                      />
                    ) : (
                      <CircleX aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-error" />
                    )}
                    <span>
                      <Link href={`/listings/${p.clinicReference}`} className={nameLink}>
                        {p.clinicName}
                      </Link>{" "}
                      <span className="font-normal text-body">({p.clinicReference})</span>
                      {": "}
                      {p.bookable ? t("placeBookable") : t("placeBlocked")}
                    </span>
                  </p>
                  {p.firstBlock && (
                    <p className="mt-1 pl-6 text-ink">{t(`block.${p.firstBlock}`)}</p>
                  )}
                  {p.firstBlock === "clinic_hidden" && p.clinicReasons.length > 0 && (
                    <ul className="mt-1 list-disc pl-11 text-body">
                      {p.clinicReasons.map((r) => (
                        <li key={r}>{reason(r)}</li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          )}
          {!flagOn && <p className="mt-3 text-xs text-body">{t("flagHint")}</p>}
        </>
      )}
    </section>
  );
}

function Fact({ label, ok, text }: { label: string; ok: boolean; text: string }) {
  return (
    <div>
      <dt className="text-body">{label}</dt>
      <dd className="flex items-center gap-1.5 font-semibold text-ink">
        {ok ? (
          <CircleCheck aria-hidden="true" className="size-4 shrink-0 text-green-ink" />
        ) : (
          <CircleX aria-hidden="true" className="size-4 shrink-0 text-error" />
        )}
        {text}
      </dd>
    </div>
  );
}
