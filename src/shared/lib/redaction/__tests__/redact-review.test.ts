import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { REDACTION_LIMITS, redact } from "../redact";

const SECRET = "SECRETVALUE0123456789";
const MAX_MILLISECONDS = 200;

function elapsedFor(run: () => unknown): number {
  const start = performance.now();
  run();
  return performance.now() - start;
}

describe("redact: linear time on long input", () => {
  it.each([
    ["a", 100000],
    ["a.", 50000],
    ["a@", 50000],
  ])("redacts %s repeated into a long string quickly", (unit, times) => {
    const input = unit.repeat(times);
    const secretValues = new Map([[SECRET, "N"]]);
    let output: unknown;

    const elapsed = elapsedFor(() => {
      output = redact(input, { maskEmails: true, secretValues });
    });

    expect(elapsed).toBeLessThan(MAX_MILLISECONDS);
    expect(String(output)).toContain("[TRUNCATED ");
    expect(String(output).length).toBeLessThan(2100);
  });

  it("keeps the first 2000 characters and a marker for a long run of a", () => {
    const output = redact("a".repeat(100000), { maskEmails: true });

    expect(String(output).startsWith(`${"a".repeat(2000)}[TRUNCATED `)).toBe(
      true,
    );
  });

  it("never lets a secret right after the cut position into the output", () => {
    const secretValues = new Map([[SECRET, "N"]]);
    const output = String(
      redact(`${"a".repeat(2000)}${SECRET}`, { secretValues }),
    );

    expect(output).not.toContain(SECRET);
    expect(output.startsWith(`${"a".repeat(2000)}[TRUNCATED `)).toBe(true);
  });

  it("never lets a secret far beyond the cut position into the output", () => {
    const secretValues = new Map([[SECRET, "N"]]);
    const output = String(
      redact(`${"a".repeat(30000)}${SECRET}${"b".repeat(30000)}`, {
        secretValues,
        maskEmails: true,
      }),
    );

    expect(output).not.toContain(SECRET);
    expect(output.length).toBeLessThan(2100);
  });

  it("still masks an email inside the kept part of a long string", () => {
    const output = String(
      redact(`john.doe@example.com ${"a".repeat(100000)}`, {
        maskEmails: true,
      }),
    );

    expect(output.startsWith("jo******@example.com a")).toBe(true);
  });

  it("keeps a short string without an at sign as is when emails are masked", () => {
    expect(redact("plain text. more", { maskEmails: true })).toBe(
      "plain text. more",
    );
  });
});

describe("redact: object and binary caps", () => {
  it("keeps 100 keys of a 300000 key object plus a truncated marker", () => {
    const input: Record<string, number> = {};
    for (let index = 0; index < 300000; index += 1) {
      input[`k${index}`] = index;
    }

    const output = redact(input) as Record<string, unknown>;
    const keys = Object.keys(output);

    expect(REDACTION_LIMITS.maxObjectKeys).toBe(100);
    expect(keys).toHaveLength(101);
    expect(keys.slice(0, 3)).toEqual(["k0", "k1", "k2"]);
    expect(output.k99).toBe(99);
    expect(output.k100).toBeUndefined();
    expect(output["[TRUNCATED]"]).toBe(299900);
  });

  it("keeps an object of exactly 100 keys whole", () => {
    const input = Object.fromEntries(
      Array.from({ length: 100 }, (_, index) => [`k${index}`, index]),
    );

    expect(redact(input)).toEqual(input);
  });

  it("marks an object of 101 keys with one truncated", () => {
    const input = Object.fromEntries(
      Array.from({ length: 101 }, (_, index) => [`k${index}`, index]),
    );

    const output = redact(input) as Record<string, unknown>;

    expect(Object.keys(output)).toHaveLength(101);
    expect(output["[TRUNCATED]"]).toBe(1);
  });

  it("caps a Map the same way", () => {
    const input = new Map(
      Array.from({ length: 150 }, (_, index): [string, number] => [
        `k${index}`,
        index,
      ]),
    );

    const output = redact(input) as Record<string, unknown>;

    expect(Object.keys(output)).toHaveLength(101);
    expect(output["[TRUNCATED]"]).toBe(50);
  });

  it("does not cap before redacting the sensitive keys it keeps", () => {
    const output = redact({ password: "p-1", name: "n" });

    expect(output).toEqual({ password: "[REDACTED]", name: "n" });
  });

  it("renders a Buffer as a byte count", () => {
    expect(redact(Buffer.from("abcdef"))).toBe("[Binary 6 bytes]");
  });

  it("renders a Uint8Array as a byte count", () => {
    expect(redact(new Uint8Array(1000000))).toBe("[Binary 1000000 bytes]");
  });

  it("renders an empty Uint8Array as zero bytes", () => {
    expect(redact(new Uint8Array(0))).toBe("[Binary 0 bytes]");
  });

  it("renders binary values nested in an object", () => {
    expect(redact({ file: Buffer.from("xy"), n: 1 })).toEqual({
      file: "[Binary 2 bytes]",
      n: 1,
    });
  });
});

