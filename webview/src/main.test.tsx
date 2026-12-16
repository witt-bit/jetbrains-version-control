import { cleanup, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * main.tsx is the router: it reads `data-mode` and `data-locale` off #root and
 * mounts exactly one app. Every app is stubbed so this file stays about the
 * routing table, not about any one screen.
 */

vi.mock("./changes/App", () => ({ ChangesApp: () => <div>changes-app</div> }));
vi.mock("./commit/App", () => ({ CommitApp: () => <div>commit-app</div> }));
vi.mock("./conflicts/App", () => ({
  ConflictsApp: () => <div>conflicts-app</div>,
}));
vi.mock("./conflicts/MergeStandaloneApp", () => ({
  MergeStandaloneApp: () => <div>merge-app</div>,
}));
vi.mock("./panel/App", () => ({ PanelApp: () => <div>panel-app</div> }));
vi.mock("./push/App", () => ({ PushApp: () => <div>push-app</div> }));
vi.mock("./rollback/App", () => ({
  RollbackApp: () => <div>rollback-app</div>,
}));
vi.mock("./worktree/WorktreeApp", () => ({
  WorktreeApp: () => <div>worktree-app</div>,
}));
vi.mock("./shared/theme/variables.css", () => ({}));

const setLocale = vi.fn();
vi.mock("./shared/i18n", () => ({
  setLocale: (...args: unknown[]) => setLocale(...args),
}));

let addedListeners: Array<[string, EventListenerOrEventListenerObject]> = [];
const realAddEventListener = document.addEventListener.bind(document);

beforeEach(() => {
  vi.resetModules();
  setLocale.mockReset();
  addedListeners = [];
  document.body.innerHTML = '<div id="root"></div>';
  // main.tsx registers a document-level Cmd/Ctrl+A handler at import time.
  // Track it so each test starts with only the handler it registered.
  vi.spyOn(document, "addEventListener").mockImplementation(((
    type: string,
    listener: EventListenerOrEventListenerObject,
  ) => {
    addedListeners.push([type, listener]);
    realAddEventListener(type, listener);
  }) as typeof document.addEventListener);
});

afterEach(() => {
  for (const [type, listener] of addedListeners) {
    document.removeEventListener(type, listener);
  }
  vi.restoreAllMocks();
  cleanup();
  document.body.innerHTML = "";
});

async function mountWith(attrs: Record<string, string>) {
  const root = document.getElementById("root") as HTMLElement;
  for (const [key, value] of Object.entries(attrs)) {
    root.dataset[key] = value;
  }
  await import("./main");
  return root;
}

describe("main router", () => {
  const cases: Array<[string, string]> = [
    ["merge", "merge-app"],
    ["conflicts", "conflicts-app"],
    ["commit", "commit-app"],
    ["push", "push-app"],
    ["rollback", "rollback-app"],
    ["worktree", "worktree-app"],
    ["changes", "changes-app"],
  ];

  for (const [mode, text] of cases) {
    it(`mounts the ${mode} app for mode="${mode}"`, async () => {
      const root = await mountWith({ mode });
      await waitFor(() => expect(root.textContent).toContain(text));
    });
  }

  it("falls back to the panel app when the mode is missing", async () => {
    const root = await mountWith({});
    await waitFor(() => expect(root.textContent).toContain("panel-app"));
  });

  it("falls back to the panel app for an unknown mode", async () => {
    const root = await mountWith({ mode: "nope" });
    await waitFor(() => expect(root.textContent).toContain("panel-app"));
  });

  it("passes the injected locale to setLocale", async () => {
    await mountWith({ mode: "panel", locale: "zh-cn" });
    expect(setLocale).toHaveBeenCalledWith("zh-cn");
  });

  it("defaults the locale to English when the attribute is missing", async () => {
    await mountWith({ mode: "panel" });
    expect(setLocale).toHaveBeenCalledWith("en");
  });

  it("selects the input on Cmd/Ctrl+A instead of letting the host take it", async () => {
    const root = await mountWith({ mode: "panel" });
    await waitFor(() => expect(root.textContent).toContain("panel-app"));
    const input = document.createElement("input");
    input.value = "hello";
    root.appendChild(input);
    const select = vi.fn();
    input.select = select;
    const event = new KeyboardEvent("keydown", {
      key: "a",
      metaKey: true,
      bubbles: true,
      cancelable: true,
    });
    input.dispatchEvent(event);
    expect(select).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(false);
  });

  it("leaves Cmd/Ctrl+A alone outside inputs", async () => {
    const root = await mountWith({ mode: "panel" });
    await waitFor(() => expect(root.textContent).toContain("panel-app"));
    const div = document.createElement("div");
    root.appendChild(div);
    const event = new KeyboardEvent("keydown", {
      key: "a",
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    div.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });

  it("throws when #root is missing", async () => {
    document.body.innerHTML = "";
    await expect(import("./main")).rejects.toThrow("Root element not found");
  });
});
