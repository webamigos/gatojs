import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const manifest = JSON.parse(
  readFileSync(join(__dirname, "..", "extension-points.json"), "utf8"),
) as {
  events: Record<string, { stability: string; description: string }>;
};

describe("users extension points", () => {
  it.each([
    "users.banned",
    "users.unbanned",
    "users.password-reset-sent",
    "users.sessions-revoked",
  ])("lists %s as a stable event with a description", (name) => {
    expect(manifest.events[name]?.stability).toBe("stable");
    expect(manifest.events[name]?.description.length).toBeGreaterThan(0);
  });

  it("keeps the invitation events", () => {
    expect(Object.keys(manifest.events)).toEqual(
      expect.arrayContaining([
        "users.invited",
        "users.invitation-accepted",
        "users.invitation-canceled",
      ]),
    );
  });
});
