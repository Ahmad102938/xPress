import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/render";
import { BookingForm } from "./booking-form";
import { ERROR_PLAN } from "./booking/errors";
import { SignInCard } from "./booking/sign-in-card";

/** UI-P1 §7: the booking steps, every refusal, the fee re-confirm and moving a visit. Synthetic data. */
const { apply, book, hold, move, refresh, replace } = vi.hoisted(() => ({
  apply: vi.fn(),
  book: vi.fn(),
  hold: vi.fn(),
  move: vi.fn(),
  refresh: vi.fn(),
  replace: vi.fn(),
}));
vi.mock("./actions", () => ({
  applyVisitOffer: apply,
  bookAppointment: book,
  holdVisitTime: hold,
  rescheduleAppointment: move,
}));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ refresh, replace }),
  Link: ({
    href,
    children,
    ...rest
  }: {
    href: string | { pathname: string; query: Record<string, string> };
    children: React.ReactNode;
  }) => (
    <a
      href={typeof href === "string" ? href : `${href.pathname}?${new URLSearchParams(href.query)}`}
      {...rest}
    >
      {children}
    </a>
  ),
}));

const at = (date: string, time: string) => ({
  startsAt: `${date}T${time}:00+05:30`,
  endsAt: `${date}T${time}:30+05:30`,
});
const props = {
  clinic: {
    reference: "CLN-AAAAAA",
    name: "Test Clinic",
    address: "Main Road, Bhopal",
    phone: "+919811100009",
  },
  doctor: { reference: "DOC-AAAAAA", name: "Dr Asha Test", verified: false, line: "Cardiology" },
  feePaise: 50000,
  cancelNoticeMinutes: 120,
  slots: [at("2026-12-29", "10:00"), at("2026-12-29", "17:00"), at("2026-12-30", "12:00")],
  today: "2026-12-28",
  profiles: [
    { id: "p-self", name: "Ravi Test", isSelf: true },
    { id: "p-child", name: "Mina Test", isSelf: false },
  ],
};
type Props = React.ComponentProps<typeof BookingForm>;
const show = (over: Partial<Props> = {}) => renderWithIntl(<BookingForm {...props} {...over} />);
/** The same button is in the card and in the phone bar; CSS shows one of them. */
const press = (name: string | RegExp) =>
  fireEvent.click(screen.getAllByRole("button", { name })[0]!);
const pickTime = (name: RegExp) => fireEvent.click(screen.getByRole("radio", { name }));
/** Step 2's Continue keeps the time first (DP3). */
const goOn = async () => {
  await act(async () => press("Continue"));
};
const toReview = async () => {
  pickTime(/^10:00\sAM$/);
  press("Continue");
  await goOn();
};
const confirm = async (name: string | RegExp = "Confirm booking") => {
  await act(async () => press(name));
};

beforeEach(() => {
  vi.clearAllMocks();
  window.history.replaceState(null, "", "/book/CLN-AAAAAA/DOC-AAAAAA");
  book.mockResolvedValue({ ok: true, reference: "APT-TEST2345", id: "a1" });
  move.mockResolvedValue({ ok: true, reference: "APT-TEST2345", id: "a1" });
  hold.mockResolvedValue({ ok: true, heldUntil: null });
});

