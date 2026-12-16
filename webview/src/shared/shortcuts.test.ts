import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

let platform = "macos";

vi.mock("./hooks/usePlatform", () => ({
  usePlatform: () => platform,
}));

const {
  useDeleteShortcutLabel,
  useJumpToSourceShortcutLabel,
  useRollbackShortcutLabel,
  useShowDiffShortcutLabel,
  useStageFileShortcutLabel,
  useToggleGroupByDirectoryShortcutLabel,
  useUnshelveShortcutLabel,
} = await import("./shortcuts");

describe("platform-aware shortcut labels", () => {
  it("uses the compact macOS glyphs without a plus sign", () => {
    platform = "macos";
    expect(renderHook(() => useShowDiffShortcutLabel()).result.current).toBe(
      "⌘D",
    );
    expect(renderHook(() => useStageFileShortcutLabel()).result.current).toBe(
      "⌥⌘A",
    );
    expect(renderHook(() => useRollbackShortcutLabel()).result.current).toBe(
      "⌥⌘Z",
    );
    expect(renderHook(() => useDeleteShortcutLabel()).result.current).toBe(
      "⌘⌫",
    );
    expect(renderHook(() => useUnshelveShortcutLabel()).result.current).toBe(
      "⇧⌘U",
    );
    expect(
      renderHook(() => useToggleGroupByDirectoryShortcutLabel()).result.current,
    ).toBe("⌘P");
  });

  it("spells out Ctrl combinations on Windows and Linux", () => {
    platform = "windows";
    expect(renderHook(() => useShowDiffShortcutLabel()).result.current).toBe(
      "Ctrl + D",
    );
    expect(renderHook(() => useStageFileShortcutLabel()).result.current).toBe(
      "Alt + Ctrl + A",
    );
    expect(renderHook(() => useDeleteShortcutLabel()).result.current).toBe(
      "Ctrl + ⌫",
    );
    platform = "linux";
    expect(renderHook(() => useUnshelveShortcutLabel()).result.current).toBe(
      "Shift + Ctrl + U",
    );
  });

  it("shows both Jump to Source bindings for the platform", () => {
    platform = "macos";
    expect(
      renderHook(() => useJumpToSourceShortcutLabel()).result.current,
    ).toBe("F4 · ⌘ ↓");
    platform = "windows";
    expect(
      renderHook(() => useJumpToSourceShortcutLabel()).result.current,
    ).toBe("F4 · Ctrl + ↓");
  });
});
