import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { usePreventSelect } from "./usePreventSelect";

function Subject() {
  const ref = usePreventSelect<HTMLDivElement>();
  return <div ref={ref} data-testid="subject" />;
}

function selectStartEvent() {
  const event = new Event("selectstart", { bubbles: true, cancelable: true });
  return event;
}

describe("usePreventSelect", () => {
  it("cancels selectstart on the element", () => {
    const { getByTestId, unmount } = render(<Subject />);
    const event = selectStartEvent();
    getByTestId("subject").dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    unmount();
  });

  it("stops cancelling after unmount", () => {
    const { getByTestId, unmount } = render(<Subject />);
    const element = getByTestId("subject");
    unmount();
    const event = selectStartEvent();
    element.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });
});
