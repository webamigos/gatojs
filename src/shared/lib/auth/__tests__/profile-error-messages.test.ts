// @vitest-environment node
import { describe, expect, it } from "vitest";
import corePl from "@/app/messages/pl.json";
import coreEn from "@/app/messages/en.json";
import authPl from "@/features/auth/i18n/pl.json";
import authEn from "@/features/auth/i18n/en.json";
import usersPl from "@/features/users/i18n/pl.json";
import usersEn from "@/features/users/i18n/en.json";
import { authErrorMessageKey } from "../error-messages";

function resolve(messages: unknown, key: string): unknown {
  return key
    .split(".")
    .reduce<unknown>(
      (node, segment) =>
        typeof node === "object" && node !== null
          ? (node as Record<string, unknown>)[segment]
          : undefined,
      messages,
    );
}

describe("profile rule error codes", () => {
  it("maps INVALID_NAME to core.auth-errors.invalid-name", () => {
    expect(authErrorMessageKey({ code: "INVALID_NAME" })).toBe(
      "core.auth-errors.invalid-name",
    );
  });

  it("maps INVALID_IMAGE to core.auth-errors.invalid-image", () => {
    expect(authErrorMessageKey({ code: "INVALID_IMAGE" })).toBe(
      "core.auth-errors.invalid-image",
    );
  });
});

describe("profile rule message texts", () => {
  it.each([
    [
      "core.auth-errors.invalid-name",
      corePl,
      "Imię i nazwisko musi mieć od 1 do 100 znaków i nie może zawierać znaków sterujących.",
    ],
    [
      "core.auth-errors.invalid-name",
      coreEn,
      "The name must be 1 to 100 characters long and must not contain control characters.",
    ],
    [
      "core.auth-errors.invalid-image",
      corePl,
      "Zdjęcie musi być adresem https:// o długości najwyżej 2048 znaków.",
    ],
    [
      "core.auth-errors.invalid-image",
      coreEn,
      "The image must be an https:// address of at most 2048 characters.",
    ],
  ])("%s has its text", (key, messages, text) => {
    expect(resolve(messages, key)).toBe(text);
  });

  it.each([
    [authPl, "Imię i nazwisko może mieć najwyżej 100 znaków"],
    [authEn, "Use at most 100 characters for your name"],
  ])("auth.error-name-too-long has its text", (messages, text) => {
    expect(resolve(messages, "error-name-too-long")).toBe(text);
  });

  it.each([
    [usersPl, "Imię i nazwisko może mieć najwyżej 100 znaków"],
    [usersEn, "Use at most 100 characters for the name"],
  ])("users.error-name-too-long has its text", (messages, text) => {
    expect(resolve(messages, "error-name-too-long")).toBe(text);
  });
});