describe("the steps", () => {
  it("starts on the first day with free times and asks for a time before going on", () => {
    show();
    expect(screen.getByRole("radio", { name: /29 Dec|December 29/ })).toBeChecked();
    press("Continue");
    expect(screen.getByRole("alert")).toHaveTextContent("Choose a time to continue.");
    expect(screen.queryByRole("group", { name: "Who is the visit for?" })).toBeNull();
  });

  it("when, who, check, confirm: sends exactly what was shown, and the address keeps the time", async () => {
    show();
    pickTime(/^5:00\sPM$/);
    expect(window.location.search).toBe("?date=2026-12-29&time=17%3A00");
    press("Continue");
    expect(screen.getByRole("heading", { name: /Who is the visit for/ })).toHaveFocus();
    expect(screen.getByRole("radio", { name: "Ravi Test (you)" })).toBeChecked();
    fireEvent.click(screen.getByRole("radio", { name: "Mina Test" }));
    expect(screen.queryByRole("button", { name: "Confirm booking" })).toBeNull();
    await goOn();
    const review = screen.getByRole("heading", { name: /Check and confirm/ }).closest("li")!;
    expect(within(review).getByText("Mina Test")).toBeInTheDocument();
    expect(within(review).getByText("Pay at the clinic. Nothing is charged now.")).toBeVisible();
    expect(
      within(review).getByText("You can cancel or change the time until 2 hours before the visit."),
    ).toBeVisible();
    expect(within(review).getByRole("link", { name: "Terms of use" })).toHaveAttribute(
      "href",
      "/terms",
    );
    await confirm();
    expect(book).toHaveBeenCalledExactlyOnceWith({
      profileId: "p-child",
      clinicReference: "CLN-AAAAAA",
      doctorReference: "DOC-AAAAAA",
      startsAt: "2026-12-29T17:00:00+05:30",
      expectedFeePaise: 50000,
    });
    expect(screen.getByRole("status")).toHaveTextContent(
      /Your visit is booked.*APT-TEST2345\. Pay ₹500 at the clinic/,
    );
    // The confirmation page takes over, in place of the form.
    expect(replace).toHaveBeenCalledExactlyOnceWith("/book/CLN-AAAAAA/DOC-AAAAAA?booked=a1");
  });

  it("Edit goes back to a finished step and keeps the choices", async () => {
    show();
    await toReview();
    fireEvent.click(screen.getByRole("button", { name: /^Edit: Choose a day/ }));
    expect(screen.getByRole("radio", { name: /^10:00\sAM$/ })).toBeChecked();
    // Another day needs another time.
    fireEvent.click(screen.getByRole("radio", { name: /30 Dec|December 30/ }));
    expect(window.location.search).toBe("?date=2026-12-30");
    press("Continue");
    expect(screen.getByRole("alert")).toHaveTextContent("Choose a time");
  });

  it("a second press while sending does nothing", async () => {
    let answer!: (r: unknown) => void;
    book.mockReturnValue(new Promise((r) => (answer = r)));
    show();
    await toReview();
    const buttons = screen.getAllByRole("button", { name: "Confirm booking" });
    await act(async () => {
      fireEvent.click(buttons[0]!);
      fireEvent.click(buttons[1]!);
    });
    expect(book).toHaveBeenCalledTimes(1);
    for (const b of screen.getAllByRole("button", { name: "Booking…" })) expect(b).toBeDisabled();
    await act(async () => answer({ ok: true, reference: "APT-TEST2345", id: "a1" }));
    expect(screen.getByRole("status")).toBeInTheDocument();
  });

  it("hides the site's bottom menu while it shows, and gives it back", () => {
    const { unmount } = show();
    expect(document.documentElement.dataset.actionBar).toBe("on");
    unmount();
    expect(document.documentElement.dataset.actionBar).toBeUndefined();
  });
});

describe("the day and time in the address", () => {
  it("are used while still free", () => {
    show({ chosen: { date: "2026-12-30", time: "12:00" } });
    // DP3: the time was chosen already, so the next question is who.
    expect(screen.getByRole("group", { name: "Who is the visit for?" })).toBeInTheDocument();
  });
  it("are refused, with a reason, when no longer free", () => {
    show({ chosen: { date: "2026-12-30", time: "11:00" } });
    expect(screen.getByRole("alert")).toHaveTextContent("The time you chose is no longer free.");
    expect(screen.getByRole("radio", { name: /30 Dec|December 30/ })).toBeChecked();
    press("Continue");
    expect(screen.queryByRole("group", { name: "Who is the visit for?" })).toBeNull();
  });
});

