import { getTranslations } from "next-intl/server";
import { createClient } from "@acurexpress/db/server";
import { card } from "@/lib/ui";

/** C5a (docs/specs/clinic-c5a-doctor-timings.md §5): a doctor's timings, read-only for HCQ. */
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});
const DAYS = ["1", "2", "3", "4", "5", "6", "7"] as const;

function weekText(week: unknown, dayNames: string[]): string[] {
  const w = obj(week);
  return DAYS.flatMap((d, i) => {
    const list = Array.isArray(w[d]) ? (w[d] as unknown[]) : [];
    const parts = list.flatMap((x) =>
      Array.isArray(x) && typeof x[0] === "string" && typeof x[1] === "string"
        ? [`${x[0]}–${x[1]}`]
        : [],
    );
    return parts.length ? [`${dayNames[i]}: ${parts.join(", ")}`] : [];
  });
}

export async function TimingsSection({ doctorId }: { doctorId: string }) {
  const t = await getTranslations("doctors.timings");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_doctor_schedules", { p_partner: doctorId });
  const dayNames = DAYS.map((d) => t(`days.${d}`));
  const r = obj(data);
  const place = (label: string, p: unknown, key: string) => {
    const cur = obj(obj(p).current);
    const lines = cur.week ? weekText(cur.week, dayNames) : [];
    return (
      <div key={key} className="grid gap-1">
        <p className="text-sm font-semibold text-ink">{label}</p>
        {lines.length === 0 ? (
          <p className="text-sm text-body">{t("none")}</p>
        ) : (
          <ul className="text-sm text-ink">
            {lines.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        )}
        {typeof cur.slot_minutes === "number" && (
          <p className="text-xs text-body">{t("slot", { minutes: cur.slot_minutes })}</p>
        )}
        <p className="text-xs text-body">
          {typeof obj(p).fee_paise === "number"
            ? t("fee", { rupees: (obj(p).fee_paise as number) / 100 })
            : t("noFee")}
          {obj(p).visits_off === true ? ` · ${t("visitsOff")}` : ""}
        </p>
      </div>
    );
  };
  const leave = Array.isArray(r.leave) ? r.leave.map(obj) : [];
  return (
    <section aria-labelledby="timings-title" className={`${card} p-4 sm:p-5`}>
      <h2 id="timings-title" className="text-lg font-bold text-ink">
        {t("title")}
      </h2>
      {error ? (
        <p className="mt-2 text-sm text-body">{t("loadError")}</p>
      ) : (
        <div className="mt-3 grid gap-4">
          {place(t("online"), r.online, "online")}
          {(Array.isArray(r.clinics) ? r.clinics.map(obj) : []).map((c) =>
            place(t("atClinic", { name: String(obj(c.clinic).name ?? "") }), c, String(c.link_id)),
          )}
          <p className="text-sm text-ink">
            {leave.length === 0
              ? t("noLeave")
              : t("leave", {
                  dates: leave
                    .map((l) => `${String(l.starts_on)} – ${String(l.ends_on)}`)
                    .join(", "),
                })}
          </p>
        </div>
      )}
    </section>
  );
}
