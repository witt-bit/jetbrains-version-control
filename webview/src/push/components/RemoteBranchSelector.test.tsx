import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const request = vi.fn();
const reportActionError = vi.fn();
vi.mock("../../shared/bridge", () => ({
  bridge: {
    request: (...a: unknown[]) => request(...a),
    onEvent: () => () => {},
  },
  reportActionError: (...a: unknown[]) => reportActionError(...a),
}));

const { RemoteBranchSelector } = await import("./RemoteBranchSelector");

afterEach(() => {
  cleanup();
  request.mockReset();
  reportActionError.mockReset();
});

function setup(overrides: Record<string, unknown> = {}) {
  const props = {
    currentRemote: "origin",
    currentBranch: "main",
    onRemoteChange: vi.fn(),
    onBranchChange: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  };
  render(<RemoteBranchSelector {...props} />);
  return props as typeof props & {
    onRemoteChange: ReturnType<typeof vi.fn>;
    onBranchChange: ReturnType<typeof vi.fn>;
    onClose: ReturnType<typeof vi.fn>;
  };
}

describe("RemoteBranchSelector", () => {
  it("lists the remotes and marks the current one", async () => {
    request.mockResolvedValue([
      { remote: "origin", branches: [] },
      { remote: "fork", branches: [] },
    ]);
    setup();
    expect(await screen.findByText("origin")).toBeTruthy();
    expect(screen.getByText("fork")).toBeTruthy();
    expect(
      document.querySelector(".remote-branch-selector__remote-item.selected")
        ?.textContent,
    ).toBe("origin");
  });

  it("reports an error and shows the empty state when remotes fail to load", async () => {
    request.mockRejectedValue(new Error("boom"));
    setup();
    expect(await screen.findByText("No remotes found")).toBeTruthy();
    expect(reportActionError).toHaveBeenCalled();
  });

  it("reports the empty state when there are no remotes", async () => {
    request.mockResolvedValue([]);
    setup();
    expect(await screen.findByText("No remotes found")).toBeTruthy();
  });

  it("switches remote on click", async () => {
    request.mockResolvedValue([{ remote: "origin", branches: [] }]);
    const { onRemoteChange } = setup();
    fireEvent.click(await screen.findByText("origin"));
    expect(onRemoteChange).toHaveBeenCalledWith("origin");
  });

  it("prefills the branch input with the current branch", async () => {
    request.mockResolvedValue([]);
    setup();
    const input = document.querySelector(
      ".remote-branch-selector__input",
    ) as HTMLInputElement;
    expect(input.value).toBe("main");
    expect(document.activeElement).toBe(input);
  });

  it("commits a changed branch on Enter and closes", async () => {
    request.mockResolvedValue([]);
    const { onBranchChange, onClose } = setup();
    const input = document.querySelector(
      ".remote-branch-selector__input",
    ) as HTMLInputElement;
    fireEvent.change(input, { target: { value: " feature/x " } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onBranchChange).toHaveBeenCalledWith("feature/x");
    expect(onClose).toHaveBeenCalled();
  });

  it("does not report an unchanged branch on Enter", async () => {
    request.mockResolvedValue([]);
    const { onBranchChange, onClose } = setup();
    const input = document.querySelector(
      ".remote-branch-selector__input",
    ) as HTMLInputElement;
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onBranchChange).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it("ignores a blank branch name", async () => {
    request.mockResolvedValue([]);
    const { onBranchChange, onClose } = setup();
    const input = document.querySelector(
      ".remote-branch-selector__input",
    ) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "   " } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onBranchChange).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it("closes on Escape", async () => {
    request.mockResolvedValue([]);
    const { onClose } = setup();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("commits the branch and closes when clicking outside", async () => {
    request.mockResolvedValue([]);
    vi.useFakeTimers();
    const { onBranchChange, onClose } = setup();
    const input = document.querySelector(
      ".remote-branch-selector__input",
    ) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "feature/y" } });
    // The outside listener is registered on the next tick.
    await vi.advanceTimersByTimeAsync(0);
    fireEvent.mouseDown(document.body);
    expect(onBranchChange).toHaveBeenCalledWith("feature/y");
    expect(onClose).toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("does not close when clicking inside the panel", async () => {
    request.mockResolvedValue([]);
    vi.useFakeTimers();
    const { onClose } = setup();
    await vi.advanceTimersByTimeAsync(0);
    const panel = document.querySelector(".remote-branch-selector");
    if (!panel) throw new Error("panel not rendered");
    fireEvent.mouseDown(panel);
    expect(onClose).not.toHaveBeenCalled();
    vi.useRealTimers();
  });
});
