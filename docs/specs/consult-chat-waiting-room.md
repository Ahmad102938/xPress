# VID2: call chat, waiting room and call layout

Status: built 2027-01-01; migration on xPress 2027-01-02. Builds on `consult-video-livekit.md` (VID1), whose rules all still hold.

## 1. Goal

1. The patient's waiting room looks like a place, not one line of text.
2. During a call the patient and the doctor can write to each other, beside the video on wide screens.
3. Both work from 360 px up, in both apps, and the future mobile app reuses everything except the web screens.

Owner decisions, 2027-01-01: chat is built now (changes OQ-11 of `online-consultation.md`, "no chat in v1"; within G9, "chat only inside a consultation"), and **messages are saved with the visit in our own database**. LiveKit never receives the text: the pass keeps `canPublishData: false`.

Not in this task: files or pictures, editing or deleting a message, read receipts, typing signs, chat before admission or after the call, notifications, staff access, prescriptions.

## 2. Data: `consultation_messages` (new migration `20270102090000_vid1e_consultation_messages.sql`)

| Column | Rule |
|---|---|
| `consultation_id` | references `consultations`, on delete restrict |
| `seq` | 1, 2, 3… within one consultation; given while its row is locked, so a reader who has seen `seq` n has seen everything before it. Primary key with `consultation_id` |
| `sender_role` | `patient` or `doctor` |
| `client_id` | uuid made by the sender's device; unique per consultation and role, so sending again after a lost answer adds nothing. Changed words need a new id |
| `body` | 1 to 1,000 characters after cleaning |
| `sent_at` | database clock |

- RLS on, no policies, **no grants to any API role**: the two functions below are the only way in. Append-only: update, delete and truncate raise, as for `consultation_events`.
- It is health data. Text never goes into logs, audit entries, alerts, notifications, events or errors. Staff have no function that returns it.
- How long messages are kept is HCQ's decision (§7). Until then nothing deletes them.

## 3. Functions (security definer, `authenticated` only)

`consultation_message_send(p_id uuid, p_side text, p_client_id uuid, p_body text) → jsonb` (the stored message)
1. The caller is a party (`consultation_party`) and the visit may have a chat (`consultation_chat_allowed`): else `not_found`.
2. Cleaning: control characters except the line break, and text-direction overrides (U+202A-202E, U+2066-2069), are removed; joiners stay, Hindi needs them; the ends are trimmed. Empty or over 1,000 characters: `invalid_input`. All checks come before the insert, so a failed constraint never writes a message into the database log.
3. The consultation row is locked. The same `client_id` from the same side returns the stored message, even if the call has ended since; with other words it is `invalid_input`, never a silent loss.
4. `consultation_access` (joinable now), then status `live` (the patient was admitted): else its usual keys or `not_admitted`. So a suspended doctor cannot write.
5. More than 20 messages from one side in a minute, or 250 from one side in all: `rate_limited`.

**Who has a chat.** The patient's side is the account that booked. It may see health records only of its own profile and of children under 18 (`view_records`, until D22 covers adults). For an adult relative neither side gets a chat, so a doctor never writes advice that nobody can read. The check is on the booker, whichever side asks.

`consultation_messages_list(p_id uuid, p_side text, p_after integer) → jsonb` (array, oldest first, `seq > p_after`)
- Party and the rule above. After the call the doctor of the visit always keeps reading their own record, also when suspended; the patient's side reads while it may see the records. No writes.

Turning the flag off does not stop chat in a running call (VID1 rule: the flag stops joining, never a running call).

## 4. API (`packages/api-contract`, additive)

| Request | Answer |
|---|---|
| `GET /api/v1/consultations/[id]/messages?after=<seq>` | `{ messages: [{ seq, from, body, sentAt }] }` |
| `POST /api/v1/consultations/[id]/send` `{ clientId, body }` | `{ message }` |

