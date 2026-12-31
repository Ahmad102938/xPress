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

describe("OF1 offer form values", () => {
  it("turns rupees and IST times into paise and instants", () => {
    const r = offerFields({
      ...form,
      startsAt: "2027-01-01T00:00",
      clinics: "CLN-AAAAAA,\n CLN-BBBBBB ",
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
      clinics: "CLN-AAAAAA",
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
  it("shows the refused field and keeps what was typed", async () => {
    h.rpc.mockResolvedValueOnce({ data: null, error: { message: "invalid_field:clinics" } });
    show(<OfferForm id={null} version={null} initial={form} maxSharePercent={50} />);
    const clinics = screen.getByLabelText("Clinics");
    fireEvent.change(clinics, { target: { value: "CLN-NOPE22" } });
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    expect(await screen.findByText(en.offers.fieldErrors.clinics)).toBeVisible();
    expect(clinics).toHaveFocus();
    expect(clinics).toHaveValue("CLN-NOPE22");
    expect(h.push).not.toHaveBeenCalled();
  });
  it("a new draft opens its own page and leaves nothing behind for the next one", async () => {
    show(<OfferForm id={null} version={null} initial={form} maxSharePercent={50} />);
    fireEvent.change(screen.getByLabelText("Code"), { target: { value: "TYPED2" } });
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(h.push).toHaveBeenCalledWith(`/offers/${ID}`));
    expect(screen.getByLabelText("Code")).toHaveValue("NEWYEAR");
  });
  it("starting repeats the saved terms", () => {
    show(
      <OfferActions
        id={ID}
        version={1}
        state="draft"
        canDecide={false}
        reasonMinChars={10}
        terms="₹100 off"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Start offer" }));
    expect(screen.getByRole("alertdialog")).toHaveTextContent("Last saved terms: ₹100 off.");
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
