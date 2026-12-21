# C10b: admin-assisted ownership transfer for clinics

Status: rev 2 (2026-12-13), built and pushed to xPress 2026-12-13; review applied and owner decisions recorded (§8 is the build contract and wins over §1-§7). Phase C10 of `docs/specs/clinic-discovery.md`; Q-C10.2 default:
"via membership, admin-approved; admin-assisted only". C10a (pause, close, offboarding) is pushed.

## 1. Goal
When a clinic changes hands, HCQ moves the clinic's ownership to an existing **active clinic admin** of that
clinic, after the new owner accepts. The clinic keeps its record, reference (CLN-), listing, links, visits,
statements and history. The old owner either stays as a clinic admin or leaves the team (HCQ chooses, from what
the parties asked for outside the app).

Non-goals: a transfer started by the clinic, transfer to someone outside the team, shop or doctor transfers,
moving documents or files (they keep their uploader), changing the legal agreement (HCQ handles paperwork outside
the app).

## 2. How ownership is held today (constraints)
- `partner_applications.owner_user_id` (one non-rejected application per user, `partner_applications_one_active_idx`)
  and `partners.owner_user_id` (immutable, `partners_validate`); the workspace id is the application id.
- `partner_members`: exactly one `owner` row per clinic (`partner_members_owner_uq`), role and user immutable
  (`partner_members_validate`).
- Listing consent (`partner_listing`) is read from the application owner (`partner_listing_reasons`); the partner
  role comes from `user_roles`.

## 3. Flow
1. **Staff proposes** (`partner.clinic.decide`, reason): picks an active clinic admin. Refused when the clinic or
   application is not approved/open (`not_editable`), the person is not an active clinic admin (`invalid_input`),
   the person already has a non-rejected application of their own (`has_own_application`), or a proposal is open
   (`already_open`). One open proposal per clinic; it expires after `clinic_transfer_days` (7).
2. **The new owner accepts** in the partner app (Team page banner), giving the listing consent (D2 wording reused)
   in the same step; or declines. The current owner sees the proposal (no action needed) and is told.
3. **On accept**, one transaction under the clinic lock: under a transaction-local permission
   (`acx.owner_transfer = on`, set only by the accept function; the three validators allow the owner change only
   then):
   - `partner_applications.owner_user_id` and `partners.owner_user_id` → new owner;
   - the owner `partner_members` row's `user_id` → new owner; the new owner's clinic admin row → `ended`;
   - the old owner → a new active `clinic_admin` row (if HCQ chose "stays") or nothing;
   - `user_roles` partner role for the new owner; the old owner keeps theirs only if they own something else;
   - listing consent row for the new owner; audit `clinic_owner.transferred`; notices to both people.
4. **Staff can withdraw** an open proposal (reason).

## 4. Data
- `clinic_owner_transfers` (RLS on, no grants): `id`, `partner_id`, `to_user_id`, `old_owner_stays` boolean,
  `status` (`open` | `accepted` | `declined` | `withdrawn` | `expired`), `reason`, `proposed_by`, `proposed_at`,
  `decided_at`, `expires_at`. One `open` per clinic (partial unique).
- Notification kinds `owner_transfer_proposed`, `owner_transfer_done`, `owner_transfer_declined` (own migration).

## 5. Functions
`admin_propose_clinic_owner(p_partner, p_user, p_old_owner_stays, p_reason)`, `admin_withdraw_clinic_owner(p_id,
p_reason)`, `my_clinic_owner_transfer(p_workspace)`, `respond_clinic_owner_transfer(p_workspace, p_id, p_accept)`;
`admin_clinic_get` adds the open proposal. Errors as §3; expired proposals read as `expired`.

## 6. Apps
- Admin clinic page: "Transfer ownership" (choose a clinic admin, "old owner stays as clinic admin" checkbox,
  reason), the open proposal with Withdraw.
- Partner Team page: for the proposed person, Accept (with the listing consent text) or Decline; for the owner, a
  notice that HCQ proposed a transfer. en + hi.

