/**
 * The label shown for refs on narrow commit lists: the leaf name only
 * (feature/x → x, origin & x → x). Full name stays in the tooltip.
 */
export function compactRefLabel(label: string): string {
  return (
    label
      .replace(/^[^&]*&\s*/, "")
      .split("/")
      .pop() || label
  );
}
