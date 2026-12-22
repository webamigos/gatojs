import { describe, it, expect, vi, beforeEach } from "vitest";
import { codedError } from "@/shared/lib/commands/command-errors";
import type { SelfCommandHook } from "@/shared/lib/commands/define-command";
import { ModuleDisabledError } from "@/shared/lib/modules/module-disabled-error";

const {
  mockAuthApi,
  storedNames,
  database,
  hookEntries,
  mockLogger,
  mockRequireModuleEnabled,
  mockForwardAuthCookies,
  REQUEST_HEADERS,
  RESPONSE_HEADERS,
  intlState,
} = vi.hoisted(() => ({
  intlState: {
    locale: "pl" as "pl" | "en",
    failTranslations: false,
    translationCalls: 0,
  },
  mockAuthApi: {
    getSession: vi.fn(),
    updateUser: vi.fn(),
  },
  storedNames: new Map<string, string>(),
  database: { down: false },
  hookEntries: [] as { module: string; command: string; hook: unknown }[],
  mockLogger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
  mockRequireModuleEnabled: vi.fn(),
  mockForwardAuthCookies: vi.fn(),
  REQUEST_HEADERS: new Headers({ cookie: "session=abc" }),
  RESPONSE_HEADERS: new Headers({
    "set-cookie":
      "better-auth.session_data=fresh; Path=/; Max-Age=300; HttpOnly; SameSite=Lax",
  }),
}));

vi.mock("@/shared/lib/auth", () => ({ auth: { api: mockAuthApi } }));
vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
vi.mock("@/server-registry.generated", () => ({
  gatoConfig: {},
  auditSinks: [],
  moduleCommandHooks: hookEntries,
  moduleEvents: [],
  moduleSubscribers: [],
}));
vi.mock("@/modules.data.generated", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/modules.data.generated")>();
  return {
    modules: [
      ...original.modules,
      { key: "fixture", nav: [], routePrefixes: [] },
    ],
  };
});
vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: async ({
        where,
        select,
      }: {
        where: { id?: string };
        select: Record<string, boolean>;
      }) => {
        if (database.down) {
          throw new Error("read failed");
        }
        const name = storedNames.get(where.id ?? "");
        if (name === undefined) {
          return null;
        }
        return Object.fromEntries(
          Object.entries({ id: where.id, name }).filter(
            ([column]) => select[column],
          ),
        );
      },
    },
  },
}));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw Object.assign(new Error("NEXT_REDIRECT"), {
      digest: "NEXT_REDIRECT;replace;/sign-in;307;",
    });
  }),
}));
vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("next-intl/server", async () => {
  const { createIntlMock } =
    await import("@/shared/lib/commands/__tests__/intl-fixture");
  return createIntlMock(intlState);
});
vi.mock("next/headers", () => ({
  headers: vi.fn().mockResolvedValue(REQUEST_HEADERS),
}));
vi.mock(
  "@/shared/lib/modules/require-module-enabled",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("@/shared/lib/modules/require-module-enabled")
    >()),
    requireModuleEnabled: mockRequireModuleEnabled,
  }),
);

vi.mock("@/shared/lib/auth/forward-auth-cookies", () => ({
  forwardAuthCookies: mockForwardAuthCookies,
}));

import { updateAccountNameCommand } from "../update-account-name-command";

const SESSION = {
  session: { id: "session-1", activeOrganizationId: null },
  user: { id: "user-1", role: "user", name: "Ann" },
};
const IMPERSONATED_SESSION = {
  session: {
    id: "session-2",
    activeOrganizationId: null,
    impersonatedBy: "admin-1",
  },
  user: { id: "user-1", role: "user", name: "Ann" },
};
const INVALID = {
  success: false,
  code: "account.name-invalid",
  error: "Podaj imię i nazwisko (od 1 do 100 znaków).",
};
const SESSION_EXPIRED = {
  success: false,
  code: "core.session-expired",
  error: "Sesja wygasła. Zaloguj się ponownie.",
};
const SAVE_FAILED = {
  success: false,
  code: "account.name-save-failed",
  error: "Nie udało się zapisać imienia i nazwiska.",
};

function updateUserArgument(): {
  body: unknown;
  headers: unknown;
  returnHeaders?: unknown;
} {
  expect(mockAuthApi.updateUser).toHaveBeenCalledTimes(1);
  return mockAuthApi.updateUser.mock.calls[0][0];
}

