# Stage 5: Zoom Out (round 1): zoom-out reviewer

No blockers, 4 Majors, 7 Nits.

1. MAJOR: two owner read paths. The owner read functions are SECURITY DEFINER and bypass RLS, so the owner policies are never used by the app, and §12.1 wrongly says "RLS applies". Fix: make the owner reads security invoker (RLS really applies), or drop the owner grants and policies and flag the deviation.
2. MAJOR: the hours model is over-built because P-15 was read as covering configuration rows (`retired_at`, a child table, a save cap, a growth analysis). Fix: flag the reading, or store the week in place (a 7-row table or validated jsonb) so that an update is not a hard delete.
3. MAJOR: staff correction (`admin_correct_shop_detail`) is outside the brief. Fix: drop it, or move it to a decision for the owner.
4. MAJOR: P-16 "queue counts updated additively" was read as "add a new function" without flagging it. Fix: make it a decision for the owner.
5. Nit: `shop_file_state` duplicates `partner_document_state`.
6. Nit: the `target` column exists only for licence kinds. Split the enum value instead.
7. Nit: speculative settings (notification retention, horizon, `staff_shop_decisions_per_hour`, hours save cap).
8. Nit: the trigger hides coupling. Add a comment pointer and a risk note.
9. Nit: altitude drops (collision maths, SQL expressions).
10. Nit: say how logos appear to staff (download-only under D4).
11. Verified: the events/audit split follows the `partner_decisions` pattern.

Checked and found adequate: context, D6, the composite data source, the guard change, history from `audit_log`, notifications, the Excluded list.
