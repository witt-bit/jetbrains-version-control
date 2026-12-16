import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorktreeInfo } from "../shared/types/git";

const mockRequest = vi.fn();
const storeState = {
  worktrees: [] as WorktreeInfo[],
  loading: false,
  removeWorktree: vi.fn(),
  pruneWorktrees: vi.fn(),
  fetchWorktrees: vi.fn(),
};

vi.mock("../shared/bridge", () => ({
  bridge: { request: (...args: unknown[]) => mockRequest(...args) },
}));

vi.mock("../shared/store/worktree-store", () => ({
  useWorktreeStore: () => storeState,
}));

const { WorktreeList } = await import("./WorktreeList");

const MAIN: WorktreeInfo = {
  path: "/repo",
  branch: "main",
  isMain: true,
  commit: "abc",
} as WorktreeInfo;
const FEATURE: WorktreeInfo = {
  path: "/repo-feature",
  branch: "feature",
  isMain: false,
  commit: "def",
} as WorktreeInfo;
const FIX: WorktreeInfo = {
  path: "/repo-fix",
  branch: "fix",
  isMain: false,
  commit: "ghi",
} as WorktreeInfo;

beforeEach(() => {
  mockRequest.mockReset().mockResolvedValue(true);
  storeState.worktrees = [MAIN, FEATURE, FIX];
  storeState.loading = false;
  storeState.removeWorktree = vi.fn().mockResolvedValue({ success: true });
  storeState.pruneWorktrees = vi.fn().mockResolvedValue({ success: true });
  storeState.fetchWorktrees = vi.fn();
});

afterEach(cleanup);

function rows() {
  return Array.from(document.querySelectorAll(".worktree-row"));
}

function rowNames() {
  return rows().map(
    (row) => row.querySelector(".worktree-col-name")?.textContent,
  );
}

function commands(name: string) {
  return mockRequest.mock.calls.filter((c) => c[0] === name);
}

function buttons() {
  return Array.from(
    document.querySelectorAll(".worktree-sidebar-btn"),
  ) as HTMLButtonElement[];
}

