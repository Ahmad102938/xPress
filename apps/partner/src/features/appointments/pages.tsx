import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { todayIso } from "@/features/portal-shell/format";
import { headerGap, PageHeader } from "@/features/portal-shell/ui/page-header";
import type { Workspace } from "@/portal/types";
import { AppointmentDetail, VisitNotAvailable } from "./appointment-detail";
import { AppointmentRows } from "./appointment-rows";
import { loadAppointmentDetail, loadAppointmentList } from "./data";
import { normaliseReference, parseFrom, parseView, type AppointmentSide } from "./links";
import { ViewTabs } from "./view-tabs";

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** C7c §3-§4: a real clinic's Appointments or a real doctor's Consultations, for the view in the URL. */
export async function RealAppointmentList({
  ws,
  side,
  searchParams,
  top,
}: {
  ws: Workspace;
  side: AppointmentSide;
  /** VID1: shown under the page header, above the visits. */
  top?: ReactNode;
  searchParams: Promise<Search>;
}) {
  const sp = await searchParams;
  const view = parseView(one(sp.view));
  const from = parseFrom(one(sp.from), view);
  const [list, t] = await Promise.all([
    loadAppointmentList(ws.id, view, from),
    getTranslations("portal.appointments"),
  ]);
  const today = todayIso();
  const header = (
    <>
      <PageHeader
        className={headerGap}
        title={t(`pageTitle.${side}`)}
        description={t("pageIntro")}
      />
      {top}
    </>
  );
  // A view or week outside the caller's window (for example staff asking for Past): back to Upcoming.
  const shown =
    list ??
    (view !== "upcoming" || from ? await loadAppointmentList(ws.id, "upcoming", null) : null);
  if (!shown)
    return (
      <>
        {header}
        <VisitNotAvailable workspaceId={ws.id} side={side} />
      </>
    );
  return (
    <>
      {header}
      <div className="grid gap-4">
        <ViewTabs workspaceId={ws.id} side={side} list={shown} today={today} />
        <AppointmentRows
          workspaceId={ws.id}
          side={side}
          view={shown.view}
          from={shown.view === "upcoming" && shown.from !== today ? shown.from : null}
          today={today}
          rows={shown.rows}
        />
        {shown.truncated && <p className="text-sm text-body">{t("truncated")}</p>}
      </div>
    </>
  );
}

/** C7c §5: one visit. A reference that can never be a visit is answered without a database call. */
export async function RealAppointmentDetail({
  ws,
  side,
  reference,
  searchParams,
}: {
  ws: Workspace;
  side: AppointmentSide;
  reference: string;
  searchParams: Promise<Search>;
}) {
  const sp = await searchParams;
  const view = parseView(one(sp.view));
  const from = parseFrom(one(sp.from), view);
  const ref = normaliseReference(reference);
  const visit = ref ? await loadAppointmentDetail(ws.id, ref) : null;
  if (!visit) return <VisitNotAvailable workspaceId={ws.id} side={side} />;
  return (
    <AppointmentDetail workspaceId={ws.id} side={side} view={view} from={from} visit={visit} />
  );
}
