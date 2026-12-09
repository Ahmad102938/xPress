import { act, fireEvent, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithIntl } from "../test/render";
import { ErrorState } from "./error-state";
import { FeedbackProvider, useFeedback } from "./feedback-provider";
import { ErrorSummary, FieldError, InlineAlert } from "./field-error";

function Trigger({ kind }: { kind: "toast" | "dialog" }) {
  const { toast, showError } = useFeedback();
  return (
    <button
      type="button"
      onClick={() =>
        kind === "toast"
          ? toast({
              variant: "error",
              title: "Upload failed",
              description: "Try a smaller file.",
              details: { code: "upload_too_large", requestId: "req-1" },
            })
          : showError({
              title: "Session expired",
              description: "Please sign in again.",
              primary: { label: "Sign in", onAction: () => {} },
              details: { code: "not_authenticated" },
            })
      }
    >
      go
    </button>
  );
}

describe("FeedbackProvider", () => {
  it("shows an error toast with icon text and hides developer details by default", async () => {
    renderWithIntl(
      <FeedbackProvider>
        <Trigger kind="toast" />
      </FeedbackProvider>,
    );
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "go" })));
    expect(await screen.findAllByText("Upload failed")).not.toHaveLength(0);
    expect(screen.getAllByText("Try a smaller file.").length).toBeGreaterThan(0);
    expect(screen.queryByText("Technical details")).toBeNull();
    expect(screen.getAllByRole("button", { name: "Dismiss" }).length).toBeGreaterThan(0);
  });

  it("shows developer details only when allowed", async () => {
    renderWithIntl(
      <FeedbackProvider showDevDetails>
        <Trigger kind="toast" />
      </FeedbackProvider>,
    );
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "go" })));
    expect(await screen.findByText("Technical details")).toBeInTheDocument();
    expect(screen.getByText("upload_too_large")).toBeInTheDocument();
  });

  it("opens a blocking error dialog with its action", async () => {
    renderWithIntl(
      <FeedbackProvider>
        <Trigger kind="dialog" />
      </FeedbackProvider>,
    );
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "go" })));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("Session expired");
    expect(screen.getByRole("button", { name: "Sign in" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();
  });

  it("is a safe no-op outside a provider", () => {
    renderWithIntl(<Trigger kind="toast" />);
    fireEvent.click(screen.getByRole("button", { name: "go" }));
    expect(screen.queryByText("Upload failed")).toBeNull();
  });
});

describe("field errors", () => {
  it("FieldError renders an icon and the message", () => {
    const { container } = renderWithIntl(<FieldError id="e1">Enter your name.</FieldError>);
    expect(screen.getByText("Enter your name.")).toBeInTheDocument();
    expect(container.querySelector("#e1 svg")).toHaveAttribute("aria-hidden", "true");
  });

  it("InlineAlert is announced", () => {
    renderWithIntl(<InlineAlert title="Couldn't upload">Try again.</InlineAlert>);
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't upload");
  });

  it("ErrorSummary takes focus and each item jumps to its field", async () => {
    renderWithIntl(
      <>
        <ErrorSummary
          title="Please fix these"
          items={[{ id: "name", message: "Name: required" }]}
        />
        <input id="name" aria-label="Name" />
      </>,
    );
    const summary = screen.getByRole("alert");
    expect(summary).toHaveFocus();
    Element.prototype.scrollIntoView = () => {};
    fireEvent.click(screen.getByRole("link", { name: "Name: required" }));
    expect(screen.getByLabelText("Name")).toHaveFocus();
  });
});

describe("ErrorState", () => {
  it("offers Retry and hides details without the dev flag", () => {
    let retried = false;
    renderWithIntl(
      <ErrorState
        title="Something went wrong"
        body="Please try again."
        retryLabel="Try again"
        onRetry={() => (retried = true)}
        details={{ digest: "abc" }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retried).toBe(true);
    expect(screen.queryByText("abc")).toBeNull();
  });
});
