import { describe, expect, it } from "vitest";
import { setLocale } from "../../shared/i18n";
import { formatCommitDate, formatFullDateTime } from "./date";

describe("formatFullDateTime", () => {
  it("formats a valid ISO timestamp", () => {
    const date = new Date(2026, 10, 4, 16, 56).toISOString();
    expect(formatFullDateTime(date)).toBe("2026-11-04 16:56");
  });

  it("returns the input when the date is invalid", () => {
    expect(formatFullDateTime("not a date")).toBe("not a date");
  });
});

describe("formatCommitDate", () => {
  const now = new Date(2026, 11, 16, 14, 0);

  it("uses a relative label for today", () => {
    setLocale("en");
    const date = new Date(2026, 11, 16, 9, 5).toISOString();
    expect(formatCommitDate(date, now)).toBe("Today 09:05");
    setLocale("zh-cn");
    expect(formatCommitDate(date, now)).toBe("今天 09:05");
  });

  it("uses a relative label for yesterday", () => {
    setLocale("en");
    const date = new Date(2026, 11, 15, 23, 59).toISOString();
    expect(formatCommitDate(date, now)).toBe("Yesterday 23:59");
    setLocale("zh-cn");
    expect(formatCommitDate(date, now)).toBe("昨天 23:59");
  });

  it("falls back to the full date for older commits", () => {
    setLocale("zh-cn");
    const date = new Date(2026, 10, 4, 16, 56).toISOString();
    expect(formatCommitDate(date, now)).toBe("2026-11-04 16:56");
  });

  it("returns the input when the date is invalid", () => {
    expect(formatCommitDate("not a date", now)).toBe("not a date");
  });
});
