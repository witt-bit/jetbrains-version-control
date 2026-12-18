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
});