beforeEach(() => {
  vi.clearAllMocks();
  intlState.locale = "pl";
  intlState.failTranslations = false;
  storedNames.clear();
  storedNames.set("user-1", "Ann");
  storedNames.set("user-2", "Olga");
  database.down = false;
  hookEntries.length = 0;
  mockRequireModuleEnabled.mockImplementation(() => undefined);
  mockAuthApi.getSession.mockResolvedValue(SESSION);
  mockAuthApi.updateUser.mockResolvedValue({
    headers: RESPONSE_HEADERS,
    response: { status: true },
  });
  mockForwardAuthCookies.mockResolvedValue(undefined);
});

describe("updateAccountNameCommand", () => {
  it("zapisuje obcięte imię i nazwisko i zwraca je w danych wyniku", async () => {
    const result = await updateAccountNameCommand({
      name: "  Jan Kowalski  ",
    });

    expect(result).toEqual({ success: true, data: { name: "Jan Kowalski" } });
    expect(updateUserArgument().body).toEqual({ name: "Jan Kowalski" });
  });

  it("przekazuje nagłówki żądania do getSession i updateUser", async () => {
    await updateAccountNameCommand({ name: "Jan Kowalski" });

    expect(mockAuthApi.getSession).toHaveBeenCalledWith({
      headers: REQUEST_HEADERS,
      query: { disableCookieCache: true },
    });
    expect(updateUserArgument().headers).toBe(REQUEST_HEADERS);
  });

  it("ciało updateUser zawiera wyłącznie name, nawet gdy wejście ma inne klucze", async () => {
    const result = await updateAccountNameCommand({
      name: "Jan",
      email: "x@y.z",
      role: "admin",
    });

    expect(updateUserArgument().body).toEqual({ name: "Jan" });
    expect(result).toEqual({ success: true, data: { name: "Jan" } });
  });

  it("przyjmuje imię i nazwisko o długości 100 znaków", async () => {
    const name = "a".repeat(100);

    const result = await updateAccountNameCommand({ name });

    expect(result).toEqual({ success: true, data: { name } });
    expect(updateUserArgument().body).toEqual({ name });
  });

  it("limit 100 znaków liczy się po obcięciu spacji", async () => {
    const name = "a".repeat(100);

    const result = await updateAccountNameCommand({ name: `  ${name}  ` });

    expect(result).toEqual({ success: true, data: { name } });
  });

  it("przyjmuje jednoznakowe imię", async () => {
    const result = await updateAccountNameCommand({ name: " J " });

    expect(result).toEqual({ success: true, data: { name: "J" } });
  });

  it.each([
    ["pusty napis", { name: "" }],
    ["same spacje", { name: "   " }],
    ["101 znaków", { name: "a".repeat(101) }],
    ["liczba zamiast napisu", { name: 5 }],
    ["brak pola name", {}],
    ["null", null],
    ["napis zamiast obiektu", "Jan"],
    ["undefined", undefined],
  ])(
    "niepoprawne wejście (%s) → błąd walidacji bez zapisu",
    async (_label, input) => {
      const result = await updateAccountNameCommand(input);

      expect(result).toEqual(INVALID);
      expect(mockAuthApi.updateUser).not.toHaveBeenCalled();
      expect(mockForwardAuthCookies).not.toHaveBeenCalled();
    },
  );

  it("brak sesji → błąd wygasłej sesji bez zapisu", async () => {
    mockAuthApi.getSession.mockResolvedValue(null);

    const result = await updateAccountNameCommand({ name: "Jan Kowalski" });

    expect(result).toEqual(SESSION_EXPIRED);
    expect(mockAuthApi.updateUser).not.toHaveBeenCalled();
    expect(mockForwardAuthCookies).not.toHaveBeenCalled();
  });

  it("błąd updateUser → ogólny komunikat o nieudanym zapisie, bez sukcesu", async () => {
    mockAuthApi.updateUser.mockRejectedValue(new Error("db down"));

    const result = await updateAccountNameCommand({ name: "Jan Kowalski" });

    expect(result).toEqual(SAVE_FAILED);
    expect(mockForwardAuthCookies).not.toHaveBeenCalled();
  });

  it("nieoczekiwany błąd updateUser jest logowany, a nie połykany", async () => {
    mockAuthApi.updateUser.mockRejectedValue(new Error("db down"));

    await updateAccountNameCommand({ name: "Jan Kowalski" });

    expect(mockLogger.error).toHaveBeenCalledWith("account.name-save-failed", {
      err: expect.objectContaining({ message: "db down" }),
    });
  });

  it("błąd getSession → ogólny komunikat bez zapisu", async () => {
    mockAuthApi.getSession.mockRejectedValue(new Error("auth down"));

    const result = await updateAccountNameCommand({ name: "Jan Kowalski" });

    expect(result).toEqual(SAVE_FAILED);
    expect(mockAuthApi.updateUser).not.toHaveBeenCalled();
    expect(mockForwardAuthCookies).not.toHaveBeenCalled();
  });

  it("sprawdza, czy moduł account jest włączony", async () => {
    await updateAccountNameCommand({ name: "Jan Kowalski" });

    expect(mockRequireModuleEnabled).toHaveBeenCalledWith("account");
  });

  it("sprawdzenie modułu następuje przed jakimkolwiek wywołaniem better-auth", async () => {
    await updateAccountNameCommand({ name: "Jan Kowalski" });

    const moduleCheckOrder =
      mockRequireModuleEnabled.mock.invocationCallOrder[0];
    expect(moduleCheckOrder).toBeLessThan(
      mockAuthApi.getSession.mock.invocationCallOrder[0],
    );
    expect(moduleCheckOrder).toBeLessThan(
      mockAuthApi.updateUser.mock.invocationCallOrder[0],
    );
  });

  it("wyłączony moduł account → ogólny komunikat, bez getSession i updateUser", async () => {
    mockRequireModuleEnabled.mockImplementation((key: string) => {
      throw new ModuleDisabledError(key);
    });

    const result = await updateAccountNameCommand({ name: "Jan Kowalski" });

    expect(result).toEqual(SAVE_FAILED);
    expect(mockAuthApi.getSession).not.toHaveBeenCalled();
    expect(mockAuthApi.updateUser).not.toHaveBeenCalled();
    expect(mockForwardAuthCookies).not.toHaveBeenCalled();
  });

  it("wyłączony moduł ma pierwszeństwo przed walidacją wejścia", async () => {
    mockRequireModuleEnabled.mockImplementation((key: string) => {
      throw new ModuleDisabledError(key);
    });

    const result = await updateAccountNameCommand({ name: "" });

    expect(result).toEqual(SAVE_FAILED);
  });

  it("wywołuje updateUser z returnHeaders: true", async () => {
    await updateAccountNameCommand({ name: "Jan Kowalski" });

    expect(updateUserArgument().returnHeaders).toBe(true);
    expect(mockAuthApi.updateUser).toHaveBeenCalledWith({
      body: { name: "Jan Kowalski" },
      headers: REQUEST_HEADERS,
      returnHeaders: true,
    });
  });

  it("przekazuje nagłówki odpowiedzi updateUser do forwardAuthCookies dokładnie raz", async () => {
    const result = await updateAccountNameCommand({ name: "Jan Kowalski" });

    expect(mockForwardAuthCookies).toHaveBeenCalledTimes(1);
    expect(mockForwardAuthCookies.mock.calls[0][0]).toBe(RESPONSE_HEADERS);
    expect(result).toEqual({ success: true, data: { name: "Jan Kowalski" } });
  });

  it("ciasteczka są przekazywane dopiero po updateUser", async () => {
    await updateAccountNameCommand({ name: "Jan Kowalski" });

    expect(mockAuthApi.updateUser.mock.invocationCallOrder[0]).toBeLessThan(
      mockForwardAuthCookies.mock.invocationCallOrder[0],
    );
  });

  it("forwardAuthCookies dostaje nagłówki odpowiedzi, nie nagłówki żądania", async () => {
    await updateAccountNameCommand({ name: "Jan Kowalski" });

    expect(mockForwardAuthCookies.mock.calls[0][0]).not.toBe(REQUEST_HEADERS);
    expect(mockForwardAuthCookies.mock.calls[0][0].get("set-cookie")).toBe(
      "better-auth.session_data=fresh; Path=/; Max-Age=300; HttpOnly; SameSite=Lax",
    );
  });

  it("czeka na zapis ciasteczek przed zwróceniem sukcesu", async () => {
    let cookiesWritten = false;
    mockForwardAuthCookies.mockImplementation(async () => {
      await Promise.resolve();
      cookiesWritten = true;
    });

    await updateAccountNameCommand({ name: "Jan Kowalski" });

    expect(cookiesWritten).toBe(true);
  });

  it("błąd przekazania ciasteczek → ogólny komunikat o nieudanym zapisie", async () => {
    mockForwardAuthCookies.mockRejectedValue(
      new Error("cookies() poza żądaniem"),
    );

    const result = await updateAccountNameCommand({ name: "Jan Kowalski" });

    expect(result).toEqual(SAVE_FAILED);
  });

  it("dwa kolejne wywołania zapisują każde własne imię", async () => {
    const first = await updateAccountNameCommand({ name: "Jan" });
    const second = await updateAccountNameCommand({ name: "Ewa" });

    expect(first).toEqual({ success: true, data: { name: "Jan" } });
    expect(second).toEqual({ success: true, data: { name: "Ewa" } });
    expect(mockAuthApi.updateUser).toHaveBeenCalledTimes(2);
    expect(mockAuthApi.updateUser.mock.calls[0][0].body).toEqual({
      name: "Jan",
    });
    expect(mockAuthApi.updateUser.mock.calls[1][0].body).toEqual({
      name: "Ewa",
    });
  });
});