describe("redact: secret shapes", () => {
  it.each([
    [
      "Authorization failed for Bearer abcDEF123-xyz_.~+/=",
      "Authorization failed for Bearer [REDACTED]",
    ],
    ["header Bearer opaque0token1value done", "header Bearer [REDACTED] done"],
    [
      "a=1; better-auth.session_token=abc123.def456; b=2",
      "a=1; better-auth.session_token=[REDACTED]; b=2",
    ],
    ["GET /cb?token=abc123def&page=2", "GET /cb?token=[REDACTED]&page=2"],
    ["GET /x?page=2&api_key=abc123def", "GET /x?page=2&api_key=[REDACTED]"],
    ["GET /x?access_token=abc123def&b=1", "GET /x?access_token=[REDACTED]&b=1"],
    ["GET /x?secret=abc123def", "GET /x?secret=[REDACTED]"],
    ["GET /x?a=1&password=hunter22x", "GET /x?a=1&password=[REDACTED]"],
    [
      "host=db port=5432 password=hunter2x dbname=app",
      "host=db port=5432 password=[REDACTED] dbname=app",
    ],
  ])("redacts the value in %s", (input, expected) => {
    expect(redact(input)).toBe(expected);
  });

  it.each([
    "token count: 5",
    "keyboard=en",
    "monkey=banana",
    "GET /x?page=2&sort=asc",
  ])("leaves %s as it is", (input) => {
    expect(redact(input)).toBe(input);
  });

  it("masks an email used as an object key", () => {
    expect(redact({ "john.doe@example.com": 1 }, { maskEmails: true })).toEqual(
      { "jo******@example.com": 1 },
    );
  });

  it("keeps an email key when emails are not masked", () => {
    expect(redact({ "john.doe@example.com": 1 })).toEqual({
      "john.doe@example.com": 1,
    });
  });

  it("masks an email key inside a nested object and still redacts sensitive keys", () => {
    expect(
      redact(
        { users: { "john.doe@example.com": { password: "p-1" } } },
        { maskEmails: true },
      ),
    ).toEqual({
      users: { "jo******@example.com": { password: "[REDACTED]" } },
    });
  });

  const fragments = [
    "Bearer abc123tokenvalue",
    "a=1; better-auth.session_token=abc123",
    "?token=abc123&x=1",
    "&api_key=abc123",
    "access_token=abc123",
    "secret=abc123",
    "password=abc123",
    "host=db password=hunter2x dbname=app",
    "token count: 5",
    "keyboard=en",
    "john.doe@example.com",
    "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2ln",
    "plain",
  ];

  test.prop(
    [fc.array(fc.constantFrom(...fragments), { minLength: 1, maxLength: 6 })],
    { numRuns: 200 },
  )("redacting twice equals redacting once", (parts) => {
    const options = { maskEmails: true };
    const once = redact(parts.join(" "), options);

    expect(redact(once, options)).toEqual(once);
  });

  test.prop([fc.constantFrom(...fragments)])(
    "a secret value in a fragment never survives",
    (fragment) => {
      const output = String(redact(fragment, { maskEmails: true }));

      expect(output).not.toContain("abc123");
      expect(output).not.toContain("hunter2x");
    },
  );
});

describe("redact: scan window", () => {
  const secretValues = new Map([[SECRET, "N"]]);

  it("counts everything after 2000 characters in the truncated marker", () => {
    expect(redact("a".repeat(5000))).toBe(
      `${"a".repeat(2000)}[TRUNCATED 3000]`,
    );
  });

  it("redacts a secret that ends exactly at the scan window edge", () => {
    const input = `${"a".repeat(2512)}${SECRET}${"b".repeat(467)}`;

    expect(redact(input, { secretValues })).toBe(
      `${"a".repeat(2000)}[TRUNCATED 991]`,
    );
  });

  it("does not scan a secret that ends one character past the window", () => {
    const input = `${"a".repeat(2513)}${SECRET}${"b".repeat(466)}`;

    expect(redact(input, { secretValues })).toBe(
      `${"a".repeat(2000)}[TRUNCATED 1000]`,
    );
  });

  it("redacts a secret that starts just before the cut", () => {
    const input = `${"a".repeat(1990)}${SECRET}`;

    expect(redact(input, { secretValues })).toBe(
      `${"a".repeat(1990)}[REDACTED:[TRUNCATED 2]`,
    );
  });
});

describe("redact: email anchor", () => {
  it.each([
    "user@ not-a-domain",
    "a@b",
    "user@localhost",
    "mail me @ home. ok",
    "user@",
  ])("leaves %s unmasked", (input) => {
    expect(redact(input, { maskEmails: true })).toBe(input);
  });

  it("masks an address next to text that is not a domain", () => {
    expect(
      redact("user@ x and john.doe@example.com", { maskEmails: true }),
    ).toBe("user@ x and jo******@example.com");
  });
});
