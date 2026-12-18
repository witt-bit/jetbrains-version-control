import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const request = vi.fn().mockResolvedValue([]);

vi.mock("../../shared/bridge", () => ({
  bridge: {
    request: (...args: unknown[]) => request(...args),
    onEvent: () => () => {},
  },
}));

const { CommitMessageArea } = await import("./CommitMessageArea");
const { useCommitStore } = await import("../../shared/store/commit-store");

const actions = {
  setCommitMessage: vi.fn(),
  setAmend: vi.fn(),
  commit: vi.fn().mockResolvedValue(true),
  generateCommitMessage: vi.fn(),
  cancelCommitMessage: vi.fn(),
  chooseAiModel: vi.fn(),
};

function setState(overrides: Record<string, unknown> = {}) {
  useCommitStore.setState({
    ...actions,
    commitMessage: "feat: something",
    amend: false,
    loading: false,
    selectedFiles: new Set(["a.ts:false"]),
    aiGenerating: false,
    ...overrides,
  } as never);
}

const textarea = () =>
  document.querySelector(".commit-message-textarea") as HTMLTextAreaElement;
const primary = () =>
  document.querySelector(".commit-btn-primary") as HTMLButtonElement;
const aiButton = () =>
  document.querySelector(".commit-ai-btn") as HTMLButtonElement;
const historyButton = () =>
  document.querySelector(".commit-amend-row span[style*='cursor']") as Element;
const settingsButton = () =>
  document.querySelector(".commit-settings-btn") as HTMLButtonElement;

const storage = new Map<string, string>();

beforeEach(() => {
  storage.clear();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => void storage.set(k, v),
    removeItem: (k: string) => void storage.delete(k),
    clear: () => storage.clear(),
  });
  for (const fn of Object.values(actions)) fn.mockClear();
  request.mockClear().mockResolvedValue([]);
  setState();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("editing", () => {
  it("writes the message into the store", () => {
    render(<CommitMessageArea />);
    fireEvent.change(textarea(), { target: { value: "fix: x" } });
    expect(actions.setCommitMessage).toHaveBeenCalledWith("fix: x");
  });

  it("toggles the amend flag", () => {
    render(<CommitMessageArea />);
    fireEvent.click(screen.getByRole("checkbox"));
    expect(actions.setAmend).toHaveBeenCalledWith(true);
  });
});

describe("commit buttons", () => {
  it("commits with Ctrl+Enter", () => {
    render(<CommitMessageArea />);
    fireEvent.keyDown(textarea(), { key: "Enter", ctrlKey: true });
    expect(actions.commit).toHaveBeenCalled();
  });

  it("commits with Cmd+Enter", () => {
    render(<CommitMessageArea />);
    fireEvent.keyDown(textarea(), { key: "Enter", metaKey: true });
    expect(actions.commit).toHaveBeenCalled();
  });

  it("ignores a plain Enter", () => {
    render(<CommitMessageArea />);
    fireEvent.keyDown(textarea(), { key: "Enter" });
    expect(actions.commit).not.toHaveBeenCalled();
  });

  it("disables the button without a message", () => {
    setState({ commitMessage: "   " });
    render(<CommitMessageArea />);
    expect(primary().disabled).toBe(true);
  });

  it("disables the button without selected files", () => {
    setState({ selectedFiles: new Set() });
    render(<CommitMessageArea />);
    expect(primary().disabled).toBe(true);
  });

  it("disables the button while a commit runs", () => {
    setState({ loading: true });
    render(<CommitMessageArea />);
    expect(primary().disabled).toBe(true);
  });

  it("disables the button while the AI writes", () => {
    setState({ aiGenerating: true });
    render(<CommitMessageArea />);
    expect(primary().disabled).toBe(true);
  });
});

describe("commit and push", () => {
  it("opens the push panel after a successful commit", async () => {
    render(<CommitMessageArea />);
    fireEvent.click(screen.getByText("Commit & Push..."));
    await Promise.resolve();
    await Promise.resolve();
    expect(actions.commit).toHaveBeenCalled();
    expect(request).toHaveBeenCalledWith("openPushPanel");
  });

  it("does not open the push panel when the commit fails", async () => {
    actions.commit.mockResolvedValueOnce(false);
    render(<CommitMessageArea />);
    fireEvent.click(screen.getByText("Commit & Push..."));
    await Promise.resolve();
    await Promise.resolve();
    expect(request).not.toHaveBeenCalledWith("openPushPanel");
  });

  it("opens and closes the split dropdown", () => {
    render(<CommitMessageArea />);
    fireEvent.click(document.querySelector(".commit-split-arrow") as Element);
    expect(document.querySelector(".commit-dropdown-menu")).toBeTruthy();
    fireEvent.click(screen.getByText("Cancel"));
    expect(document.querySelector(".commit-dropdown-menu")).toBeNull();
  });
});

