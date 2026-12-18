import { describe, expect, it } from "vitest";
import enMessages from "../i18n/en.json";
import plMessages from "../i18n/pl.json";

const en: Record<string, unknown> = enMessages;
const pl: Record<string, unknown> = plMessages;

describe("auth form slot messages", () => {
  it("has the divider text in both locales", () => {
    expect(pl["or-continue-with"]).toBe("lub kontynuuj przez");
    expect(en["or-continue-with"]).toBe("or continue with");
  });

  it("has the sign-up prompt in both locales", () => {
    expect(pl["no-account"]).toBe("Nie masz jeszcze konta?");
    expect(en["no-account"]).toBe("No account yet?");
  });

  it("reuses sign-up-submit for the sign-up link text", () => {
    expect(pl["sign-up-submit"]).toBe("Zarejestruj się");
    expect(en["sign-up-submit"]).toBe("Sign up");
  });
});