describe("WorktreeList", () => {
  it("lists every worktree with its branch and path", () => {
    render(<WorktreeList />);
    expect(rowNames()).toEqual(["✓repo", "repo-feature", "repo-fix"]);
    expect(screen.getByText("feature")).toBeTruthy();
    expect(screen.getByText("/repo-fix")).toBeTruthy();
  });

  it("marks only the main worktree with a check", () => {
    render(<WorktreeList />);
    expect(document.querySelectorAll(".worktree-check")).toHaveLength(1);
    expect(document.querySelector(".worktree-row.main")?.textContent).toContain(
      "repo",
    );
  });

  it("shows an empty message when there are no worktrees", () => {
    storeState.worktrees = [];
    render(<WorktreeList />);
    expect(screen.getByText("No worktrees found")).toBeTruthy();
  });

  it("hides the empty message while loading", () => {
    storeState.worktrees = [];
    storeState.loading = true;
    render(<WorktreeList />);
    expect(screen.queryByText("No worktrees found")).toBeNull();
  });

  it("selects a row on click and clears the previous selection", () => {
    render(<WorktreeList />);
    fireEvent.click(rows()[1]);
    expect(rows()[1].className).toContain("row-selected");
    fireEvent.click(rows()[2]);
    expect(rows()[1].className).not.toContain("row-selected");
    expect(rows()[2].className).toContain("row-selected");
  });

  it("toggles a row with Cmd/Ctrl+click", () => {
    render(<WorktreeList />);
    fireEvent.click(rows()[1]);
    fireEvent.click(rows()[2], { metaKey: true });
    expect(rows()[1].className).toContain("row-selected");
    expect(rows()[2].className).toContain("row-selected");
    fireEvent.click(rows()[1], { metaKey: true });
    expect(rows()[1].className).not.toContain("row-selected");
  });

  it("selects a range with Shift+click", () => {
    render(<WorktreeList />);
    fireEvent.click(rows()[0]);
    fireEvent.click(rows()[2], { shiftKey: true });
    expect(rows().every((r) => r.className.includes("row-selected"))).toBe(
      true,
    );
  });

  it("keeps Shift+click anchored at the first clicked row", () => {
    render(<WorktreeList />);
    fireEvent.click(rows()[2]);
    fireEvent.click(rows()[1], { shiftKey: true });
    expect(rows()[1].className).toContain("row-selected");
    expect(rows()[2].className).toContain("row-selected");
    expect(rows()[0].className).not.toContain("row-selected");
  });

  it("opens a worktree on double click", () => {
    render(<WorktreeList />);
    fireEvent.doubleClick(rows()[1]);
    expect(commands("openWorktree")[0]).toEqual([
      "openWorktree",
      { path: "/repo-feature" },
    ]);
  });

  it("opens the new worktree dialog from the sidebar", () => {
    render(<WorktreeList />);
    fireEvent.click(buttons()[0]);
    expect(screen.getByText("New Worktree")).toBeTruthy();
  });

  it("refreshes and prunes from the sidebar", () => {
    render(<WorktreeList />);
    fireEvent.click(buttons()[2]);
    expect(storeState.fetchWorktrees).toHaveBeenCalledTimes(1);
    fireEvent.click(buttons()[3]);
    expect(storeState.pruneWorktrees).toHaveBeenCalledTimes(1);
  });

  it("disables Delete with nothing selected", () => {
    render(<WorktreeList />);
    expect(buttons()[1].disabled).toBe(true);
  });

  it("disables Delete when the main worktree is part of the selection", () => {
    render(<WorktreeList />);
    fireEvent.click(rows()[0]);
    expect(buttons()[1].disabled).toBe(true);
    fireEvent.click(rows()[1], { metaKey: true });
    expect(buttons()[1].disabled).toBe(true);
  });

  it("deletes the selected worktrees after confirmation", async () => {
    render(<WorktreeList />);
    fireEvent.click(rows()[1]);
    fireEvent.click(rows()[2], { metaKey: true });
    fireEvent.click(buttons()[1]);
    await vi.waitFor(() =>
      expect(storeState.removeWorktree).toHaveBeenCalledTimes(2),
    );
    expect(commands("showConfirmMessage")[0][1]).toMatchObject({
      message: "Delete 2 worktrees?",
    });
    expect(rows()[1].className).not.toContain("row-selected");
  });

  it("deletes nothing when the confirmation is declined", async () => {
    mockRequest.mockResolvedValue(false);
    render(<WorktreeList />);
    fireEvent.click(rows()[1]);
    fireEvent.click(buttons()[1]);
    await vi.waitFor(() =>
      expect(commands("showConfirmMessage")).toHaveLength(1),
    );
    expect(storeState.removeWorktree).not.toHaveBeenCalled();
  });

  it("opens a context menu with open and delete items", () => {
    render(<WorktreeList />);
    fireEvent.contextMenu(rows()[1], { clientX: 5, clientY: 6 });
    expect(document.querySelector(".worktree-context-menu")).toBeTruthy();
    expect(screen.getByText("Open as a Project")).toBeTruthy();
  });

  it("selects the row the context menu was opened on", () => {
    render(<WorktreeList />);
    fireEvent.contextMenu(rows()[2], { clientX: 5, clientY: 6 });
    expect(rows()[2].className).toContain("row-selected");
    expect(rows()[1].className).not.toContain("row-selected");
  });

  it("keeps an existing multi-selection when right clicking inside it", () => {
    render(<WorktreeList />);
    fireEvent.click(rows()[1]);
    fireEvent.click(rows()[2], { metaKey: true });
    fireEvent.contextMenu(rows()[2], { clientX: 5, clientY: 6 });
    expect(rows()[1].className).toContain("row-selected");
    expect(rows()[2].className).toContain("row-selected");
  });

  it("opens a worktree from the context menu", () => {
    render(<WorktreeList />);
    fireEvent.contextMenu(rows()[1], { clientX: 5, clientY: 6 });
    fireEvent.click(screen.getByText("Open as a Project"));
    expect(commands("openWorktree")[0]).toEqual([
      "openWorktree",
      { path: "/repo-feature" },
    ]);
    expect(document.querySelector(".worktree-context-menu")).toBeNull();
  });

  it("closes the context menu when clicking the overlay", () => {
    render(<WorktreeList />);
    fireEvent.contextMenu(rows()[1], { clientX: 5, clientY: 6 });
    const overlay = document.querySelector(
      ".worktree-context-overlay",
    ) as HTMLElement;
    fireEvent.click(overlay);
    expect(document.querySelector(".worktree-context-menu")).toBeNull();
  });

  it("refuses to delete the main worktree from the context menu", async () => {
    render(<WorktreeList />);
    fireEvent.contextMenu(rows()[0], { clientX: 5, clientY: 6 });
    fireEvent.click(screen.getByText("Delete..."));
    await vi.waitFor(() =>
      expect(commands("showWarningMessage")[0][1]).toMatchObject({
        message: "Cannot delete the main worktree",
      }),
    );
    expect(storeState.removeWorktree).not.toHaveBeenCalled();
  });

  it("deletes a non-main worktree from the context menu after confirmation", async () => {
    render(<WorktreeList />);
    fireEvent.contextMenu(rows()[1], { clientX: 5, clientY: 6 });
    fireEvent.click(screen.getByText("Delete..."));
    await vi.waitFor(() =>
      expect(storeState.removeWorktree).toHaveBeenCalledWith("/repo-feature"),
    );
    expect(commands("showConfirmMessage")[0][1]).toMatchObject({
      message: 'Delete worktree "/repo-feature"?',
    });
  });

  it("collapses and expands the sidebar", () => {
    render(<WorktreeList />);
    const toggle = document.querySelector(
      ".worktree-sidebar-toggle",
    ) as HTMLElement;
    fireEvent.click(toggle);
    expect(document.querySelector(".worktree-sidebar")?.className).toContain(
      "closed",
    );
    fireEvent.click(toggle);
    expect(document.querySelector(".worktree-sidebar")?.className).toContain(
      "open",
    );
  });

  it("keeps Delete disabled after a single selection is deleted", async () => {
    render(<WorktreeList />);
    fireEvent.click(rows()[1]);
    fireEvent.click(buttons()[1]);
    await vi.waitFor(() =>
      expect(storeState.removeWorktree).toHaveBeenCalledTimes(1),
    );
    expect(buttons()[1].disabled).toBe(true);
  });
});
