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
  runMenuAction: async (
    onClose: () => void,
    what: string,
    fn: () => Promise<unknown>,
  ) => {
    onClose();
    try {
      await fn();
    } catch (err) {
      reportActionError(what, err);
    }
  },
}));

const { useCommitStore } = await import("../../shared/store/commit-store");
const { IdeaShelfTab } = await import("./IdeaShelfTab");

type IdeaShelfEntry = import("../../shared/store/commit-store").IdeaShelfEntry;

const entry = (name: string, files: string[]) =>
  ({
    name,
    description: "My shelf",
    date: new Date().toISOString(),
    patchPath: `.idea/shelf/${name}`,
    files,
  }) as IdeaShelfEntry;

afterEach(() => {
  cleanup();
  request.mockReset();
  reportActionError.mockReset();
});

function setup(shelves: IdeaShelfEntry[]) {
  request.mockResolvedValue(shelves);
  useCommitStore.setState({ ideaShelves: shelves });
  render(<IdeaShelfTab />);
}

describe("IdeaShelfTab", () => {
  it("shows the IDEA empty hint", async () => {
    setup([]);
    expect(await screen.findByText(/\.idea\/shelf/)).toBeTruthy();
  });

  it("shows the description and the pluralised file count", async () => {
    setup([entry("s1", ["a.ts"]), entry("s2", ["a.ts", "b.ts"])]);
    expect(await screen.findAllByText("My shelf")).toHaveLength(2);
    expect(screen.getAllByText(/1 file/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/2 files/).length).toBeGreaterThan(0);
  });

  it("falls back to the shelf name when there is no description", async () => {
    setup([{ ...entry("only-name", []), description: "" }]);
    expect(await screen.findByText("only-name")).toBeTruthy();
  });

  it("expands to show the shelved files", async () => {
    setup([entry("s1", ["src/app.ts"])]);
    const row = (await screen.findByText("My shelf")).parentElement;
    if (!row) throw new Error("row missing");
    expect(screen.queryByText("app.ts")).toBeNull();
    fireEvent.click(row);
    expect(screen.getByText("app.ts")).toBeTruthy();
    expect(screen.getByText("src")).toBeTruthy();
  });

  it("opens the background menu on the empty area and imports patches", async () => {
    setup([]);
    const list = document.querySelector(".shelf-list");
    if (!list) throw new Error("list missing");
    fireEvent.contextMenu(list);
    const importItem = await screen.findByText("Import Patches...");
    request.mockResolvedValue(undefined);
    fireEvent.click(importItem);
    await vi.waitFor(() =>
      expect(request).toHaveBeenCalledWith("importPatches"),
    );
  });

  it("imports patches from the clipboard and reports failures", async () => {
    setup([]);
    const list = document.querySelector(".shelf-list");
    if (!list) throw new Error("list missing");
    fireEvent.contextMenu(list);
    request.mockRejectedValue(new Error("nope"));
    fireEvent.click(await screen.findByText("Import Patches from Clipboard"));
    await vi.waitFor(() =>
      expect(request).toHaveBeenCalledWith("importPatchFromClipboard"),
    );
    expect(reportActionError).toHaveBeenCalled();
  });

  it("does not open the background menu when right clicking an item", async () => {
    setup([entry("s1", ["a.ts"])]);
    const row = (await screen.findByText("My shelf")).parentElement;
    if (!row) throw new Error("row missing");
    fireEvent.contextMenu(row);
    expect(document.querySelectorAll(".jgc-context-menu")).toHaveLength(1);
  });

  it("opens the file menu from a shelved file", async () => {
    setup([entry("s1", ["src/app.ts"])]);
    const row = (await screen.findByText("My shelf")).parentElement;
    if (!row) throw new Error("row missing");
    fireEvent.click(row);
    fireEvent.contextMenu(screen.getByText("app.ts"));
    expect(document.querySelectorAll(".jgc-context-menu")).toHaveLength(1);
  });

  it("collapses an expanded shelf and formats older dates", async () => {
    const old = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString();
    const hoursAgo = new Date(Date.now() - 5 * 3600 * 1000).toISOString();
    const daysAgo = new Date(Date.now() - 3 * 24 * 3600 * 1000).toISOString();
    setup([
      { ...entry("s1", ["src/app.ts"]), date: old },
      { ...entry("s2", ["a.ts"]), date: hoursAgo },
      { ...entry("s3", ["b.ts"]), date: daysAgo },
      { ...entry("s4", ["c.ts"]), date: "" },
    ]);
    expect(await screen.findByText(/5h ago/)).toBeTruthy();
    expect(screen.getByText(/3d ago/)).toBeTruthy();
    expect(screen.getByText(/\d+\/\d+\/\d+ \d+:\d+/)).toBeTruthy();

    const rows = screen.getAllByText("My shelf");
    const row = rows[0].parentElement;
    if (!row) throw new Error("row missing");
    fireEvent.click(row);
    expect(screen.getByText("app.ts")).toBeTruthy();
    fireEvent.click(row);
    expect(screen.queryByText("app.ts")).toBeNull();
  });

  it("closes the shelf and file context menus", async () => {
    setup([entry("s1", ["src/app.ts"])]);
    const row = (await screen.findByText("My shelf")).parentElement;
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
