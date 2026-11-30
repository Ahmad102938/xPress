import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/render";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("../actions", () => ({
  inviteStaff: vi.fn(async () => ({ ok: true })),
  revokeInvitation: vi.fn(),
  grantRole: vi.fn(),
  revokeRole: vi.fn(),
  deactivateStaff: vi.fn(),
  reactivateStaff: vi.fn(),
}));

const { InviteForm } = await import("./invite-form");
const { ConfirmDialog } = await import("./confirm-dialog");

const roles = [
  {
    key: "super_admin",
    label: "Super Admin",
    description: "Full access.",
    is_powerful: true,
    permissions: ["staff.manage"],
  },
  {
    key: "shop_reviewer",
    label: "Medical Shop Admin",
    description: "Shops. No patient data.",
    is_powerful: false,
    permissions: ["partner.shop.read"],
  },
];

describe("InviteForm", () => {
  it("disables powerful roles for a non-Super Admin, with the reason", () => {
    renderWithIntl(
      <InviteForm roles={roles} canGrantPowerful={false} signInUrl="http://localhost:3002/login" />,
    );
    expect(screen.getByRole("checkbox", { name: /Super Admin/ })).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: /Medical Shop Admin/ })).toBeEnabled();
    expect(screen.getByText("Only a Super Admin can give this role.")).toBeInTheDocument();
  });

  it("asks for a role, then shows a confirm step naming the email and roles", () => {
    renderWithIntl(
      <InviteForm roles={roles} canGrantPowerful signInUrl="http://localhost:3002/login" />,
    );
    fireEvent.change(screen.getByLabelText("Work email"), {
      target: { value: "New.Person@Example.test" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Review invitation" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Choose at least one role.");
    fireEvent.click(screen.getByRole("checkbox", { name: /Medical Shop Admin/ }));
    fireEvent.click(screen.getByRole("button", { name: "Review invitation" }));
    expect(
      screen.getByText(
        /new.person@example.test will be able to sign in with these roles: Medical Shop Admin/,
      ),
    ).toBeInTheDocument();
  });
});

describe("ConfirmDialog with a reason", () => {
  it("keeps Confirm disabled until the reason is long enough and counts it", () => {
    const onConfirm = vi.fn();
    renderWithIntl(
      <ConfirmDialog
        trigger={<button type="button">Open</button>}
        title="Remove the role?"
        body="Effect."
        confirmLabel="Remove"
        reasonMinChars={10}
        pending={false}
        error={null}
        onConfirm={onConfirm}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    const confirm = screen.getByRole("button", { name: "Remove" });
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "too short" } });
    expect(screen.getByText("9 of at least 10 characters")).toBeInTheDocument();
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Reason"), {
      target: { value: "Moved to another team" },
    });
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalledWith("Moved to another team", expect.any(Function));
  });
});
