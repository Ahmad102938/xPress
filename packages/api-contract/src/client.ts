import type { z } from "zod";
import {
  checkInResponseSchema,
  consultationStateSchema,
  doneResponseSchema,
  errorResponseSchema,
  joinResponseSchema,
  messagesResponseSchema,
  sendMessageResponseSchema,
  type CheckInRequest,
  type ConsultationAction,
  type ConsultationError,
  type ConsultationState,
  type JoinResponse,
  type SendMessageRequest,
} from "./consultations";

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ConsultationError };

interface ResponseLike {
  ok: boolean;
  json(): Promise<unknown>;
}
/** The part of `fetch` this client needs; browsers and React Native both have it. */
export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string; cache?: "no-store" },
) => Promise<ResponseLike>;

export interface ApiClientOptions {
  /** "" on the web (same site); the site's address in the mobile app. */
  baseUrl?: string;
  fetch: FetchLike;
  /** The mobile app returns its Bearer header here; the web app uses its cookie and needs none. */
  headers?: () => Promise<Record<string, string>> | Record<string, string>;
}

/** The consultation calls. Never throws: a failed or unreadable answer is `unavailable`. */
export function createConsultationClient({ baseUrl = "", fetch, headers }: ApiClientOptions) {
  async function call<S extends z.ZodType>(
    id: string,
    action: ConsultationAction,
    schema: S,
    body?: unknown,
    query = "",
  ): Promise<ApiResult<z.output<S>>> {
    try {
      const get = action === "state" || action === "messages";
      const response = await fetch(
        `${baseUrl}/api/v1/consultations/${encodeURIComponent(id)}/${action}${query}`,
        {
          method: get ? "GET" : "POST",
          cache: "no-store",
          headers: {
            accept: "application/json",
            ...(get ? {} : { "content-type": "application/json" }),
            ...(await headers?.()),
          },
          ...(get ? {} : { body: JSON.stringify(body ?? {}) }),
        },
      );
      const json = await response.json();
      if (!response.ok) {
        const parsed = errorResponseSchema.safeParse(json);
        return { ok: false, error: parsed.success ? parsed.data.error : "unavailable" };
      }
      const parsed = schema.safeParse(json);
      return parsed.success ? { ok: true, data: parsed.data } : { ok: false, error: "unavailable" };
    } catch {
      return { ok: false, error: "unavailable" };
    }
  }
  return {
    state: (id: string): Promise<ApiResult<ConsultationState>> =>
      call(id, "state", consultationStateSchema),
    join: (id: string): Promise<ApiResult<JoinResponse>> => call(id, "join", joinResponseSchema),
    checkIn: (id: string, body: CheckInRequest) =>
      call(id, "check-in", checkInResponseSchema, body),
    admit: (id: string) => call(id, "admit", doneResponseSchema),
    end: (id: string) => call(id, "end", doneResponseSchema),
    /** Messages after `after` (a `seq`; 0 for all), oldest first. */
    messages: (id: string, after: number) =>
      call(id, "messages", messagesResponseSchema, undefined, `?after=${after}`),
    send: (id: string, body: SendMessageRequest) =>
      call(id, "send", sendMessageResponseSchema, body),
  };
}
export type ConsultationClient = ReturnType<typeof createConsultationClient>;
