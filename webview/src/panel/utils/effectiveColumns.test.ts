import { describe, expect, it } from "vitest";
import { effectiveColumns } from "./effectiveColumns";

const widths = { author: 88, date: 112, hash: 64 };
const all = { author: true, date: true, hash: true };

describe("effectiveColumns", () => {
  it("keeps every column when there is room", () => {
    expect(effectiveColumns(all, widths, 900, 40)).toEqual(all);
  });

  it("keeps only the author column when very narrow", () => {
    // available = 300 - 40 - 16 = 244; dropping hash and date leaves 156.
    expect(effectiveColumns(all, widths, 300, 40)).toEqual({
      author: true,
      date: false,
      hash: false,
    });
  });

  it("drops hash before date and date before author", () => {
    // available = 420 - 40 - 16 = 364; fixed 264 → 100 < 120 → drop hash
    const one = effectiveColumns(all, widths, 420, 40);
    expect(one).toEqual({ author: true, date: true, hash: false });
  });

  it("does not resurrect columns the user hid", () => {
    expect(
      effectiveColumns(
        { author: true, date: false, hash: false },
        widths,
        900,
        40,
      ),
    ).toEqual({ author: true, date: false, hash: false });
  });

  it("returns the stored visibility before the width is measured", () => {
    expect(effectiveColumns(all, widths, 0, 40)).toEqual(all);
  });
});
