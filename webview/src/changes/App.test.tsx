import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockRequest = vi.fn();
let eventHandlers: Array<(event: string) => void> = [];

vi.mock("../shared/bridge", () => ({
  bridge: {
    request: (...args: unknown[]) => mockRequest(...args),
    onEvent: (handler: (event: string) => void) => {
      eventHandlers.push(handler);
      return () => {
        eventHandlers = eventHandlers.filter((h) => h !== handler);
      };
    },
  },
  reportActionError: vi.fn().mockResolvedValue(undefined),
}));

const { ChangesApp } = await import("./App");

function file(path: string, extra: Record<string, unknown> = {}) {
  return {
    path,
    status: "modified",
    staged: false,
    module: "app",
    ...extra,
  };
}

function payload(files: unknown[], baseRef: string | null = "main") {
  return { baseRef, files };
}

beforeEach(() => {
  eventHandlers = [];
  mockRequest.mockReset().mockResolvedValue(payload([]));
});

afterEach(() => {
  cleanup();
});

describe("ChangesApp", () => {
  it("shows the loading state first", () => {
    mockRequest.mockReturnValue(new Promise(() => {}));
    render(<ChangesApp />);
    expect(screen.getByText("Loading…")).toBeTruthy();
  });

  it("shows the empty state when there are no changes", async () => {
    render(<ChangesApp />);
    await vi.waitFor(() => expect(screen.getByText("No changes")).toBeTruthy());
    expect(screen.getByText("Diff with 'main'")).toBeTruthy();
  });

  it("shows the error state for a non-git workspace", async () => {
    mockRequest.mockResolvedValue({ status: "not_git_repo", data: null });
    render(<ChangesApp />);
    await vi.waitFor(() =>
      expect(
        screen.getByText("No Git repository in this workspace"),
      ).toBeTruthy(),
    );
  });

  it("shows an error for an unexpected payload", async () => {
    mockRequest.mockResolvedValue({ nope: true });
    render(<ChangesApp />);
    await vi.waitFor(() =>
      expect(screen.getByText(/Unexpected response/)).toBeTruthy(),
    );
  });

  it("retries after a failure", async () => {
    mockRequest.mockResolvedValueOnce({ nope: true });
    render(<ChangesApp />);
    await vi.waitFor(() => expect(screen.getByText("Retry")).toBeTruthy());
    mockRequest.mockResolvedValueOnce(payload([]));
    fireEvent.click(screen.getByText("Retry"));
    await vi.waitFor(() => expect(screen.getByText("No changes")).toBeTruthy());
  });

  it("renders the module group label", async () => {
    mockRequest.mockResolvedValue(payload([file("src/a.ts")]));
    render(<ChangesApp />);
    await vi.waitFor(() => expect(screen.getByText("app")).toBeTruthy());
    expect(screen.getByText("src")).toBeTruthy();
    expect(screen.getByText("a.ts")).toBeTruthy();
  });

  it("sorts directories before files", async () => {
    mockRequest.mockResolvedValue(
      payload([file("z.ts"), file("src/b.ts"), file("a.ts")]),
    );
    render(<ChangesApp />);
    await vi.waitFor(() => expect(screen.getByText("z.ts")).toBeTruthy());
    const names = Array.from(
      document.querySelectorAll(".changes-name, .changes-dir-name"),
    ).map((el) => el.textContent);
    expect(names).toEqual(["app", "src", "b.ts", "a.ts", "z.ts"]);
  });

  it("collapses and expands a directory", async () => {
    mockRequest.mockResolvedValue(payload([file("src/a.ts")]));
    render(<ChangesApp />);
    await vi.waitFor(() => expect(screen.getByText("a.ts")).toBeTruthy());
    fireEvent.click(screen.getByText("src"));
    expect(screen.queryByText("a.ts")).toBeNull();
    fireEvent.click(screen.getByText("src"));
    expect(screen.getByText("a.ts")).toBeTruthy();
  });

  it("toggles Collapse All and Expand All", async () => {
    mockRequest.mockResolvedValue(payload([file("src/a.ts")]));
    render(<ChangesApp />);
    await vi.waitFor(() => expect(screen.getByText("a.ts")).toBeTruthy());
    const expandBtn = document.querySelectorAll(
      ".changes-tool-btn",
    )[1] as HTMLElement;
    fireEvent.click(expandBtn);
    expect(screen.queryByText("a.ts")).toBeNull();
    fireEvent.click(expandBtn);
    expect(screen.getByText("a.ts")).toBeTruthy();
  });

  it("single click only replaces an existing diff tab", async () => {
    mockRequest.mockResolvedValue(payload([file("a.ts")]));
    render(<ChangesApp />);
    await vi.waitFor(() => expect(screen.getByText("a.ts")).toBeTruthy());
    fireEvent.click(screen.getByText("a.ts"));
    await vi.waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith("showDiffForWorkingFile", {
        filePath: "a.ts",
        oldPath: undefined,
        staged: false,
        leftRef: "main",
        singleTab: true,
        requireExistingTab: true,
      }),
    );
  });

  it("double click opens the diff", async () => {
    mockRequest.mockResolvedValue(payload([file("a.ts")]));
    render(<ChangesApp />);
    await vi.waitFor(() => expect(screen.getByText("a.ts")).toBeTruthy());
    fireEvent.doubleClick(screen.getByText("a.ts"));
    await vi.waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith(
        "showDiffForWorkingFile",
        expect.objectContaining({ requireExistingTab: false }),
      ),
    );
  });

  it("Enter opens the diff from the keyboard", async () => {
    mockRequest.mockResolvedValue(payload([file("a.ts")]));
    render(<ChangesApp />);
    await vi.waitFor(() => expect(screen.getByText("a.ts")).toBeTruthy());
    fireEvent.keyDown(screen.getByText("a.ts"), { key: "Enter" });
    await vi.waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith(
        "showDiffForWorkingFile",
        expect.objectContaining({ requireExistingTab: false }),
      ),
    );
  });

  it("opens the view options menu and turns off module grouping", async () => {
    mockRequest.mockResolvedValue(payload([file("src/a.ts")]));
    render(<ChangesApp />);
    await vi.waitFor(() => expect(screen.getByText("app")).toBeTruthy());
    fireEvent.click(
      document.querySelectorAll(".changes-tool-btn")[0] as HTMLElement,
    );
    expect(screen.getByText("Group By")).toBeTruthy();
    fireEvent.click(screen.getByText("Module"));
    await vi.waitFor(() => expect(screen.queryByText("app")).toBeNull());
  });

  it("turns off directory grouping from the menu", async () => {
    mockRequest.mockResolvedValue(payload([file("src/a.ts")]));
    render(<ChangesApp />);
    await vi.waitFor(() => expect(screen.getByText("src")).toBeTruthy());
    fireEvent.click(
      document.querySelectorAll(".changes-tool-btn")[0] as HTMLElement,
    );
    fireEvent.click(screen.getByText("Directory"));
    await vi.waitFor(() => expect(screen.queryByText("src")).toBeNull());
    expect(screen.getByText("a.ts")).toBeTruthy();
  });

  it("closes the view from the close button", async () => {
    mockRequest.mockResolvedValue(payload([file("a.ts")]));
    render(<ChangesApp />);
    await vi.waitFor(() => expect(screen.getByText("a.ts")).toBeTruthy());
    const buttons = document.querySelectorAll(".changes-tool-btn");
    fireEvent.click(buttons[buttons.length - 1] as HTMLElement);
    await vi.waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith("closeChangesView"),
    );
  });

  it("reloads on a git state event", async () => {
    mockRequest.mockResolvedValue(payload([file("a.ts")]));
    render(<ChangesApp />);
    await vi.waitFor(() => expect(screen.getByText("a.ts")).toBeTruthy());
    mockRequest.mockResolvedValue(payload([file("b.ts")]));
    for (const handler of eventHandlers) handler("gitStateChanged");
    await vi.waitFor(() => expect(screen.getByText("b.ts")).toBeTruthy());
  });

  it("shows the directory in a flat list", async () => {
    mockRequest.mockResolvedValue(payload([file("src/deep/a.ts")]));
    render(<ChangesApp />);
    await vi.waitFor(() => expect(screen.getByText("a.ts")).toBeTruthy());
    fireEvent.click(
      document.querySelectorAll(".changes-tool-btn")[0] as HTMLElement,
    );
    fireEvent.click(screen.getByText("Directory"));
    await vi.waitFor(() => expect(screen.queryByText("src")).toBeNull());
    fireEvent.click(
      document.querySelectorAll(".changes-tool-btn")[0] as HTMLElement,
    );
    fireEvent.click(screen.getByText("Module"));
    await vi.waitFor(() =>
      expect(document.querySelector(".changes-dir")?.textContent).toBe(
        "src/deep",
      ),
    );
  });

  it("reports a failed diff request", async () => {
    mockRequest.mockImplementation(async (command: string) => {
      if (command === "getChangesViewFiles") return payload([file("a.ts")]);
      throw new Error("boom");
    });
    const { reportActionError } = await import("../shared/bridge");
    render(<ChangesApp />);
    await vi.waitFor(() => expect(screen.getByText("a.ts")).toBeTruthy());
    fireEvent.doubleClick(screen.getByText("a.ts"));
    await vi.waitFor(() => expect(reportActionError).toHaveBeenCalled());
  });
});
