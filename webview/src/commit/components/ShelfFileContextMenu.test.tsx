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

const { ShelfFileContextMenu } = await import("./ShelfFileContextMenu");

beforeEach(() => {
  mockRequest.mockReset().mockResolvedValue({});
});

afterEach(cleanup);

function setup() {
  const onClose = vi.fn();
  render(
    <ShelfFileContextMenu
      x={10}
      y={10}
      filePath="src/app.ts"
      stashId="stash@{0}"
      onClose={onClose}
    />,
  );
  return { onClose };
}

function labels() {
  return Array.from(document.querySelectorAll(".jgc-context-menu-item")).map(
    (el) => el.textContent?.replace(/(⌘|Ctrl).*$/, "").trim(),
  );
}

describe("ShelfFileContextMenu", () => {
  it("lists the file actions in order", () => {
    setup();
    expect(labels()).toEqual([
      "Unshelve This File",
      "Show Diff",
      "Jump to Source",
      "Copy Path",
    ]);
  });

  it("unshelves just this file", () => {
    const { onClose } = setup();
    fireEvent.click(screen.getByText("Unshelve This File"));
    expect(mockRequest).toHaveBeenCalledWith("unshelveFile", {
      stashId: "stash@{0}",
      filePath: "src/app.ts",
    });
    expect(onClose).toHaveBeenCalled();
  });

  it("shows the shelved diff", () => {
    setup();
    fireEvent.click(screen.getByText("Show Diff"));
    expect(mockRequest).toHaveBeenCalledWith("showShelfFileDiff", {
      stashId: "stash@{0}",
      filePath: "src/app.ts",
    });
  });

  it("jumps to the source and copies the path", () => {
    setup();
    fireEvent.click(screen.getByText("Jump to Source"));
    expect(mockRequest).toHaveBeenCalledWith("openFile", {
      filePath: "src/app.ts",
    });

    cleanup();
    setup();
    fireEvent.click(screen.getByText("Copy Path"));
    expect(mockRequest).toHaveBeenCalledWith("copyToClipboard", {
      text: "src/app.ts",
    });
  });

  it("reserves the icon column for the whole menu", () => {
    setup();
    expect(document.querySelectorAll(".jgc-context-menu-icon").length).toBe(
      labels().length,
    );
  });
});
