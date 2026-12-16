import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useModifierClickSelection } from "./useModifierClickSelection";

function event(
  modifiers: Partial<Record<"shiftKey" | "metaKey" | "ctrlKey", boolean>>,
) {
  return {
    shiftKey: false,
    metaKey: false,
    ctrlKey: false,
    preventDefault: vi.fn(),
    ...modifiers,
  } as unknown as React.MouseEvent;
}

describe("useModifierClickSelection", () => {
  it("selects a single item on a plain click", () => {
    const onSelect = vi.fn();
    const { result } = renderHook(() => useModifierClickSelection(onSelect));
    result.current(event({}), "a");
    expect(onSelect).toHaveBeenCalledWith("a", "single");
  });

  it("uses range mode for Shift+click and prevents text selection", () => {
    const onSelect = vi.fn();
    const { result } = renderHook(() => useModifierClickSelection(onSelect));
    const e = event({ shiftKey: true });
    result.current(e, "c");
    expect(onSelect).toHaveBeenCalledWith("c", "range");
    expect(e.preventDefault).toHaveBeenCalled();
  });

  it("uses toggle mode for Cmd+click and Ctrl+click", () => {
    const onSelect = vi.fn();
    const { result } = renderHook(() => useModifierClickSelection(onSelect));
    result.current(event({ metaKey: true }), "b");
    result.current(event({ ctrlKey: true }), "b");
    expect(onSelect).toHaveBeenNthCalledWith(1, "b", "toggle");
    expect(onSelect).toHaveBeenNthCalledWith(2, "b", "toggle");
  });

  it("runs onBeforeSelect first", () => {
    const order: string[] = [];
    const { result } = renderHook(() =>
      useModifierClickSelection(
        () => order.push("select"),
        () => order.push("before"),
      ),
    );
    result.current(event({}), "a");
    expect(order).toEqual(["before", "select"]);
  });

  it("returns a stable handler while the callbacks stay the same", () => {
    const onSelect = vi.fn();
    const { result, rerender } = renderHook(() =>
      useModifierClickSelection(onSelect),
    );
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
  });
});
