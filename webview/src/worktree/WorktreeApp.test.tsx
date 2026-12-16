import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fetchWorktrees = vi.fn();
let handlers: Array<(event: string) => void> = [];

vi.mock("../shared/bridge", () => ({
  bridge: {
    request: vi.fn().mockResolvedValue(undefined),
    onEvent: (handler: (event: string) => void) => {
      handlers.push(handler);
      return () => {
        handlers = handlers.filter((h) => h !== handler);
      };
    },
  },
}));

vi.mock("./WorktreeList", () => ({
  WorktreeList: () => <div data-testid="worktree-list" />,
}));

const { WorktreeApp } = await import("./WorktreeApp");
const { useWorktreeStore } = await import("../shared/store/worktree-store");

beforeEach(() => {
  handlers = [];
  fetchWorktrees.mockClear();
  useWorktreeStore.setState({ fetchWorktrees });
});

afterEach(() => {
  cleanup();
});

describe("WorktreeApp", () => {
  it("renders the worktree list", () => {
    const { getByTestId } = render(<WorktreeApp />);
    expect(getByTestId("worktree-list")).toBeTruthy();
  });

  it("fetches the worktrees on mount", () => {
    render(<WorktreeApp />);
    expect(fetchWorktrees).toHaveBeenCalledTimes(1);
  });

  it("refreshes on a git state change", async () => {
    render(<WorktreeApp />);
    await act(async () => {
      for (const handler of handlers) handler("gitStateChanged");
    });
    expect(fetchWorktrees).toHaveBeenCalledTimes(2);
  });

  it("ignores other events", async () => {
    render(<WorktreeApp />);
    await act(async () => {
      for (const handler of handlers) handler("commitStateChanged");
    });
    expect(fetchWorktrees).toHaveBeenCalledTimes(1);
  });
});