## 7. Tests
pgTAP `41_c10b_owner_transfer.test.sql`: propose rules, accept moves all four owner references and the member rows,
old owner stays or leaves, consent and role, the validators still refuse owner changes outside the transfer,
decline, withdraw, expiry, one open, gate: the new owner reaches the workspace as owner and the old owner as clinic
admin (or not at all). Journeys: HCQ proposes, the clinic admin accepts, the Team page shows the new owner.

## 8. Review decisions and owner decisions (rev 2)
- **Migrations:** `20261213090000_c10b_enums.sql` (kinds `owner_transfer_proposed`, `owner_transfer_done`,
  `owner_transfer_declined`) and `20261213090100_c10b_owner_transfer.sql`.
- **Owner index (owner-approved 2026-12-13):** `partner_members_owner_uq` is dropped and recreated as one **active**
  owner per clinic. Member statuses gain `transferred` (only the active owner row, final). On accept the old owner
  row becomes `transferred`, the new owner's clinic admin row `left`, a new `owner` row is inserted, and (if HCQ
  chose "stays") a new active `clinic_admin` row for the old owner with their sign-in email (`no_email` when they
  have none: HCQ proposes again with "leaves"). `partner_members_validate` is not bypassed.
- **Owner change on the record:** only `partners_validate` needed an exception. It allows `owner_user_id` to change
  only when the transaction-local setting `app.owner_transfer` names a `clinic_owner_transfers` row that is
  `accepted` in this transaction (`decided_at = now()`) for this clinic and this new owner; the setting is cleared
  straight after. Setting it by hand does nothing (tested). The application's owner is protected by column grants.
- **Re-checks at accept:** under the clinic lock: still an active clinic admin, not staff, no application of their
  own (`has_own_application`), no open deletion request (`deletion_requested`), clinic approved and not closed,
  the owner unchanged, not expired, recent sign-in (`reauth_required`), current consent versions
  (`consent_version_mismatch`). Removing or leaving withdraws the person's open proposal (the owner can block a
  transfer that way). Paused clinics may transfer; closed ones may not.
- **Consents:** the new owner records their own `partner_agreement` and `partner_listing` (source
  `partner_onboarding`); nothing is copied.
- **Expiry without a job:** propose, withdraw and accept first mark expired proposals `expired` under the lock;
  reads hide expired proposals.
- **Owner decision (2026-12-13), old registration details:** the new owner sees the business details; the
  application's personal contact (`contact_name`, `contact_designation`) is replaced with the new owner's; HCQ
  re-checks the licence (verification cleared; the clinic stays listed). Uploaded documents stay with their
  uploader (their storage paths and access are unchanged).
- **Roles:** the partner role moves to the new owner and is always removed from the old owner (one application
  per person means they own nothing else). Clinic admins reach the workspace through membership.
- **Deletion:** visits flagged by an old owner's deletion request stay flagged (staff resolve them); a transfer is
  the supported way out of a pending owner deletion.
- **Audit:** `clinic_team.owner_proposed`, `.owner_withdrawn`, `.owner_declined`, `.owner_transferred` (shown in the
  audit viewer). Notices go to both people; an old owner who left sees theirs only if they rejoin (accepted).
- **Role matrix (C10a test):** owner and clinic admin see a proposal; only a clinic admin can answer.

## 9. Build notes (2026-12-13)
- Migrations `20261213090000_c10b_enums.sql`, `20261213090100_c10b_owner_transfer.sql`; pgTAP
  `41_c10b_owner_transfer.test.sql` (31 tests: propose rules, forged switch refused, accept moves the record,
  application, member rows, role and consents, licence re-check, races, lazy expiry, decline). The C10a role matrix
  now lists `my_clinic_owner_transfer` (owner, clinic admin) and `respond_clinic_owner_transfer` (clinic admin).
- Partner: `OwnerTransferBanner` on the Team page (reuses the onboarding consent wording), new error keys
  `has_own_application`, `deletion_requested`, `no_email`, member status "Transferred". Admin: `ClinicOwnership` on
  `/clinics/[id]` (admin copy never says "owner": the picker reads "Takes over the clinic").
- Test purges clear ownership proposals before clinics, people and staff.
