import { describe, expect, it } from "vitest";
import { formatDateTime, formatFileSize } from "./format";

describe("formatFileSize", () => {
  it("formats bytes, kilobytes, megabytes, and gigabytes", () => {
    expect(formatFileSize(0)).toBe("0 B");
    expect(formatFileSize(512)).toBe("512 B");
    expect(formatFileSize(2048)).toBe("2.0 KB");
    expect(formatFileSize(1024 * 1024 * 1.5)).toBe("1.50 MB");
    expect(formatFileSize(1024 * 1024 * 1024 * 2)).toBe("2.00 GB");
  });

  it("handles negative and non-finite values safely", () => {
    expect(formatFileSize(-10)).toBe("0 B");
    expect(formatFileSize(Number.NaN)).toBe("0 B");
    expect(formatFileSize(Number.POSITIVE_INFINITY)).toBe("0 B");
  });
});

describe("formatDateTime", () => {
  it("formats unix millisecond timestamps into readable strings", () => {
    const out = formatDateTime(Date.UTC(2026, 0, 15, 12, 30));
    expect(out).toContain("2026");
    expect(out.length).toBeGreaterThan(5);
  });
});
