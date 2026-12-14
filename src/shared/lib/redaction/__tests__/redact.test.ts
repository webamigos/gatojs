import { describe, expect, it } from "vitest";
import { fc, test } from "@fast-check/vitest";
import {
  capEntryBytes,
  REDACTED,
  REDACTION_LIMITS,
  redact,
  secretValuesFromEnv,
} from "@/shared/lib/redaction/redact";

describe("constants", () => {
  it("expose the marker and the limits from the spec", () => {
    expect(REDACTED).toBe("[REDACTED]");
    expect(REDACTION_LIMITS).toEqual({
      maxDepth: 6,
      maxArrayItems: 50,
      maxStringLength: 2000,
      maxEntryBytes: 32768,
      maxObjectKeys: 100,
    });
  });
});

describe("redact keys", () => {
  it("redacts a sensitive key and keeps the rest", () => {
    expect(redact({ user: { apiKey: "k", name: "Ann" } })).toEqual({
      user: { apiKey: "[REDACTED]", name: "Ann" },
    });
  });

  it.each([
    "API_KEY",
    "api-key",
    "hashedKey",
    "sessionToken",
    "Authorization",
    "x_secret",
    "password",
    "cookie",
    "privateKey",
  ])("redacts the key %s", (key) => {
    expect(redact({ [key]: "value-1" })).toEqual({ [key]: "[REDACTED]" });
  });

  it.each(["keyboard", "name"])("keeps the key %s", (key) => {
    expect(redact({ [key]: "value-1" })).toEqual({ [key]: "value-1" });
  });

  it("redacts sensitive keys inside arrays of objects at depth", () => {
    expect(
      redact({
        rows: [
          { token: "t1", id: 1 },
          { nested: { password: "p", keep: true } },
        ],
      }),
    ).toEqual({
      rows: [
        { token: "[REDACTED]", id: 1 },
        { nested: { password: "[REDACTED]", keep: true } },
      ],
    });
  });

  it("replaces a whole object under a sensitive key", () => {
    expect(redact({ session: { id: "abc", user: "u" } })).toEqual({
      session: "[REDACTED]",
    });
  });
});

describe("redact JWT and URLs", () => {
  it("masks a three-segment token after Bearer", () => {
    expect(redact("Bearer eyJhbGciOi.eyJzdWIi.sig")).toBe(
      "Bearer [REDACTED:JWT]",
    );
  });

  it("masks a JWT inside text and nested values", () => {
    expect(redact({ log: ["got eyJhbGciOi.eyJzdWIi.sig today"] })).toEqual({
      log: ["got [REDACTED:JWT] today"],
    });
  });

  it("leaves a two-segment lookalike unchanged", () => {
    expect(redact("eyJa.eyJb")).toBe("eyJa.eyJb");
  });

  it("masks URL user info", () => {
    expect(redact("postgres://app:pw@localhost:5432/x")).toBe(
      "postgres://[REDACTED]@localhost:5432/x",
    );
  });

  it("leaves a URL without user info unchanged", () => {
    expect(redact("postgres://localhost:5432/x")).toBe(
      "postgres://localhost:5432/x",
    );
  });
});

