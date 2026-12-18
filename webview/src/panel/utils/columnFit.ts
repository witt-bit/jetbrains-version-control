export interface FitRange {
  min: number;
  max: number;
  padding: number;
}

export const AUTHOR_FIT: FitRange = { min: 72, max: 240, padding: 16 };
export const DATE_FIT: FitRange = { min: 80, max: 180, padding: 16 };

export const MESSAGE_FIT = { min: 200, max: 1000, padding: 24 };

/** Width that shows the widest content without ellipsis, clamped to a range. */
export function fitWidth(contentWidth: number, range: FitRange): number {
  return Math.min(
    range.max,
    Math.max(range.min, Math.ceil(contentWidth) + range.padding),
  );
}

/**
 * Measures text with the page font via a canvas. Falls back to a per-character
 * estimate where a 2D context is unavailable (jsdom, restricted webviews).
 */
export function createTextMeasurer(): (text: string) => number {
  let context: CanvasRenderingContext2D | null = null;
  // jsdom exposes getContext but logs a "not implemented" error for it.
  const noCanvas =
    typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent);
  try {
    if (!noCanvas && typeof document !== "undefined") {
      const canvas = document.createElement("canvas");
      context = canvas.getContext("2d");
      if (context) {
        const style = getComputedStyle(document.body);
        context.font = `${style.fontSize} ${style.fontFamily}`;
      }
    }
  } catch {
    context = null;
  }
  if (!context) {
    return (text: string) => text.length * 7;
  }
  const ctx = context;
  return (text: string) => ctx.measureText(text).width;
}
