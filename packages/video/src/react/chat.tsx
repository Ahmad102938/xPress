"use client";

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Lock, SendHorizontal, X } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import {
  MESSAGE_MAX_LENGTH,
  type ConsultationError,
  type ConsultationMessage,
} from "@acurexpress/api-contract";
import { Button, cn } from "@acurexpress/ui";
import type { ConsultationChat } from "../hooks";

type Side = "patient" | "doctor";

/** The messages as bubbles: ours on the right, theirs on the left, each with its writer and time. Plain text only. */
export function MessageList({
  messages,
  side,
  peerName,
}: {
  messages: readonly ConsultationMessage[];
  side: Side;
  peerName: string;
}) {
  const t = useTranslations("videoCall");
  const format = useFormatter();
  return (
    <ol className="grid gap-3">
      {messages.map((m) => {
        const own = m.from === side;
        return (
          <li
            key={m.seq}
            className={cn("grid gap-1", own ? "justify-items-end" : "justify-items-start")}
          >
            <p className="text-[13px] text-body">
              <span className="font-semibold">{own ? t("you") : peerName}</span>{" "}
              <time dateTime={m.sentAt}>
                {format.dateTime(new Date(m.sentAt), {
                  timeStyle: "short",
                  timeZone: "Asia/Kolkata",
                })}
              </time>
            </p>
            <p
              className={cn(
                "max-w-[85%] rounded-xl px-3 py-2 text-sm break-words whitespace-pre-wrap",
                own ? "bg-brand-blue text-white" : "bg-tint-blue text-ink",
              )}
            >
              {m.body}
            </p>
          </li>
        );
      })}
    </ol>
  );
}

const ERRORS = ["rate_limited", "not_admitted", "ended", "too_late"] as const;
const errorKey = (error: ConsultationError) => ERRORS.find((key) => key === error) ?? "other";

/** The chat beside (wide) or over (narrow) the picture. Its size comes from the parent. */
export function ChatPanel({
  id,
  chat,
  side,
  peerName,
  focusOnOpen,
  onClose,
}: {
  id: string;
  chat: ConsultationChat;
  side: Side;
  peerName: string;
  /** The person pressed Chat (rather than the screen opening it for them). */
  focusOnOpen: boolean;
  onClose: () => void;
}) {
  const t = useTranslations("videoCall.chat");
  const [text, setText] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const count = chat.messages.length;

  useEffect(() => {
    if (focusOnOpen) box.current?.focus();
  }, [focusOnOpen]);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [count]);

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    const sent = text;
    // Typing may go on while it is sent: clear only what was sent.
    if (await chat.send(sent)) setText((now) => (now === sent ? "" : now));
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") return onClose();
    // On a touch keyboard, and while composing Hindi, Enter belongs to the text.
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    if (globalThis.matchMedia?.("(pointer: coarse)").matches) return;
    event.preventDefault();
    void submit();
  };

  return (
    <section
      id={id}
      aria-label={t("title")}
      className="absolute inset-0 flex flex-col overflow-hidden rounded-xl border border-line bg-panel"
    >
      <div className="flex items-center justify-between gap-2 border-b border-line py-1 pr-1 pl-4">
        <h2 className="text-base font-bold text-ink">{t("title")}</h2>
        <Button type="button" variant="ghost" size="icon" aria-label={t("close")} onClick={onClose}>
          <X aria-hidden="true" />
        </Button>
      </div>
      <div
        ref={log}
        role="log"
        aria-label={t("messages")}
        tabIndex={0}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3"
      >
        <p className="mb-3 flex items-start gap-2 rounded-lg bg-tint-blue p-2 text-[13px] text-ink">
          <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {t("private", { name: peerName })}
        </p>
        {count === 0 ? (
          <p className="text-sm text-body">{t("empty")}</p>
        ) : (
          <MessageList messages={chat.messages} side={side} peerName={peerName} />
        )}
      </div>
      <form onSubmit={submit} className="grid gap-1 border-t border-line p-2">
        {chat.error && (
          <p role="alert" className="text-[13px] font-semibold text-error">
            {t(`errors.${errorKey(chat.error)}`)}
          </p>
        )}
        <div className="flex items-end gap-2">
          <textarea
            ref={box}
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={onKeyDown}
            aria-label={t("write")}
            placeholder={t("write")}
            maxLength={MESSAGE_MAX_LENGTH}
            rows={1}
            autoComplete="off"
            className="field-sizing-content max-h-24 min-h-11 min-w-0 flex-1 resize-none rounded-lg border border-input bg-panel px-3 py-2.5 text-base text-ink placeholder:text-body md:text-sm"
          />
          <Button
            type="submit"
            size="icon"
            aria-label={t("send")}
            disabled={chat.sending || text.trim() === ""}
          >
            <SendHorizontal aria-hidden="true" />
          </Button>
        </div>
      </form>
    </section>
  );
}

/** After the call: what was written, read-only. Nothing at all when nobody wrote. */
export function ChatHistory({
  messages,
  side,
  peerName,
}: {
  messages: readonly ConsultationMessage[];
  side: Side;
  peerName: string;
}) {
  const t = useTranslations("videoCall.chat");
  if (messages.length === 0) return null;
  return (
    <section
      aria-labelledby="chat-history"
      className="panel grid gap-3 border border-line p-4 md:p-6"
    >
      <h2 id="chat-history" className="text-base font-bold text-ink">
        {t("history")}
      </h2>
      <MessageList messages={messages} side={side} peerName={peerName} />
    </section>
  );
}
