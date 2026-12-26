import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Workspace } from "../types";
import { emptyData } from "./empty";
import { getPartnerData } from "./index";
import { SAMPLE_WORKSPACES, sampleData } from "./sample";

const realShop: Workspace = {
  id: "11111111-1111-4111-8111-111111111111",
  type: "shop",
  doctorMode: null,
  consultMode: null,
  businessName: "Real",
  reference: "11111111",
  state: "active",
  role: "owner",
  sample: false,
};

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.tsx?$/.test(name) ? [path] : [];
  });
}

// The P1 composite (docs/specs/shop-partner-p1.md §14.1) wraps the Seed 1 source, so the seam is checked by
// behaviour: for a workspace that is not a real shop every answer is the Seed 1 source's own answer.
const sampleClinic = SAMPLE_WORKSPACES.find((w) => w.type === "clinic")!;
const realClinic: Workspace = {
  ...realShop,
  type: "clinic",
  id: "22222222-2222-4222-8222-222222222222",
};

describe("data seam (spec §9)", () => {
  it("production answers from the empty implementation", async () => {
    for (const env of [{ VERCEL_ENV: "production" }, { NODE_ENV: "production" }]) {
      const data = await getPartnerData(env);
      expect(await data.getDashboard(realClinic)).toEqual(await emptyData.getDashboard(realClinic));
      expect(await data.getEarnings(realShop)).toEqual(await emptyData.getEarnings(realShop));
    }
  });

  it("preview and development answer from sample data for sample workspaces only", async () => {
    for (const env of [{ VERCEL_ENV: "preview" }, { NODE_ENV: "development" }]) {
      const data = await getPartnerData(env);
      expect(await data.getDashboard(sampleClinic)).toEqual(
        await sampleData.getDashboard(sampleClinic),
      );
      // C1: real workspaces never read samples.
      expect(await data.getRequests(realShop)).toEqual(await emptyData.getRequests(realShop));
      expect(await data.getDashboard(realClinic)).toEqual(await emptyData.getDashboard(realClinic));
    }
  });

  it("empty data has no numbers, lists or counts", async () => {
    const summary = await emptyData.getShellSummary(realShop);
    expect(summary).toEqual({
      counts: { newRequests: 0, pendingDoctors: 0, consultationsToday: 0, appointmentUpdates: 0 },
      unreadNotifications: 0,
      listing: null,
    });
    for (const [name, fn] of Object.entries(emptyData)) {
      if (name === "getShellSummary") continue;
      expect(
        await (fn as (ws: Workspace, id?: string) => Promise<unknown>)(realShop, "x"),
        name,
      ).toEqual({ available: false });
    }
  });

  it("no module imports the sample file statically", () => {
    const src = join(__dirname, "..", "..");
    const offenders = files(src).filter((file) => {
      // Tests may use the fixtures; production modules may not.
      if (/\.test\.tsx?$/.test(file) || file.endsWith(join("data", "sample.ts"))) return false;
      return (
        /^\s*import\s[^;]*from\s+["'][^"']*data\/sample["']/m.test(readFileSync(file, "utf8")) ||
        /^\s*import\s[^;]*from\s+["']\.\/sample["']/m.test(readFileSync(file, "utf8"))
      );
    });
    expect(offenders).toEqual([]);
  });

  it("sample fixtures follow the fixture rules", () => {
    const text = readFileSync(join(__dirname, "sample.ts"), "utf8");
    // Phones are +91 00000 …, emails at example.com, no real-looking 10-digit mobiles.
    expect(text).not.toMatch(/\+91\s?[6-9]\d{4}\s?\d{5}/);
    for (const email of text.match(/[\w.]+@[\w.]+/g) ?? [])
      expect(email.endsWith("@example.com")).toBe(true);
    for (const ws of SAMPLE_WORKSPACES) {
      expect(ws.id.startsWith("sample-")).toBe(true);
      expect(ws.sample).toBe(true);
    }
  });

  it("doctor consultations show first name and initial only", async () => {
    const doctor = SAMPLE_WORKSPACES.find((w) => w.id === "sample-doctor-linked")!;
    const out = await sampleData.getConsultations(doctor);
    expect(out.available).toBe(true);
    if (out.available) for (const row of out.data) expect(row.patient).toMatch(/^\S+ [A-Z]\.$/);
  });

  it("clinic KPIs agree with the roster", async () => {
    const clinic = SAMPLE_WORKSPACES.find((w) => w.id === "sample-clinic")!;
    const [dash, roster] = await Promise.all([
      sampleData.getDashboard(clinic),
      sampleData.getRoster(clinic),
    ]);
    if (!dash.available || !roster.available || dash.data.type !== "clinic")
      throw new Error("sample missing");
    const linked = dash.data.kpis.find((k) => k.key === "doctorsLinked");
    expect(linked?.value).toBe(roster.data.filter((d) => d.link === "active").length);
  });
});
