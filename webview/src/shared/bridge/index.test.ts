import { describe, expect, it, vi } from "vitest";

const mockBridgeRequest = vi.fn();

vi.mock("./vscode-bridge", () => ({
  createVSCodeBridge: () => ({
    request: (...args: unknown[]) => mockBridgeRequest(...args),
    onEvent: () => () => {},
  }),
}));

vi.mock("../i18n", () => ({
  t: (key: string, params?: Record<string, unknown>) =>
    params ? `${key}:${JSON.stringify(params)}` : key,
}));

const { bridgeWithProgress, reportActionError, runMenuAction } = await import(
  "./index"
);
const { usePanelStore } = await import("../store/panel-store");

describe("reportActionError", () => {
  it("sends the failure as a notification", async () => {
    mockBridgeRequest.mockResolvedValue({ success: true });
    await reportActionError("Checkout", new Error("boom"));

    expect(mockBridgeRequest).toHaveBeenCalledWith("showErrorNotification", {
      message: expect.stringContaining("Checkout"),
    });
    expect(mockBridgeRequest).toHaveBeenCalledWith("showErrorNotification", {
      message: expect.stringContaining("boom"),
    });
  });

  it("swallows a failure of the error channel itself", async () => {
    mockBridgeRequest.mockRejectedValue(new Error("channel down"));
    await expect(reportActionError("Checkout", "x")).resolves.toBeUndefined();
  });
});

describe("runMenuAction", () => {
  it("closes the menu before running the action", async () => {
    const onClose = vi.fn();
    const fn = vi.fn().mockResolvedValue(undefined);
    mockBridgeRequest.mockResolvedValue({ success: true });

    await runMenuAction(onClose, "Checkout", fn);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("reports a rejected action instead of throwing", async () => {
    const onClose = vi.fn();
    mockBridgeRequest.mockResolvedValue({ success: true });

    await runMenuAction(onClose, "Checkout", () =>
      Promise.reject(new Error("nope")),
    );
    expect(mockBridgeRequest).toHaveBeenCalledWith(
      "showErrorNotification",
      expect.anything(),
    );
  });
});

describe("bridgeWithProgress", () => {
  it("toggles operationInProgress around the request", async () => {
    const seen: boolean[] = [];
    mockBridgeRequest.mockImplementation(async () => {
      seen.push(usePanelStore.getState().operationInProgress);
      return { success: true };
    });
    usePanelStore.setState({ operationInProgress: false });

    await bridgeWithProgress("getLog");
    expect(seen).toEqual([true]);
    expect(usePanelStore.getState().operationInProgress).toBe(false);
  });

  it("clears the flag when the request fails", async () => {
    usePanelStore.setState({ operationInProgress: false });
    mockBridgeRequest.mockRejectedValue(new Error("boom"));

    await expect(bridgeWithProgress("getLog")).rejects.toThrow("boom");
    expect(usePanelStore.getState().operationInProgress).toBe(false);
  });
});
