import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import usersModule from "../module";

const manifest = JSON.parse(
  readFileSync(join(__dirname, "..", "extension-points.json"), "utf8"),
) as {
  events: Record<string, { stability: string; description: string }>;
  commands: Record<string, { stability: string; description: string }>;
};

describe("users extension points", () => {
  it.each([
    "users.banned",
    "users.unbanned",
    "users.password-reset-sent",
    "users.sessions-revoked",
    "users.removed",
    "users.role-changed",
  ])("lists %s as a stable event with a description", (name) => {
    expect(manifest.events[name]?.stability).toBe("stable");
    expect(manifest.events[name]?.description.length).toBeGreaterThan(0);
  });

  it("names exactly the six admin events about a person as user-scoped", () => {
    const userScoped = Object.entries(manifest.events)
      .filter(([, { description }]) =>
        description.includes(
          "user-scoped: organizationId is null; actorUserId is the admin",
        ),
      )
      .map(([name]) => name)
      .sort();

    expect(userScoped).toEqual([
      "users.banned",
      "users.password-reset-sent",
      "users.removed",
      "users.role-changed",
      "users.sessions-revoked",
      "users.unbanned",
    ]);
  });

  it("says that users.removed has no actor when the admin:remove script removed the user", () => {
    expect(manifest.events["users.removed"]?.description).toContain(
      "null when removed by the admin:remove script",
    );
  });

  it.each([
    "users.invite",
    "users.ban",
    "users.unban",
    "users.send-password-reset",
    "users.revoke-sessions",
    "users.remove",
  ])("lists the command %s as stable with a description", (key) => {
    expect(manifest.commands[key]?.stability).toBe("stable");
    expect(manifest.commands[key]?.description.length).toBeGreaterThan(0);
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

  it("lists exactly the nine commands", () => {
    expect(Object.keys(manifest.commands).sort()).toEqual([
      "users.ban",
      "users.invite",
      "users.remove",
      "users.revoke-sessions",
      "users.send-password-reset",
      "users.set-organization-role",
      "users.set-role",
      "users.start-impersonation",
      "users.unban",
    ]);
  });
});

describe("users module", () => {
  it("declares the nine commands, the first six in their existing order", () => {
    expect(usersModule.commands?.slice(0, 6)).toEqual([
      "users.invite",
      "users.ban",
      "users.unban",
      "users.set-role",
      "users.send-password-reset",
      "users.revoke-sessions",
    ]);
    expect(usersModule.commands).toHaveLength(9);
    expect(usersModule.commands).toContain("users.remove");
    expect(usersModule.commands).toContain("users.start-impersonation");
  });
});
