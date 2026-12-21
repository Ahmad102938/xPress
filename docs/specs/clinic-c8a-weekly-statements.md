# C8a: weekly statements for visits paid at the clinic

Status: rev 2 (2026-12-12), built and pushed to xPress 2026-12-12; review applied (§6 is the build contract and wins over §2-§5). Phase C8 of `docs/specs/clinic-discovery.md` assumed an online
payment provider (Q-C8.4, not chosen). Owner decision 2026-12-12: start with what exists now: visits paid **at
the clinic** (C7). **C8a** (this) gives HCQ a weekly statement per clinic with a platform fee at a placeholder rate,
a download for finance, and a "mark as settled" step with a bank reference; clinics and doctors see their
statements. Online payments, refunds and the payment ledger (C8b) wait for the provider. Q-C8.2 (rates) and Q-C8.5,
Q-C8.6 (accepted: weekly report, mark as paid, no bank details in the app). D3 (fees and commissions are settings;
placeholder rates in testing).

**Direction of money (to confirm with HCQ, added to List 2):** for pay-at-clinic visits the clinic collects the fee,
so the statement shows the **platform fee the clinic owes HCQ**. When online payments arrive (C8b), HCQ collects
and the statement shows the amount HCQ owes the partner instead.

## 1. Goal
For each finished week (Monday-Sunday, IST), HCQ issues one statement per clinic: completed visits, fees collected
at the clinic, the platform fee (rate from a setting) and the amount due to HCQ. Finance downloads the week as a
CSV, and marks a statement settled with the date and bank reference once the clinic has paid. Clinic owners and
admins see their statements on Earnings; doctors see their own completed visits and fees per week and clinic
(information only: the clinic and the doctor settle between themselves outside the app).

Non-goals: online payments, refunds, payouts, partner bank details, invoices or GST documents, doctor statements
with HCQ.

## 2. Data
- Settings: `platform_fee_bps` (1000 = 10 %, placeholder), `settlement_close_days` (8: a week can be issued 8 days
  after it ends, after the 7-day completion window of C7a).
- **`settlement_statements`** (RLS on, no grants): `id`, `partner_id` (clinic), `week_start` (a Monday, IST),
  `visits`, `fees_paise`, `fee_bps` (rate used), `platform_fee_paise` (round half up of fees × bps / 10000),
  `status` (`issued` | `settled`), `issued_by`, `issued_at`, `settled_by`, `settled_at`, `settled_on` (date),
  `bank_reference` (2-40 of letters, digits, space, `/ -`). Unique `(partner_id, week_start)`. Frozen once issued
  except the settle columns (once); no deletes.
- **`settlement_items`** (RLS on, no grants): `statement_id`, `appointment_id` (unique: a visit is counted once),
  `fee_paise` (snapshot).
- A visit counts when it is `completed` and its start falls in the week (IST). No-shows and cancellations do not
  count.
- New permission `finance.manage` (Super Admin; a Finance role comes later, Q-X3).

