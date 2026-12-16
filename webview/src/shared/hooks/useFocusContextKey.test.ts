import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const mockRequest = vi.fn().mockResolvedValue({ success: true });

vi.mock("../bridge", () => ({
  bridge: {
    request: (...args: unknown[]) => mockRequest(...args),
    onEvent: () => () => {},
  },
}));

const { useFocusContextKey } = await import("./useFocusContextKey");

describe("useFocusContextKey", () => {
  it("publishes the initial focus state and clears it on unmount", () => {
    mockRequest.mockClear();
    const { unmount } = renderHook(() => useFocusContextKey("jgc.focus"));
    expect(mockRequest).toHaveBeenCalledWith("setContext", {
      key: "jgc.focus",
      value: document.hasFocus(),
    });

    unmount();
    expect(mockRequest).toHaveBeenLastCalledWith("setContext", {
      key: "jgc.focus",
      value: false,
    });
  });

  it("publishes true on focus and false on blur", () => {
    mockRequest.mockClear();
    const { unmount } = renderHook(() => useFocusContextKey("jgc.focus"));
    try {
      window.dispatchEvent(new Event("blur"));
      expect(mockRequest).toHaveBeenLastCalledWith("setContext", {
        key: "jgc.focus",
        value: false,
      });

      window.dispatchEvent(new Event("focus"));
      expect(mockRequest).toHaveBeenLastCalledWith("setContext", {
        key: "jgc.focus",
        value: true,
      });
    } finally {
      unmount();
    }
  });

  it("does not repeat an unchanged value", () => {
    mockRequest.mockClear();
    const { unmount } = renderHook(() => useFocusContextKey("jgc.focus"));
    try {
      window.dispatchEvent(new Event("focus"));
      const calls = mockRequest.mock.calls.length;
      window.dispatchEvent(new Event("focus"));
      window.dispatchEvent(new Event("focus"));
      expect(mockRequest.mock.calls.length).toBe(calls);
    } finally {
      unmount();
    }
  });
});
