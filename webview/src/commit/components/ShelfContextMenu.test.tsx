import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../shared/bridge", () => ({
  bridge: { request: vi.fn(), onEvent: () => () => {} },
  reportActionError: vi.fn(),
  runMenuAction: vi.fn(),
  bridgeWithProgress: vi.fn(),
}));

const { useCommitStore } = await import("../../shared/store/commit-store");
const { ShelfContextMenu } = await import("./ShelfContextMenu");

const entry = {
  id: "stash@{0}",
  message: "WIP",
  fileCount: 2,
} as Parameters<typeof ShelfContextMenu>[0]["entry"];

const spies = {
  unshelveChanges: vi.fn(),
  deleteShelve: vi.fn(),
};

beforeEach(() => {
  for (const spy of Object.values(spies)) spy.mockReset();
  useCommitStore.setState(spies);
});

afterEach(cleanup);

function setup() {
  const onClose = vi.fn();
  render(<ShelfContextMenu x={10} y={10} entry={entry} onClose={onClose} />);
  return { onClose };
}

function labels() {
  return Array.from(document.querySelectorAll(".jgc-context-menu-item")).map(
    (el) => el.textContent?.replace(/(⇧|⌘|Ctrl|Shift).*$/, "").trim(),
  );
}

describe("ShelfContextMenu", () => {
  it("lists Unshelve, Restore and Delete", () => {
    setup();
    expect(labels()).toEqual(["Unshelve...", "Restore", "Delete..."]);
  });

  it("unshelves and drops the entry", () => {
    const { onClose } = setup();
    fireEvent.click(screen.getByText("Unshelve..."));
    expect(spies.unshelveChanges).toHaveBeenCalledWith("stash@{0}", true);
    expect(onClose).toHaveBeenCalled();
  });

  it("restores the entry without dropping it", () => {
    setup();
    fireEvent.click(screen.getByText("Restore"));
    expect(spies.unshelveChanges).toHaveBeenCalledWith("stash@{0}", false);
  });

  it("deletes the entry", () => {
    const { onClose } = setup();
    fireEvent.click(screen.getByText("Delete..."));
    expect(spies.deleteShelve).toHaveBeenCalledWith("stash@{0}");
    expect(onClose).toHaveBeenCalled();
  });

  it("reserves the icon column for the whole menu", () => {
    setup();
    expect(document.querySelectorAll(".jgc-context-menu-icon").length).toBe(
      labels().length,
    );
  });
});
