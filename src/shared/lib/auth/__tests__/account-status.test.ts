import { describe, expect, it } from "vitest";
import { isSuspended } from "../account-status";

const expiry = new Date("2026-12-05T10:00:00.000Z");

describe("isSuspended", () => {
  it("is suspended indefinitely when banned without an expiry", () => {
    expect(
      isSuspended(
        { banned: true, banExpires: null },
        new Date("2031-01-01T00:00:00.000Z"),
      ),
    ).toBe(true);
  });

  it("is suspended one millisecond before the expiry", () => {
    expect(
      isSuspended(
        { banned: true, banExpires: expiry },
        new Date("2026-12-05T09:59:59.999Z"),
      ),
    ).toBe(true);
  });

  it("is still suspended at the exact expiry instant", () => {
    expect(
      isSuspended(
        { banned: true, banExpires: expiry },
        new Date("2026-12-05T10:00:00.000Z"),
      ),
    ).toBe(true);
  });

  it("is not suspended one millisecond after the expiry", () => {
    expect(
      isSuspended(
        { banned: true, banExpires: expiry },
        new Date("2026-12-05T10:00:00.001Z"),
      ),
    ).toBe(false);
  });

  it("is not suspended when banned is false even with a future expiry", () => {
    expect(
      isSuspended(
        { banned: false, banExpires: new Date("2027-01-01T00:00:00.000Z") },
        new Date("2026-12-05T10:00:00.000Z"),
      ),
    ).toBe(false);
  });

  it("is not suspended when banned is null", () => {
    expect(
      isSuspended(
        { banned: null, banExpires: null },
        new Date("2026-12-05T10:00:00.000Z"),
      ),
    ).toBe(false);
  });

  it("is not suspended when banned is null even with a future expiry", () => {
    expect(
      isSuspended(
        { banned: null, banExpires: new Date("2027-01-01T00:00:00.000Z") },
        new Date("2026-12-05T10:00:00.000Z"),
      ),
    ).toBe(false);
  });
});
