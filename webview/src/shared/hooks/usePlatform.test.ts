import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { usePlatform } from "./usePlatform";

function withPlatform(platform: string, fn: () => void) {
  const original = Object.getOwnPropertyDescriptor(navigator, "platform");
  Object.defineProperty(navigator, "platform", {
    value: platform,
    configurable: true,
  });
  try {
    fn();
  } finally {
    if (original) Object.defineProperty(navigator, "platform", original);
  }
}

describe("usePlatform", () => {
  it("reports macOS", () => {
    withPlatform("MacIntel", () => {
      const { result } = renderHook(() => usePlatform());
      expect(result.current).toBe("macos");
    });
  });

  it("reports Windows", () => {
    withPlatform("Win32", () => {
      const { result } = renderHook(() => usePlatform());
      expect(result.current).toBe("windows");
    });
  });

  it("reports Linux", () => {
    withPlatform("Linux x86_64", () => {
      const { result } = renderHook(() => usePlatform());
      expect(result.current).toBe("linux");
    });
  });

  it("falls back to other for an unknown platform", () => {
    withPlatform("SunOS", () => {
      const { result } = renderHook(() => usePlatform());
      expect(result.current).toBe("other");
    });
  });
});