describe("updateAccountNameCommand: codes and locale", () => {
  beforeEach(() => {
    intlState.locale = "en";
  });

  it.each([
    ["an empty name", { name: "" }],
    ["a 101-character name", { name: "a".repeat(101) }],
  ])(
    "%s gets the name-invalid code and English text",
    async (_label, input) => {
      const result = await updateAccountNameCommand(input);

      expect(result).toEqual({
        success: false,
        code: "account.name-invalid",
        error: "Enter your full name (1 to 100 characters).",
      });
      expect(mockAuthApi.updateUser).not.toHaveBeenCalled();
    },
  );

  it("no session gets the core session-expired code and English text", async () => {
    mockAuthApi.getSession.mockResolvedValue(null);

    const result = await updateAccountNameCommand({ name: "Jan Kowalski" });

    expect(result).toEqual({
      success: false,
      code: "core.session-expired",
      error: "Your session has expired. Sign in again.",
    });
    expect(mockAuthApi.updateUser).not.toHaveBeenCalled();
  });

  it("a failing write gets the name-save-failed code and English text", async () => {
    mockAuthApi.updateUser.mockRejectedValue(new Error("db down"));

    const result = await updateAccountNameCommand({ name: "Jan Kowalski" });

    expect(result).toEqual({
      success: false,
      code: "account.name-save-failed",
      error: "Could not save your name.",
    });
  });

  it("a name of exactly 100 characters is saved without a code", async () => {
    const name = "a".repeat(100);

    const result = await updateAccountNameCommand({ name });

    expect(result).toEqual({ success: true, data: { name } });
  });

  it("when translations are unavailable the result carries the code as its text", async () => {
    intlState.failTranslations = true;

    const result = await updateAccountNameCommand({ name: "" });

    expect(result).toEqual({
      success: false,
      code: "account.name-invalid",
      error: "account.name-invalid",
    });
  });
});