## 3. Functions
Staff (`finance.manage`):
- `admin_settlement_week(p_week_start)` → `{week_start, can_issue, rows: [{clinic: {id, reference, name}, visits,
  fees_paise, platform_fee_paise, statement: {id, status, settled_on, bank_reference} | null}]}` (computed for
  clinics without a statement; the statement's frozen numbers otherwise). `invalid_field:week_start` unless a
  Monday.
- `admin_issue_settlements(p_week_start)` → number issued: for every clinic with at least one counted visit and no
  statement yet; refused before the week can close (`too_soon`). Audit `settlement.issued` (one per statement).
- `admin_settle_statement(p_id, p_settled_on, p_reference)`: `issued` only (`already_decided`); date not in the
  future and not before the week end (`invalid_field:settled_on`); reference rules (`invalid_field:reference`).
  Audit `settlement.settled`.
- The audit viewer accepts `settlement.`.
Partner:
- `my_clinic_statements(p_workspace)` (owner, clinic admin; not Clinic Staff): the last 26 statements.
- `my_doctor_earnings(p_workspace)`: the last 12 weeks, per week and clinic: completed visits and fees (computed).

## 4. Apps
- **Admin:** a "Settlements" page (`finance.manage`) with a week picker (finished weeks), the per-clinic table, Issue
  statements, Download CSV (clinic, reference, visits, fees, platform fee, due, status, settled on, bank
  reference), and Mark as settled (date + reference) per statement.
- **Partner:** Earnings for real clinics: statements (week, visits, fees collected, platform fee, due to HCQ, status
  "Settled on …"); for real doctors: weekly visits and fees per clinic with "Information only".
- en + hi on partner; English on admin.

## 5. Tests
pgTAP `39_c8a_statements.test.sql`: counted visits only (completed, in the week, IST edges), rounding, one
statement per clinic and week, a visit counted once, too soon, settle rules and once, permissions (finance.manage
only), partner reads (staff refused), doctor earnings; audit; grants. Journeys: admin issues a week and marks it
settled; the clinic sees "Settled on"; CSV download.

## 6. Review decisions (rev 2)
- **Migration** `20261212180000_c8a_statements.sql`. **Permission:** `settings.manage` (Super Admin only) instead of a
  new `finance.manage` (the staff permission list is pinned to the original seed; a Finance role comes later, Q-X3).
  The audit viewer stays on `audit.read`.
- **Frozen after issue (blocker):** issue is refused (`too_soon`) until now ≥ week end (IST) + max(`settlement_close_days`,
  8) days. A guard on `appointments` refuses any status change for a visit that has a `settlement_items` row
  (`invalid_transition`).
- **Unmarked visits (blocker):** each statement also freezes `unmarked` (still `confirmed`/`checked_in` after the
  window) and `no_shows`, shown to HCQ, in the CSV and to the clinic. Whether unmarked visits should count is an HCQ
  policy question (added to List 2, item 36).
- **Ready for C8b (blocker):** statements carry `collection` (`clinic` now; `hcq` in C8b) in the unique key
  `(partner_id, week_start, collection)`, `amount_due_paise` and `due_to` (`hcq` now; `partner` in C8b); items are
  taken only from `payment_mode = 'pay_at_clinic'`. C8a is a report, not the double-entry ledger (PC §24); C8b will
  post ledger rows from issued statements.
- **Money:** amounts `bigint` paise; fee = `(fees_paise * fee_bps + 5000) / 10000` once per statement; `platform_fee_bps`
  0..10000 (placeholder 1000). Issue takes `p_expected_fee_bps` (`fee_changed` when the setting changed) and returns
  `{issued, fee_bps}`.
- **Concurrency:** issue takes `pg_advisory_xact_lock(hashtextextended('settlement_week:' || week_start, 0))` and inserts
  `on conflict do nothing` (a second run returns 0). Settle reads the row `for update`: unknown → `not_found`, not
  `issued` → `already_decided`.
- **Errors:** `invalid_field:week_start` for null, a non-Monday or a week not yet ended; `settled_on` not in the future
  and not before the issue date (IST) (`invalid_field:settled_on`); reference trimmed `^[A-Za-z0-9 /-]{2,40}$`
  (`invalid_field:reference`).
- **Audit:** subject `settlement_statement`; metadata `{week_start, fee_bps}` (allow-list extended with these two);
  never the bank reference or amounts in the audit log.
- **Statement detail:** `my_clinic_statement(p_workspace, p_id)` lists the counted visits (reference, date, doctor,
  fee; never patient details) for owner and clinic admin. Corrections are a later adjustment line (non-goal now).
- **Earnings page:** real clinic/doctor workspaces never show payout bank details (Q-C8.6): the sample PayoutCard is
  not rendered for them.
- **CSV:** amounts in rupees with 2 decimals; headers name the unit; cells starting with `= + - @` are prefixed with
  `'`.
- **RLS:** both new tables have RLS on, no grants, and a select policy that admits no one directly (deny-only);
  tests check anon/authenticated cannot read them.

## 7. Build notes (2026-12-12)
- Migration `20261212180000_c8a_statements.sql`; pgTAP `39_c8a_statements.test.sql` (24 tests); `13_p1_legacy` md5 for
  `audit_metadata_visible` updated (allow-list adds `week_start`, `fee_bps`).
- Partner copy never says "platform fee" (copy rules, partner-portal-seed1 §11): partner screens say **commission**;
  admin and the database keep `platform_fee`.
- Admin: `/settlements` (nav item under Administration, `settings.manage`), `/settlements/export?week=` (CSV),
  `features/settlements`. Partner: Earnings shows `EarningsView` for real clinics and doctors (no PayoutCard).
- Test purges (partner, admin, web helpers) clear statements and items before visits and staff.
