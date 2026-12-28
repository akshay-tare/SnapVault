import { describe, expect, it } from "vitest";
import { formatFileSize } from "./format";

describe("formatFileSize", () => {
  it("formats bytes, kilobytes, megabytes, and gigabytes", () => {
    expect(formatFileSize(0)).toBe("0 B");
    expect(formatFileSize(512)).toBe("512 B");
    expect(formatFileSize(2048)).toBe("2.0 KB");
    expect(formatFileSize(1024 * 1024 * 1.5)).toBe("1.50 MB");
    expect(formatFileSize(1024 * 1024 * 1024 * 2)).toBe("2.00 GB");
  });
});
