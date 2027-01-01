import type { VideoEvent, VideoProvider } from "..";

export interface WebhookDeps {
  provider: VideoProvider | null;
  /** Stores the event once (service role). Throws when the database failed, so the provider sends it again. */
  record: (event: VideoEvent) => Promise<{ outcome: string; closeRoom: boolean }>;
  log: (outcome: string) => void;
}
const MAX_BYTES = 64 * 1024;
const empty = (status: number) =>
  new Response(null, { status, headers: { "cache-control": "no-store" } });

/** Reads at most `max` bytes; null when there are more (the header alone cannot be trusted). */
async function readBody(request: Request, max: number): Promise<string | null> {
  if (Number(request.headers.get("content-length") ?? 0) > max) return null;
  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

/**
 * The provider's webhook (docs/specs/consult-video-livekit.md §9). Nothing is stored before the signature over the raw body
 * is checked. 401 not genuine, 413/415 not a webhook, 500 please send again, 200 everything else (duplicates included).
 */
export async function handleVideoWebhook(request: Request, deps: WebhookDeps): Promise<Response> {
  const done = (status: number, outcome: string) => {
    deps.log(outcome);
    return empty(status);
  };
  if (!deps.provider) return done(503, "unavailable");
  if (!/^application\/webhook\+json\s*(;|$)/i.test(request.headers.get("content-type") ?? ""))
    return done(415, "invalid_input");
  const body = await readBody(request, MAX_BYTES);
  if (body === null) return done(413, "invalid_input");
  const event = await deps.provider.verifyWebhook(body, request.headers.get("authorization"));
  if (event === null) return done(401, "invalid_signature");
  if (event === "ignored") return done(200, "ignored");
  try {
    const { outcome, closeRoom } = await deps.record(event);
    if (closeRoom) await deps.provider.endRoom(event.room).catch(() => undefined);
    return done(200, outcome);
  } catch {
    return done(500, "failed");
  }
}

/** The clean-up job: ends the provider rooms of closed calls. Counts only. */
export async function closeLeftoverRooms(deps: {
  provider: VideoProvider;
  list: () => Promise<string[]>;
  mark: (room: string) => Promise<void>;
}): Promise<{ closed: number; failed: number }> {
  let closed = 0;
  let failed = 0;
  for (const room of await deps.list()) {
    try {
      await deps.provider.endRoom(room);
      await deps.mark(room);
      closed += 1;
    } catch {
      failed += 1;
    }
  }
  return { closed, failed };
}
