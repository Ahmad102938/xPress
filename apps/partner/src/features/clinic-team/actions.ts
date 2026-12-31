"use server";

import { revalidatePath } from "next/cache";
import {
  clinicChangeInput,
  clinicChangeWithdrawInput,
  clinicInviteInput,
  clinicInviteResponseInput,
  clinicMemberInput,
  clinicOffersInput,
  clinicPauseInput,
  clinicProfileInput,
  clinicWorkspaceInput,
  ownerTransferResponseInput,
  shopHoursInput,
  shopRemoveSpecialDayInput,
  shopSpecialDayInput,
  withOneRetry,
} from "@acurexpress/core";
import { createClient } from "@acurexpress/db/server";
import { offersOn } from "@/features/offers/flag";
import { requireActionState } from "@/features/gate/gate";
import { fromDbError, type ShopActionResult } from "@/features/shop/result";
import { partnerLog, type PartnerEvent } from "@/lib/log";

/**
 * C2a clinic team and profile actions (docs/specs/clinic-c2a-record-and-team.md §6.4, §6.7). Each
 * validates its input, then calls one database function; access, roles and limits are decided there.
 */
type Rpc = (
  fn: string,
  args: Record<string, unknown>,
) => PromiseLike<{
  data: unknown;
  error: { message?: string; details?: string; code?: string } | null;
}>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function call<T extends object = object>(
  event: PartnerEvent,
  fn: string,
  args: Record<string, unknown>,
  shape?: (data: unknown) => T,
): Promise<ShopActionResult<T>> {
  const allowed = await requireActionState(["dashboard"]);
  if (!allowed.ok) return { ok: false, error: allowed.error };
  const supabase = await createClient();
  // BP0a B5: one retry after a lost lock race (pause, close and team changes lock the clinic).
  const { data, error } = await withOneRetry(() => (supabase.rpc as unknown as Rpc)(fn, args));
  if (error) {
    const result = fromDbError(error);
    partnerLog(event, { outcome: result.error });
    return result;
  }
  partnerLog(event, { outcome: "ok" });
  revalidatePath("/[locale]/w/[workspaceId]", "layout");
  revalidatePath("/[locale]/workspaces", "page");
  return { ok: true, ...(shape ? shape(data) : ({} as T)) };
}

function invalid(event: PartnerEvent): ShopActionResult<never> {
  partnerLog(event, { outcome: "invalid_input" });
  return { ok: false, error: "invalid_input" };
}

export async function inviteClinicMember(input: unknown): Promise<ShopActionResult> {
  const parsed = clinicInviteInput.safeParse(input);
  if (!parsed.success) return invalid("partner.team");
  return call("partner.team", "clinic_invite_staff", {
    p_workspace: parsed.data.workspaceId,
    p_email: parsed.data.email,
    p_role: parsed.data.role,
  });
}

export async function cancelClinicInvite(input: unknown): Promise<ShopActionResult> {
  const parsed = clinicMemberInput.safeParse(input);
  if (!parsed.success) return invalid("partner.team");
  return call("partner.team", "clinic_cancel_invite", {
    p_workspace: parsed.data.workspaceId,
    p_member: parsed.data.memberId,
  });
}

export async function removeClinicMember(input: unknown): Promise<ShopActionResult> {
  const parsed = clinicMemberInput.safeParse(input);
  if (!parsed.success) return invalid("partner.team");
  return call("partner.team", "clinic_remove_member", {
    p_workspace: parsed.data.workspaceId,
    p_member: parsed.data.memberId,
  });
}

export async function leaveClinic(input: unknown): Promise<ShopActionResult> {
  const parsed = clinicWorkspaceInput.safeParse(input);
  if (!parsed.success) return invalid("partner.team");
  return call("partner.team", "leave_clinic", { p_workspace: parsed.data.workspaceId });
}

export async function respondClinicInvite(
  input: unknown,
): Promise<ShopActionResult<{ workspaceId: string | null }>> {
  const parsed = clinicInviteResponseInput.safeParse(input);
  if (!parsed.success) return invalid("partner.team");
  return call(
    "partner.team",
    "respond_clinic_invite",
    { p_member: parsed.data.invitationId, p_accept: parsed.data.accept },
    (data) => ({ workspaceId: typeof data === "string" && UUID.test(data) ? data : null }),
  );
}

export async function saveClinicProfile(input: unknown): Promise<ShopActionResult> {
  const parsed = clinicProfileInput.safeParse(input);
  if (!parsed.success) return invalid("partner.clinic_profile");
  const v = parsed.data;
  return call("partner.clinic_profile", "save_clinic_profile", {
    p_workspace: v.workspaceId,
    p_fields: {
      description: v.description,
      appointment_instructions: v.appointmentInstructions,
      email: v.email,
      facilities: [...new Set(v.facilities)],
      accessibility: [...new Set(v.accessibility)],
      // C11: sent only when the form has them (absent keeps the stored tags); the database checks the content.
      ...(v.customFacilities ? { custom_facilities: v.customFacilities } : {}),
      ...(v.customAccessibility ? { custom_accessibility: v.customAccessibility } : {}),
    },
  });
}

