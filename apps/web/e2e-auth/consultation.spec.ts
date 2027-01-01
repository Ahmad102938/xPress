import { createHash, createHmac } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { asUser, mail, seed, seedOnline, type Ids } from "./booking-fixture";
import { deleteTestUsers, gotoReady, resetLimits, signUpWithEmail, uniqueEmail } from "./helpers";
import { localSql, purgeTestUsers } from "./local-db";

/**
 * VID1 (docs/specs/consult-video-livekit.md): the patient's side with the LOCAL database and a fake camera. LiveKit itself is
 * replaced (VIDEO_PROVIDER=fake): passes and signatures are real, no media server answers. Synthetic data only.
 */
test.describe.configure({ mode: "serial" });
test.use({
  permissions: ["camera", "microphone"],
  launchOptions: {
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
  },
});
const TAG = "video";
let ids: Ids;
let email: string;
let page: Page;
let id: string;

test.beforeAll(async ({ browser }) => {
  purgeTestUsers();
  await resetLimits();
  ids = seed(TAG);
  page = await (await browser.newContext()).newPage();
  email = uniqueEmail("video");
  await signUpWithEmail(page, email, "Video Patient");
  id = seedOnline(ids, email, 2);
});
test.afterAll(async () => {
  await page.context().close();
  await deleteTestUsers();
  purgeTestUsers();
});

const serious = async () =>
  (await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze()).violations.filter(
    (v) => v.impact === "critical" || v.impact === "serious",
  );
const sideways = () =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const asDoctor = (sql: string) => localSql(`begin; ${asUser(mail(TAG, "od"))} ${sql} commit;`);
const row = (columns: string) =>
  localSql(`select ${columns} from public.consultations where id = '${id}'`).trim();

test("only the call page may use the camera and reach the video host", async () => {
  const call = (await page.goto(`/consultations/${id}`))?.headers() ?? {};
  expect(call["permissions-policy"]).toContain("camera=(self), microphone=(self)");
  expect(call["content-security-policy"]).toContain("ws://127.0.0.1:9");
  expect(call["cache-control"]).toContain("no-store");
  const list = (await page.goto("/appointments"))?.headers() ?? {};
  expect(list["permissions-policy"]).toContain("camera=(), microphone=()");
  expect(list["content-security-policy"]).not.toContain("ws://127.0.0.1:9");
});

test("waits outside the call until the doctor admits, then gets a pass", async () => {
  await gotoReady(page, "/appointments");
  await page.getByRole("link", { name: /^Join now/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Online consultation");
  await page.getByRole("button", { name: "Check camera and microphone" }).click();
  await expect(page.getByText("Your camera and microphone work.")).toBeVisible();
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await serious()).toEqual([]);
  }
  await page.getByRole("button", { name: "Join waiting room" }).click();
  await expect(page.getByText("You are in the waiting room")).toBeVisible();
  for (const width of [360, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await serious()).toEqual([]);
    expect(await sideways()).toBe(0);
    await page.screenshot({ path: `test-results/vid2-waiting-${width}.png`, fullPage: true });
  }

  const join = () =>
    page.evaluate(async (path) => {
      const r = await fetch(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
      return (await r.json()) as Record<string, string>;
    }, `/api/v1/consultations/${id}/join`);
  expect(await join()).toEqual({ state: "waiting" });

  asDoctor(`select public.consultation_admit('${id}');`);
  // No media server answers here, so the screen says so and offers another try.
  await expect(page.getByText(/The call could not connect/)).toBeVisible({ timeout: 30_000 });
  expect(await serious()).toEqual([]);
  const pass = await join();
  expect(pass.state).toBe("ready");
  const claims = JSON.parse(
    Buffer.from((pass.token as string).split(".")[1] as string, "base64url").toString(),
  ) as { exp: number; nbf: number; sub: string; video: Record<string, unknown> };
  expect(claims.exp - claims.nbf).toBe(600);
  expect(claims.video).not.toHaveProperty("roomAdmin");
  expect(JSON.stringify(claims)).not.toMatch(new RegExp(`Video Patient|${id}|APT-`));
});

test("chat goes both ways, is stored once, and stays closed to everyone else", async () => {
  const say = (body: unknown) =>
    page.evaluate(
      async ([path, json]) => {
        const r = await fetch(path as string, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: json as string,
        });
        return [r.status, await r.json()] as const;
      },
      [`/api/v1/consultations/${id}/send`, JSON.stringify(body)],
    );
  const clientId = "00000000-0000-4000-8000-0000000000aa";
  const message = { clientId, body: "E2E hello <b>doctor</b>" };
  expect((await say(message))[1]).toMatchObject({ message: { seq: 1, from: "patient" } });
  expect((await say(message))[1]).toMatchObject({ message: { seq: 1 } });
  expect((await say({ ...message, body: "  " }))[0]).toBe(400);
  asDoctor(
    `select public.consultation_message_send('${id}', 'doctor', gen_random_uuid(), 'E2E answer');`,
  );
  const list = await page.evaluate(async (path) => {
    const r = await fetch(path);
    return (await r.json()) as { messages: Array<{ body: string }> };
  }, `/api/v1/consultations/${id}/messages?after=0`);
  expect(list.messages.map((m) => m.body)).toEqual(["E2E hello <b>doctor</b>", "E2E answer"]);
});