describe("keeping the time (DP3)", () => {
  afterEach(() => vi.useRealTimers());
  it("step 3 opens once the time is held, says until when, and says so once when the hold ends", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-28T05:00:00Z") });
    hold.mockResolvedValue({ ok: true, heldUntil: "2026-12-28T05:05:00Z" });
    show();
    await toReview();
    expect(hold).toHaveBeenCalledExactlyOnceWith({
      clinicReference: "CLN-AAAAAA",
      doctorReference: "DOC-AAAAAA",
      startsAt: "2026-12-29T10:00:00+05:30",
    });
    expect(screen.getByRole("status")).toHaveTextContent(/^Held for you until 10:35\sAM/);
    expect(screen.queryByText("Your time is reserved only when you confirm.")).toBeNull();
    expect(
      screen.getByText("The clinic and the doctor will see the patient's name and phone number."),
    ).toBeVisible();
    act(() => void vi.advanceTimersByTime(5 * 60_000));
    expect(screen.getByRole("status")).toHaveTextContent("The hold has ended.");
    // Confirming is still possible: the database decides.
    await confirm();
    expect(book).toHaveBeenCalledOnce();
  });
  it("no hold to be had: goes on, and claims none", async () => {
    show();
    await toReview();
    expect(screen.getByText("Your time is reserved only when you confirm.")).toBeVisible();
    expect(screen.queryByText(/Held for you/)).toBeNull();
  });
  it("a time taken before it could be held asks for another one", async () => {
    hold.mockResolvedValue({ ok: false, error: "slot_taken" });
    show();
    await toReview();
    expect(screen.getByRole("alert")).toHaveTextContent("That time was just taken.");
    expect(screen.queryByRole("button", { name: "Confirm booking" })).toBeNull();
    expect(screen.getByRole("radio", { name: /^10:00\sAM$/ })).not.toBeChecked();
  });
  it("Try again repeats the hold, never the booking", async () => {
    hold.mockResolvedValueOnce({ ok: false, error: "busy" });
    show();
    await toReview();
    await act(async () => press("Try again"));
    expect(hold).toHaveBeenCalledTimes(2);
    expect(book).not.toHaveBeenCalled();
    expect(screen.getAllByRole("button", { name: "Confirm booking" })[0]).toBeVisible();
  });
});

