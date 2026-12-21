import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isUsersErrorCode } from "../contracts/error-codes";
import usersEn from "../i18n/en.json";
import usersPl from "../i18n/pl.json";
import usersModule from "../module";

const manifest = JSON.parse(
  readFileSync(join(__dirname, "..", "extension-points.json"), "utf8"),
) as {
  commands: Record<string, { stability: string; description: string }>;
};

type Messages = Record<string, unknown> & {
  errors: Record<string, string>;
};

const en = usersEn as Messages;
const pl = usersPl as Messages;

describe("users.set-organization-role in the module surface", () => {
  it("is declared by the users module", () => {
    expect(usersModule.commands).toContain("users.set-organization-role");
  });

  it("is an experimental command in the extension point catalog with a description", () => {
    expect(manifest.commands["users.set-organization-role"]?.stability).toBe(
      "experimental",
    );
    expect(
      manifest.commands["users.set-organization-role"]?.description.length,
    ).toBeGreaterThan(0);
  });
});

describe("users error codes for the organization role", () => {
  it.each([
    "users.role-not-assignable",
    "users.not-a-member",
    "users.owner-role-locked",
    "users.set-organization-role-failed",
  ])("%s is a known users error code", (code) => {
    expect(isUsersErrorCode(code)).toBe(true);
  });
});

describe("users messages for the organization role", () => {
  it.each([
    ["role-not-assignable", "This role cannot be assigned here"],
    ["not-a-member", "This user is not a member of the organization"],
    ["owner-role-locked", "The owner's role cannot be changed here"],
    ["set-organization-role-failed", "Could not change the organization role"],
  ])("en errors.%s reads %s", (key, text) => {
    expect(en.errors[key]).toBe(text);
  });

  it.each([
    ["role-not-assignable", "Tej roli nie można tu nadać"],
    ["not-a-member", "Ten użytkownik nie jest członkiem organizacji"],
    ["owner-role-locked", "Tutaj nie można zmienić roli właściciela"],
    [
      "set-organization-role-failed",
      "Nie udało się zmienić roli w organizacji",
    ],
  ])("pl errors.%s reads %s", (key, text) => {
    expect(pl.errors[key]).toBe(text);
  });

  it.each([
    ["en", "organization-role-none", "Not a member"],
    ["en", "toast-organization-role-changed", "Organization role changed"],
    ["en", "role-label", "Organization role"],
    ["pl", "organization-role-none", "Nie jest członkiem"],
    ["pl", "toast-organization-role-changed", "Zmieniono rolę w organizacji"],
    ["pl", "role-label", "Rola w organizacji"],
  ] as const)("%s %s reads %s", (locale, key, text) => {
    expect((locale === "en" ? en : pl)[key]).toBe(text);
  });
});
