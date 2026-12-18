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

const { useCommitStore } = await import("../../shared/store/commit-store");
type ShelveEntry = import("../../shared/store/commit-store").ShelveEntry;
const { ShelfTab } = await import("./ShelfTab");

const entry = (
  id: string,
  overrides: Partial<{ message: string; date: string; files: string[] }> = {},
) =>
  ({
    id,
    message: "Work in progress",
    date: new Date().toISOString(),
    branch: "main",
    files: ["src/app.ts", "README.md"],
    ...overrides,
  }) as ShelveEntry;

afterEach(() => {
  cleanup();
  request.mockReset();
  reportActionError.mockReset();
});

function setup(shelves: ShelveEntry[]) {
  request.mockResolvedValue(shelves);
  useCommitStore.setState({ shelves });
  render(<ShelfTab />);
}

describe("ShelfTab", () => {
  it("shows the empty state when there are no shelves", async () => {
    setup([]);
    expect(await screen.findByText("No shelved changes")).toBeTruthy();
  });

  it("lists each shelf with its message and file count", async () => {
    setup([entry("s1"), entry("s2", { message: "Second" })]);
    expect(await screen.findByText("Work in progress")).toBeTruthy();
    expect(screen.getByText("Second")).toBeTruthy();
    expect(screen.getAllByText(/2 files/).length).toBeGreaterThan(0);
  });

  it("falls back to the default title for an unnamed shelf", async () => {
    setup([entry("s1", { message: "" })]);
    expect(await screen.findByText("Changes")).toBeTruthy();
  });

  it("starts collapsed and reveals the files when expanded", async () => {
    setup([entry("s1")]);
    const row = (await screen.findByText("Work in progress")).parentElement;
    if (!row) throw new Error("row missing");
    expect(screen.queryByText("app.ts")).toBeNull();
    fireEvent.click(row);
    expect(screen.getByText("app.ts")).toBeTruthy();
    expect(screen.getByText("src")).toBeTruthy();
    expect(screen.getByText("README.md")).toBeTruthy();
    fireEvent.click(row);
    expect(screen.queryByText("app.ts")).toBeNull();
  });

  it("keeps the expansion state per shelf", async () => {
    setup([entry("s1"), entry("s2", { message: "Second" })]);
    const first = (await screen.findByText("Work in progress")).parentElement;
    if (!first) throw new Error("row missing");
    fireEvent.click(first);
    expect(screen.getAllByText("app.ts")).toHaveLength(1);
  });

  it("opens the shelf context menu on right click", async () => {
    setup([entry("s1")]);
    const row = (await screen.findByText("Work in progress")).parentElement;
    if (!row) throw new Error("row missing");
    fireEvent.contextMenu(row);
    // The shelf menu offers Unshelve/Restore/Delete actions.
    expect(await screen.findByText("Unshelve...")).toBeTruthy();
  });

  it("opens the file context menu when right clicking a shelved file", async () => {
    setup([entry("s1")]);
    const row = (await screen.findByText("Work in progress")).parentElement;
    if (!row) throw new Error("row missing");
    fireEvent.click(row);
    fireEvent.contextMenu(screen.getByText("app.ts"));
    // Only one menu is open at a time.
    expect(document.querySelectorAll(".jgc-context-menu")).toHaveLength(1);
  });

  it("formats recent dates relatively", async () => {
    setup([
      entry("s1", {
        date: new Date(Date.now() - 2 * 3600_000).toISOString(),
      }),
    ]);
    expect(await screen.findByText(/2h ago/)).toBeTruthy();
  });

  it("formats older and missing dates", async () => {
    const old = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString();
    const daysAgo = new Date(Date.now() - 3 * 24 * 3600 * 1000).toISOString();
    setup([
      entry("s1", { date: old }),
      entry("s2", { date: daysAgo }),
      entry("s3", { date: "" }),
    ]);
    expect(await screen.findByText(/3d ago/)).toBeTruthy();
    expect(screen.getByText(/\d+\/\d+\/\d+ \d+:\d+/)).toBeTruthy();
  });

  it("closes the shelf and file context menus", async () => {
    setup([entry("s1")]);
    const row = (await screen.findByText("Work in progress")).parentElement;
    if (!row) throw new Error("row missing");
    fireEvent.contextMenu(row);
    expect(document.querySelectorAll(".jgc-context-menu")).toHaveLength(1);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(document.querySelectorAll(".jgc-context-menu")).toHaveLength(0);

    fireEvent.click(row);
    fireEvent.contextMenu(screen.getByText("app.ts"));
    expect(document.querySelectorAll(".jgc-context-menu")).toHaveLength(1);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(document.querySelectorAll(".jgc-context-menu")).toHaveLength(0);
  });
});
