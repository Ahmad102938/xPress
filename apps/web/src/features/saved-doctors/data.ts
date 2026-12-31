import type { ServerClient } from "@/features/auth/server/profile-guard";

/** DP4: the account's saved doctors. A doctor no longer listed has a reference and a date, nothing else. */
export type SavedDoctor = { reference: string; saved_at: string } & (
  | {
      listed: true;
      name: string;
      speciality: string | null;
      city: string | null;
      photo: string | null;
      verified: boolean;
    }
  | { listed: false }
);

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

/** A row that cannot be trusted is left out. */
export function parseSavedDoctors(raw: unknown): SavedDoctor[] {
  return (Array.isArray(raw) ? raw : []).flatMap((x): SavedDoctor[] => {
    const r = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    const reference = str(r.reference);
    const saved_at = str(r.saved_at);
    if (!reference || !/^DOC-[A-Z2-9]{6}$/.test(reference) || !saved_at) return [];
    if (r.listed !== true) return [{ reference, saved_at, listed: false }];
    const name = str(r.name);
    const photo = str(r.photo);
    if (!name) return [];
    return [
      {
        reference,
        saved_at,
        listed: true,
        name,
        speciality: str(r.speciality),
        city: str(r.city),
        photo: photo && /^[0-9a-f]{8}$/.test(photo) ? photo : null,
        verified: r.verified === true,
      },
    ];
  });
}

/** null: the list could not be read. */
export async function loadSavedDoctors(supabase: ServerClient): Promise<SavedDoctor[] | null> {
  const { data, error } = await supabase.rpc("my_saved_doctors");
  return error || !Array.isArray(data) ? null : parseSavedDoctors(data);
}
