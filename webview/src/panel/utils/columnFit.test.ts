import { describe, expect, it } from "vitest";
import {
  AUTHOR_FIT,
  createTextMeasurer,
  DATE_FIT,
  fitWidth,
  MESSAGE_FIT,
} from "./columnFit";

describe("fitWidth", () => {
  it("uses the minimum for short content", () => {
    expect(fitWidth(10, AUTHOR_FIT)).toBe(72);
  });

  it("adds the padding and rounds up", () => {
    expect(fitWidth(100.2, AUTHOR_FIT)).toBe(117);
  });

  it("caps at the maximum", () => {
    expect(fitWidth(5000, AUTHOR_FIT)).toBe(240);
  });

  it("fits date and message ranges", () => {
    expect(fitWidth(120, DATE_FIT)).toBe(136);
    expect(fitWidth(10, MESSAGE_FIT)).toBe(200);
    expect(fitWidth(2000, MESSAGE_FIT)).toBe(1000);
  });
});

describe("createTextMeasurer", () => {
  it("falls back to a character estimate without canvas", () => {
    const measure = createTextMeasurer();
    expect(measure("")).toBe(0);
    expect(measure("abcd")).toBe(28);
    expect(measure("abcdef")).toBeGreaterThan(measure("abc"));
  });

  it("measures text with the canvas when a 2D context is available", () => {
    const originalAgent = navigator.userAgent;
    const originalGetContext = HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(navigator, "userAgent", {
      value: "Mozilla/5.0 Chrome/120",
      configurable: true,
    });
    const ctx = {
      font: "",
      measureText: (text: string) => ({ width: text.length * 10 }),
    };
    HTMLCanvasElement.prototype.getContext = (() =>
      ctx) as unknown as typeof HTMLCanvasElement.prototype.getContext;
    try {
      const measure = createTextMeasurer();
      expect(ctx.font).not.toBe("");
      expect(measure("abc")).toBe(30);
    } finally {
      Object.defineProperty(navigator, "userAgent", {
        value: originalAgent,
        configurable: true,
      });
      HTMLCanvasElement.prototype.getContext = originalGetContext;
    }
  });

  it("falls back when getContext returns null", () => {
    const originalAgent = navigator.userAgent;
    const originalGetContext = HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(navigator, "userAgent", {
      value: "Mozilla/5.0 Chrome/120",
      configurable: true,
    });
    HTMLCanvasElement.prototype.getContext = (() =>
      null) as unknown as typeof HTMLCanvasElement.prototype.getContext;
    try {
      const measure = createTextMeasurer();
      expect(measure("abcd")).toBe(28);
    } finally {
      Object.defineProperty(navigator, "userAgent", {
        value: originalAgent,
        configurable: true,
      });
      HTMLCanvasElement.prototype.getContext = originalGetContext;
    }
  });
});
