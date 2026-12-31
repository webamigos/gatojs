import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { FEATURE_FLAGS_ERROR_CODES } from "../../contracts/error-codes";

function message(locale: "pl" | "en", key: string): unknown {
  const messages: unknown = JSON.parse(
    readFileSync(path.join(__dirname, "..", `${locale}.json`), "utf8"),
  );
  return key
    .split(".")
    .reduce<unknown>(
      (node, part) => (node as Record<string, unknown> | undefined)?.[part],
      messages,
    );
}

describe("feature-flags messages", () => {
  it.each([
    ["audit-changed", "Zmieniono flagę funkcji", "Feature flag changed"],
    [
      "errors.unknown-flag",
      "Tej flagi nie ma w kodzie",
      "This flag is not in the code",
    ],
    [
      "errors.note-required",
      "Podaj powód wyłączenia dla wszystkich",
      "Give a reason for turning it off for everybody",
    ],
    [
      "errors.organization-missing",
      "Nie ma takiej organizacji",
      "There is no such organization",
    ],
    [
      "errors.still-in-code",
      "Ta flaga jest w kodzie",
      "This flag is in the code",
    ],
    [
      "errors.change-failed",
      "Nie udało się zmienić flagi",
      "The flag was not changed",
    ],
  ])("%s reads %s in pl and %s in en", (key, pl, en) => {
    expect(message("pl", key)).toBe(pl);
    expect(message("en", key)).toBe(en);
  });
});

describe("feature-flags error codes", () => {
  it("are the five codes of the commands", () => {
    expect([...FEATURE_FLAGS_ERROR_CODES].sort()).toEqual([
      "feature-flags.change-failed",
      "feature-flags.note-required",
      "feature-flags.organization-missing",
      "feature-flags.still-in-code",
      "feature-flags.unknown-flag",
    ]);
  });
});