describe("redact secret values", () => {
  const secretValues = new Map([["s3cr3t-value-123", "BETTER_AUTH_SECRET"]]);

  it("replaces a whole-string match", () => {
    expect(redact("s3cr3t-value-123", { secretValues })).toBe(
      "[REDACTED:BETTER_AUTH_SECRET]",
    );
  });

  it("replaces a nested string", () => {
    expect(
      redact({ a: { b: ["s3cr3t-value-123"] } }, { secretValues }),
    ).toEqual({ a: { b: ["[REDACTED:BETTER_AUTH_SECRET]"] } });
  });

  it("replaces the value inside a longer string", () => {
    expect(
      redact("request failed: s3cr3t-value-123 rejected", { secretValues }),
    ).toBe("request failed: [REDACTED:BETTER_AUTH_SECRET] rejected");
  });

  it("replaces every occurrence", () => {
    expect(
      redact("s3cr3t-value-123 and s3cr3t-value-123", { secretValues }),
    ).toBe("[REDACTED:BETTER_AUTH_SECRET] and [REDACTED:BETTER_AUTH_SECRET]");
  });

  it("leaves a string without the value unchanged", () => {
    expect(redact("nothing to see", { secretValues })).toBe("nothing to see");
  });

  it("does nothing without secret values", () => {
    expect(redact("s3cr3t-value-123")).toBe("s3cr3t-value-123");
  });

  it("matches the longest value first", () => {
    const values = new Map([
      ["abcd1234", "SHORT"],
      ["abcd1234wxyz", "LONG"],
    ]);
    expect(redact("abcd1234wxyz", { secretValues: values })).toBe(
      "[REDACTED:LONG]",
    );
    const reversed = new Map([
      ["abcd1234wxyz", "LONG"],
      ["abcd1234", "SHORT"],
    ]);
    expect(redact("abcd1234wxyz", { secretValues: reversed })).toBe(
      "[REDACTED:LONG]",
    );
  });

  it("never rescans an inserted marker", () => {
    const values = new Map([["REDACTED", "X"]]);
    expect(redact("REDACTED and REDACTED", { secretValues: values })).toBe(
      "[REDACTED:X] and [REDACTED:X]",
    );
  });

  it("redacts a secret before the length limit cuts it", () => {
    const values = new Map([["SECRETVALUE0123456789", "N"]]);
    const input = `${"a".repeat(1990)}SECRETVALUE0123456789`;
    expect(redact(input, { secretValues: values })).toBe(
      `${"a".repeat(1990)}[REDACTED:[TRUNCATED 2]`,
    );
  });
});

describe("redact edge cases", () => {
  it("redacts a secret value with regex metacharacters exactly", () => {
    const secretValues = new Map([["a.b+c(d)", "WEIRD"]]);
    expect(redact("x a.b+c(d) y", { secretValues })).toBe(
      "x [REDACTED:WEIRD] y",
    );
    expect(redact("x aXbbbc(d) y a.b+cd y", { secretValues })).toBe(
      "x aXbbbc(d) y a.b+cd y",
    );
  });

  it("does not redact anything for an empty secret value", () => {
    const secretValues = new Map([["", "EMPTY"]]);
    expect(redact("plain text", { secretValues })).toBe("plain text");
    expect(redact({ a: "" }, { secretValues })).toEqual({ a: "" });
  });

  it("redacts a shared non-circular reference in both places", () => {
    const shared = { password: "p-1", name: "n" };
    expect(redact({ a: shared, b: shared })).toEqual({
      a: { password: "[REDACTED]", name: "n" },
      b: { password: "[REDACTED]", name: "n" },
    });
  });

  it("turns an invalid Date into Invalid Date", () => {
    expect(redact(new Date("invalid"))).toBe("Invalid Date");
  });
});

describe("secretValuesFromEnv", () => {
  it("keeps sensitive variables and DATABASE_URL with values of 8 characters or more", () => {
    expect(
      secretValuesFromEnv({
        BETTER_AUTH_SECRET: "s3cr3t-value-123",
        DATABASE_URL: "postgres://u:p@localhost/db",
        APP_URL: "http://localhost:3000",
        API_KEY_PEPPER: "x",
      }),
    ).toEqual(
      new Map([
        ["s3cr3t-value-123", "BETTER_AUTH_SECRET"],
        ["postgres://u:p@localhost/db", "DATABASE_URL"],
      ]),
    );
  });

  it("uses 8 characters as the inclusive floor", () => {
    expect(
      secretValuesFromEnv({
        SESSION_COOKIE: "12345678",
        API_TOKEN: "1234567",
        MAIL_PASSWORD: undefined,
        FLAG: "true",
      }),
    ).toEqual(new Map([["12345678", "SESSION_COOKIE"]]));
  });

  it("returns an empty map for an empty environment", () => {
    expect(secretValuesFromEnv({})).toEqual(new Map());
  });
});

