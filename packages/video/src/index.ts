/**
 * The video provider as the rest of the code sees it (docs/specs/consult-video-livekit.md §7.1). Types only, no platform
 * code, so servers, browsers and the mobile app can import it. LiveKit is the one implementation (./server).
 */
export interface VideoEvent {
  /** The provider's own id: the same event delivered twice has the same id. */
  id: string;
  type: "room_started" | "room_finished" | "joined" | "left" | "aborted";
  room: string;
  /** Joined, left and aborted only. */
  identity: string | null;
  connection: string | null;
  /** ISO time the provider says it happened. */
  at: string;
}

export interface VideoProvider {
  /** Creates the two-person room, or leaves an existing one as it is. */
  createRoom(room: string): Promise<void>;
  /** A short-lived pass for one person and one room. Names are never part of it. */
  createJoinToken(input: {
    room: string;
    identity: string;
  }): Promise<{ url: string; token: string; expiresAt: string }>;
  /** Disconnects everyone and removes the room. A room that is already gone is a success. */
  endRoom(room: string): Promise<void>;
  listParticipants(room: string): Promise<Array<{ identity: string; connection: string }>>;
  /** `null`: not genuine. `"ignored"`: genuine, but of a kind we do not use. */
  verifyWebhook(
    rawBody: string,
    authorization: string | null,
  ): Promise<VideoEvent | "ignored" | null>;
}

export const ROOM_MAX_PARTICIPANTS = 2;
export const TOKEN_TTL_SECONDS = 600;
/** Seconds a room stays open with nobody in it: before the first person, and while someone reconnects. */
export const ROOM_EMPTY_SECONDS = 600;
export const ROOM_RECONNECT_SECONDS = 120;
export const CHECK_IN_SECONDS = 30;
export const WAITING_POLL_SECONDS = 5;
/** Chat: how often to ask for new messages with the chat open, and closed (for the unread number). */
export const CHAT_OPEN_POLL_SECONDS = 3;
export const CHAT_CLOSED_POLL_SECONDS = 6;
