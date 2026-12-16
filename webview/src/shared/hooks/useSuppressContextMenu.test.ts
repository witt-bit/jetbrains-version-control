import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("../bridge", () => ({
  bridge: {
    request: () => Promise.resolve({ success: true }),
    onEvent: () => () => {},
  },
}));

const { useSuppressContextMenu } = await import("./useSuppressContextMenu");

function fire(target: EventTarget): MouseEvent {
  const event = new MouseEvent("contextmenu", {
    bubbles: true,
    cancelable: true,
  });
  target.dispatchEvent(event);
  return event;
}

describe("useSuppressContextMenu", () => {
  it("suppresses the native menu on ordinary content", () => {
    renderHook(() => useSuppressContextMenu());
    const div = document.createElement("div");
    document.body.appendChild(div);
    expect(fire(div).defaultPrevented).toBe(true);
    div.remove();
  });

  it("keeps the native menu inside text fields", () => {
    renderHook(() => useSuppressContextMenu());
    const input = document.createElement("input");
    document.body.appendChild(input);
    expect(fire(input).defaultPrevented).toBe(false);
    input.remove();
  });

  it("keeps the native menu inside a contenteditable element", () => {
    renderHook(() => useSuppressContextMenu());
    const editable = document.createElement("div");
    editable.setAttribute("contenteditable", "true");
    const child = document.createElement("span");
    editable.appendChild(child);
    document.body.appendChild(editable);
    expect(fire(child).defaultPrevented).toBe(false);
    editable.remove();
  });

  it("removes its listener on unmount", () => {
    const { unmount } = renderHook(() => useSuppressContextMenu());
    unmount();
    const div = document.createElement("div");
    document.body.appendChild(div);
    expect(fire(div).defaultPrevented).toBe(false);
    div.remove();
  });
});