describe("refusals", () => {
  const refuse = async (error: string) => {
    book.mockResolvedValue({ ok: false, error });
    show();
    await toReview();
    await confirm();
  };

  it.each([
    ["booking_closed", "Booking is not open yet.", ["Call the clinic"]],
    [
      "not_bookable",
      "This doctor is not taking bookings right now.",
      ["Call the clinic", "See the clinic's doctors"],
    ],
    [
      "not_found",
      "This booking option is no longer available.",
      ["Call the clinic", "See the clinic's doctors"],
    ],
  ])("%s replaces the steps", async (code, text, links) => {
    await refuse(code);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(text);
    expect(
      within(alert)
        .getAllByRole("link")
        .map((l) => l.textContent),
    ).toEqual(links);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it.each([
    [
      "already_booked",
      "Ravi Test already has a visit with this doctor that day.",
      "Choose another day",
    ],
    ["overlaps_own", "Ravi Test already has a visit at that time.", "Choose another time"],
  ])("%s names the person and offers another choice", async (code, text, button) => {
    await refuse(code);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(text);
    expect(within(alert).getByRole("link", { name: "See my appointments" })).toBeVisible();
    fireEvent.click(within(alert).getByRole("button", { name: button }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("group", { name: "Days" })).toBeInTheDocument();
  });

  it.each([
    ["limit_reached", "You have reached the number of upcoming visits allowed."],
    ["rate_limited", "Too many bookings in a short time."],
  ])("%s points to My appointments", async (code, text) => {
    await refuse(code);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(text);
    expect(within(alert).getByRole("link", { name: "See my appointments" })).toBeVisible();
  });

  it.each(["busy", "invalid_input"])("%s can be sent again", async (code) => {
    await refuse(code);
    book.mockResolvedValue({ ok: true, reference: "APT-TEST2345", id: "a1" });
    await act(async () =>
      fireEvent.click(within(screen.getByRole("alert")).getByRole("button", { name: "Try again" })),
    );
    expect(book).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("status")).toHaveTextContent("Your visit is booked");
  });

  it("unavailable offers a refresh, and so does a request that never arrived", async () => {
    await refuse("unavailable");
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(refresh).toHaveBeenCalledTimes(1);
    book.mockRejectedValue(new Error("offline"));
    await confirm();
    expect(screen.getByRole("alert")).toHaveTextContent("Something went wrong.");
  });

  it("slot_taken reads fresh times, keeps the day and asks for another time", async () => {
    await refuse("slot_taken");
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("alert")).toHaveTextContent("That time was just taken.");
    expect(screen.getByRole("radio", { name: /29 Dec|December 29/ })).toBeChecked();
    expect(screen.getByRole("radio", { name: /^10:00\sAM$/ })).not.toBeChecked();
    expect(window.location.search).toBe("?date=2026-12-29");
  });

  it("fee_changed shows both fees and books only on a new press, at the new fee", async () => {
    // The page's own data comes back with the new fee, as router.refresh() does.
    let reread!: (fee: number) => void;
    function Page() {
      const [fee, setFee] = useState(props.feePaise);
      reread = setFee;
      return <BookingForm {...props} feePaise={fee} />;
    }
    book.mockResolvedValue({ ok: false, error: "fee_changed" });
    renderWithIntl(<Page />);
    await toReview();
    await confirm();
    expect(refresh).toHaveBeenCalledTimes(1);
    book.mockResolvedValue({ ok: true, reference: "APT-TEST2345", id: "a1" });
    act(() => reread(60000));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("The fee changed from ₹500 to ₹600."),
    );
    expect(book).toHaveBeenCalledTimes(1);
    await confirm("Confirm at ₹600");
    expect(book).toHaveBeenLastCalledWith(expect.objectContaining({ expectedFeePaise: 60000 }));
  });

  it("a refusal never leads to the confirmation", async () => {
    await refuse("limit_reached");
    expect(replace).not.toHaveBeenCalled();
  });

  it("every code has wording, and a way forward or a fresh read", () => {
    for (const [code, plan] of Object.entries(ERROR_PLAN))
      expect(plan.ways.length > 0 || plan.refresh, code).toBeTruthy();
  });
});

