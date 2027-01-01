import {
  checkInRequestSchema,
  CONSULTATION_ACTIONS,
  consultationErrorSchema,
  consultationMessageSchema,
  consultationStateSchema,
  consultationSummarySchema,
  type ConsultationAction,
  type ConsultationError,
  type ConsultationMessage,
  type ConsultationState,
  type ConsultationSummary,
  sendMessageRequestSchema,
} from "@acurexpress/api-contract";
import { z } from "zod";
import type { VideoProvider } from "..";

/** One database call with the signed-in person's own session. */
export type Rpc = (
  fn: string,
  args: Record<string, unknown>,
) => PromiseLike<{ data: unknown; error: { message?: string; code?: string } | null }>;

export interface ConsultationDeps {
  /** Fixed by the app that serves the route; never read from the request. */
  side: "patient" | "doctor";
  /** The onlineConsultation flag. It stops joining and admitting; a running call can still be recorded and ended. */
  enabled: boolean;
  /** The signed-in person, after the app's own gate; `cookie` is false for a Bearer token. */
  auth: () => Promise<{ userId: string; rpc: Rpc; cookie: boolean } | null>;
  /** False when over the limit, "error" when the limiter itself failed. */
  limit: (userId: string) => Promise<boolean | "error">;
  provider: VideoProvider | null;
  log: (action: string, outcome: string) => void;
}

const STATUS: Record<ConsultationError, number> = {
  invalid_input: 400,
  signed_out: 401,
  not_admitted: 403,
  not_found: 404,
  not_confirmed: 409,
  doctor_unavailable: 409,
  too_early: 409,
  too_late: 409,
  ended: 409,
  patient_not_waiting: 409,
  rate_limited: 429,
  unavailable: 503,
};
const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "cache-control": "private, no-store" } });

/** Database keys pass through; anything else (raw database text) becomes "unavailable". */
export function toConsultationError(error: { message?: string } | null): ConsultationError {
  if (error?.message === "not_authenticated") return "signed_out";
  const key = consultationErrorSchema.safeParse(error?.message);
  return key.success ? key.data : "unavailable";
}

const snake = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const summary = (raw: unknown) => {
  const r = snake(raw);
  return {
    id: r.id,
    reference: r.reference,
    startsAt: r.starts_at,
    endsAt: r.ends_at,
    opensAt: r.opens_at,
    closesAt: r.closes_at,
    status: r.status,
    result: r.result ?? null,
    blocked: r.blocked ?? null,
    doctor: { speciality: null, ...snake(r.doctor) },
    patientName: r.patient_name,
  };
};
/** The database's JSON as the API's shape; null when it cannot be trusted. */
export function parseConsultationState(raw: unknown): ConsultationState | null {
  const r = snake(raw);
  const parsed = consultationStateSchema.safeParse({
    ...summary(raw),
    serverNow: r.server_now,
    patientWaiting: r.patient_waiting,
    admitted: r.admitted,
    canEnd: r.can_end,
  });
  return parsed.success ? parsed.data : null;
}
export function parseConsultationList(raw: unknown): ConsultationSummary[] {
  return (Array.isArray(raw) ? raw : []).flatMap((row) => {
    const parsed = consultationSummarySchema.safeParse(summary(row));
    return parsed.success ? [parsed.data] : [];
  });
}

function parseMessage(raw: unknown): ConsultationMessage | null {
  const r = snake(raw);
  const parsed = consultationMessageSchema.safeParse({ ...r, sentAt: r.sent_at });
  return parsed.success ? parsed.data : null;
}

/**
 * Characters Postgres cannot store (NUL, half an emoji) would fail while it reads the arguments, and its error quotes the
 * text into the database log. They go here; the function cleans the rest.
 */
const storable = (text: string) => text.replace(/\u0000|\p{Surrogate}/gu, "");

/** Polled every few seconds: only their refusals are logged. */
const READS = new Set<ConsultationAction>(["state", "messages"]);
const DOCTOR_ONLY = new Set<ConsultationAction>(["admit", "end"]);

/** A cookie travels by itself, so a cookie caller must come from our own pages. */
function sameOrigin(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site) return site === "same-origin";
  const origin = request.headers.get("origin");
  return origin !== null && origin === new URL(request.url).origin;
}

/**
 * /api/v1/consultations/[id]/[action] for both sites (docs/specs/consult-video-livekit.md §7.2). Every rule about who and
 * when is the database's; this only checks the request, asks, and talks to the video provider.
 */
