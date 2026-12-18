import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const request = vi.fn();
let eventHandler: ((event: string, data: unknown) => void) | null = null;
vi.mock("../shared/bridge", () => ({
  bridge: {
    request: (...a: unknown[]) => request(...a),
    onEvent: (handler: (event: string, data: unknown) => void) => {
      eventHandler = handler;
      return () => {};
    },
  },
}));

const { RollbackApp } = await import("./App");

const FILES = [
  { path: "src/app.ts", status: "modified", staged: false },
  { path: "src/util.ts", status: "modified", staged: false },
  { path: "README.md", status: "deleted", staged: false },
];

beforeEach(() => {
  request.mockReset();
  document.body.innerHTML = '<div id="root"></div>';
  const root = document.getElementById("root");
  if (!root) throw new Error("root missing");
  root.dataset.files = JSON.stringify(FILES);
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

function checkboxes() {
  return Array.from(
    document.querySelectorAll('input[type="checkbox"]'),
  ) as HTMLInputElement[];
}

describe("RollbackApp", () => {
  it("starts with every file checked and shows the count", () => {
    render(<RollbackApp />);
    expect(screen.getByText("3 files")).toBeTruthy();
    const boxes = checkboxes();
    // Two file boxes + one directory box + the delete-local-copies option.
    expect(boxes.filter((b) => b.checked)).toHaveLength(4);
  });

  it("rolls back the checked files", () => {
    render(<RollbackApp />);
    request.mockResolvedValue(undefined);
    fireEvent.click(screen.getByText("Rollback"));
    expect(request).toHaveBeenCalledWith("executeRollback", {
      filePaths: ["src/app.ts", "src/util.ts", "README.md"],
      deleteLocalCopies: false,
    });
  });

  it("sends the delete-local-copies flag when ticked", () => {
    render(<RollbackApp />);
    request.mockResolvedValue(undefined);
    fireEvent.click(screen.getByText("Delete local copies of added files"));
    fireEvent.click(screen.getByText("Rollback"));
    expect(request).toHaveBeenCalledWith("executeRollback", {
      filePaths: ["src/app.ts", "src/util.ts", "README.md"],
      deleteLocalCopies: true,
    });
  });

  it("unchecks files individually and disables rollback when none remain", () => {
    render(<RollbackApp />);
    const boxes = checkboxes();
    // [0] is the src/ directory box, [1..3] the files, [4] delete-local-copies.
    for (const box of boxes.slice(1, 4)) {
      fireEvent.click(box);
    }
    const rollback = screen.getByText("Rollback") as HTMLButtonElement;
    expect(rollback.disabled).toBe(true);
  });

  it("toggles every file under a directory from its box", () => {
    render(<RollbackApp />);
    request.mockResolvedValue(undefined);
    const boxes = checkboxes();
    fireEvent.click(boxes[0]);
    fireEvent.click(screen.getByText("Rollback"));
    expect(request).toHaveBeenCalledWith("executeRollback", {
      filePaths: ["README.md"],
      deleteLocalCopies: false,
    });
  });

  it("shows the failure message when rollback rejects", async () => {
    render(<RollbackApp />);
    request.mockRejectedValue(new Error("git failed"));
    fireEvent.click(screen.getByText("Rollback"));
    expect(await screen.findByText("git failed")).toBeTruthy();
  });

  it("closes the panel on Cancel", () => {
    render(<RollbackApp />);
    fireEvent.click(screen.getByText("Cancel"));
    expect(request).toHaveBeenCalledWith("closeRollbackPanel");
  });

  it("switches between tree and flat views", () => {
    render(<RollbackApp />);
    fireEvent.click(screen.getByTitle("Flat List"));
    expect(
      document
        .querySelector(".rollback-view-toggle .active")
        ?.getAttribute("title"),
    ).toBe("Flat List");
  });

  it("resets state when the panel is re-initialised", () => {
    render(<RollbackApp />);
    if (!eventHandler) throw new Error("handler not registered");
    act(() => {
      eventHandler?.("rollbackPanelInit", {
        files: [{ path: "only.ts", status: "modified", staged: false }],
      });
    });
    expect(screen.getByText("1 file")).toBeTruthy();
  });

  it("rechecks a file and a directory after unchecking", () => {
    render(<RollbackApp />);
    const boxes = checkboxes();
    fireEvent.click(boxes[1]);
    expect(boxes[1].checked).toBe(false);
    fireEvent.click(boxes[1]);
    expect(boxes[1].checked).toBe(true);

    fireEvent.click(boxes[0]);
    expect(boxes[1].checked).toBe(false);
    fireEvent.click(boxes[0]);
    expect(boxes[1].checked).toBe(true);
  });

  it("toggles a file from its row and collapses a directory", () => {
    render(<RollbackApp />);
    const row = screen.getByText("app.ts");
    fireEvent.click(row);
    expect(checkboxes()[1].checked).toBe(false);
    fireEvent.click(row);
    expect(checkboxes()[1].checked).toBe(true);
    const srcRow = screen.getByText("src");
    fireEvent.click(srcRow);
    expect(screen.queryByText("app.ts")).toBeNull();
  });

  it("switches back from the flat list to the tree view", () => {
    render(<RollbackApp />);
    fireEvent.click(screen.getByTitle("Flat List"));
    fireEvent.click(screen.getByTitle("Tree View"));
    expect(
      document
        .querySelector(".rollback-view-toggle .active")
        ?.getAttribute("title"),
    ).toBe("Tree View");
  });
});