describe("updateAccountNameCommand: an unchanged name", () => {
  it.each(["Ann", "  Ann  "])(
    "submitting %j for a user stored as Ann succeeds without a write or a cookie",
    async (name) => {
      const result = await updateAccountNameCommand({ name });

      expect(result).toEqual({ success: true, data: { name: "Ann" } });
      expect(mockAuthApi.updateUser).not.toHaveBeenCalled();
      expect(mockForwardAuthCookies).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["a different name", "Ann", "Anna"],
    ["another letter case", "Ann", "ann"],
    ["a stored name with surrounding spaces", "  Ann  ", "Ann"],
    ["a composed letter stored decomposed", "Zoe\u0308", "Zo\u00eb"],
  ])("%s is written", async (_label, stored, name) => {
    storedNames.set("user-1", stored);

    const result = await updateAccountNameCommand({ name });

    expect(result).toEqual({ success: true, data: { name } });
    expect(updateUserArgument().body).toEqual({ name });
  });

  it("compares with the stored name, not with the name in the session", async () => {
    storedNames.set("user-1", "Bob");

    await updateAccountNameCommand({ name: "Ann" });

    expect(updateUserArgument().body).toEqual({ name: "Ann" });
  });

  it("compares with the caller's own name, not with another user's", async () => {
    await updateAccountNameCommand({ name: "Olga" });

    expect(updateUserArgument().body).toEqual({ name: "Olga" });
  });

  it("the second of two identical calls writes nothing", async () => {
    mockAuthApi.updateUser.mockImplementation(
      async ({ body }: { body: { name: string } }) => {
        storedNames.set("user-1", body.name);
        return { headers: RESPONSE_HEADERS, response: { status: true } };
      },
    );

    const first = await updateAccountNameCommand({ name: "Anna" });
    const second = await updateAccountNameCommand({ name: "Anna" });

    expect(first).toEqual({ success: true, data: { name: "Anna" } });
    expect(second).toEqual({ success: true, data: { name: "Anna" } });
    expect(mockAuthApi.updateUser).toHaveBeenCalledTimes(1);
  });

  it("a failing read of the stored name is a failed save without a write", async () => {
    database.down = true;

    const result = await updateAccountNameCommand({ name: "Anna" });

    expect(result).toEqual(SAVE_FAILED);
    expect(mockAuthApi.updateUser).not.toHaveBeenCalled();
  });

  it("a missing stored row does not stop the write, whose result is returned", async () => {
    storedNames.clear();

    const result = await updateAccountNameCommand({ name: "Anna" });

    expect(result).toEqual({ success: true, data: { name: "Anna" } });
    expect(updateUserArgument().body).toEqual({ name: "Anna" });
  });

  it("a user whose row is gone gets a failed save, never a success", async () => {
    storedNames.clear();
    mockAuthApi.updateUser.mockRejectedValue(new Error("no such user"));

    const result = await updateAccountNameCommand({ name: "Ann" });

    expect(result).toEqual(SAVE_FAILED);
  });
});

