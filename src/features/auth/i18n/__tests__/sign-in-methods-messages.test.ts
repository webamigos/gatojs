import { describe, expect, it } from "vitest";
import en from "../en.json";
import pl from "../pl.json";

const EXPECTED: Record<string, { en: string; pl: string }> = {
  "sign-in-methods-title": { en: "Sign-in methods", pl: "Metody logowania" },
  "sign-in-methods-description": {
    en: "Connect your account to an external provider to sign in without a password.",
    pl: "Połącz konto z zewnętrznym dostawcą, aby logować się bez hasła.",
  },
  "sign-in-methods-description-no-providers": {
    en: "Ways you can sign in to your account.",
    pl: "Sposoby logowania na Twoje konto.",
  },
  "password-method": { en: "Password", pl: "Hasło" },
  connect: { en: "Connect", pl: "Połącz" },
  disconnect: { en: "Disconnect", pl: "Odłącz" },
  "last-method-hint": {
    en: "You cannot disconnect your only sign-in method.",
    pl: "Nie możesz odłączyć jedynej metody logowania.",
  },
  "error-disconnect": {
    en: "Could not disconnect the sign-in method.",
    pl: "Nie udało się odłączyć metody logowania.",
  },
};

const english: Record<string, unknown> = en;
const polish: Record<string, unknown> = pl;

describe("sign-in methods messages", () => {
  it.each(Object.entries(EXPECTED))("has %s in English", (key, texts) => {
    expect(english[key]).toBe(texts.en);
  });

  it.each(Object.entries(EXPECTED))("has %s in Polish", (key, texts) => {
    expect(polish[key]).toBe(texts.pl);
  });
});
