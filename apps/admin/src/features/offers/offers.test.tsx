import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "@/i18n/messages/en.json";
import { setOffersOpen } from "./actions";
import {
  emptyOfferForm,
  inr,
  offerFields,
  offerToForm,
  parseOffer,
  toIstInput,
  toOfferError,
  type OfferForm as Values,
} from "./model";
import { OfferActions, OffersSwitch } from "./offer-actions";
import { OfferForm } from "./offer-form";
import { buildTargets, offerReach, type OfferTargets } from "./targets";

const h = vi.hoisted(() => ({ rpc: vi.fn(), refresh: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: h.refresh, push: h.push }) }));
vi.mock("@/lib/log", () => ({ adminLog: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@acurexpress/db/server", () => ({ createClient: async () => ({ rpc: h.rpc }) }));

const ID = "11111111-1111-4111-8111-111111111111";
const form: Values = {
  ...emptyOfferForm(new Date("2026-12-31T06:30:00Z")),
  name: "New year",
  titleEn: "₹100 off your visit",
  titleHi: "Hindi title",
  code: "NEWYEAR",
  amount: "100",
  maxUses: "50",
  budget: "5000",
  clinicBudget: "1000",
};
beforeEach(() => {
  vi.clearAllMocks();
  h.rpc.mockResolvedValue({ data: { id: ID, version: 2, state: "active" }, error: null });
});
const show = (node: React.ReactNode) =>
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Kolkata">
      {node}
    </NextIntlClientProvider>,
  );

const clinic = (reference: string, name: string, city: string, more = {}) =>
  ({ reference, name, city, applicationStatus: "approved", lifecycle: "open", ...more }) as never;
const doctor = (reference: string, name: string, speciality: string) =>
  ({ reference, name, speciality, applicationStatus: "approved" }) as never;
const link = (c: string, d: string, state = "active") =>
  ({ state, clinic: { reference: c }, doctor: { reference: d } }) as never;
const targets: OfferTargets = buildTargets(
  [
    clinic("CLN-AAAAAA", "Bhopal Clinic", "Bhopal"),
    clinic("CLN-BBBBBB", "Indore Clinic", "Indore"),
    clinic("CLN-CCCCCC", "Closed Clinic", " bhopal ", { lifecycle: "closed" }),
  ],
  [doctor("DOC-AAAAAA", "Test One", "Cardiology"), doctor("DOC-BBBBBB", "Test Two", "cardiology ")],
  [
    link("CLN-AAAAAA", "DOC-AAAAAA"),
    link("CLN-BBBBBB", "DOC-BBBBBB"),
    link("CLN-AAAAAA", "DOC-BBBBBB", "ended"),
  ],
);

describe("OF1 who an offer reaches", () => {
  const none = { cities: [], specialities: [], clinics: [], doctors: [] };
  it("lists each city and speciality once, and no closed clinic", () => {
    expect(targets.clinics.map((c) => c.value)).toEqual(["CLN-AAAAAA", "CLN-BBBBBB"]);
    expect(targets.cities.map((c) => c.value)).toEqual(["bhopal", "indore"]);
    expect(targets.specialities.map((c) => c.label)).toEqual(["Cardiology"]);
  });
  it("needs every chosen list to match, as the database does", () => {
    expect(offerReach(targets, none)).toEqual({ clinics: 2, doctors: 2 });
    expect(offerReach(targets, { ...none, cities: ["bhopal"] })).toEqual({
      clinics: 1,
      doctors: 1,
    });
    expect(offerReach(targets, { ...none, cities: ["bhopal"], doctors: ["DOC-BBBBBB"] })).toEqual({
      clinics: 0,
      doctors: 0,
    });
  });
  it("counts nothing when the lists are not complete", () => {
    expect(offerReach({ ...targets, links: null }, none)).toBeNull();
  });
});

describe("OF1 offer form values", () => {
  it("turns rupees and IST times into paise and instants", () => {
    const r = offerFields({
      ...form,
      startsAt: "2027-01-01T00:00",
      clinics: ["CLN-AAAAAA", "CLN-BBBBBB"],
    });
    expect(r.ok && r.fields).toMatchObject({
      amount_paise: 10000,
      percent: null,
      max_discount_paise: null,
      budget_paise: 500000,
      min_fee_paise: 0,
      starts_at: "2026-12-31T18:30:00.000Z",
      clinics: ["CLN-AAAAAA", "CLN-BBBBBB"],
    });
  });
  it.each([
    ["amount", { amount: "99.50" }],
    ["amount", { amount: "1e3" }],
    ["budget", { budget: "" }],
    ["maxDiscount", { valueKind: "percent", percent: "20" }],
    ["endsAt", { endsAt: "soon" }],
  ] as [keyof Values, Partial<Values>][])("refuses %s instead of guessing", (field, more) => {
    expect(offerFields({ ...form, ...more })).toEqual({ ok: false, field });
  });
  it("an automatic offer sends no code", () => {
    const r = offerFields({ ...form, kind: "automatic" });
    expect(r.ok && r.fields.code).toBeNull();
  });
  it("a saved offer comes back into the form unchanged", () => {
    const o = parseOffer({
      id: ID,
      reference: "OFR-AAAAAA",
      state: "draft",
      phase: "draft",
      version: 1,
      kind: "code",
      percent: 20,
      max_discount_paise: 20000,
      starts_at: "2026-12-31T18:30:00Z",
      budget_paise: 500000,
      clinics: [{ reference: "CLN-AAAAAA", name: "Test Clinic" }],
    })!;
    expect(offerToForm(o)).toMatchObject({
      valueKind: "percent",
      percent: "20",
      maxDiscount: "200",
      startsAt: "2027-01-01T00:00",
      budget: "5000",
      clinics: ["CLN-AAAAAA"],
    });
  });
  it("drops rows it cannot show, and maps only known errors", () => {
    expect(parseOffer({ id: ID, reference: "OFR-AAAAAA", state: "melted" })).toBeNull();
    expect(toOfferError("invalid_field:budget_paise")).toEqual({
      error: "check_field",
      field: "budget",
    });
    expect(toOfferError("relation does not exist")).toEqual({ error: "unavailable" });
    expect(inr(15000000)).toBe("₹1,50,000");
    expect(toIstInput("nonsense")).toBe("");
  });
});

describe("OF1 offer screens", () => {
  const open = (more: Partial<Values> = {}, id: string | null = null) =>
    show(
      <OfferForm
        id={id}
        version={id ? 1 : null}
        initial={{ ...form, ...more }}
        targets={targets}
        maxSharePercent={50}
      />,
    );
  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
  const sent = () => h.rpc.mock.calls.find((c) => c[0] === "admin_save_offer")?.[1].p_fields;

  it("shows the refused field and keeps what was chosen", async () => {
    h.rpc.mockResolvedValueOnce({ data: null, error: { message: "invalid_field:clinics" } });
    open({ clinics: ["CLN-GONE22"] });
    click("Save as draft");
    expect(await screen.findByText(en.offers.fieldErrors.clinics)).toBeVisible();
    expect(screen.getByRole("button", { name: "Clinics 1 chosen" })).toHaveFocus();
    expect(h.push).not.toHaveBeenCalled();
  });
  it("a new draft opens its own page and leaves nothing behind for the next one", async () => {
    open();
    fireEvent.change(screen.getByLabelText("Code"), { target: { value: "TYPED2" } });
    click("Save as draft");
    await waitFor(() => expect(h.push).toHaveBeenCalledWith(`/offers/${ID}`));
    expect(screen.getByLabelText("Code")).toHaveValue("NEWYEAR");
  });
  it("Create offer saves first, asks, then starts exactly the saved version", async () => {
    open();
    click("Create offer");
    const dialog = within(await screen.findByRole("alertdialog"));
    expect(dialog.getByText(/₹100 off, total budget ₹5,000/)).toBeVisible();
    expect(h.rpc).toHaveBeenCalledTimes(1);
    fireEvent.click(await dialog.findByRole("button", { name: "Start offer" }));
    await waitFor(() => expect(h.push).toHaveBeenCalledWith(`/offers/${ID}`));
    expect(h.rpc).toHaveBeenLastCalledWith("admin_submit_offer", { p_id: ID, p_version: 2 });
  });
  it("cancelling the start keeps the draft and does not start it", async () => {
    open();
    click("Create offer");
    fireEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Cancel" }),
    );
    await waitFor(() => expect(h.push).toHaveBeenCalledWith(`/offers/${ID}`));
    expect(h.rpc).toHaveBeenCalledTimes(1);
  });
  it("chooses clinics by city and removes one again", async () => {
    open();
    expect(screen.getByText(/covers 2 clinics and 2 doctors/)).toBeVisible();
    fireEvent.click(screen.getByLabelText("Only the ones I choose"));
    click("Clinics All clinics");
    fireEvent.change(screen.getByLabelText("Filter by city"), { target: { value: "bhopal" } });
    expect(screen.queryByRole("checkbox", { name: /Indore Clinic/ })).toBeNull();
    click("Select all shown (1)");
    click("Done");
    expect(screen.getByText(/covers 1 clinic and 1 doctor/)).toBeVisible();
    click("Save as draft");
    await waitFor(() => expect(sent()).toMatchObject({ clinics: ["CLN-AAAAAA"], cities: [] }));
  });
  it("never widens an emptied choice to everyone by accident", async () => {
    open({ clinics: ["CLN-AAAAAA"] });
    click("Remove Bhopal Clinic");
    click("Save as draft");
    expect(await screen.findByText(en.offers.form.chooseSome)).toBeVisible();
    expect(h.rpc).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText("All clinics and all doctors"));
    click("Save as draft");
    await waitFor(() => expect(sent()).toMatchObject({ clinics: [] }));
  });
  it("only a second person sees Approve, and sending back needs a reason", () => {
    const { unmount } = show(
      <OfferActions
        id={ID}
        version={3}
        state="waiting"
        canDecide={false}
        reasonMinChars={10}
        terms="₹100 off"
      />,
    );
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
    expect(screen.getByRole("button", { name: "Withdraw" })).toBeVisible();
    unmount();
    show(
      <OfferActions
        id={ID}
        version={3}
        state="waiting"
        canDecide
        reasonMinChars={10}
        terms="₹100 off"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Send back" }));
    const dialog = within(screen.getByRole("alertdialog"));
    expect(dialog.getByRole("button", { name: "Send back" })).toBeDisabled();
  });
  it("pausing sends the version that was read; a changed offer says so", async () => {
    h.rpc.mockResolvedValueOnce({ data: null, error: { message: "stale_request" } });
    show(
      <OfferActions
        id={ID}
        version={3}
        state="active"
        canDecide={false}
        reasonMinChars={10}
        terms="₹100 off"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Pause" }));
    expect(await screen.findByText(en.offers.errors.stale_request)).toBeVisible();
    expect(h.rpc).toHaveBeenCalledWith("admin_set_offer_state", {
      p_id: ID,
      p_version: 3,
      p_action: "pause",
    });
  });
  it("cannot be switched on while this site's flag is off, but can be switched off", async () => {
    vi.stubEnv("FLAG_OFFERS", "false");
    expect(await setOffersOpen({ open: true })).toEqual({ ok: false, error: "flag_off" });
    expect(h.rpc).not.toHaveBeenCalled();
    expect(await setOffersOpen({ open: false })).toEqual({ ok: true });
    vi.unstubAllEnvs();
    show(<OffersSwitch open={false} flagOn={false} />);
    expect(screen.queryByRole("button")).toBeNull();
  });
});
