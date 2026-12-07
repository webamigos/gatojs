import { describe, it, expect } from "vitest";
import pl from "../i18n/pl.json";
import en from "../i18n/en.json";

describe("auth error-suspended message", () => {
  it("has the Polish text", () => {
    expect((pl as unknown as Record<string, string>)["error-suspended"]).toBe(
      "Twoje konto jest zawieszone. Skontaktuj się z administratorem.",
    );
  });

  it("has the English text", () => {
    expect((en as unknown as Record<string, string>)["error-suspended"]).toBe(
      "Your account is suspended. Contact an administrator.",
    );
  });

  it("keeps identical key sets in both locales", () => {
    expect(Object.keys(pl).sort()).toEqual(Object.keys(en).sort());
  });
});
