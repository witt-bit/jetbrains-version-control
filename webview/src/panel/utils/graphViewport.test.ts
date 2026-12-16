import { describe, expect, it } from "vitest";
import { getMaxGraphColumn, indexGraphLines } from "./graphViewport";

describe("graph viewport", () => {
  it("keeps crossing edges and boundary hits in SVG paint order", () => {
    const lines = Array.from({ length: 256 }, (_, i) => ({
      minY: i * 28,
      maxY: (i + 1) * 28,
    }));
    lines[0].maxY = 7000;
    lines[220].minY = 560;
    const visible = indexGraphLines(lines);
    for (const [top, bottom] of [
      [-100, 0],
      [560, 560],
      [900, 1500],
      [8000, 8500],
    ]) {
      expect(visible(top, bottom)).toEqual(
        lines.filter((line) => line.maxY >= top && line.minY <= bottom),
      );
    }
    expect(indexGraphLines([])(0, 600)).toEqual([]);
  });

  it("computes the width of a history larger than the JS argument limit", () => {
    const lane = { column: 1, color: 0, lines: [] };
    const layout = Object.fromEntries(
      Array.from({ length: 200_000 }, (_, i) => [i.toString(16), lane]),
    );
    layout.last = { ...lane, column: 3 };
    expect(getMaxGraphColumn(layout)).toBe(3);
    expect(getMaxGraphColumn({})).toBe(0);
  });
});
