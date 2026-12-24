import { describe, expect, it } from "vitest";
import { activeUserWhere, suspendedUserWhere } from "../account-status-where";

const NOW = new Date("2026-06-15T12:00:00.000Z");

describe("suspendedUserWhere", () => {
  it("wants a ban without an end or with an end that is not before now", () => {
    expect(suspendedUserWhere(NOW)).toEqual({
      banned: true,
      OR: [
        { banExpires: null },
        { banExpires: { gte: new Date("2026-06-15T12:00:00.000Z") } },
      ],
    });
  });
});

describe("activeUserWhere", () => {
  it("wants no ban, a flag that was never set or a ban that ended before now", () => {
    expect(activeUserWhere(NOW)).toEqual({
      OR: [
        { banned: false },
        { banned: null },
        { banExpires: { lt: new Date("2026-06-15T12:00:00.000Z") } },
      ],
    });
  });
});
