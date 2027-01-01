import { useCallback, useEffect, useRef, useState } from "react";
import type {
  CheckInRequest,
  ConsultationClient,
  ConsultationError,
  ConsultationState,
} from "@acurexpress/api-contract";
import { WAITING_POLL_SECONDS } from "..";

/**
 * The steps of one consultation for one person, without any screen (React only, no browser API), so the web call pages and
 * the mobile app can share it. The server decides every step; this asks it and remembers the answer.
 *   lobby: not joined yet · waiting: the patient, until the doctor admits · call · left: they left and may come back · ended
 */
export type ConsultationPhase = "lobby" | "waiting" | "call" | "left" | "ended";

/** After these there is nothing to retry. */
const FINAL: ReadonlySet<ConsultationError> = new Set(["ended", "too_late", "not_confirmed"]);
/** A wait goes on through these: the network or the server had a moment. */
const PASSING: ReadonlySet<ConsultationError> = new Set(["unavailable", "rate_limited"]);

export interface Consultation {
  phase: ConsultationPhase;
  state: ConsultationState;
  /** The pass for the provider's room, in phase "call". */
  pass: { url: string; token: string } | null;
  error: ConsultationError | null;
  busy: boolean;
  join(): Promise<void>;
  admit(): Promise<void>;
  end(): Promise<void>;
  leave(): void;
  /** The provider says the room is gone. */
  closed(): void;
  checkIn(input: CheckInRequest): Promise<void>;
}

export function useConsultation({
  client,
  initial,
  side,
}: {
  client: ConsultationClient;
  initial: ConsultationState;
  side: "patient" | "doctor";
}): Consultation {
  const id = initial.id;
  const [phase, setPhase] = useState<ConsultationPhase>(
    initial.status === "ended" || initial.status === "cancelled" ? "ended" : "lobby",
  );
  const [state, setState] = useState(initial);
  const [pass, setPass] = useState<Consultation["pass"]>(null);
  const [error, setError] = useState<ConsultationError | null>(null);
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  /** Leaving raises it: an answer to an older question must not bring the person back in, camera on. */
  const attempt = useRef(0);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    const result = await client.state(id);
    if (!alive.current || !result.ok) return;
    setState(result.data);
    if (result.data.status === "ended" || result.data.status === "cancelled") setPhase("ended");
  }, [client, id]);

  const fail = useCallback(
    (key: ConsultationError) => {
      setError(key);
      if (!FINAL.has(key)) return;
      setPass(null);
      setPhase("ended");
      void refresh();
    },
    [refresh],
  );

  const askToJoin = useCallback(async () => {
    const mine = attempt.current;
    const result = await client.join(id);
    if (!alive.current || mine !== attempt.current) return;
    if (!result.ok) {
      fail(result.error);
      if (!PASSING.has(result.error) && !FINAL.has(result.error))
        setPhase((p) => (p === "waiting" ? "lobby" : p));
      return;
    }
    setError(null);
    if (result.data.state === "waiting") {
      setPhase((p) => (p === "lobby" || p === "left" ? "waiting" : p));
      return;
    }
    setPass({ url: result.data.url, token: result.data.token });
    setPhase("call");
  }, [client, fail, id]);

  const run = useCallback(async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } finally {
      if (alive.current) setBusy(false);
    }
  }, []);

  // The waiting patient asks again every few seconds: that is both "am I admitted?" and "I am still here".
  useEffect(() => {
    if (phase !== "waiting") return;
    const timer = setInterval(() => void askToJoin(), WAITING_POLL_SECONDS * 1000);
    return () => clearInterval(timer);
  }, [phase, askToJoin]);

  // The doctor sees who is waiting; everyone in the lobby sees the window open. Ended consultations are not polled.
  useEffect(() => {
    if (phase === "ended" || phase === "waiting" || (phase === "call" && side === "patient"))
      return;
    const timer = setInterval(() => void refresh(), WAITING_POLL_SECONDS * 1000);
    return () => clearInterval(timer);
  }, [phase, side, refresh]);

  return {
    phase,
    state,
    pass,
    error,
    busy,
    join: () => run(askToJoin),
    admit: () =>
      run(async () => {
        const result = await client.admit(id);
        if (!alive.current) return;
        setError(null);
        if (!result.ok) fail(result.error);
        await refresh();
      }),
    end: () =>
      run(async () => {
        const result = await client.end(id);
        if (!alive.current) return;
        if (!result.ok && result.error !== "ended") {
          setError(result.error);
          return;
        }
        setError(null);
        setPass(null);
        setPhase("ended");
        await refresh();
      }),
    leave: () => {
      attempt.current += 1;
      setPass(null);
      setPhase("left");
    },
    closed: () => {
      setPass(null);
      setPhase("ended");
      void refresh();
    },
    checkIn: async (input) => {
      const result = await client.checkIn(id, input);
      if (!alive.current || !result.ok || !result.data.ended) return;
      setPass(null);
      setPhase("ended");
      void refresh();
    },
  };
}
