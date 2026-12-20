import { test } from "@fast-check/vitest";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  adminEmailError,
  databaseUrlError,
  envValueError,
  titleError,
} from "../validate.js";

const TITLE_MESSAGE =
  "Title: use 1-60 characters without quotes, backslashes, <, >, $, backticks or control characters";
const EMAIL_MESSAGE = "Admin email: expected an address like admin@example.com";
const ENV_VALUE_MESSAGE =
  "S3 secret: no spaces, quotes, backslashes, #, $ or backticks";
const DATABASE_URL_MESSAGE =
  "expected a postgresql:// URL with a host and a database name";

const DOMAIN_252 = `${"b".repeat(61)}.${"b".repeat(61)}.${"b".repeat(61)}.${"c".repeat(62)}.com`;

describe("titleError", () => {
  it.each(["Acme Shop", "Zażółć & Co's", "x", "x".repeat(60)])(
    "%j jest poprawnym tytułem",
    (title) => {
      expect(titleError(title)).toBeNull();
    },
  );

  it.each(["", "   ", "x".repeat(61)])(
    "%j dostaje komunikat błędu",
    (title) => {
      expect(titleError(title)).toEqual(expect.any(String));
    },
  );

  it.each([
    'A"B',
    "A\\B",
    "A<B",
    "A>B",
    "A$B",
    "A`B",
    "A\nB",
    "A\tB",
    "A\u007fB",
    "A\u0000B",
    "A\rB",
  ])(
    "%j z zakazanym znakiem dostaje komunikat o dozwolonych znakach",
    (title) => {
      expect(titleError(title)).toBe(TITLE_MESSAGE);
    },
  );

  test.prop([
    fc.stringMatching(/^[A-Za-z0-9]([A-Za-z0-9 &',.()-]{0,58}[A-Za-z0-9])?$/),
  ])(
    "każdy tytuł 1-60 znaków z liter, cyfr i bezpiecznej interpunkcji jest poprawny",
    (title) => {
      expect(titleError(title)).toBeNull();
    },
  );

  test.prop([
    fc.stringMatching(/^[A-Za-z0-9 ]{0,29}$/),
    fc.constantFrom(
      '"',
      "\\",
      "<",
      ">",
      "$",
      "`",
      "\n",
      "\t",
      "\u0000",
      "\u001f",
      "\u007f",
    ),
    fc.stringMatching(/^[A-Za-z0-9 ]{0,29}$/),
  ])(
    "tytuł z dowolnym zakazanym znakiem w dowolnym miejscu jest odrzucony",
    (before, forbidden, after) => {
      expect(titleError(`A${before}${forbidden}${after}`)).toBe(TITLE_MESSAGE);
    },
  );
});

describe("adminEmailError", () => {
  it.each([
    "admin@example.com",
    "first.last+tag@sub.example.co",
    `a@${DOMAIN_252}`,
  ])("%j jest poprawnym adresem", (email) => {
    expect(adminEmailError(email)).toBeNull();
  });

  it("adres o długości 254 znaków jest poprawny, a 255 już nie", () => {
    expect(`a@${DOMAIN_252}`).toHaveLength(254);
    expect(`aa@${DOMAIN_252}`).toHaveLength(255);
    expect(adminEmailError(`a@${DOMAIN_252}`)).toBeNull();
    expect(adminEmailError(`aa@${DOMAIN_252}`)).toBe(EMAIL_MESSAGE);
  });

  it.each([
    "",
    "admin",
    "a@b",
    "a b@example.com",
    "a@-x.com",
    "a'b@example.com",
    "a@b.",
    "@example.com",
    "a@@example.com",
    'a"b@example.com',
    "a@exa mple.com",
  ])("%j jest odrzucony z komunikatem o oczekiwanym adresie", (email) => {
    expect(adminEmailError(email)).toBe(EMAIL_MESSAGE);
  });
});

describe("envValueError", () => {
  it.each(["abc/DEF+123=", "AKIAIOSFODNN7EXAMPLE", "minioadmin", "a-b_c.d:e"])(
    "%j jest poprawną wartością",
    (value) => {
      expect(envValueError("S3 secret", value)).toBeNull();
    },
  );

  it("pusta wartość jest wymagana", () => {
    expect(envValueError("S3 secret", "")).toBe("S3 secret: required");
  });

  it("etykieta trafia na początek komunikatu", () => {
    expect(envValueError("S3 access key id", "")).toBe(
      "S3 access key id: required",
    );
  });

  it.each([
    "a b",
    'a"b',
    "a'b",
    "a\\b",
    "a#b",
    "a$b",
    "a`b",
    "a\tb",
    "a\nb",
    " ab",
    "ab ",
  ])("%j ze znakiem niebezpiecznym w .env jest odrzucona", (value) => {
    expect(envValueError("S3 secret", value)).toBe(ENV_VALUE_MESSAGE);
  });
});

describe("adminEmailError: wstrzyknięcia", () => {
  it.each([
    "admin@example.com x",
    'a@b.co"',
    "a@b.co\nBETTER_AUTH_SECRET=x",
    "x admin@example.com",
    "a@b.co\n",
  ])("%j z doklejonym ciągiem jest odrzucony", (email) => {
    expect(adminEmailError(email)).toBe(EMAIL_MESSAGE);
  });

  it("adres z kilkoma poziomami domeny jest poprawny", () => {
    expect(adminEmailError("admin@a.b.example.com")).toBeNull();
  });
});

describe("databaseUrlError", () => {
  it.each([
    "postgresql://localhost:5432/app",
    "postgres://u@h/app",
    "postgresql://app@db.example.com:5433/app",
    "postgresql://localhost/my_app?schema=public",
  ])("%j is a valid PostgreSQL URL", (value) => {
    expect(databaseUrlError(value)).toBeNull();
  });

  it.each([
    "postgresql://localhost:5432/",
    "postgresql://localhost:5432",
    "postgresql:///app",
    "mysql://h/app",
    "http://x/app",
    "redis://localhost:6379/0",
    "nonsense",
    "",
  ])("%j is rejected with the expected URL message", (value) => {
    expect(databaseUrlError(value)).toBe(DATABASE_URL_MESSAGE);
  });

  test.prop([
    fc.constantFrom("postgres", "postgresql"),
    fc.domain(),
    fc.integer({ min: 1, max: 65535 }),
    fc.stringMatching(/^[a-z][a-z0-9_]{0,20}$/),
  ])(
    "any postgres URL with a host, a port and a database name is valid",
    (protocol, host, port, database) => {
      expect(
        databaseUrlError(`${protocol}://${host}:${port}/${database}`),
      ).toBeNull();
    },
  );

  test.prop([
    fc.constantFrom("mysql", "http", "https", "redis", "mongodb", "sqlserver"),
    fc.domain(),
    fc.stringMatching(/^[a-z][a-z0-9_]{0,20}$/),
  ])(
    "a URL with any other protocol is rejected",
    (protocol, host, database) => {
      expect(databaseUrlError(`${protocol}://${host}/${database}`)).toBe(
        DATABASE_URL_MESSAGE,
      );
    },
  );

  test.prop([fc.constantFrom("postgres", "postgresql"), fc.domain()])(
    "a postgres URL without a database name is rejected",
    (protocol, host) => {
      expect(databaseUrlError(`${protocol}://${host}/`)).toBe(
        DATABASE_URL_MESSAGE,
      );
    },
  );
});

const PERCENT_ENCODE_MESSAGE =
  "percent-encode special characters in the URL (for example $ as %24, # as %23)";

describe("databaseUrlError: characters that need percent-encoding", () => {
  it.each([
    "postgresql://u:pa$s@h/app",
    'postgresql://u:p"q@h/app',
    "postgresql://u:p'q@h/app",
    "postgresql://u:p\\q@h/app",
    "postgresql://u:p`q@h/app",
    "postgresql://h/app#x",
    "postgresql://h/app name",
    "postgresql://u:p\tq@h/app",
    "postgresql://u:p\nq@h/app",
  ])("%j is rejected with the percent-encode message", (value) => {
    expect(databaseUrlError(value)).toBe(PERCENT_ENCODE_MESSAGE);
  });

  it("a percent-encoded $ in the password is valid", () => {
    expect(databaseUrlError("postgresql://u:pa%24s@h/app")).toBeNull();
  });

  test.prop([
    fc.stringMatching(/^[A-Za-z0-9]{0,10}$/),
    fc.constantFrom(" ", "\t", "\n", '"', "'", "\\", "#", "$", "`"),
    fc.stringMatching(/^[A-Za-z0-9]{0,10}$/),
  ])(
    "a password with any character that needs encoding is rejected with the percent-encode message",
    (before, special, after) => {
      expect(
        databaseUrlError(
          `postgresql://user:${before}${special}${after}@db.example.com:5432/app`,
        ),
      ).toBe(PERCENT_ENCODE_MESSAGE);
    },
  );
});