test("records signed events once and refuses forged ones", async ({ request }) => {
  const [room, patient] = row("room_name, patient_identity").split("|");
  const body = JSON.stringify({
    event: "participant_joined",
    id: `EV_${id}`,
    createdAt: String(Math.floor(Date.now() / 1000)),
    room: { name: room },
    participant: { identity: patient, sid: "PA_e2e" },
  });
  const sign = (secret: string) => {
    const now = Math.floor(Date.now() / 1000);
    const part = (v: object) => Buffer.from(JSON.stringify(v)).toString("base64url");
    const sha256 = createHash("sha256").update(body).digest("base64");
    const head = `${part({ alg: "HS256", typ: "JWT" })}.${part({ iss: "e2e-key", nbf: now, exp: now + 60, sha256 })}`;
    return `${head}.${createHmac("sha256", secret).update(head).digest("base64url")}`;
  };
  const send = async (secret: string, type = "application/webhook+json") =>
    (
      await request.post("/api/webhooks/livekit", {
        headers: { "content-type": type, authorization: sign(secret) },
        data: Buffer.from(body),
      })
    ).status();
  const stored = () =>
    localSql(
      `select count(*) from public.consultation_events where provider_event_id = 'EV_${id}'`,
    ).trim();
  const secret = "local-e2e-only-not-a-secret-0123456789";
  expect(await send("a-forged-secret-that-is-long-enough")).toBe(401);
  expect(await send(secret, "application/json")).toBe(415);
  expect(stored()).toBe("0");
  expect(await send(secret)).toBe(200);
  expect(await send(secret)).toBe(200);
  expect(stored()).toBe("1");
});

test("someone else and a signed-out visitor get nothing", async ({ browser, request }) => {
  expect((await request.get(`/api/v1/consultations/${id}/state`)).status()).toBe(401);
  const out = await browser.newPage();
  await out.goto(`/consultations/${id}`);
  await out.waitForURL(/\/login/);
  expect(out.url()).not.toContain(id);
  await out.close();

  const other = seedOnline(ids, mail(TAG, "p1"), 120);
  const answer = await page.evaluate(async (path) => {
    const r = await fetch(path);
    return [r.status, await r.json()];
  }, `/api/v1/consultations/${other}/state`);
  expect(answer).toEqual([404, { error: "not_found" }]);
  await page.goto(`/consultations/${other}`);
  await expect(page.getByRole("heading", { level: 1 })).not.toContainText("Online consultation");
});

test("a suspended doctor stops the call, and an ended one cannot be joined", async () => {
  localSql(`update public.partner_applications set status = 'suspended'
    where id = (select application_id from public.partners where id = '${ids.doctor}')`);
  await gotoReady(page, `/consultations/${id}`);
  await expect(page.getByText(/The doctor is not available for this consultation/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Join waiting room" })).toBeDisabled();
  localSql("select public.consultations_tick()");
  await expect(page.getByText("The consultation has ended")).toBeVisible({ timeout: 15_000 });
  // VID2: the chat stays with the visit, as plain text, and can no longer be written to.
  await expect(page.getByText("E2E hello <b>doctor</b>")).toBeVisible();
  await expect(page.getByText("E2E answer")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Write a message" })).toHaveCount(0);
  expect(await serious()).toEqual([]);
  expect(row("status")).toBe("ended");
});