describe("no free times", () => {
  it("offers the phone and the other doctors", () => {
    show({ slots: [] });
    expect(screen.getByText("No free times in the next 14 days.")).toBeVisible();
    expect(screen.getByRole("link", { name: "Call the clinic" })).toHaveAttribute(
      "href",
      "tel:+919811100009",
    );
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("moving a visit", () => {
  const change = { id: "visit-1", patientName: "Mina Test" };
  it("keeps the person, skips that step and moves only this visit", async () => {
    show({ change });
    expect(screen.getByText("Changing the time of the visit for Mina Test.")).toBeVisible();
    expect(screen.queryByRole("button", { name: /^Edit: Who/ })).toBeNull();
    pickTime(/^10:00\sAM$/);
    press("Continue");
    await confirm("Move my visit");
    expect(hold).not.toHaveBeenCalled();
    expect(book).not.toHaveBeenCalled();
    expect(move).toHaveBeenCalledExactlyOnceWith({
      id: "visit-1",
      startsAt: "2026-12-29T10:00:00+05:30",
      expectedFeePaise: 50000,
    });
    expect(screen.getByRole("status")).toHaveTextContent("Your visit has been moved");
  });
  it.each([
    ["too_late", "It is too close to the visit to change it online.", "Call the clinic"],
    ["already_decided", "This visit can no longer be changed.", "See my appointments"],
  ])("%s", async (code, text, link) => {
    move.mockResolvedValue({ ok: false, error: code });
    show({ change });
    pickTime(/^10:00\sAM$/);
    press("Continue");
    await confirm("Move my visit");
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(text);
    expect(within(alert).getByRole("link", { name: link })).toBeVisible();
  });
  it("no_change asks for another time", async () => {
    move.mockResolvedValue({ ok: false, error: "no_change" });
    show({ change });
    pickTime(/^10:00\sAM$/);
    press("Continue");
    await confirm("Move my visit");
    fireEvent.click(screen.getByRole("button", { name: "Choose another time" }));
    expect(screen.getByRole("group", { name: "Days" })).toBeInTheDocument();
  });
});

describe("offers (OF1)", () => {
  const offer = (more = {}) => ({
    reference: "OFR-ABCD23",
    kind: "automatic" as const,
    title_en: "Test 100 off",
    title_hi: "Test 100 off (hi)",
    first_visit_only: false,
    ends_at: "2027-01-10T00:00:00Z",
    ...more,
  });
  const code = offer({
    reference: "OFR-CODE22",
    kind: "code",
    code: "TEST150",
    title_en: "Test 150 off",
  });
  const price = (discountPaise: number, more = {}) => ({
    feePaise: 50000,
    discountPaise,
    toPayPaise: 50000 - discountPaise,
    offer: discountPaise ? offer() : null,
    reserved: discountPaise > 0,
    refused: null,
    betterKept: false,
    ...more,
  });
  const offers = (discount: number, more = {}) =>
    ({ ...price(discount), accepting: true, codes: [], ...more }) as NonNullable<Props["offers"]>;
  const enter = async (value: string) => {
    fireEvent.click(screen.getByRole("button", { name: "Have a code?" }));
    fireEvent.change(screen.getByLabelText("Offer code"), { target: { value } });
    await act(async () => press("Apply"));
  };
  const toPay = () =>
    screen.getAllByText("Pay at the clinic", { selector: "dt" })[0]!.nextSibling!.textContent;
  beforeEach(() => apply.mockResolvedValue({ ok: true, price: price(10000) }));

  it("applies the automatic offer, holds it with the time and books at that price", async () => {
    show({ offers: offers(10000) });
    await toReview();
    expect(apply).toHaveBeenCalledExactlyOnceWith({
      clinicReference: "CLN-AAAAAA",
      doctorReference: "DOC-AAAAAA",
      startsAt: "2026-12-29T10:00:00+05:30",
      code: null,
    });
    expect(screen.getByText("₹100 off your fee. HCQ pays it.")).toBeVisible();
    expect(toPay()).toBe("₹400");
    await confirm();
    expect(book).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        expectedFeePaise: 50000,
        offer: { reference: "OFR-ABCD23", discountPaise: 10000 },
      }),
    );
    expect(screen.getByRole("status")).toHaveTextContent("Pay ₹400 at the clinic");
  });

  it("takes a code, keeps it when the time changes, and gives the automatic offer back", async () => {
    show({ offers: offers(10000) });
    await toReview();
    apply.mockResolvedValue({ ok: true, price: price(15000, { offer: code }) });
    await enter("test150");
    expect(apply).toHaveBeenLastCalledWith(expect.objectContaining({ code: "TEST150" }));
    expect(toPay()).toBe("₹350");
    fireEvent.click(screen.getAllByRole("button", { name: /^Edit/ })[0]!);
    pickTime(/^5:00\sPM$/);
    press("Continue");
    await goOn();
    expect(apply).toHaveBeenLastCalledWith(
      expect.objectContaining({ code: "TEST150", startsAt: "2026-12-29T17:00:00+05:30" }),
    );
    apply.mockResolvedValue({ ok: true, price: price(10000) });
    await act(async () => press("Remove: TEST150"));
    expect(apply).toHaveBeenLastCalledWith(expect.objectContaining({ code: null }));
    expect(toPay()).toBe("₹400");
  });

  it.each([
    ["not_valid", "This code does not work for this visit."],
    ["min_fee", "The doctor's fee is too low for this offer."],
    ["first_visit_only", "This offer is only for a first visit booked on A-CureXpress."],
    ["already_used", "You have already used this offer."],
    ["used_up", "This offer has been used up."],
    ["rate_limited", "Too many tries. Wait an hour, or go on without a code."],
  ])("says why a code was refused (%s) and keeps the price", async (refused, text) => {
    show({ offers: offers(10000) });
    await toReview();
    apply.mockResolvedValue({ ok: true, price: price(10000, { refused }) });
    await enter("NOPE22");
    expect(screen.getByRole("alert")).toHaveTextContent(text);
    expect(screen.getByLabelText("Offer code")).toHaveAccessibleDescription(text);
    expect(toPay()).toBe("₹400");
  });

  it("says when the offer already there is better than the code", async () => {
    show({ offers: offers(10000) });
    await toReview();
    apply.mockResolvedValue({ ok: true, price: price(10000, { betterKept: true }) });
    await enter("SMALL50");
    expect(screen.getByText(/takes more off, so we kept it/)).toBeVisible();
  });

  it("an empty code asks for one and sends nothing; no answer does not stop the booking", async () => {
    show({ offers: offers(0) });
    apply.mockResolvedValue({ ok: false });
    await toReview();
    apply.mockClear();
    await enter("  ");
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a code.");
    expect(apply).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Offer code"), { target: { value: "TEST150" } });
    await act(async () => press("Apply"));
    expect(screen.getByRole("alert")).toHaveTextContent("We could not check the offer.");
    await confirm();
    expect(book.mock.calls[0]![0]).not.toHaveProperty("offer");
  });

  it("a changed offer books nothing, shows the new price and can be left out", async () => {
    show({ offers: offers(10000) });
    await toReview();
    book.mockResolvedValue({ ok: false, error: "offer_changed" });
    apply.mockResolvedValue({ ok: true, price: price(5000) });
    await confirm();
    expect(screen.getByRole("alert")).toHaveTextContent("The offer has changed.");
    expect(toPay()).toBe("₹450");
    expect(screen.getAllByRole("button", { name: "Confirm at ₹450" })[0]).toBeEnabled();
    press("Book without the offer");
    await confirm();
    expect(book.mock.lastCall![0]).not.toHaveProperty("offer");
  });

  it("asks nothing and shows no code field where the clinic takes no offers", async () => {
    show({ offers: offers(0, { accepting: false }) });
    await toReview();
    expect(apply).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Have a code?" })).toBeNull();
  });

  it("ignores a price worked out for another fee", () => {
    show({ offers: offers(10000), feePaise: 60000 });
    expect(screen.queryByText("−₹100")).toBeNull();
    expect(screen.getAllByText("₹600").length).toBeGreaterThan(0);
  });

  it("a moved visit keeps its discount and offers no code", async () => {
    show({
      change: {
        id: "a1",
        patientName: "Mina Test",
        offer: { titleEn: "Test 100 off", titleHi: "", discountPaise: 10000 },
      },
    });
    pickTime(/^10:00\sAM$/);
    press("Continue");
    expect(toPay()).toBe("₹400");
    expect(screen.queryByRole("button", { name: "Have a code?" })).toBeNull();
    await confirm("Move my visit");
    expect(move).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ discountPaise: 10000 }));
  });
});

describe("signed out", () => {
  it("names the visit, keeps the time and promises nothing", () => {
    renderWithIntl(
      <SignInCard
        doctor="Dr Asha Test"
        clinic="Test Clinic"
        startsAt="2026-12-29T04:30:00.000Z"
        login={{ pathname: "/login", query: { next: "/book/CLN-AAAAAA/DOC-AAAAAA?date=x" } }}
      />,
    );
    expect(screen.getByRole("heading", { name: "Sign in to book" })).toBeVisible();
    expect(screen.getByText(/You chose .*10:00\sAM IST\. We will check/)).toBeVisible();
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      expect.stringContaining("next=%2Fbook%2FCLN-AAAAAA"),
    );
  });
});
