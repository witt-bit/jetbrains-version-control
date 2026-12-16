import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useListKeyboardNavigation } from "./useListKeyboardNavigation";

interface Item {
  id: string;
}

const items: Item[] = [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }];

function keyEvent(key: string, shiftKey = false) {
  return {
    key,
    shiftKey,
    preventDefault: vi.fn(),
  } as unknown as React.KeyboardEvent;
}

function setup(selected: Item[], anchor: Item | null) {
  const onSelect = vi.fn();
  const { result } = renderHook(() =>
    useListKeyboardNavigation<Item>(
      items,
      () => selected,
      () => anchor,
      onSelect,
    ),
  );
  return { onSelect, handler: result.current };
}

describe("useListKeyboardNavigation", () => {
  it("moves down from the top when nothing is selected", () => {
    const { onSelect, handler } = setup([], null);
    act(() => handler(keyEvent("ArrowDown")));
    expect(onSelect).toHaveBeenCalledWith(items[0], "single");
  });

  it("moves up from the bottom when nothing is selected", () => {
    const { onSelect, handler } = setup([], null);
    act(() => handler(keyEvent("ArrowUp")));
    expect(onSelect).toHaveBeenCalledWith(items[3], "single");
  });

  it("starts from the anchor when nothing is selected but an anchor exists", () => {
    const { onSelect, handler } = setup([], items[2]);
    act(() => handler(keyEvent("ArrowDown")));
    expect(onSelect).toHaveBeenCalledWith(items[3], "single");
  });

  it("moves down from the LAST selected item, not the first", () => {
    // Regression: using the first selected item made Shift+Arrow bounce
    // between two rows when extending downward.
    const { onSelect, handler } = setup([items[0], items[1]], items[0]);
    act(() => handler(keyEvent("ArrowDown")));
    expect(onSelect).toHaveBeenCalledWith(items[2], "single");
  });

  it("moves up from the last selected item", () => {
    const { onSelect, handler } = setup([items[1], items[2]], items[1]);
    act(() => handler(keyEvent("ArrowUp")));
    expect(onSelect).toHaveBeenCalledWith(items[1], "single");
  });

  it("Shift+ArrowDown selects a range", () => {
    const { onSelect, handler } = setup([items[0]], items[0]);
    act(() => handler(keyEvent("ArrowDown", true)));
    expect(onSelect).toHaveBeenCalledWith(items[1], "range");
  });

  it("Shift+ArrowUp selects a range", () => {
    const { onSelect, handler } = setup([items[2]], items[2]);
    act(() => handler(keyEvent("ArrowUp", true)));
    expect(onSelect).toHaveBeenCalledWith(items[1], "range");
  });

  it("clamps at the last item", () => {
    const { onSelect, handler } = setup([items[3]], items[3]);
    act(() => handler(keyEvent("ArrowDown")));
    expect(onSelect).toHaveBeenCalledWith(items[3], "single");
  });

  it("clamps at the first item", () => {
    const { onSelect, handler } = setup([items[0]], items[0]);
    act(() => handler(keyEvent("ArrowUp")));
    expect(onSelect).toHaveBeenCalledWith(items[0], "single");
  });

  it("ignores other keys", () => {
    const { onSelect, handler } = setup([], null);
    act(() => handler(keyEvent("Enter")));
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("does nothing on an empty list", () => {
    const onSelect = vi.fn();
    const { result } = renderHook(() =>
      useListKeyboardNavigation<Item>(
        [],
        () => [],
        () => null,
        onSelect,
      ),
    );
    act(() => result.current(keyEvent("ArrowDown")));
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("prevents default so the page does not scroll", () => {
    const { handler } = setup([], null);
    const event = keyEvent("ArrowDown");
    act(() => handler(event));
    expect(event.preventDefault).toHaveBeenCalled();
  });
});
