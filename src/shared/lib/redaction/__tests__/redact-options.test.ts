import { describe, expect, it } from "vitest";
import { fc, test } from "@fast-check/vitest";
import { EMAIL_PATTERN, redact } from "@/shared/lib/redaction/redact";

const emailOptions = { maskEmails: true } as const;

describe("redact: maskEmails", () => {
  it("leaves addresses alone without the option", () => {
    expect(redact({ to: "john@example.com" })).toEqual({
      to: "john@example.com",
    });
  });

  it("leaves addresses alone when the option is false", () => {
    expect(redact({ to: "john@example.com" }, { maskEmails: false })).toEqual({
      to: "john@example.com",
    });
  });

  it("masks an address held in a value", () => {
    expect(redact({ to: "john@example.com" }, emailOptions)).toEqual({
      to: "jo**@example.com",
    });
  });

  it("masks a top-level string", () => {
    expect(redact("from a@b.co", emailOptions)).toBe("from *@b.co");
  });

  it("masks every address in one string", () => {
    expect(redact("a@b.co and john@example.com, ann@x.io", emailOptions)).toBe(
      "*@b.co and jo**@example.com, an*@x.io",
    );
  });

  it("masks addresses in nested objects, arrays, sets and maps", () => {
    expect(
      redact(
        {
          user: { contact: { email: "john@example.com" } },
          list: ["ann@example.com", 3],
          set: new Set(["bob@example.com"]),
          map: new Map([["k", "cy@example.com"]]),
        },
        emailOptions,
      ),
    ).toEqual({
      user: { contact: { email: "jo**@example.com" } },
      list: ["an*@example.com", 3],
      set: ["bo*@example.com"],
      map: { k: "c*@example.com" },
    });
  });

  it("masks the address inside surrounding text and punctuation", () => {
    expect(redact("failed for <john@example.com>; retry", emailOptions)).toBe(
      "failed for <jo**@example.com>; retry",
    );
  });

  it("masks an address with a plus tag and dots in the local part", () => {
    expect(redact("j.doe+tag@sub.example.co.uk", emailOptions)).toBe(
      "j.*******@sub.example.co.uk",
    );
  });

  it("masks chained addresses and stays stable when redacted again", () => {
    const once = redact(".@a.0@a.a", emailOptions);
    expect(once).toBe("*@a.*@a.a");
    expect(redact(once, emailOptions)).toBe("*@a.*@a.a");
  });

  it("leaves no address in clear text when two are chained", () => {
    const masked = redact("ab@cd.ef@gh.ij", emailOptions);
    expect(masked).toBe("a*@cd***@gh.ij");
    expect(masked).not.toContain("cd.ef@");
  });

  it("masks the local part of each address in a chain of single-letter domains", () => {
    expect(redact("x@a.b@c.d", emailOptions)).toBe("*@a.*@c.d");
  });

  it.each([
    "no address here",
    "meet @ 5pm",
    "@handle",
    "trailing@",
    "5 @ 3",
    "",
  ])("does not touch %j", (text) => {
    expect(redact(text, emailOptions)).toBe(text);
  });

  it("does not turn non-string values into something else", () => {
    expect(redact({ n: 1, b: true, z: null }, emailOptions)).toEqual({
      n: 1,
      b: true,
      z: null,
    });
  });

  it("still redacts sensitive keys, whatever the value", () => {
    expect(
      redact({ password: "john@example.com", note: "x" }, emailOptions),
    ).toEqual({ password: "[REDACTED]", note: "x" });
  });

  it("still redacts url credentials and does not mistake them for an address", () => {
    expect(
      redact(["https://user", "pass@example.com/path"].join(":"), emailOptions),
    ).toBe("https://[REDACTED]@example.com/path");
    expect(
      redact(["postgres://app", "pw@db:5432/app"].join(":"), emailOptions),
    ).toBe("postgres://[REDACTED]@db:5432/app");
  });

  it("still redacts a jwt next to an address", () => {
    expect(
      redact(
        "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2ln john@example.com",
        emailOptions,
      ),
    ).toBe("[REDACTED:JWT] jo**@example.com");
  });

  it("still redacts secret env values and masks an address", () => {
    expect(
      redact("s3cr3t-value-123 john@example.com", {
        ...emailOptions,
        secretValues: new Map([["s3cr3t-value-123", "BETTER_AUTH_SECRET"]]),
      }),
    ).toBe("[REDACTED:BETTER_AUTH_SECRET] jo**@example.com");
  });

  it("still truncates a long string", () => {
    expect(redact("a".repeat(2500), emailOptions)).toBe(
      `${"a".repeat(2000)}[TRUNCATED 500]`,
    );
  });
});

