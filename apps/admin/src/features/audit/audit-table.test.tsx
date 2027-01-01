import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/render";
import { AuditTable } from "./components/audit-table";

vi.mock("./actions", () => ({ loadMoreAudit: vi.fn() }));

const STAFF = "11111111-2222-4333-8444-555555555555";
const row = (id: number, actor: string | null) =>
  ({
    id,
    actor_id: actor,
    action: "staff.invited",
    subject_type: null,
    metadata: {},
    created_at: "2027-01-01T05:30:00Z",
  }) as never;

describe("AuditTable", () => {
  it("a named staff member opens their record; anyone else stays plain text", () => {
    renderWithIntl(
      <AuditTable
        initial={[row(1, STAFF), row(2, null)]}
        filters={{} as never}
        staffNames={{ [STAFF]: "Test Staff" }}
        pageSize={50}
      />,
    );
    expect(screen.getByRole("link", { name: "Test Staff" })).toHaveAttribute(
      "href",
      `/staff/${STAFF}`,
    );
    expect(screen.getAllByRole("link")).toHaveLength(1);
  });
});
