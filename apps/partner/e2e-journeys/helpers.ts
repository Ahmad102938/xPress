import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";

/**
 * Test-only helpers for the partner journeys, LOCAL stack only (copied pattern from apps/web/e2e-auth;
 * apps can't import each other, T5-6). SQL runs on the local database container as postgres; users
 * sign up through the real UI; codes come from the local Mailpit.
 */
function projectId(): string {
  const config = readFileSync(join(process.cwd(), "..", "..", "supabase", "config.toml"), "utf8");
  const id = /^project_id\s*=\s*"([^"]+)"/m.exec(config)?.[1];
  if (!id) throw new Error("project_id missing in supabase/config.toml");
  return id;
}

export function localSql(sql: string): string {
  const host = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://invalid").hostname;
  if (host !== "127.0.0.1" && host !== "localhost")
    throw new Error("Refusing: the Supabase URL is not local.");
  return execFileSync(
    "docker",
    [
      "exec",
      "-i",
      `supabase_db_${projectId()}`,
      "psql",
      "-U",
      "postgres",
      "-d",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
      "-qAt",
      "-c",
      sql,
    ],
    { encoding: "utf8" },
  ).trim();
}

export function uniqueEmail(tag: string): string {
  return `partner.e2e.${tag}.${Date.now()}.${Math.floor(Math.random() * 1e6)}@example.test`;
}

export async function emailCode(email: string): Promise<string> {
  const base = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const list = (await (
      await fetch(`${base}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`)
    ).json()) as { messages?: Array<{ ID: string }> };
    const id = list.messages?.[0]?.ID;
    if (id) {
      const message = (await (await fetch(`${base}/api/v1/message/${id}`)).json()) as {
        Text?: string;
      };
      const code = message.Text?.match(/\b(\d{6})\b/)?.[1];
      if (code) {
        await fetch(`${base}/api/v1/messages`, {
          method: "DELETE",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ IDs: [id] }),
        });
        return code;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error("No code arrived in Mailpit");
}

/** Clears the shared limiter so serial journeys from one local IP never hit each other's limits. */
export function resetLimits(): void {
  localSql("delete from public.rate_limits");
}

/** Signs up (or in) with an email code from the page that shows the sign-in panel. */
export async function signInWithEmail(page: Page, email: string): Promise<void> {
  await page.getByRole("button", { name: "Continue with email" }).click();
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByLabel("6-digit code").fill(await emailCode(email));
}

/** Finish sign-up on the partner site: name and Terms. */
export async function finishSignup(page: Page, name = "Partner Tester"): Promise<void> {
  await expect(page.getByRole("heading", { name: "Finish sign-up" })).toBeVisible();
  await page.getByLabel("Full name").fill(name);
  await page.getByRole("checkbox", { name: /I am 18 or older/ }).check();
  await page.getByRole("button", { name: "Finish sign-up" }).click();
}

export function userIdByEmail(email: string): string {
  return localSql(`select id from auth.users where email = '${email.replace(/'/g, "''")}'`);
}

export function applicationIdFor(userId: string): string {
  return localSql(
    `select id from public.partner_applications where owner_user_id = '${userId}' and status <> 'rejected'`,
  );
}

/**
 * A reviewer decision through the REAL review function, as a local test staff member (Admin role)
 * on a registered staff session (fixture recipe in docs/specs/admin-foundation.md §13.1; local
 * stack only).
 */
export function review(
  applicationId: string,
  decision: string,
  reason: string | null,
  items = "[]",
): void {
  const reviewer = "e2e-reviewer@example.test";
  localSql(`
    insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
    select gen_random_uuid(), 'authenticated', 'authenticated', '${reviewer}', now(), '{}', now(), now()
    where not exists (select 1 from auth.users where email = '${reviewer}');
    insert into public.staff_members (user_id, login_email, display_name)
    select id, '${reviewer}', 'E2E reviewer' from auth.users where email = '${reviewer}' on conflict (user_id) do nothing;
    insert into public.staff_role_assignments (user_id, role_key)
    select id, 'ops_admin' from auth.users u where email = '${reviewer}'
      and not exists (select 1 from public.staff_role_assignments a where a.user_id = u.id and a.role_key = 'ops_admin' and a.revoked_at is null);
  `);
  const id = localSql(`select id from auth.users where email = '${reviewer}'`);
  const session = localSql(`
    with s as (insert into auth.sessions (id, user_id, created_at, updated_at) values (gen_random_uuid(), '${id}', now(), now()) returning id)
    insert into public.staff_sessions (session_id, user_id, chain_started_at) select id, '${id}', now() from s returning session_id
  `);
  localSql(`
    begin;
    select set_config('request.jwt.claims', json_build_object('sub', '${id}', 'role', 'authenticated', 'aal', 'aal1', 'session_id', '${session}')::text, true);
    set local role authenticated;
    select public.review_partner_application('${applicationId}', '${decision}', ${reason === null ? "null" : `'${reason.replace(/'/g, "''")}'`}, '${items.replace(/'/g, "''")}'::jsonb);
    commit;
  `);
}

/** Removes the journey users and their partner rows (local only; append-only guards paused here). */
export function purgeJourneyUsers(): void {
  localSql(`
    begin;
    create temporary table doomed on commit drop as select id from auth.users where email like 'partner.e2e.%@example.test' or email = 'e2e-reviewer@example.test';
    create temporary table doomed_apps on commit drop as select id from public.partner_applications where owner_user_id in (select id from doomed);
    alter table public.partner_decisions disable trigger partner_decisions_append_only;
    alter table public.partner_review_items disable trigger partner_review_items_append_only;
    -- Admin internal notes reference decisions (docs/specs/admin-a2-review-queues.md §11.4).
    alter table public.partner_review_notes disable trigger partner_review_notes_append_only;
    delete from public.partner_review_notes where application_id in (select id from doomed_apps) or author_id in (select id from doomed);
    alter table public.partner_review_notes enable trigger partner_review_notes_append_only;
    delete from public.partner_decisions where application_id in (select id from doomed_apps);
    delete from public.partner_review_items where application_id in (select id from doomed_apps);
    alter table public.partner_decisions enable trigger partner_decisions_append_only;
    alter table public.partner_review_items enable trigger partner_review_items_append_only;
    delete from public.partner_documents where application_id in (select id from doomed_apps);
    delete from public.partner_applications where id in (select id from doomed_apps);
    delete from public.profile_access where account_id in (select id from doomed);
    -- Staff rows (docs/specs/admin-foundation.md §13.2): assignments are never deleted, so their
    -- guard is switched off for this LOCAL purge only, inside this transaction.
    delete from public.staff_sessions where user_id in (select id from doomed);
    alter table public.staff_role_assignments disable trigger staff_role_assignments_no_delete;
    delete from public.staff_role_assignments where user_id in (select id from doomed);
    alter table public.staff_role_assignments enable trigger staff_role_assignments_no_delete;
    delete from public.staff_members where user_id in (select id from doomed);
    delete from auth.users where id in (select id from doomed);
    commit;
  `);
}