/**
 * C2b-1 clinic hours. The shared hours form sends the shop input shapes; `shopId` carries the clinic
 * workspace id (its application id).
 */
export async function saveClinicHours(input: unknown): Promise<ShopActionResult> {
  const parsed = shopHoursInput.safeParse(input);
  if (!parsed.success) return invalid("partner.clinic_profile");
  return call("partner.clinic_profile", "save_clinic_hours", {
    p_workspace: parsed.data.shopId,
    p_week: parsed.data.week,
    p_closure: parsed.data.closure,
  });
}

export async function saveClinicSpecialDay(
  input: unknown,
): Promise<ShopActionResult<{ id: string }>> {
  const parsed = shopSpecialDayInput.safeParse(input);
  if (!parsed.success) return invalid("partner.clinic_profile");
  const v = parsed.data;
  return call(
    "partner.clinic_profile",
    "save_clinic_special_day",
    {
      p_workspace: v.shopId,
      p_id: v.id,
      p_date: v.date,
      p_label: v.label,
      p_closed: v.closed,
      p_intervals: v.closed ? [] : v.intervals,
    },
    (data) => ({ id: String(data) }),
  );
}

export async function removeClinicSpecialDay(input: unknown): Promise<ShopActionResult> {
  const parsed = shopRemoveSpecialDayInput.safeParse(input);
  if (!parsed.success) return invalid("partner.clinic_profile");
  return call("partner.clinic_profile", "remove_clinic_special_day", {
    p_workspace: parsed.data.shopId,
    p_id: parsed.data.id,
  });
}

/** C2b-2: ask HCQ to change the clinic name, main phone or licence details. */
export async function requestClinicChange(input: unknown): Promise<ShopActionResult> {
  const parsed = clinicChangeInput.safeParse(input);
  if (!parsed.success) return invalid("partner.clinic_profile");
  const v = parsed.data;
  const proposed =
    v.kind === "name"
      ? { name: v.name }
      : v.kind === "phone"
        ? { phone: v.phone }
        : v.kind === "licence"
          ? { number: v.number, authority: v.authority, expires_on: v.expiresOn || null }
          : v.kind === "logo"
            ? { file_id: v.fileId }
            : {
                line1: v.line1,
                line2: v.line2 || null,
                landmark: v.landmark || null,
                city: v.city,
                state_code: v.stateCode,
                pincode: v.pincode,
                lat: v.lat,
                lng: v.lng,
              };
  return call("partner.clinic_profile", "request_clinic_change", {
    p_workspace: v.workspaceId,
    p_kind: v.kind,
    p_proposed: proposed,
  });
}

export async function withdrawClinicChange(input: unknown): Promise<ShopActionResult> {
  const parsed = clinicChangeWithdrawInput.safeParse(input);
  if (!parsed.success) return invalid("partner.clinic_profile");
  return call("partner.clinic_profile", "withdraw_clinic_change", {
    p_workspace: parsed.data.workspaceId,
    p_id: parsed.data.id,
  });
}

/** C2b-3b: submit the complete clinic profile for HCQ review. */
/** C10b: accept or decline an ownership transfer (rules and re-checks in respond_clinic_owner_transfer). */
export async function respondOwnerTransfer(input: unknown): Promise<ShopActionResult> {
  const parsed = ownerTransferResponseInput.safeParse(input);
  if (!parsed.success) return invalid("partner.clinic_profile");
  return call("partner.clinic_profile", "respond_clinic_owner_transfer", {
    p_workspace: parsed.data.workspaceId,
    p_id: parsed.data.transferId,
    p_accept: parsed.data.accept,
    p_agreement_version: parsed.data.agreementVersion,
    p_listing_version: parsed.data.listingVersion,
  });
}

/** C10a: pause or resume the clinic (owner, clinic admin; rules in clinic_set_paused). */
export async function setClinicPaused(input: unknown): Promise<ShopActionResult> {
  const parsed = clinicPauseInput.safeParse(input);
  if (!parsed.success) return invalid("partner.clinic_profile");
  return call("partner.clinic_profile", "clinic_set_paused", {
    p_workspace: parsed.data.workspaceId,
    p_paused: parsed.data.paused,
  });
}

/** OF1: the owner accepts or stops HCQ-funded offers. While the feature is off, only stopping is possible. */
export async function setClinicOffers(input: unknown): Promise<ShopActionResult> {
  const parsed = clinicOffersInput.safeParse(input);
  if (!parsed.success) return invalid("partner.clinic_profile");
  if (parsed.data.on && !offersOn()) return { ok: false, error: "unavailable" };
  return call("partner.clinic_profile", "set_clinic_offers", {
    p_workspace: parsed.data.workspaceId,
    p_on: parsed.data.on,
  });
}

export async function submitClinicProfile(input: unknown): Promise<ShopActionResult> {
  const parsed = clinicWorkspaceInput.safeParse(input);
  if (!parsed.success) return invalid("partner.clinic_profile");
  return call("partner.clinic_profile", "submit_clinic_profile", {
    p_workspace: parsed.data.workspaceId,
  });
}
