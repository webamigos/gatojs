// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../../../..");

function readMessages(locale: "pl" | "en"): Record<string, unknown> {
  return JSON.parse(
    fs.readFileSync(
      path.join(repoRoot, `src/app/messages/${locale}.json`),
      "utf8",
    ),
  );
}

function resolve(messages: Record<string, unknown>, key: string): unknown {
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

function format(
  locale: string,
  message: unknown,
  values: Record<string, string | number>,
): string {
  const translate = createTranslator({
    locale,
    messages: { message } as never,
  }) as unknown as (
    key: string,
    values: Record<string, string | number>,
  ) => string;
  return translate("message", values);
}

const TEXTS: ReadonlyArray<readonly [string, string, string]> = [
  [
    "core.auth-errors.signup-disabled",
    "Rejestracja jest wyłączona",
    "Sign-up is disabled",
  ],
  [
    "core.auth-errors.invitation-invalid",
    "Zaproszenie jest nieprawidłowe lub wygasło",
    "The invitation is invalid or has expired",
  ],
  [
    "core.auth-errors.app-not-configured",
    "Aplikacja nie jest jeszcze skonfigurowana. Skontaktuj się z administratorem.",
    "The app is not set up yet. Contact the administrator.",
  ],
  [
    "core.auth-errors.organization-admin-required",
    "Zarządzanie organizacją wymaga roli administratora",
    "Managing the organization requires the admin role",
  ],
  [
    "core.auth-errors.user-already-exists",
    "Konto z tym adresem e-mail już istnieje",
    "An account with this email already exists",
  ],
  [
    "core.auth-errors.password-too-long",
    "Hasło jest za długie",
    "The password is too long",
  ],
  [
    "core.auth-errors.organization-already-exists",
    "Organizacja o tej nazwie już istnieje",
    "An organization with this name already exists",
  ],
  [
    "core.auth-errors.organization-create-forbidden",
    "Nie możesz utworzyć nowej organizacji",
    "You cannot create a new organization",
  ],
  [
    "core.auth-errors.already-member",
    "Ta osoba jest już członkiem organizacji",
    "This person is already a member of the organization",
  ],
  [
    "core.auth-errors.already-invited",
    "Ta osoba ma już zaproszenie",
    "This person has already been invited",
  ],
  [
    "core.auth-errors.invite-forbidden",
    "Nie możesz zapraszać do tej organizacji",
    "You cannot invite people to this organization",
  ],
  [
    "core.auth-errors.invitation-limit",
    "Osiągnięto limit zaproszeń",
    "The invitation limit has been reached",
  ],
  [
    "core.auth-errors.membership-limit",
    "Osiągnięto limit członków organizacji",
    "The organization member limit has been reached",
  ],
  [
    "core.auth-errors.member-remove-forbidden",
    "Nie możesz usunąć tego członka",
    "You cannot remove this member",
  ],
  [
    "core.auth-errors.last-owner",
    "Nie możesz opuścić organizacji jako jedyny właściciel",
    "You cannot leave the organization as its only owner",
  ],
  [
    "core.auth-errors.invalid-role",
    "Nieprawidłowa rola w organizacji",
    "Invalid organization role",
  ],
  [
    "core.auth-errors.role-not-assignable",
    "Nie możesz nadać tej roli",
    "You cannot assign this role",
  ],
  [
    "core.auth-errors.account-page-only",
    "Tę zmianę można wprowadzić tylko na stronie konta.",
    "This change is only available on the account page.",
  ],
  ["common.table.rows-per-page", "Wierszy na stronę", "Rows per page"],
  ["common.table.previous", "Poprzednia", "Previous"],
  ["common.table.next", "Następna", "Next"],
];

describe("core message texts for auth errors and tables", () => {
  it.each(TEXTS)("%s has the Polish and English text", (key, pl, en) => {
    expect(resolve(readMessages("pl"), key)).toBe(pl);
    expect(resolve(readMessages("en"), key)).toBe(en);
  });

  it("formats common.table.range with the three numbers in both locales", () => {
    const values = { from: 1, to: 10, total: 42 };

    expect(
      format("pl", resolve(readMessages("pl"), "common.table.range"), values),
    ).toBe("1–10 z 42");
    expect(
      format("en", resolve(readMessages("en"), "common.table.range"), values),
    ).toBe("1–10 of 42");
  });

  it.each([
    ["en", { from: 4951, to: 5000, total: 5000 }, "4,951–5,000 of 5,000"],
    ["pl", { from: 4951, to: 5000, total: 5000 }, "4951–5000 z 5000"],
    ["en", { from: 11951, to: 12000, total: 12345 }, "11,951–12,000 of 12,345"],
    [
      "pl",
      { from: 11951, to: 12000, total: 12345 },
      "11\u00a0951–12\u00a0000 z 12\u00a0345",
    ],
  ] as const)(
    "groups the digits of common.table.range as %s does: %j",
    (locale, values, text) => {
      expect(
        format(
          locale,
          resolve(readMessages(locale), "common.table.range"),
          values,
        ),
      ).toBe(text);
    },
  );

  it("keeps common.no-results as the empty table text", () => {
    expect(resolve(readMessages("pl"), "common.no-results")).toBe(
      "Brak wyników",
    );
    expect(resolve(readMessages("en"), "common.no-results")).toBe("No results");
  });
});

describe("service mode dialog description", () => {
  it.each([
    ["en", "You are changing data of organization Acme in service mode."],
    ["pl", "Zmieniasz dane organizacji Acme w trybie serwisowym."],
  ] as const)("renders the neutral %s text", (locale, text) => {
    expect(
      format(
        locale,
        resolve(readMessages(locale), "serviceMode.dialog-description"),
        { name: "Acme" },
      ),
    ).toBe(text);
  });

  it.each(["pl", "en"] as const)(
    "does not name a vendor in the %s dialog description",
    (locale) => {
      const text = String(
        resolve(readMessages(locale), "serviceMode.dialog-description"),
      );

      expect(text).not.toContain("Web Amigos");
    },
  );
});
