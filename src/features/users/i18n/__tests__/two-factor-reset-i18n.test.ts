import { describe, expect, it } from "vitest";
import usersEn from "../en.json";
import usersPl from "../pl.json";

const TEXTS: [string, string, string][] = [
  [
    "action-reset-two-factor",
    "Zresetuj uwierzytelnianie dwuskładnikowe",
    "Reset two-factor authentication",
  ],
  [
    "confirm-reset-two-factor",
    "Zresetować uwierzytelnianie dwuskładnikowe użytkownika {name}?",
    "Reset two-factor authentication for {name}?",
  ],
  [
    "reset-two-factor-hint",
    "Najpierw potwierdź tożsamość tej osoby poza aplikacją. Wszystkie jej sesje zostaną zakończone.",
    "First confirm this person's identity outside the app. All their sessions will end.",
  ],
  [
    "toast-two-factor-reset",
    "Uwierzytelnianie dwuskładnikowe zostało zresetowane",
    "Two-factor authentication was reset",
  ],
  [
    "toast-two-factor-reset-mail-failed",
    "Zresetowano, ale nie udało się wysłać wiadomości do użytkownika",
    "It was reset, but the email to the user could not be sent",
  ],
];

describe("the texts of the two-factor reset", () => {
  it.each(TEXTS)("users.%s is set in Polish and English", (key, pl, en) => {
    expect((usersPl as unknown as Record<string, string>)[key]).toBe(pl);
    expect((usersEn as unknown as Record<string, string>)[key]).toBe(en);
  });
});
