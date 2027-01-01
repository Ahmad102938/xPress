import { z } from "zod";

/**
 * /api/v1/consultations/[id]/[action] (docs/specs/consult-video-livekit.md §7): what the server answers and accepts.
 * Installed mobile apps rely on these shapes: add optional fields, never change or remove one.
 */
export const consultationErrorSchema = z.enum([
  "invalid_input",
  "signed_out",
  "not_found",
  "not_confirmed",
  "doctor_unavailable",
  "too_early",
  "too_late",
  "ended",
  "not_admitted",
  "patient_not_waiting",
  "rate_limited",
  "unavailable",
]);
export type ConsultationError = z.infer<typeof consultationErrorSchema>;

export const consultationStatusSchema = z.enum([
  "scheduled",
  "waiting",
  "live",
  "ended",
  "cancelled",
]);
export const consultationResultSchema = z.enum([
  "completed",
  "too_short",
  "doctor_absent",
  "patient_absent",
  "technical_failure",
]);
export const consultationBlockedSchema = z.enum([
  "ended",
  "not_confirmed",
  "doctor_unavailable",
  "too_early",
  "too_late",
]);

const time = z.string().min(1);
const person = z.object({
  reference: z.string(),
  name: z.string(),
  speciality: z.string().nullable(),
});

/** One row of a person's own list. */
export const consultationSummarySchema = z.object({
  id: z.uuid(),
  reference: z.string(),
  startsAt: time,
  endsAt: time,
  opensAt: time,
  closesAt: time,
  status: consultationStatusSchema,
  result: consultationResultSchema.nullable(),
  /** Why it cannot be joined right now; null when it can. */
  blocked: consultationBlockedSchema.nullable(),
  doctor: person,
  patientName: z.string(),
});
export type ConsultationSummary = z.infer<typeof consultationSummarySchema>;

export const consultationStateSchema = consultationSummarySchema.extend({
  serverNow: time,
  patientWaiting: z.boolean(),
  admitted: z.boolean(),
  canEnd: z.boolean(),
});
export type ConsultationState = z.infer<typeof consultationStateSchema>;

export const joinResponseSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("waiting") }),
  z.object({ state: z.literal("ready"), url: z.string(), token: z.string(), expiresAt: time }),
]);
export type JoinResponse = z.infer<typeof joinResponseSchema>;

export const checkInRequestSchema = z.object({
  /** The provider's id of this connection (LiveKit: the local participant's sid). */
  connection: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  camera: z.boolean(),
  microphone: z.boolean(),
});
export type CheckInRequest = z.infer<typeof checkInRequestSchema>;
export const checkInResponseSchema = z.object({ ended: z.boolean() });
export const doneResponseSchema = z.object({ ok: z.literal(true) });
export const errorResponseSchema = z.object({ error: consultationErrorSchema });

/** VID2 (docs/specs/consult-chat-waiting-room.md): one chat message of a consultation. `seq` is 1, 2, 3… within it. */
export const consultationMessageSchema = z.object({
  seq: z.number().int().positive(),
  from: z.enum(["patient", "doctor"]),
  body: z.string(),
  sentAt: time,
});
export type ConsultationMessage = z.infer<typeof consultationMessageSchema>;
export const MESSAGE_MAX_LENGTH = 1000;
export const sendMessageRequestSchema = z.object({
  /** Made by the device, once per message: sending the same one again adds nothing. */
  clientId: z.uuid(),
  body: z.string().trim().min(1).max(MESSAGE_MAX_LENGTH),
});
export type SendMessageRequest = z.infer<typeof sendMessageRequestSchema>;
export const messagesResponseSchema = z.object({ messages: z.array(consultationMessageSchema) });
export const sendMessageResponseSchema = z.object({ message: consultationMessageSchema });

export const CONSULTATION_ACTIONS = [
  "state",
  "join",
  "check-in",
  "admit",
  "end",
  "messages",
  "send",
] as const;
export type ConsultationAction = (typeof CONSULTATION_ACTIONS)[number];