describe("AI message", () => {
  it("generates a message", () => {
    render(<CommitMessageArea />);
    fireEvent.click(aiButton());
    expect(actions.generateCommitMessage).toHaveBeenCalled();
  });

  it("cancels a running generation", () => {
    setState({ aiGenerating: true });
    render(<CommitMessageArea />);
    fireEvent.click(aiButton());
    expect(actions.cancelCommitMessage).toHaveBeenCalled();
  });

  it("disables generation without selected files", () => {
    setState({ selectedFiles: new Set() });
    render(<CommitMessageArea />);
    expect(aiButton().disabled).toBe(true);
  });

  it("opens the model picker", () => {
    render(<CommitMessageArea />);
    fireEvent.click(settingsButton());
    fireEvent.click(screen.getByText("Choose AI model..."));
    expect(actions.chooseAiModel).toHaveBeenCalled();
  });
});

describe("recent messages", () => {
  it("lists the recent messages", async () => {
    request.mockResolvedValue(["feat: a", "fix: b"]);
    render(<CommitMessageArea />);
    await act(async () => {
      fireEvent.click(historyButton());
    });
    expect(document.body.textContent).toContain("feat: a");
  });

  it("shows an empty state", async () => {
    request.mockResolvedValue([]);
    render(<CommitMessageArea />);
    await act(async () => {
      fireEvent.click(historyButton());
    });
    expect(document.body.textContent).toContain("No recent messages");
  });

  it("survives a failed load", async () => {
    request.mockRejectedValue(new Error("nope"));
    render(<CommitMessageArea />);
    await act(async () => {
      fireEvent.click(historyButton());
    });
    expect(document.body.textContent).toContain("No recent messages");
  });

  it("fills the box from the list and closes it", async () => {
    request.mockResolvedValue(["feat: a"]);
    render(<CommitMessageArea />);
    await act(async () => {
      fireEvent.click(historyButton());
    });
    fireEvent.click(screen.getByText("feat: a"));
    expect(actions.setCommitMessage).toHaveBeenCalledWith("feat: a");
    expect(document.body.textContent).not.toContain("feat: a");
  });

  it("closes on a second click on the button", async () => {
    render(<CommitMessageArea />);
    const btn = historyButton();
    fireEvent.click(btn);
    await Promise.resolve();
    fireEvent.click(btn);
    expect(screen.queryByText("No recent messages")).toBeNull();
  });

  it("closes on Escape", async () => {
    request.mockResolvedValue(["feat: a"]);
    render(<CommitMessageArea />);
    await act(async () => {
      fireEvent.click(historyButton());
    });
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByText("feat: a")).toBeNull();
  });
});

describe("resizing", () => {
  it("grows the area when the handle is dragged up and remembers it", () => {
    render(<CommitMessageArea />);
    const handle = document.querySelector(
      ".commit-message-resizer",
    ) as HTMLElement;
    const before = Number.parseInt(
      (document.querySelector(".commit-message-area") as HTMLElement).style
        .height,
      10,
    );
    Object.defineProperty(handle, "setPointerCapture", { value: vi.fn() });
    Object.defineProperty(handle, "hasPointerCapture", {
      value: () => true,
    });
    Object.defineProperty(handle, "releasePointerCapture", { value: vi.fn() });
    fireEvent.pointerDown(handle, { clientY: 300, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientY: 260, pointerId: 1 });
    fireEvent.pointerUp(handle, { pointerId: 1 });
    const after = Number.parseInt(
      (document.querySelector(".commit-message-area") as HTMLElement).style
        .height,
      10,
    );
    expect(after).toBeGreaterThan(before);
    expect(storage.get("jgc.commitMessageAreaHeight")).toBe(String(after));
    expect(document.querySelector(".commit-message-area")).toBeTruthy();
  });

  it("resets the height on a double click", () => {
    render(<CommitMessageArea />);
    const handle = document.querySelector(
      ".commit-message-resizer",
    ) as HTMLElement;
    fireEvent.doubleClick(handle);
    expect(storage.has("jgc.commitMessageAreaHeight")).toBe(false);
  });

  it("ignores a move without a drag", () => {
    render(<CommitMessageArea />);
    const handle = document.querySelector(
      ".commit-message-resizer",
    ) as HTMLElement;
    const before = (
      document.querySelector(".commit-message-area") as HTMLElement
    ).style.height;
    fireEvent.pointerMove(handle, { clientY: 10, pointerId: 1 });
    expect(
      (document.querySelector(".commit-message-area") as HTMLElement).style
        .height,
    ).toBe(before);
  });

  it("keeps the area inside the viewport on a window resize", () => {
    render(<CommitMessageArea />);
    fireEvent(window, new Event("resize"));
    const height = Number.parseInt(
      (document.querySelector(".commit-message-area") as HTMLElement).style
        .height,
      10,
    );
    expect(height).toBeGreaterThanOrEqual(150);
  });
});
