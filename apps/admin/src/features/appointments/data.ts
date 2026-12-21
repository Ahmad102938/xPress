import { createClient } from "@acurexpress/db/server";

/** C7a: HCQ's read-only appointment list (never patient name or phone). */
export interface AdminAppointment {
  id: string;
  reference: string;
  clinic: { id: string; name: string };
  doctor: { id: string; name: string };
  startsAt: string;
  status: string;
  cancelledSide: string | null;
  needsAttention: boolean;
}
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

export async function appointmentList(attention = false): Promise<AdminAppointment[] | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(
    "admin_appointment_list",
    attention ? { p_status: "attention" } : {},
  );
  if (error) return null;
  return (Array.isArray(data) ? data : []).flatMap((x): AdminAppointment[] => {
    const a = obj(x);
    const c = obj(a.clinic);
    const d = obj(a.doctor);
    if (typeof a.id !== "string" || typeof c.id !== "string" || typeof d.id !== "string") return [];
    return [
      {
        id: a.id,
        reference: str(a.reference) ?? "",
        clinic: { id: c.id, name: str(c.name) ?? "" },
        doctor: { id: d.id, name: str(d.name) ?? "" },
        startsAt: str(a.starts_at) ?? "",
        status: str(a.status) ?? "",
        cancelledSide: str(a.cancelled_side),
        needsAttention: a.needs_attention === true,
      },
    ];
  });
}

export async function bookingOpen(): Promise<boolean | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_clinic_booking_open");
  return error ? null : data === true;
}