export async function handleConsultation(
  request: Request,
  { id, action: rawAction }: { id: string; action: string },
  deps: ConsultationDeps,
): Promise<Response> {
  const fail = (error: ConsultationError) => {
    deps.log(rawAction.slice(0, 20), error);
    return json({ error }, STATUS[error]);
  };
  const action = CONSULTATION_ACTIONS.find((a) => a === rawAction);
  if (!action || (deps.side !== "doctor" && DOCTOR_ONLY.has(action))) return fail("not_found");
  if ((action === "join" || action === "admit") && !deps.enabled) return fail("not_found");
  const method = READS.has(action) ? "GET" : "POST";
  if (request.method !== method)
    return new Response(null, { status: 405, headers: { allow: method } });
  if (method === "POST" && !/^application\/json\b/i.test(request.headers.get("content-type") ?? ""))
    return fail("invalid_input");

  try {
    const caller = await deps.auth();
    if (!caller) return fail("signed_out");
    if (method === "POST" && caller.cookie && !sameOrigin(request)) return fail("invalid_input");
    if (!z.uuid().safeParse(id).success) return fail("not_found");
    const within = await deps.limit(caller.userId);
    if (within !== true) return fail(within === "error" ? "unavailable" : "rate_limited");

    const { rpc } = caller;
    const { side, provider } = deps;
    const ok = (body: unknown, outcome = "ok") => {
      if (!READS.has(action)) deps.log(action, outcome);
      return json(body);
    };
    const closeRoom = async (raw: unknown) => {
      const room = snake(raw).room;
      // The record is already closed; a room that could not be ended is picked up by the clean-up.
      if (typeof room === "string") await provider?.endRoom(room).catch(() => undefined);
    };

    if (action === "state") {
      const { data, error } = await rpc("consultation_state", { p_id: id, p_side: side });
      const state = error ? null : parseConsultationState(data);
      return state ? ok(state) : fail(error ? toConsultationError(error) : "unavailable");
    }

    // VID2: the text of a message goes to the database and back, and nowhere else (never into a log or to the provider).
    if (action === "messages") {
      const after = z.coerce
        .number()
        .int()
        .min(0)
        .max(1_000_000)
        .safeParse(new URL(request.url).searchParams.get("after") ?? "0");
      if (!after.success) return fail("invalid_input");
      const { data, error } = await rpc("consultation_messages_list", {
        p_id: id,
        p_side: side,
        p_after: after.data,
      });
      if (error) return fail(toConsultationError(error));
      const messages = (Array.isArray(data) ? data : []).map(parseMessage);
      // A gap would be hidden for good (the reader asks only for newer ones), so a broken row fails the answer.
      return messages.includes(null) ? fail("unavailable") : ok({ messages });
    }

    if (action === "send") {
      const raw = snake(await request.json().catch(() => null));
      const body = sendMessageRequestSchema.safeParse({
        ...raw,
        body: typeof raw.body === "string" ? storable(raw.body) : raw.body,
      });
      if (!body.success) return fail("invalid_input");
      const { data, error } = await rpc("consultation_message_send", {
        p_id: id,
        p_side: side,
        p_client_id: body.data.clientId,
        p_body: body.data.body,
      });
      if (error) return fail(toConsultationError(error));
      const message = parseMessage(data);
      return message ? ok({ message }) : fail("unavailable");
    }

    if (action === "join") {
      if (!provider) return fail("unavailable");
      const { data, error } = await rpc("consultation_join", { p_id: id, p_side: side });
      if (error) return fail(toConsultationError(error));
      const r = snake(data);
      if (r.state === "waiting") return ok({ state: "waiting" }, "waiting");
      if (r.state !== "ready" || typeof r.room !== "string" || typeof r.identity !== "string")
        return fail("unavailable");
      await provider.createRoom(r.room);
      // The call may have ended while the room was being made: never leave an open room behind a closed call.
      const again = await rpc("consultation_state", { p_id: id, p_side: side });
      const state = again.error ? null : parseConsultationState(again.data);
      if (!state || state.blocked) {
        await closeRoom(r);
        return fail(state?.blocked ?? "unavailable");
      }
      const pass = await provider.createJoinToken({ room: r.room, identity: r.identity });
      return ok({ state: "ready", ...pass });
    }

    if (action === "check-in") {
      const body = checkInRequestSchema.safeParse(await request.json().catch(() => null));
      if (!body.success) return fail("invalid_input");
      const { data, error } = await rpc("consultation_check_in", {
        p_id: id,
        p_side: side,
        p_connection: body.data.connection,
        p_camera: body.data.camera,
        p_mic: body.data.microphone,
      });
      if (error) return fail(toConsultationError(error));
      const ended = snake(data).ended === true;
      if (ended) await closeRoom(data);
      return ok({ ended }, ended ? "ended" : "ok");
    }

    const { data, error } = await rpc(
      action === "admit" ? "consultation_admit" : "consultation_end",
      { p_id: id },
    );
    if (error) return fail(toConsultationError(error));
    if (action === "end") await closeRoom(data);
    return ok({ ok: true });
  } catch {
    return fail("unavailable");
  }
}
