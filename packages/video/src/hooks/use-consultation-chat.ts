import { useCallback, useEffect, useRef, useState } from "react";
import type {
  ConsultationClient,
  ConsultationError,
  ConsultationMessage,
} from "@acurexpress/api-contract";
import { CHAT_CLOSED_POLL_SECONDS, CHAT_OPEN_POLL_SECONDS } from "..";

/** live: during the call, keep asking. once: after it, read what was written. off: nothing to read yet. */
export type ChatMode = "off" | "live" | "once";

export interface ConsultationChat {
  /** False until the server has answered, and when this visit has no chat (booked for an adult relative). */
  available: boolean;
  messages: readonly ConsultationMessage[];
  /** The other person's messages that arrived while the chat was closed. */
  unread: number;
  /** null: the screen has not decided yet (a wide one starts open). */
  open: boolean | null;
  setOpen(open: boolean): void;
  sending: boolean;
  /** Why the last message was not sent. */
  error: ConsultationError | null;
  /** True when it was stored; the screen keeps the text otherwise. */
  send(body: string): Promise<boolean>;
}

const merge = (old: readonly ConsultationMessage[], more: readonly ConsultationMessage[]) => {
  const known = new Set(old.map((m) => m.seq));
  const added = more.filter((m) => !known.has(m.seq));
  return added.length ? [...old, ...added].sort((a, b) => a.seq - b.seq) : old;
};

/**
 * The chat of one consultation (docs/specs/consult-chat-waiting-room.md), without any screen: React only, so the web call
 * pages and the mobile app share it. `newId` is for platforms without `crypto.randomUUID`.
 */
export function useConsultationChat({
  client,
  id,
  side,
  mode,
  newId = () => globalThis.crypto.randomUUID(),
}: {
  client: ConsultationClient;
  id: string;
  side: "patient" | "doctor";
  mode: ChatMode;
  newId?: () => string;
}): ConsultationChat {
  const [messages, setMessages] = useState<readonly ConsultationMessage[]>([]);
  const [open, setOpenState] = useState<boolean | null>(null);
  const [seen, setSeen] = useState(0);
  const [available, setAvailable] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<ConsultationError | null>(null);
  /** Moved by the list only: our own message may be stored after one of theirs that we have not read yet. */
  const cursor = useRef(0);
  const loading = useRef(false);
  const failed = useRef<{ clientId: string; body: string } | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    if (loading.current) return false;
    loading.current = true;
    const result = await client.messages(id, cursor.current);
    loading.current = false;
    if (!alive.current) return false;
    if (!result.ok) {
      if (result.error === "not_found") setAvailable(false);
      return false;
    }
    setAvailable(true);
    const fresh = result.data.messages;
    cursor.current = Math.max(cursor.current, ...fresh.map((m) => m.seq));
    setMessages((old) => merge(old, fresh));
    return true;
  }, [client, id]);

  const seconds = open ? CHAT_OPEN_POLL_SECONDS : CHAT_CLOSED_POLL_SECONDS;
  useEffect(() => {
    if (mode === "off") return;
    // A macrotask, so the first question is asked the same way as the next ones.
    const first = setTimeout(() => void ask(), 0);
    const timer = setInterval(() => void ask(), seconds * 1000);
    async function ask() {
      // After the call one good answer is enough; a failed one is asked again.
      if ((await load()) && mode === "once") clearInterval(timer);
    }
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [mode, seconds, load]);

  const latest = messages.at(-1)?.seq ?? 0;
  return {
    available,
    messages,
    unread: open ? 0 : messages.filter((m) => m.from !== side && m.seq > seen).length,
    open,
    setOpen: (next) => {
      setSeen(open ? latest : seen);
      setOpenState(next);
    },
    sending,
    error,
    send: async (text) => {
      const body = text.trim();
      if (!body || sending) return false;
      // The same text again after a failure may already be stored: keep its id, so it is stored once.
      const message = failed.current?.body === body ? failed.current : { clientId: newId(), body };
      setSending(true);
      const result = await client.send(id, message);
      failed.current = result.ok ? null : message;
      if (!alive.current) return result.ok;
      setSending(false);
      setError(result.ok ? null : result.error);
      if (result.ok) setMessages((old) => merge(old, [result.data.message]));
      return result.ok;
    },
  };
}
