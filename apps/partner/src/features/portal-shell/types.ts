import type { ConsultMode, DoctorMode, WorkspaceType } from "@/portal/types";

/** Serialisable workspace summary passed from the server shell to client components. */
export interface ShellWorkspace {
  id: string;
  type: WorkspaceType;
  doctorMode: DoctorMode | null;
  /** BP0a B2: doctor only. */
  consultMode: ConsultMode | null;
  /** Already resolved (real name or the translated fallback). */
  name: string;
  reference: string;
  restricted: boolean;
  sample: boolean;
  /** C7b-1: a Clinic Staff member sees Appointments and Help only. */
  frontDesk?: boolean;
  /** S-UI1c: the same-origin logo URL of a real shop or clinic the caller may read, else null. */
  logoUrl?: string | null;
}

export interface ShellCounts {
  newRequests: number;
  pendingDoctors: number;
  consultationsToday: number;
  /** Unread booking notices (booked, moved, cancelled, needs attention) for a clinic or doctor. */
  appointmentUpdates: number;
}

export function initialsOf(name: string): string {
  const parts = name
    .replace(/^dr\.?\s+/i, "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return parts
    .slice(0, 2)
    .map((p) => Array.from(p)[0] ?? "")
    .join("")
    .toUpperCase();
}
