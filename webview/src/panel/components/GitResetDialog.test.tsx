import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockRequest = vi.fn();
const mockReport = vi.fn();

vi.mock("../../shared/bridge", () => ({
  bridgeWithProgress: (...args: unknown[]) => mockRequest(...args),
  reportActionError: (...args: unknown[]) => mockReport(...args),
}));

const { GitResetDialog } = await import("./GitResetDialog");

const COMMIT = {
  hash: "abcdef1234567890",
  shortHash: "abcdef1",
  subject: "Fix the thing",
  authorName: "Ada",
  authorEmail: "ada@example.com",
  authorDate: "2026-01-02T03:04:05Z",
  refs: [],
};

function setup(onClose = vi.fn()) {
  const { container } = render(
    <GitResetDialog commit={COMMIT} branchName="main" onClose={onClose} />,
  );
  return { onClose, container };
}

beforeEach(() => {
  mockRequest.mockReset().mockResolvedValue({ success: true });
  mockReport.mockReset();
});

afterEach(cleanup);

describe("GitResetDialog", () => {
  it("shows the commit being reset to", () => {
    setup();
    expect(screen.getByText("Git Reset")).toBeTruthy();
    expect(screen.getByText(/main → abcdef1/)).toBeTruthy();
    expect(screen.getByText(/Fix the thing/)).toBeTruthy();
  });

  it("lists all four modes with their descriptions", () => {
    setup();
    expect(screen.getByText("Soft")).toBeTruthy();
    expect(screen.getByText("Mixed")).toBeTruthy();
    expect(screen.getByText("Hard")).toBeTruthy();
    expect(screen.getByText("Keep")).toBeTruthy();
    expect(screen.getAllByText(/won't change/)).toHaveLength(2);
    expect(screen.getByText(/any local changes will be lost/)).toBeTruthy();
    expect(screen.getByText(/kept intact/)).toBeTruthy();
  });

  it("starts on Mixed", () => {
    setup();
    const radios = screen.getAllByRole("radio") as HTMLInputElement[];
    expect(radios[1].checked).toBe(true);
  });

  it("resets in the selected mode and closes first", async () => {
    const { onClose } = setup();
    fireEvent.click(screen.getByText("Hard").closest("label") as Element);
    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(onClose).toHaveBeenCalled();
    await waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith("resetToCommit", {
        hash: COMMIT.hash,
        mode: "hard",
      }),
    );
  });

  it("reports a failed reset because the dialog is already gone", async () => {
    mockRequest.mockRejectedValue(new Error("local changes"));
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    await waitFor(() => expect(mockReport).toHaveBeenCalled());
    expect(mockReport.mock.calls[0][0]).toContain("Reset (Mixed)");
    expect(mockReport.mock.calls[0][1]).toBeInstanceOf(Error);
  });

  it("cancels without resetting", () => {
    const { onClose } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalled();
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it("closes on Escape", () => {
    const { onClose } = setup();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("closes from the backdrop only", () => {
    const { onClose, container } = setup();
    const backdrop = container.firstElementChild as Element;
    fireEvent.click(backdrop.firstElementChild as Element);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(backdrop);
    expect(onClose).toHaveBeenCalled();
  });
});
