import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const postMessage = vi.fn();
const state = { value: undefined as unknown };

// The bridge grabs acquireVsCodeApi() at module load.
(globalThis as Record<string, unknown>).acquireVsCodeApi = () => ({
  postMessage,
  getState: () => state.value,
  setState: (next: unknown) => {
    state.value = next;
  },
});

const { createVSCodeBridge } = await import("./vscode-bridge");

function deliver(data: unknown) {
  window.dispatchEvent(new MessageEvent("message", { data }));
}

describe("createVSCodeBridge", () => {
  let bridge: ReturnType<typeof createVSCodeBridge>;

  beforeEach(() => {
    postMessage.mockClear();
    bridge = createVSCodeBridge();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("resolves the request whose response id matches", async () => {
    const pending = bridge.request("getLog");
    const sent = postMessage.mock.calls[0][0];
    expect(sent).toMatchObject({
      type: "request",
      command: "getLog",
      params: {},
    });

    deliver({ type: "response", id: sent.id, success: true, data: [1, 2] });
    await expect(pending).resolves.toEqual([1, 2]);
  });

  it("rejects with the host's error message", async () => {
    const pending = bridge.request("getLog");
    const sent = postMessage.mock.calls[0][0];

    deliver({
      type: "response",
      id: sent.id,
      success: false,
      error: { code: "GIT_ERROR", message: "not a repository" },
    });
    await expect(pending).rejects.toThrow("not a repository");
  });

  it("ignores a response for an unknown id", async () => {
    const pending = bridge.request("getLog");
    deliver({ type: "response", id: "other", success: true, data: 1 });
    const sent = postMessage.mock.calls[0][0];
    deliver({ type: "response", id: sent.id, success: true, data: 2 });
    await expect(pending).resolves.toBe(2);
  });

  it("times out after 10 seconds and drops the pending entry", async () => {
    vi.useFakeTimers();
    const pending = bridge.request("getLog");
    const sent = postMessage.mock.calls[0][0];
    const assertion = expect(pending).rejects.toThrow("timed out");

    vi.advanceTimersByTime(10_000);
    await assertion;

    // A late response is now ignored without throwing.
    deliver({ type: "response", id: sent.id, success: true, data: 1 });
  });

  it("dispatches events to subscribers and stops after unsubscribe", () => {
    const handler = vi.fn();
    const off = bridge.onEvent(handler);

    deliver({ type: "event", event: "gitStateChanged", data: { x: 1 } });
    expect(handler).toHaveBeenCalledWith("gitStateChanged", { x: 1 });

    off();
    deliver({ type: "event", event: "gitStateChanged", data: { x: 2 } });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("sends a distinct id per request", () => {
    void bridge.request("getLog");
    void bridge.request("getLog");
    const ids = postMessage.mock.calls.map((c) => c[0].id);
    expect(new Set(ids).size).toBe(2);
  });
});