describe("updateAccountNameCommand: a self command", () => {
  it("no session is reported before an invalid input", async () => {
    mockAuthApi.getSession.mockResolvedValue(null);

    const result = await updateAccountNameCommand({ name: "" });

    expect(result).toEqual(SESSION_EXPIRED);
  });

  it("is allowed while impersonating", async () => {
    mockAuthApi.getSession.mockResolvedValue(IMPERSONATED_SESSION);

    const result = await updateAccountNameCommand({ name: "Anna" });

    expect(result).toEqual({ success: true, data: { name: "Anna" } });
    expect(updateUserArgument().body).toEqual({ name: "Anna" });
  });

  it("a self hook refuses a reserved name with its own code before the write", async () => {
    const reservedNames: SelfCommandHook = {
      id: "fixture.reserved-names",
      scope: "self",
      before: (input) => {
        if (input.name === "admin") {
          throw codedError("fixture.name-reserved");
        }
      },
    };
    hookEntries.push({
      module: "fixture",
      command: "account.update-name",
      hook: reservedNames,
    });

    const refused = await updateAccountNameCommand({ name: "admin" });
    const accepted = await updateAccountNameCommand({ name: "Anna" });

    expect(refused).toMatchObject({
      success: false,
      code: "fixture.name-reserved",
    });
    expect(accepted).toEqual({ success: true, data: { name: "Anna" } });
    expect(updateUserArgument().body).toEqual({ name: "Anna" });
  });

  it("the name a self hook returns is the one compared, written and reported", async () => {
    const capitalize: SelfCommandHook = {
      id: "fixture.capitalize",
      scope: "self",
      before: (input) => ({ name: input.name === "ann" ? "Ann" : "Anna" }),
    };
    hookEntries.push({
      module: "fixture",
      command: "account.update-name",
      hook: capitalize,
    });

    const unchanged = await updateAccountNameCommand({ name: "ann" });
    const changed = await updateAccountNameCommand({ name: "anna" });

    expect(unchanged).toEqual({ success: true, data: { name: "Ann" } });
    expect(changed).toEqual({ success: true, data: { name: "Anna" } });
    expect(updateUserArgument().body).toEqual({ name: "Anna" });
  });
});
