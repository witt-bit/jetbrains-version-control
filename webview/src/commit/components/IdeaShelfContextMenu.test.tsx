import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockRequest = vi.fn();

vi.mock("../../shared/bridge", () => ({
  bridge: {
    request: (...args: unknown[]) => mockRequest(...args),
    onEvent: () => () => {},
  },
  reportActionError: vi.fn(),
  runMenuAction: vi.fn(),
  bridgeWithProgress: vi.fn(),
}));

const { useCommitStore } = await import("../../shared/store/commit-store");
const { IdeaShelfContextMenu } = await import("./IdeaShelfContextMenu");

const entry = { name: "Changes_20260101" } as Parameters<
  typeof IdeaShelfContextMenu
>[0]["entry"];

const spies = {
  ideaUnshelveChanges: vi.fn(),
  deleteIdeaShelf: vi.fn(),
};

beforeEach(() => {
  mockRequest.mockReset().mockResolvedValue({});
  for (const spy of Object.values(spies)) spy.mockReset();
  useCommitStore.setState(spies);
});

afterEach(cleanup);

function setup() {
  const onClose = vi.fn();
  render(
    <IdeaShelfContextMenu x={10} y={10} entry={entry} onClose={onClose} />,
  );
  return { onClose };
}

function labels() {
  return Array.from(document.querySelectorAll(".jgc-context-menu-item")).map(
    (el) => el.textContent?.replace(/(⇧|⌘|Ctrl|Shift).*$/, "").trim(),
  );
}

describe("IdeaShelfContextMenu", () => {
  it("lists the IDEA shelf actions in order", () => {
    setup();
    expect(labels()).toEqual([
      "Unshelve...",
      "Restore",
      "Create Patch...",
      "Copy as Patch to Clipboard",
      "Import Patches...",
      "Import Patches from Clipboard",
      "Delete...",
    ]);
  });

  it("unshelves and drops the shelf", () => {
    const { onClose } = setup();
    fireEvent.click(screen.getByText("Unshelve..."));
    expect(spies.ideaUnshelveChanges).toHaveBeenCalledWith(
      "Changes_20260101",
      true,
    );
    expect(onClose).toHaveBeenCalled();
  });

  it("restores the shelf without dropping it", () => {
    setup();
    fireEvent.click(screen.getByText("Restore"));
    expect(spies.ideaUnshelveChanges).toHaveBeenCalledWith(
      "Changes_20260101",
      false,
    );
  });

  it("creates and copies patches", () => {
    setup();
    fireEvent.click(screen.getByText("Create Patch..."));
    expect(mockRequest).toHaveBeenCalledWith("createPatchFromShelf", {
      shelfName: "Changes_20260101",
    });

    cleanup();
    setup();
    fireEvent.click(screen.getByText("Copy as Patch to Clipboard"));
    expect(mockRequest).toHaveBeenCalledWith("copyShelfPatchToClipboard", {
      shelfName: "Changes_20260101",
    });
  });

  it("imports patches from disk and from the clipboard", () => {
    setup();
    fireEvent.click(screen.getByText("Import Patches..."));
    expect(mockRequest).toHaveBeenCalledWith("importPatches");

    cleanup();
    setup();
    fireEvent.click(screen.getByText("Import Patches from Clipboard"));
    expect(mockRequest).toHaveBeenCalledWith("importPatchFromClipboard");
  });

  it("deletes the shelf", () => {
    const { onClose } = setup();
    fireEvent.click(screen.getByText("Delete..."));
    expect(spies.deleteIdeaShelf).toHaveBeenCalledWith("Changes_20260101");
    expect(onClose).toHaveBeenCalled();
  });

  it("reserves the icon column for the whole menu", () => {
    setup();
    expect(document.querySelectorAll(".jgc-context-menu-icon").length).toBe(
      labels().length,
    );
  });
});
