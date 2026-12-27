// @vitest-environment node
import { inspect } from "node:util";
import { fc, test } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { assertImportTarget, databaseTarget } from "../import-target";

const USER = "app_owner";
const PASSWORD = "s3cr3t-pw";

beforeEach(() => {
  vi.stubEnv("PGPORT", undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

function addressOf(rest: string): string {
  return `postgresql://${USER}:${PASSWORD}@${rest}`;
}

function outcomeOf(run: () => unknown): string {
  try {
    return inspect(run(), { showHidden: true, depth: null });
  } catch (error) {
    return inspect(error, { showHidden: true, depth: null });
  }
}

function refusalOf(url: string, target: string | undefined): Error {
  try {
    assertImportTarget(url, target);
  } catch (error) {
    return error as Error;
  }
  throw new Error("the target was accepted");
}

describe("databaseTarget", () => {
  it.each([
    [
      "leaves out the user, the password and the parameters",
      addressOf("db.example.com:5432/app?schema=public"),
      "db.example.com:5432/app",
    ],
    [
      "adds the default port",
      addressOf("db.example.com/app"),
      "db.example.com:5432/app",
    ],
    [
      "keeps another port",
      addressOf("localhost:55445/app_test"),
      "localhost:55445/app_test",
    ],
    [
      "reads the postgres:// form",
      `postgres://${USER}:${PASSWORD}@localhost:5433/app`,
      "localhost:5433/app",
    ],
    [
      "reads an address without a user",
      "postgresql://localhost:5432/app",
      "localhost:5432/app",
    ],
    // WHY: the PostgreSQL driver connects to the host and the port of the parameters when they
    // are there, so the part before the "?" would name another database than the real one.
    [
      "names the server of the host and port parameters, which the driver uses",
      addressOf("localhost:5432/app?host=db.example.com&port=6432"),
      "db.example.com:6432/app",
    ],
  ])("%s", (_name, url, expected) => {
    expect(databaseTarget(url)).toBe(expected);
  });

  test.prop([
    fc.string({ unit: "grapheme", minLength: 1 }),
    fc.string({ unit: "grapheme" }),
  ])("is the same for every user and password", (user, password) => {
    const url = new URL("postgresql://db.example.com:5432/app?schema=public");
    url.username = user;
    url.password = password;

    expect(databaseTarget(url.toString())).toBe("db.example.com:5432/app");
  });

  test.prop([fc.integer({ min: 1, max: 65535 })])(
    "keeps the port it was given",
    (port) => {
      expect(databaseTarget(addressOf(`db.example.com:${port}/app`))).toBe(
        `db.example.com:${port}/app`,
      );
    },
  );

  it.each([
    ["an address without a database", addressOf("db.example.com")],
    ["an address with a broken port", addressOf("db.example.com:port/app")],
    ["an address without a scheme", `${USER}:${PASSWORD}@db.example.com/app`],
  ])("shows no user and no password for %s", (_name, url) => {
    const outcome = outcomeOf(() => databaseTarget(url));

    expect(outcome).not.toContain(USER);
    expect(outcome).not.toContain(PASSWORD);
  });
});

describe("an address that cannot be read", () => {
  const PASSWORD_WITH_SLASH = ["12", "SECRET"].join("/");
  const withPassword = (scheme: string, password: string) =>
    [scheme, "//", "u", ":", password, "@", "h.example.com"].join("");
  const withSlash = (scheme: string) =>
    withPassword(scheme, PASSWORD_WITH_SLASH);

  it.each([
    [
      "of another kind of database",
      `mysql://${USER}:${PASSWORD}@db.example.com:3306/app`,
    ],
    ["of a web page", "https://db.example.com/app"],
    ["without a database", addressOf("db.example.com:5432")],
    ["with an empty database", addressOf("db.example.com:5432/")],
    ["that is only a text", "the old database"],
    ["that is empty", ""],
    ["that the driver rejects", addressOf("db.example.com:5432/app%ff")],
    [
      "with a slash in the password, which moves the rest into the path",
      `${withSlash("postgresql:")}:5432/app`,
    ],
    [
      "with a slash in the password and the short scheme",
      `${withSlash("postgres:")}/app?schema=public`,
    ],
    [
      "with a question mark in the password",
      `${withPassword("postgresql:", "12?SECRET")}:5432/app`,
    ],
    [
      "with a hash in the password",
      `${withPassword("postgresql:", "12#SECRET")}:5432/app`,
    ],
    [
      "with a slash and a question mark in the password, which move the rest into the query",
      `${withPassword("postgresql:", "12/x?SECRET")}:5432/app`,
    ],
    [
      "with a slash and a hash in the password, which move the rest into the fragment",
      `${withPassword("postgresql:", "12/x#SECRET")}:5432/app`,
    ],
  ])("is refused %s, with a message without its content", (_name, url) => {
    const refusals = [
      () => databaseTarget(url),
      () => assertImportTarget(url, undefined),
      () => assertImportTarget(url, "db.example.com:5432/app"),
    ].map((run) => {
      try {
        return run();
      } catch (error) {
        return error;
      }
    });

    const refusal = {
      name: "ImportRefusedError",
      reason: "target-unreadable",
      message:
        "DATABASE_URL must look like postgresql://<user>:<password>@<host>:<port>/<database>",
    };
    expect(refusals).toMatchObject([refusal, refusal, refusal]);
    const shown = inspect(refusals, { showHidden: true, depth: null });
    expect(shown).not.toContain("SECRET");
    expect(shown).not.toContain(PASSWORD);
  });
});

describe("an address with a percent-encoded password", () => {
  it.each([
    ["a slash", "12%2FSECRET"],
    ["a question mark", "12%3FSECRET"],
    ["a hash", "12%23SECRET"],
    ["an at sign", "12%40SECRET"],
  ])("is accepted with %s in the password", (_name, password) => {
    const url = [
      "postgresql:",
      "//",
      "u",
      ":",
      password,
      "@",
      "h.example.com:5432/app",
    ].join("");

    expect(databaseTarget(url)).toBe("h.example.com:5432/app");
    expect(() =>
      assertImportTarget(url, "h.example.com:5432/app"),
    ).not.toThrow();
  });
});

describe("assertImportTarget", () => {
  const CONNECTED = addressOf("localhost:5432/app_test?schema=public");

  it("accepts the address of the connection", () => {
    expect(() =>
      assertImportTarget(CONNECTED, "localhost:5432/app_test"),
    ).not.toThrow();
  });

  it("accepts the default port of a connection that names none", () => {
    expect(() =>
      assertImportTarget(
        addressOf("db.example.com/app"),
        "db.example.com:5432/app",
      ),
    ).not.toThrow();
  });

  it.each([
    ["another database", "localhost:5432/other"],
    ["another host with the same database", "db.example.com:5432/app_test"],
    ["another port with the same database", "localhost:5433/app_test"],
    ["only the database", "app_test"],
    ["the start of the address", "localhost:5432/app"],
    ["a longer address", "localhost:5432/app_test_2"],
    ["a target without the port", "localhost/app_test"],
    ["a host and a database with a hyphen", "db-2.example.com:5432/old-app"],
  ])("refuses %s and names both addresses", (_name, target) => {
    const refusal = refusalOf(CONNECTED, target);

    expect(refusal).toMatchObject({
      name: "ImportRefusedError",
      reason: "target-mismatch",
    });
    expect(refusal.message).toContain(target);
    expect(refusal.message).toContain("localhost:5432/app_test");
  });

  it.each([
    ["no target", undefined],
    ["an empty target", ""],
  ])("refuses %s and names the address to type", (_name, target) => {
    const refusal = refusalOf(CONNECTED, target);

    expect(refusal).toMatchObject({
      name: "ImportRefusedError",
      reason: "target-missing",
    });
    expect(refusal.message).toContain("localhost:5432/app_test");
  });

  it.each([
    ["the whole connection address", CONNECTED],
    ["an address with a user", `${USER}:${PASSWORD}@localhost:5432/app_test`],
    ["an address with parameters", "localhost:5432/app_test?schema=public"],
    [
      "a list of connection settings",
      `host=localhost user=${USER} password=${PASSWORD}`,
    ],
    ["one connection setting", `password=${PASSWORD}`],
    ["a text with a space", `localhost:5432/app_test ${PASSWORD}`],
    ["a text with a tab", `localhost:5432/app_test\t${PASSWORD}`],
  ])("does not repeat %s that was given as the target", (_name, target) => {
    expect(refusalOf(CONNECTED, target).message).toBe(
      "--target is an address with a user or parameters, but DATABASE_URL is localhost:5432/app_test",
    );
  });

  it.each([
    ["another database", "localhost:5432/other"],
    ["no target", undefined],
    ["the whole connection address", CONNECTED],
    [
      "the address with the user and the password",
      `${USER}:${PASSWORD}@localhost:5432/app_test`,
    ],
  ])("shows no user and no password when it refuses %s", (_name, target) => {
    const outcome = inspect(refusalOf(CONNECTED, target), {
      showHidden: true,
      depth: null,
    });

    expect(outcome).not.toContain(USER);
    expect(outcome).not.toContain(PASSWORD);
  });
});

// WHY: the PostgreSQL driver takes the port from PGPORT when the address has none, so the port
// that databaseTarget adds would not be the real one.
describe("assertImportTarget with PGPORT set", () => {
  beforeEach(() => {
    vi.stubEnv("PGPORT", "6432");
  });

  it.each(["db.example.com:5432/app", "db.example.com:6432/app"])(
    "refuses an address without a port and asks for one, also for the target %s",
    (target) => {
      const refusal = refusalOf(addressOf("db.example.com/app"), target);

      expect(refusal).toMatchObject({
        name: "ImportRefusedError",
        reason: "port-missing",
      });
      expect(refusal.message).toMatch(/\bport\b/);
      expect(refusal.message).toContain("DATABASE_URL");
      expect(refusal.message).not.toContain(USER);
      expect(refusal.message).not.toContain(PASSWORD);
    },
  );

  it.each([
    ["in front of the database", "db.example.com:5432/app"],
    ["in a parameter", "db.example.com/app?port=5432"],
  ])("accepts an address with its port %s", (_name, rest) => {
    expect(() =>
      assertImportTarget(addressOf(rest), "db.example.com:5432/app"),
    ).not.toThrow();
  });

  it("does not matter when it is empty", () => {
    vi.stubEnv("PGPORT", "");

    expect(() =>
      assertImportTarget(
        addressOf("db.example.com/app"),
        "db.example.com:5432/app",
      ),
    ).not.toThrow();
  });
});
