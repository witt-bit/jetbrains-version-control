import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FileItem } from "./FileItem";

afterEach(cleanup);

type File = Parameters<typeof FileItem>[0]["file"];

const file = {
  path: "src/deep/app.ts",
  staged: false,
  status: "modified",
} as File;

function setup(overrides: Partial<Parameters<typeof FileItem>[0]> = {}) {
  const props = {
    file,
    selected: false,
    highlighted: false,
    onToggle: vi.fn(),
    onContextMenu: vi.fn(),
    onShowDiff: vi.fn(),
    onJumpToSource: vi.fn(),
    onClick: vi.fn(),
    ...overrides,
  };
  render(<FileItem {...props} />);
  return props;
}

function row() {
  return document.querySelector(".commit-file-item") as HTMLElement;
}

describe("FileItem", () => {
  it("shows the file name, its directory and the status letter", () => {
    setup();
    expect(screen.getByText("app.ts")).toBeTruthy();
    expect(screen.getByText("src/deep")).toBeTruthy();
    expect(screen.getByText("M")).toBeTruthy();
  });

  it("maps each status to its letter", () => {
    const cases: Array<[File["status"], string]> = [
      ["added", "A"],
      ["deleted", "D"],
      ["renamed", "R"],
      ["untracked", "U"],
      ["conflicted", "C"],
    ];
    for (const [status, letter] of cases) {
      setup({ file: { ...file, status } as File });
      expect(screen.getByText(letter)).toBeTruthy();
      cleanup();
    }
  });

  it("hides the directory for a root-level file", () => {
    setup({ file: { ...file, path: "README.md" } as File });
    expect(screen.getByText("README.md")).toBeTruthy();
    expect(document.querySelector(".commit-file-path")).toBeNull();
  });

  it("reflects the checkbox state and toggles on change", () => {
    const { onToggle } = setup({ selected: true });
    const box = document.querySelector(
      ".commit-file-checkbox",
    ) as HTMLInputElement;
    expect(box.checked).toBe(true);
    fireEvent.click(box);
    expect(onToggle).toHaveBeenCalled();
  });

  it("marks a highlighted row", () => {
    setup({ highlighted: true });
    expect(row().className).toContain("highlighted");
  });

  it("handles single, double and triple click", () => {
    vi.useFakeTimers();
    const { onClick, onShowDiff } = setup();
    fireEvent.click(row(), { detail: 1 });
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onShowDiff).not.toHaveBeenCalled();

    cleanup();
    const second = setup();
    fireEvent.click(row(), { detail: 2 });
    // Higher counts wait for the threshold before firing.
    expect(second.onShowDiff).not.toHaveBeenCalled();
    vi.advanceTimersByTime(500);
    expect(second.onShowDiff).toHaveBeenCalledTimes(1);

    cleanup();
    const third = setup();
    fireEvent.click(row(), { detail: 3 });
    vi.advanceTimersByTime(500);
    expect(third.onJumpToSource).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("opens the context menu without letting it bubble", () => {
    const { onContextMenu } = setup();
    const event = new MouseEvent("contextmenu", { bubbles: true });
    const stop = vi.spyOn(event, "stopPropagation");
    row().dispatchEvent(event);
    expect(onContextMenu).toHaveBeenCalled();
    expect(stop).toHaveBeenCalled();
  });

  it("shows the action buttons it is given and stops their clicks", () => {
    const onOpenFile = vi.fn();
    const onStage = vi.fn();
    const { onClick } = setup({ onOpenFile, onStage });
    const buttons = document.querySelectorAll(".commit-file-action-btn");
    expect(buttons).toHaveLength(2);
    fireEvent.click(buttons[0]);
    expect(onOpenFile).toHaveBeenCalled();
    fireEvent.click(buttons[1]);
    expect(onStage).toHaveBeenCalled();
    expect(onClick).not.toHaveBeenCalled();
  });

  it("shows Unstage instead of Add for a staged file row", () => {
    const onUnstage = vi.fn();
    setup({ onUnstage });
    const buttons = document.querySelectorAll(".commit-file-action-btn");
    expect(buttons).toHaveLength(1);
    fireEvent.click(buttons[0]);
    expect(onUnstage).toHaveBeenCalled();
  });
});