describe("redact limits", () => {
  it("cuts 60 array items to 50 plus a marker", () => {
    const input = Array.from({ length: 60 }, (_, index) => index);
    const output = redact(input) as unknown[];
    expect(output).toHaveLength(51);
    expect(output.slice(0, 50)).toEqual(input.slice(0, 50));
    expect(output[50]).toBe("[TRUNCATED 10]");
  });

  it("keeps 50 items whole", () => {
    const input = Array.from({ length: 50 }, (_, index) => index);
    expect(redact(input)).toEqual(input);
  });

  it("marks 51 items with one truncated", () => {
    const output = redact(Array.from({ length: 51 }, () => 0)) as unknown[];
    expect(output).toHaveLength(51);
    expect(output[50]).toBe("[TRUNCATED 1]");
  });

  it("cuts a 2005 character string to 2000 plus a marker", () => {
    expect(redact("y".repeat(2005))).toBe(`${"y".repeat(2000)}[TRUNCATED 5]`);
  });

  it("keeps a 2000 character string whole", () => {
    expect(redact("y".repeat(2000))).toBe("y".repeat(2000));
  });

  it("replaces values deeper than six levels", () => {
    expect(
      redact({ a: { b: { c: { d: { e: { f: { g: { h: 1 } } } } } } } }),
    ).toEqual({ a: { b: { c: { d: { e: { f: { g: "[MAX_DEPTH]" } } } } } } });
  });

  it("keeps six levels of nesting", () => {
    expect(redact({ a: { b: { c: { d: { e: { f: 1 } } } } } })).toEqual({
      a: { b: { c: { d: { e: { f: 1 } } } } },
    });
  });
});

describe("redact value types", () => {
  it("turns a Date into its ISO string", () => {
    expect(redact({ at: new Date("2024-01-02T03:04:05.000Z") })).toEqual({
      at: "2024-01-02T03:04:05.000Z",
    });
  });

  it("turns a bigint into its decimal string", () => {
    expect(redact({ n: BigInt("12345678901234567890") })).toEqual({
      n: "12345678901234567890",
    });
  });

  it("turns an Error into name and message", () => {
    expect(redact(new TypeError("boom"))).toEqual({
      name: "TypeError",
      message: "boom",
    });
  });

  it("turns a function into a marker", () => {
    expect(redact({ fn: () => 1 })).toEqual({ fn: "[Function]" });
  });

  it("marks a circular reference", () => {
    const loop: Record<string, unknown> = { id: 1 };
    loop.self = loop;
    expect(redact(loop)).toEqual({ id: 1, self: "[Circular]" });
  });

  it("turns a Map into an object and a Set into an array", () => {
    expect(redact({ m: new Map([["k", 1]]), s: new Set([1, 2]) })).toEqual({
      m: { k: 1 },
      s: [1, 2],
    });
  });

  it("passes primitives through", () => {
    expect(redact(null)).toBeNull();
    expect(redact(5)).toBe(5);
    expect(redact(true)).toBe(true);
    expect(redact("plain")).toBe("plain");
  });

  it("does not mutate its input", () => {
    const input = {
      password: "p-1",
      list: Array.from({ length: 60 }, () => 1),
      text: "z".repeat(2005),
      nested: { token: "t" },
    };
    redact(input, { secretValues: new Map([["zzzzzzzz", "Z"]]) });
    expect(input.password).toBe("p-1");
    expect(input.list).toHaveLength(60);
    expect(input.text).toHaveLength(2005);
    expect(input.nested).toEqual({ token: "t" });
  });

  it("returns a copy, not the same object", () => {
    const input = { a: { b: 1 } };
    const output = redact(input) as { a: { b: number } };
    expect(output).not.toBe(input);
    expect(output.a).not.toBe(input.a);
  });

  it("returns output that survives JSON round trip", () => {
    const output = redact({
      at: new Date("2024-01-02T03:04:05.000Z"),
      n: BigInt(1),
      e: new Error("x"),
    });
    expect(JSON.parse(JSON.stringify(output))).toEqual(output);
  });
});