describe("EMAIL_PATTERN", () => {
  it("matches an address and not plain text", () => {
    expect("john@example.com".match(new RegExp(EMAIL_PATTERN))?.[0]).toBe(
      "john@example.com",
    );
    expect("just words".match(new RegExp(EMAIL_PATTERN))).toBeNull();
  });
});

describe("redact: sensitiveKeys", () => {
  it("redacts extra keys, ignoring case and separators", () => {
    expect(
      redact(
        { IBAN: "PL61", customer_iban: "x", name: "Ann" },
        { sensitiveKeys: ["iban"] },
      ),
    ).toEqual({ IBAN: "[REDACTED]", customer_iban: "[REDACTED]", name: "Ann" });
  });

  it("redacts extra keys at depth, in arrays and in maps", () => {
    expect(
      redact(
        {
          a: { b: [{ vatId: "1", keep: 2 }] },
          m: new Map([["VAT_ID", "2"]]),
        },
        { sensitiveKeys: ["vat-id"] },
      ),
    ).toEqual({
      a: { b: [{ vatId: "[REDACTED]", keep: 2 }] },
      m: { VAT_ID: "[REDACTED]" },
    });
  });

  it("does not redact extra keys when the option is absent or empty", () => {
    expect(redact({ iban: "PL61" })).toEqual({ iban: "PL61" });
    expect(redact({ iban: "PL61" }, { sensitiveKeys: [] })).toEqual({
      iban: "PL61",
    });
  });

  it("keeps the built-in keys when extra keys are given", () => {
    expect(
      redact({ password: "p", iban: "i" }, { sensitiveKeys: ["iban"] }),
    ).toEqual({ password: "[REDACTED]", iban: "[REDACTED]" });
  });
});

describe("redact: invariants", () => {
  const secretValues = new Map([["s3cr3t-value-123", "BETTER_AUTH_SECRET"]]);
  const everything = {
    maskEmails: true,
    secretValues,
    sensitiveKeys: ["iban"],
  } as const;

  test.prop([
    fc.stringMatching(/^[a-z0-9]{1,12}$/),
    fc.stringMatching(/^[a-z]{2,8}\.[a-z]{2,3}$/),
  ])("an address never survives in a masked string", (local, domain) => {
    const output = JSON.stringify(
      redact({ text: `mail ${local}@${domain} now` }, everything),
    );
    expect(output).not.toContain(`${local}@${domain}`);
    expect(output).toContain(`@${domain}`);
  });

  test.prop([
    fc.constantFrom("password", "apiKey", "x_token", "Authorization", "iban"),
    fc.stringMatching(/^[a-zA-Z0-9]{8,30}$/),
  ])(
    "the value of a sensitive key never appears in the output",
    (key, tail) => {
      const value = `v-${tail}`;
      const output = JSON.stringify(
        redact({ outer: [{ inner: { [key]: value } }] }, everything),
      );
      expect(output).not.toContain(value);
      expect(output).toContain("[REDACTED]");
    },
  );

  test.prop([
    fc.stringMatching(/^[a-z ]{0,20}$/),
    fc.stringMatching(/^[a-z ]{0,20}$/),
  ])("a secret env value never appears in the output", (before, after) => {
    const output = redact(`${before}s3cr3t-value-123${after}`, everything);
    expect(output).toBe(`${before}[REDACTED:BETTER_AUTH_SECRET]${after}`);
  });

  test.prop([
    fc.dictionary(
      fc.stringMatching(/^k[bdfghl]{1,8}$/),
      fc.oneof(fc.stringMatching(/^[a-z ]{0,40}$/), fc.integer(), fc.boolean()),
    ),
  ])("non-secret keys and values pass through unchanged", (record) => {
    expect(redact(record, everything)).toEqual(record);
  });

  test.prop([
    fc.record({
      text: fc.stringMatching(/^[a-z0-9@. :/_-]{0,60}$/),
      password: fc.stringMatching(/^[a-z0-9]{0,12}$/),
      iban: fc.stringMatching(/^[a-z0-9]{0,12}$/),
      nested: fc.record({
        mail: fc.stringMatching(/^[a-z0-9]{1,8}@[a-z]{2,6}\.[a-z]{2,3}$/),
        list: fc.array(fc.stringMatching(/^[a-z0-9@.]{0,20}$/), {
          maxLength: 5,
        }),
      }),
    }),
  ])("redacting twice equals redacting once", (value) => {
    const once = redact(value, everything);
    expect(redact(once, everything)).toEqual(once);
  });
});