Same handler, gate, same-origin check, limiter and error keys as the other actions. A successful `messages` is not logged, a refused one logs its error key; `send` logs the outcome only. Before the database is asked, the handler removes NUL and half emoji, which Postgres would quote in its error log. `after` is a whole number from 0.

**Delivery** is polling, because it needs no new service and works the same on mobile: every 3 s with the chat open, every 6 s closed (for the unread number). With the doctor's state check this is at most about 55 requests a minute while writing fast, under the 120 limit.

## 5. Shared code

`packages/video/hooks` `useConsultationChat({ client, id, polling, open })` → `{ messages, unread, sending, error, send }`. React only. It keeps the `client_id` of a failed message, so Send again cannot duplicate it. `after` moves only with list answers, never with our own send, so a message stored just before ours is not skipped. Unread: the other person's messages that arrived while the chat was closed (after a page reload, all of theirs). The hook lives in each app's `ConsultationRoom`, above `CallStage`, so reconnecting loses nothing. `available` stays false until the server answers, and then the screens show no chat at all; the doctor's starts once the patient is admitted.

The call screen asks during the call; the ended screen asks until the first good answer.

## 6. Screens

**Waiting room** (`WaitingRoom`, `@acurexpress/video/preview`): own camera picture, the doctor's initials, name and speciality, the visit time, three steps (You are here · The doctor lets you in · The call starts), short tips, and Leave waiting room. The picture starts by itself only if the camera was checked before joining; otherwise the check button shows. Leaving stops the 5-second question, so the doctor no longer sees the patient as waiting after 30 seconds, and a late answer to an older question is ignored, so nobody is pulled back in with the camera on. If the doctor admitted them in that moment, Rejoin goes straight into the call.

**Call** (`CallStage`): picture and a centred control bar (Mute, Stop video, Chat with the unread number, Leave, and the doctor's End for both). The layout follows the width of the call area, not the window, because the doctor's page has a side menu.

| Call area | Chat |
|---|---|
| 768 px and wider | a column beside the video, as tall as the video; open at the start |
| narrower | covers the picture while open; sound goes on, the controls stay; closed at the start |

On phones the call buttons stay at the bottom of the screen in place of the site's bottom menu (`html[data-action-bar]`).

New messages are announced politely to screen readers. Enter sends, Shift+Enter starts a new line; on touch screens Enter starts a new line. Opening the chat puts the cursor in the box; closing returns to the Chat button. The chat says: messages are saved with this visit, and only these two people can see them. A failed message stays in the box.

**After the call**: if there are messages, both people see them read-only on the consultation page.

## 7. Open for HCQ

- How long messages are kept, and what happens to them when a patient asks for deletion.
- Whether reading the chat after the call needs an access log entry, as `online-consultation.md` asks for notes and prescriptions. Only the two people of the visit can read it today.
- Retention must be decided before real patients use the chat: append-only rows cannot be erased on request today.
- The product context should record chat inside a consultation (lead).

## 8. Tests

pgTAP `55_vid1e_consultation_messages.test.sql`: send and list by each side; other patient, other doctor, staff and signed-out refused; before admission, after the end, suspended doctor; cleaning and length; same `client_id`; 20 a minute; append-only; no table access for API roles. Unit: contract, handler (method, body, origin, no text in logs), hook (order, unread, retry with the same id), screens in both apps. Browser: waiting room and a chat in both directions, axe, 360 and 1280 px, with `VIDEO_PROVIDER=fake`; one real call by hand with a local LiveKit server.

Roll-out: database, then web, then partner, so a doctor never writes to a patient whose page has no chat yet. An older app or database shows no chat.

## 9. Review record

2027-01-01, one goldfish review. Verdict before changes: not ready. Accepted and now in the text: an edited retry, the cursor, the health-record rule, late answers after leaving, text in the database log, a retry after the end, the chat before admission, where the hook lives, the camera left on. Not changed: with the flag off the consultation pages are hidden as in VID1, so old messages are too; `rate_limited` keeps one wording, because installed apps reject unknown error keys.