describe("capEntryBytes", () => {
  it("returns undefined for undefined", () => {
    expect(capEntryBytes(undefined)).toBeUndefined();
  });

  it("truncates a value above the byte limit", () => {
    expect(capEntryBytes({ text: "x".repeat(40000) })).toBe("[TRUNCATED]");
  });

  it("returns a small value as is", () => {
    expect(capEntryBytes({ text: "x".repeat(90) })).toEqual({
      text: "x".repeat(90),
    });
  });

  it("counts UTF-8 bytes, not UTF-16 units", () => {
    expect(capEntryBytes({ text: "漢".repeat(12000) })).toBe("[TRUNCATED]");
  });

  it("keeps multibyte text under the byte limit", () => {
    expect(capEntryBytes({ text: "漢".repeat(10000) })).toEqual({
      text: "漢".repeat(10000),
    });
  });

  it("keeps a value of exactly 32768 bytes", () => {
    expect(capEntryBytes({ t: "x".repeat(32760) })).toEqual({
      t: "x".repeat(32760),
    });
  });

  it("truncates a value of 32769 bytes", () => {
    expect(capEntryBytes({ t: "x".repeat(32761) })).toBe("[TRUNCATED]");
  });
});

const safeText = fc.stringMatching(/^[a-z ]{0,12}$/);
const safeKey = fc.constantFrom("name", "title", "count", "keyboard", "note");

const plainValue = fc.letrec<{ value: unknown }>((tie) => ({
  value: fc.oneof(
    { depthSize: "small", maxDepth: 2 },
    safeText,
    fc.integer({ min: -1000, max: 1000 }),
    fc.boolean(),
    fc.constant(null),
    fc.array(tie("value"), { maxLength: 4 }),
    fc.dictionary(safeKey, tie("value"), { maxKeys: 4 }),
  ),
})).value;

const sensitiveKey = fc.constantFrom(
  "password",
  "API_KEY",
  "api-key",
  "hashedKey",
  "sessionToken",
  "Authorization",
  "x_secret",
  "privateKey",
  "cookie",
);

const uniqueSecret = fc
  .stringMatching(/^[A-Z0-9]{8,20}$/)
  .map((suffix) => `Q9#${suffix}`);

function wrapAtPath(path: string[], leaf: unknown): unknown {
  return path.reduceRight<unknown>((inner, key) => ({ [key]: inner }), leaf);
}

describe("redact properties", () => {
  test.prop([
    plainValue,
    sensitiveKey,
    uniqueSecret,
    fc.array(safeKey, { maxLength: 3 }),
  ])(
    "a sensitive key at any depth is redacted and its value appears nowhere",
    (other, key, secret, path) => {
      const input = wrapAtPath(path, { [key]: secret, other });
      const output = redact(input);
      const holder = path.reduce<Record<string, unknown>>(
        (node, step) => node[step] as Record<string, unknown>,
        output as Record<string, unknown>,
      );
      expect(holder[key]).toBe("[REDACTED]");
      expect(holder.other).toEqual(other);
      expect(JSON.stringify(output)).not.toContain(secret);
    },
  );

  test.prop([plainValue, sensitiveKey, uniqueSecret])(
    "a sensitive key inside an array of objects is redacted",
    (other, key, secret) => {
      const output = redact({ rows: [{ other }, { [key]: secret }] }) as {
        rows: Record<string, unknown>[];
      };
      expect(output.rows[1][key]).toBe("[REDACTED]");
      expect(output.rows[0].other).toEqual(other);
      expect(JSON.stringify(output)).not.toContain(secret);
    },
  );

  test.prop([plainValue, sensitiveKey, uniqueSecret])(
    "redacting twice equals redacting once inside the limits",
    (other, key, secret) => {
      const input = { other, [key]: secret, list: [{ [key]: secret }] };
      const once = redact(input);
      expect(redact(once)).toEqual(once);
    },
  );

  test.prop([plainValue])(
    "redacting twice equals redacting once for plain values",
    (value) => {
      const once = redact(value);
      expect(redact(once)).toEqual(once);
    },
  );

  test.prop([plainValue])(
    "plain values without sensitive keys come back equal",
    (value) => {
      expect(redact(value)).toEqual(value);
    },
  );
});
