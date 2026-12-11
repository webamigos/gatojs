import { describe, expect, it } from "vitest";
import { createTranslator } from "next-intl";
import { messagesForLocale } from "../../../client/messages";
import type { Translate } from "../translate";
import { guardRows } from "../context";

type GuardState = Parameters<typeof guardRows>[0];

function contextTranslator(locale: "en" | "pl"): Translate {
  const create = createTranslator as unknown as (options: object) => Translate;
  return create({
    locale,
    messages: messagesForLocale(locale),
    namespace: "context",
    onError: (error: Error) => {
      throw error;
    },
  });
}

const en = contextTranslator("en");
const pl = contextTranslator("pl");

function guardState(overrides: Partial<GuardState> = {}): GuardState {
  return {
    suspended: false,
    banExpires: null,
    sessionGate: { authoritative: true, path: "/admin/users" },
    activeAdmins: 2,
    isLastActiveAdmin: false,
    ...overrides,
  };
}

describe("guardRows", () => {
  it("shows two active admins as an ok row", () => {
    const rows = guardRows(guardState({ activeAdmins: 2 }), en);

    expect(rows).toContainEqual({
      label: "Active admins",
      value: "2",
      tone: "ok",
    });
  });

  it("shows the last active admin as a warning with its own row", () => {
    const rows = guardRows(
      guardState({ activeAdmins: 1, isLastActiveAdmin: true }),
      en,
    );

    expect(rows).toContainEqual({
      label: "Active admins",
      value: "1",
      tone: "warn",
    });
    expect(rows).toContainEqual({
      label: "Last active admin",
      value: "yes",
      tone: "warn",
    });
  });

  it("has no last-admin row when the user is not the last active admin", () => {
    const rows = guardRows(guardState({ activeAdmins: 1 }), en);

    expect(rows.map((row) => row.label)).not.toContain("Last active admin");
  });

  it("shows three active admins as ok", () => {
    const rows = guardRows(guardState({ activeAdmins: 3 }), en);

    expect(rows).toContainEqual({
      label: "Active admins",
      value: "3",
      tone: "ok",
    });
  });

  it("shows an account that is not suspended as ok", () => {
    const rows = guardRows(guardState(), en);

    expect(rows).toContainEqual({
      label: "Suspension",
      value: "not suspended",
      tone: "ok",
    });
  });

  it("shows a suspension with an end date", () => {
    const rows = guardRows(
      guardState({ suspended: true, banExpires: "2026-12-20T10:00:00.000Z" }),
      en,
    );

    expect(rows).toContainEqual({
      label: "Suspension",
      value: "suspended until 2026-12-20",
      tone: "warn",
    });
  });

  it("shows a suspension without an end", () => {
    const rows = guardRows(
      guardState({ suspended: true, banExpires: null }),
      en,
    );

    expect(rows).toContainEqual({
      label: "Suspension",
      value: "suspended (no end)",
      tone: "warn",
    });
  });

  it("does not show an end date for a user who is not suspended", () => {
    const rows = guardRows(
      guardState({ suspended: false, banExpires: "2026-12-01T10:00:00.000Z" }),
      en,
    );

    expect(rows).toContainEqual({
      label: "Suspension",
      value: "not suspended",
      tone: "ok",
    });
  });

  it("renders every row in Polish", () => {
    expect(guardRows(guardState({ activeAdmins: 2 }), pl)).toContainEqual({
      label: "Aktywni administratorzy",
      value: "2",
      tone: "ok",
    });
    expect(
      guardRows(guardState({ activeAdmins: 1, isLastActiveAdmin: true }), pl),
    ).toEqual(
      expect.arrayContaining([
        { label: "Aktywni administratorzy", value: "1", tone: "warn" },
        { label: "Ostatni aktywny administrator", value: "tak", tone: "warn" },
      ]),
    );
    expect(guardRows(guardState(), pl)).toContainEqual({
      label: "Zawieszenie",
      value: "niezawieszony",
      tone: "ok",
    });
    expect(
      guardRows(
        guardState({ suspended: true, banExpires: "2026-12-20T10:00:00.000Z" }),
        pl,
      ),
    ).toContainEqual({
      label: "Zawieszenie",
      value: "zawieszony do 2026-12-20",
      tone: "warn",
    });
    expect(
      guardRows(guardState({ suspended: true, banExpires: null }), pl),
    ).toContainEqual({
      label: "Zawieszenie",
      value: "zawieszony (bez końca)",
      tone: "warn",
    });
  });

  it("has the same message keys in both locales for the guard block", () => {
    const keysOf = (locale: "en" | "pl") =>
      Object.keys(
        (
          messagesForLocale(locale).context as unknown as {
            guard: Record<string, string>;
          }
        ).guard,
      ).sort();

    expect(keysOf("pl")).toEqual(keysOf("en"));
    expect(keysOf("en").length).toBeGreaterThan(0);
  });

  it("returns the full row list for an authoritative page in English", () => {
    expect(guardRows(guardState(), en)).toEqual([
      { label: "Suspension", value: "not suspended", tone: "ok" },
      {
        label: "Session gate",
        value: "authoritative (database)",
        tone: "ok",
      },
      { label: "Page", value: "/admin/users", tone: "ok" },
      { label: "Active admins", value: "2", tone: "ok" },
    ]);
  });

  it("returns the cookie cache session gate row for a non-authoritative page in English", () => {
    expect(
      guardRows(
        guardState({
          sessionGate: { authoritative: false, path: "/dashboard" },
        }),
        en,
      ),
    ).toEqual([
      { label: "Suspension", value: "not suspended", tone: "ok" },
      { label: "Session gate", value: "cookie cache", tone: "ok" },
      { label: "Page", value: "/dashboard", tone: "ok" },
      { label: "Active admins", value: "2", tone: "ok" },
    ]);
  });

  it("returns the full row list in Polish for both session gate branches", () => {
    expect(guardRows(guardState(), pl)).toEqual([
      { label: "Zawieszenie", value: "niezawieszony", tone: "ok" },
      {
        label: "Bramka sesji",
        value: "autorytatywna (baza danych)",
        tone: "ok",
      },
      { label: "Strona", value: "/admin/users", tone: "ok" },
      { label: "Aktywni administratorzy", value: "2", tone: "ok" },
    ]);
    expect(
      guardRows(
        guardState({
          sessionGate: { authoritative: false, path: "/dashboard" },
        }),
        pl,
      ),
    ).toEqual([
      { label: "Zawieszenie", value: "niezawieszony", tone: "ok" },
      {
        label: "Bramka sesji",
        value: "pamięć podręczna ciasteczka",
        tone: "ok",
      },
      { label: "Strona", value: "/dashboard", tone: "ok" },
      { label: "Aktywni administratorzy", value: "2", tone: "ok" },
    ]);
  });
});
