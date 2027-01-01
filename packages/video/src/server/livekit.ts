import { AccessToken, LiveKitAPI, TrackSource, WebhookReceiver } from "livekit-server-sdk";
import {
  ROOM_EMPTY_SECONDS,
  ROOM_MAX_PARTICIPANTS,
  ROOM_RECONNECT_SECONDS,
  TOKEN_TTL_SECONDS,
  type VideoEvent,
  type VideoProvider,
} from "..";
import type { VideoConfig } from "./config";

/** The LiveKit room calls we use; tests pass their own. */
export interface RoomApi {
  createRoom(options: {
    name: string;
    emptyTimeout: number;
    departureTimeout: number;
    maxParticipants: number;
  }): Promise<unknown>;
  deleteRoom(room: string): Promise<unknown>;
  listParticipants(room: string): Promise<Array<{ identity: string; sid: string }>>;
}

const EVENT_TYPES: Record<string, VideoEvent["type"]> = {
  room_started: "room_started",
  room_finished: "room_finished",
  participant_joined: "joined",
  participant_left: "left",
  participant_connection_aborted: "aborted",
};

const isMissingRoom = (error: unknown) => {
  const e = error as { status?: unknown; code?: unknown } | null;
  return e?.status === 404 || e?.code === "not_found";
};

const noRooms: RoomApi = {
  createRoom: async () => undefined,
  deleteRoom: async () => undefined,
  listParticipants: async () => [],
};

/**
 * LiveKit as our VideoProvider. Only random room and identity strings are ever sent: no name, metadata or booking id.
 * Room calls time out after 8 seconds, so a slow provider becomes "unavailable" instead of a hanging page.
 */
export function createLiveKitProvider(
  config: VideoConfig,
  { rooms, now = Date.now }: { rooms?: RoomApi; now?: () => number } = {},
): VideoProvider {
  if (typeof window !== "undefined") throw new Error("The video provider is server-only.");
  const api: RoomApi =
    rooms ??
    (config.fake
      ? noRooms
      : new LiveKitAPI({
          host: config.url.replace(/^ws/, "http"),
          apiKey: config.apiKey,
          secret: config.apiSecret,
          requestTimeout: 8,
        }).room);
  const receiver = new WebhookReceiver(config.apiKey, config.apiSecret);

  return {
    async createRoom(room) {
      await api.createRoom({
        name: room,
        emptyTimeout: ROOM_EMPTY_SECONDS,
        departureTimeout: ROOM_RECONNECT_SECONDS,
        maxParticipants: ROOM_MAX_PARTICIPANTS,
      });
    },
    async createJoinToken({ room, identity }) {
      const token = new AccessToken(config.apiKey, config.apiSecret, {
        identity,
        ttl: TOKEN_TTL_SECONDS,
      });
      token.addGrant({
        roomJoin: true,
        room,
        canPublish: true,
        canPublishSources: [TrackSource.CAMERA, TrackSource.MICROPHONE],
        canSubscribe: true,
        canPublishData: false,
        canUpdateOwnMetadata: false,
      });
      return {
        url: config.url.replace(/^http/, "ws"),
        token: await token.toJwt(),
        expiresAt: new Date(now() + TOKEN_TTL_SECONDS * 1000).toISOString(),
      };
    },
    async endRoom(room) {
      try {
        await api.deleteRoom(room);
      } catch (error) {
        if (!isMissingRoom(error)) throw error;
      }
    },
    async listParticipants(room) {
      try {
        const people = await api.listParticipants(room);
        return people.map((p) => ({ identity: p.identity, connection: p.sid }));
      } catch (error) {
        if (isMissingRoom(error)) return [];
        throw error;
      }
    },
    async verifyWebhook(rawBody, authorization) {
      if (!authorization) return null;
      let event;
      try {
        event = await receiver.receive(rawBody, authorization);
      } catch {
        return null;
      }
      const type = EVENT_TYPES[event.event];
      const room = event.room?.name;
      if (!type || !event.id || !room) return "ignored";
      const person = type === "joined" || type === "left" || type === "aborted";
      if (person && (!event.participant?.identity || !event.participant.sid)) return "ignored";
      return {
        id: event.id,
        type,
        room,
        identity: person ? (event.participant?.identity ?? null) : null,
        connection: person ? (event.participant?.sid ?? null) : null,
        at: new Date(Number(event.createdAt) * 1000).toISOString(),
      };
    },
  };
}
