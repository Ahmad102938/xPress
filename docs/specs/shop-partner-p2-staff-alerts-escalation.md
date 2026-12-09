# P2: Staff alerts and escalation for shop requests

Status: rev 2, approved by the product owner on 2026-12-09. Build in progress. Rev 1 was reviewed by five Goldfish reviewers (verdict "not
ready", report `egm-review-p2/consolidated_review_report.md`, a working folder that is not committed). Rev 2
applies every blocker and major and the owner's answers of 2026-12-09 (§9). Builds on P1
(docs/specs/shop-partner-p1.md); the P1 migrations are applied to the remote and are never edited.

## 1. Why and scope

P1 lets a shop partner send change requests and submit the profile, and lets staff approve or reject them.
Missing (owner, 2026-12-08): staff are never told that something is waiting, and a reviewer cannot pass a
hard case to a senior. The partner must be told what happens at each step.

**In scope:** shop change requests and shop profile reviews: an admin in-app alert list and bell, escalation
to a senior reviewer, sending an escalation back, partner in-app notices for escalation.
**Out of scope:** email or SMS, assignment ("pick up"), response-time targets, clinic and doctor records,
and everything in the later module list.

## 2. Terms

- **Reviewer:** a staff member with `partner.shop.decide` (today: Medical Shop Admin, Admin, Super Admin).
- **Senior reviewer:** a reviewer who also has the new permission `partner.escalations.decide` (today: Admin
  and Super Admin; roles are data, so HCQ can change this without code).
- **Usable staff member:** `staff_record_usable(user_id)` is true (active, confirmed login email, at least one
  active role). This is a property of the record, not of a session.
- **own_record (P1):** staff never act on a shop whose `owner_user_id` is themselves.
- **D16 (P1):** P1 tables have RLS on, no policies and no privileges for API roles; all access is through
  definer functions.
- **Escalated:** a pending change request, or a profile in review, that only a senior reviewer may decide.

## 3. Flows

### 3.1 Change request
1. Partner sends it (P1, unchanged).
2. It appears in the **alert list** of every reviewer who may decide it (§5.1); the bell shows how many are
   new since the reviewer last opened the list.
3. A reviewer opens it (alert → shop page, change requests card) and either approves, rejects with a reason
   (P1, partner told), or **escalates with a reason**:
   - only if at least one other usable senior reviewer exists who is not the shop owner and not the caller,
     else `no_senior_available` (nothing changes);
   - the request stays `pending`, gets `escalated_at`, `escalated_by`, `escalation_reason`;
   - it leaves ordinary reviewers' alert lists and enters seniors' lists as "Escalated";
   - the partner gets notice `change_escalated`: "Your change to <field> is with a senior HCQ reviewer".
     The partner never sees the reason.
4. While escalated, only a senior reviewer may approve or reject (`escalated_senior_only` otherwise).
   Ordinary reviewers see it read-only with the reason and who escalated it.
5. A senior reviewer approves or rejects (partner told, P1), or **sends it back** with a reason: the
   escalation fields are cleared (the reason is kept in the audit trail through `ref`, §4.4), the request
   returns to all reviewers' lists. The partner is not notified (nothing changed for them).
6. The partner may withdraw a pending or escalated request (P1). While the shop is suspended nobody can act
   (P1: owner functions see `not_found`, staff get `not_editable`); everything resumes on restore.
7. A senior reviewer may not escalate (they decide or send back).

### 3.2 Profile review
1. Partner submits (P1: `draft` or `changes_requested` → `in_review`).
2. It appears in every reviewer's alert list as "Profile submitted for review".
3. A reviewer approves, requests changes, pauses (P1) or **escalates with a reason** (same rules as 3.1.3:
   `no_senior_available`, `already_escalated`, `own_record`). The profile stays `in_review`; partner notice
   `profile_escalated`: "Your profile is with a senior HCQ reviewer".
4. While escalated only a senior may approve or request changes. Pause is allowed for any reviewer (it is
   not a review decision) and **clears the escalation** (owner, 2026-12-09). After resume the profile is an
   ordinary review again.
5. A senior may send it back (as 3.1.5).
6. Every profile state change clears the escalation (one rule, enforced by a trigger, §4.2). A partner who
   resubmits after a senior requested changes starts an ordinary review; the history shows the earlier
   escalation (§4.4).
7. Change requests and profile review stay independent (P1 §7.2): an ordinary reviewer may decide an
   ordinary change request while the profile is escalated.

## 4. Database

Additive only. P1 functions that change are re-created with `create or replace` in new migrations, with the
same signatures and return types; §4.5 lists them.

### 4.1 Migrations
- **M1** `20261209120000_p2_enums.sql`: `alter type partner_notification_kind add value 'change_escalated'`;
  `add value 'profile_escalated'` (own file: a new enum value cannot be used in the transaction that adds
  it).
- **M2** `20261209120100_p2_escalation.sql`: permission, columns, triggers, settings (§4.2-§4.3).
- **M3** `20261209120200_p2_functions.sql`: functions (§4.4-§4.6).

### 4.2 Data
- `staff_permissions`: insert `('partner.escalations.decide', 'Decide escalated partner requests and send them
  back.', 12)`; `staff_role_permissions`: `('ops_admin', …)`, `('super_admin', …)` explicitly.
- `shop_change_requests`: new nullable `escalated_at timestamptz`, `escalated_by uuid`, `escalation_reason
  text`. New trigger `shop_change_requests_escalation_validate` (BEFORE INSERT OR UPDATE): the three are all
  null or all set; set only while `status = 'pending'`; reason 1-500 after trimming; on INSERT all null.
  The P1 freeze trigger already stops changes after a decision.
- `partners`: new nullable `escalated_at`, `escalated_by` (no reason column; the reason lives in the event,
  below). New trigger `partners_escalation_rules` (BEFORE UPDATE): both null or both set; set only while
  `profile_state = 'in_review'`; when `profile_state` changes, both are set to null.
- `partner_record_events`: `create or replace partner_record_events_validate()` to also accept kinds
  `escalated` and `sent_back` (from/to null, reason required). Escalation reasons for profiles live here.
- `staff_alert_marks` (new): `staff_user_id uuid primary key references staff_members (user_id) on delete
  restrict`, `seen_at timestamptz not null`. RLS on, revoke all (D16). One row per staff member, upserted.
- Setting: none new. Escalate and send back count towards `staff_shop_decisions_per_hour` (§4.4).

### 4.3 Who may decide (internal)
- `shop_senior_available(p_partner uuid, p_except uuid) returns boolean`: exists a usable staff member,
  `user_id <> p_except` and `<> partners.owner_user_id`, with an active role assignment (not revoked) whose
  role grants both `partner.shop.decide` and `partner.escalations.decide`.
- `shop_is_senior() returns boolean`: `has_permission('partner.escalations.decide')` (the caller, with their
  session, as every staff check).

### 4.4 Staff functions (grant: authenticated)
Common check order for the four new ones: `not_authenticated` → record exists and caller has
`partner.shop.decide` else `not_found` → `own_record` → reason (`reason_required`, `staff_reason_ok`) →
decision cap (`rate_limited`) → `partner_lock`, then the request row `for update` → suspended →
`not_editable` → state checks below. Each writes one audit row with keys `fields` (change requests),
`ref` (the change request id or the record event id), never the reason text or values.

| Function | Rules after the common checks | Effects |
|---|---|---|
| `admin_escalate_shop_change(p_id uuid, p_reason text) returns void` | status `pending` else `already_decided`; not escalated else `already_escalated`; caller not senior else `invalid_transition`; `shop_senior_available(partner, caller)` else `no_senior_available` | sets the three columns; audit `shop_change.escalated`; partner notice `change_escalated` `{change_kind}` |
| `admin_send_back_shop_change(p_id uuid, p_reason text) returns void` | caller senior else `escalated_senior_only`; pending and escalated else `invalid_transition` | clears the columns; event `sent_back` with the reason (see below); audit `shop_change.sent_back` (`ref` = that event) |
| `admin_escalate_shop_profile(p_partner uuid, p_reason text) returns void` | `in_review` else `invalid_transition`; not escalated else `already_escalated`; caller not senior else `invalid_transition`; senior available else `no_senior_available` | sets `escalated_*`; event `escalated` with reason; audit `shop.profile_escalated` (`ref` = event); notice `profile_escalated` |
| `admin_send_back_shop_profile(p_partner uuid, p_reason text) returns void` | senior else `escalated_senior_only`; escalated else `invalid_transition` | clears `escalated_*`; event `sent_back` with reason; audit `shop.profile_sent_back` (`ref` = event) |

Send-back reasons for change requests: the request keeps its escalation reason until decided, so a send-back
writes a `partner_record_events` row of kind `sent_back` (partner = the request's shop, reason) and its audit
`ref` points to that event. History reads it like every other reason (P1 D14).

Replaced (same signature):
- `admin_decide_shop_change`, `admin_decide_shop_profile`: after the P1 checks, if the item is escalated and
  `not shop_is_senior()` → `escalated_senior_only`. Pause and resume are exempt (§3.2.4).
- `shop_staff_decisions_cap()`: the action list adds `shop_change.escalated`, `shop_change.sent_back`,
  `shop.profile_escalated`, `shop.profile_sent_back`.
- `admin_shop_get`: change requests gain `escalated_at`, `escalated_by` (`{kind, name}`), `escalation_reason`
  (staff only); top level gains `escalated_at`, `escalated_by`, `escalation_reason` (latest `escalated`
  event while escalated), `can_decide_escalated` (`shop_is_senior()`), and `can_decide` stays P1's rule.
- `admin_change_requests`: `p_status` accepts `escalated` (pending and escalated, oldest escalation first);
  rows gain `escalated` (boolean).
- `admin_shop_list`: rows gain `escalated` (boolean); view `escalated` (profiles in review and escalated).
- `admin_shop_counts`: two more rows `changes_escalated`, `profiles_escalated`.
- `admin_shop_history`: event reasons for `escalated` and `sent_back` resolve through `ref` (no change in
  shape).

### 4.5 Alerts (grant: authenticated; derived from open items, owner decision E6)
- `my_staff_alerts(p_limit int default 50) returns table (kind text, partner_id uuid, ref_id uuid,
  shop_name text, reference text, change_kind shop_change_kind, since timestamptz, is_new boolean)`:
  caller must be staff with `partner.shop.decide` (else empty). Rows, newest `since` first, excluding the
  caller's own shops and suspended shops:
  - `change_requested`: pending, not escalated (since = `created_at`);
  - `profile_submitted`: `in_review`, not escalated (since = `submitted_at`);
  - `change_escalated`, `profile_escalated`: only for senior callers (since = `escalated_at`).
  `is_new` = `since > coalesce(staff_alert_marks.seen_at, '-infinity')`.
- `my_staff_alert_counts() returns table (open_count int, new_count int)`: the same set, counted.
- `mark_staff_alerts_seen() returns void`: upsert the caller's mark to `now()`.
Nothing is copied per staff member, so a decided, withdrawn or suspended item disappears for everyone at
once, and new staff see current work immediately.

### 4.6 Partner reads (replaced helpers; additive keys)
- `shop_changes_json`: `open` gains `escalated` (boolean). Never the reason or the escalating staff member.
- `shop_profile_json` and `my_shop_dashboard`: gain `escalated` (boolean).
- Partner text for both notice kinds is added to the partner app (§6) in the same release.

### 4.7 Privacy
Escalation reasons are staff free text. They are returned only by staff functions (`admin_shop_get`,
`admin_shop_history`), never by partner reads, notices, alerts, audit metadata or logs.

## 5. Admin app (`apps/admin`)

### 5.1 Alerts
- **Bell** in the desktop top bar and the mobile chrome: `new_count` as a number ("9+" above nine) with an
  icon and an accessible label "Alerts, <n> new"; links to `/alerts`. Shown to staff with
  `partner.shop.decide`.
- **`/alerts`** (`requireStaff('partner.shop.decide')`): opening the page calls `mark_staff_alerts_seen()`
  after loading. Rows: kind label, shop name and reference, field (change items), "waiting <age>", a "New"
  tag when `is_new`; each links to `/shops/<id>#change-requests` or `/shops/<id>`. Empty state "Nothing is
  waiting for you."
- Files: `features/alerts/{data.ts, actions.ts, components/alert-bell.tsx, components/alert-list.tsx}`,
  `app/(staff)/alerts/page.tsx`, changes in `components/staff-shell.tsx`, `components/mobile-chrome.tsx`.

### 5.2 Escalation UI
- Change requests card: buttons Approve, Reject, **Escalate** (reason dialog) for ordinary reviewers;
  for escalated items an "Escalated" badge (icon and text) with reason and who escalated; seniors see
  Approve, Reject, **Send back** (reason dialog); others see the item read-only with "Only a senior reviewer
  can decide this".
- Decision panel: **Escalate** for `in_review` (ordinary reviewers); escalated banner; seniors get **Send
  back**; approve/request changes hidden for non-seniors while escalated.
- `/shops/changes`: status tab "Escalated"; `/shops`: view "Escalated"; dashboard Shops card: "Escalated"
  number.
- Release-safe schemas: the new keys are optional in `features/shops/schema.ts`, and the escalation UI is
  hidden when they are absent, so the app works before and after the migrations.
- Files: `features/shops/{schema.ts, actions.ts, errors.ts, decisions.ts}`,
  `components/{change-requests-card.tsx, decision-panel.tsx, change-list.tsx, shop-list.tsx, shops-card.tsx,
  shop-status.tsx}`, `config/audit.ts`, `i18n/messages/en.json`, `lib/log.ts`.
- New error keys: `already_escalated`, `no_senior_available`, `escalated_senior_only`.

## 6. Partner app (`apps/partner`)
- Pending change: "Waiting for a senior HCQ reviewer" when `escalated`; profile banner (in review):
  the same line.
- Notification kinds `change_escalated`, `profile_escalated` (title and body below); icon `BadgeCheck`
  like other profile notices.
- Files: `portal/data/translate-shop.ts`, `packages/core/src/partner/shop.ts` (optional `escalated`),
  `portal/data/types.ts`, `features/shop/{change-control.tsx, profile-state-banner.tsx}`,
  `i18n/messages/{en,hi}.json`.

## 7. Text (en; hi first pass, marked for review in the task report)

| Key | en |
|---|---|
| admin `alerts.title` | Alerts |
| admin `alerts.bell` | Alerts, {count} new |
| admin `alerts.kind.change_requested` | Change request: {field} |
| admin `alerts.kind.profile_submitted` | Profile submitted for review |
| admin `alerts.kind.change_escalated` | Escalated change: {field} |
| admin `alerts.kind.profile_escalated` | Escalated profile review |
| admin `alerts.empty` | Nothing is waiting for you. |
| admin `shops.decision.escalate` | Escalate to a senior reviewer |
| admin `shops.decision.sendBack` | Send back to reviewers |
| admin `shops.detail.escalated` | Escalated by {name}: {reason} |
| admin `shops.detail.seniorOnly` | Only a senior reviewer can decide this. |
| admin errors | `already_escalated`: "This is already with a senior reviewer."; `no_senior_available`: "No senior reviewer can take this right now. Decide it yourself or ask an Admin."; `escalated_senior_only`: "Only a senior reviewer can decide this." |
| partner `portal.shop.changes.escalated` | Waiting for a senior HCQ reviewer |
| partner `portal.profileState.escalated` | A senior HCQ reviewer is checking your profile. |
| partner `portal.notifications.kinds.change_escalated` | title "With a senior reviewer"; body "Your change to {field} is with a senior HCQ reviewer." |
| partner `portal.notifications.kinds.profile_escalated` | title "With a senior reviewer"; body "The profile of {shop} is with a senior HCQ reviewer." |

## 8. Release order and rollback
1. Build and deploy the admin and partner apps with this code (new keys optional, unknown notice kinds fall
   back to a generic text). They work against the database with or without P2.
2. Then push M1-M3 (local tests, dry run, owner approval), as for P1.
Rollback: a new migration that restores the P1 bodies of the replaced functions; the new columns and table
stay (additive, unused).

## 9. Tests
- **pgTAP 18_shop_escalation:** escalate/send back/decide rules for both kinds (every error key above);
  `no_senior_available` when the only senior owns the shop or no senior exists; own_record; pause clears
  escalation; resume does not alert; suspended → `not_editable`; reasons never in partner reads, notices,
  audit metadata; alerts: right rows for reviewer vs senior vs read-only staff, own shop excluded, decided
  and withdrawn items vanish, `is_new` after `mark_staff_alerts_seen`; cap counts escalations; no API
  privilege on `staff_alert_marks`; P1 legacy file still green.
- **`08_function_grants`:** the grant table gains the 7 new functions.
- **Admin unit:** schema (optional keys), bell label and "9+", escalate/send-back dialogs and senior-only
  rules, error-key messages.
- **Partner unit:** escalated wording and notice translation.
- **Journeys:** admin J-A7 (partner request → reviewer sees alert → escalates → senior sees alert, approves
  → partner sees "Change accepted"); J-A8 (no senior available; send back); partner J-P12 (escalated
  wording and notice).
- `docs/rls-matrix.md` updated; `pnpm db:types`; `supabase db lint` no new warnings.

## 10. Decisions (answered by the owner, 2026-12-09)

| # | Decision |
|---|---|
| E1 | Senior reviewer = new permission `partner.escalations.decide`, granted to Admin and Super Admin |
| E2 | Only seniors decide escalated items, enforced in the database |
| E3 | The partner never sees the escalation reason |
| E4 | Alerts cover change requests and profile submissions |
| E5 | Remote database: local tests, dry run, owner approval, as for P1 |
| E6 | Alerts are a live list derived from open items, with "new since you last looked" |
| E7 | Refuse to escalate when no other senior can decide; seniors can send an item back |
| E8 | Pausing clears an escalation |
| E9 | Escalations and send-backs count towards the hourly staff decision limit |

## 11. Review log

| Round | Date | Result |
|---|---|---|
| 1 | 2026-12-08/09 | Five Goldfish reviewers: not ready (6 blockers, 20 majors, 18 minors). Rev 2 applies all blockers and majors and E6-E9. |
| — | 2026-12-09 | Owner approved rev 2. Build started. |
| — | 2026-12-09 | Built and verified locally. Database: M1-M3 (`20261209120000`-`120200`), pgTAP `18_shop_escalation` (49), `08_function_grants` P2 grant table, `10_staff` permission lists updated for `partner.escalations.decide`; `mark_staff_alerts_seen` records `clock_timestamp()` (accurate "new"). Admin: `features/alerts` (pure helpers in `format.ts`, safe for client components), `/alerts`, bell in both top bars, `EscalationButton`, escalated badges, "Escalated" tab/view/card, optional schema keys (also `changes[].open.escalated`), journeys J-A7, J-A8 (`e2e-journeys/escalation.spec.ts`); journey purges also clear `staff_alert_marks`. Partner: escalated wording, notice text en/hi, J-P12; the journey helper `asStaff` takes a role. Results: root lint, typecheck, unit tests green; admin journeys 29/29, partner journeys 28/28; smoke admin 10, partner 13, web 121; `db:test` 1138 with only the two pre-existing whole-database counts (`02_identity` 84, `11_partner_review` 76) failing on journey leftovers, green after a local reset. |
