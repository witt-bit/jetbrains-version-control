import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { installVscodeStub } from "../test/vscodeStub.ts";

installVscodeStub({
  workspace: { getConfiguration: () => ({ get: () => undefined }) },
  window: { activeColorTheme: { kind: 2 } },
});

let formatBlameDate: typeof import("./blameManager.ts").formatBlameDate;
before(async () => {
  ({ formatBlameDate } = await import("./blameManager.ts"));
});

const unix = (iso: string) => Math.floor(new Date(iso).getTime() / 1000);

describe("formatBlameDate", () => {
  const stamp = unix("2026-03-07T09:05:03");

  it("substitutes every supported token", () => {
    assert.equal(
      formatBlameDate(stamp, "yyyy-MM-dd HH:mm:ss"),
      "2026-03-07 09:05:03",
    );
  });

  it("supports a date-only pattern", () => {
    assert.equal(formatBlameDate(stamp, "yyyy/MM/dd"), "2026/03/07");
  });

  it("leaves literal text untouched", () => {
    assert.equal(formatBlameDate(stamp, "on yyyy"), "on 2026");
  });

  it("returns an empty string for an invalid timestamp", () => {
    assert.equal(formatBlameDate(Number.NaN, "yyyy-MM-dd"), "");
  });

  it("zero-pads month, day, hour, minute and second", () => {
    const early = unix("2026-01-02T03:04:05");
    assert.equal(
      formatBlameDate(early, "yyyy-MM-dd HH:mm:ss"),
      "2026-01-02 03:04:05",
    );
  });
});
