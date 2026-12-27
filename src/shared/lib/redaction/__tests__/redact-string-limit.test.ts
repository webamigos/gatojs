import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { redact } from "../redact";

const LIMIT = { maxStringLength: 24_000 };

describe("redact with a larger limit for strings", () => {
  it("keeps 2,913 characters whole and without the option cuts them at 2,000", () => {
    const html = "h".repeat(2913);

    expect(redact(html, LIMIT)).toBe(html);
    expect(redact(html)).toBe(`${"h".repeat(2000)}[TRUNCATED 913]`);
  });

  it("keeps exactly 24,000 characters and cuts the one after them", () => {
    expect(redact("h".repeat(24_000), LIMIT)).toBe("h".repeat(24_000));
    expect(redact("h".repeat(24_001), LIMIT)).toBe(
      `${"h".repeat(24_000)}[TRUNCATED 1]`,
    );
  });

  it("applies to strings inside an object", () => {
    expect(redact({ html: "h".repeat(24_003) }, LIMIT)).toEqual({
      html: `${"h".repeat(24_000)}[TRUNCATED 3]`,
    });
  });

  it("hides links, tokens, addresses and secret values far past 2,000 characters", () => {
    const html = [
      "x".repeat(20_000),
      "https://app.example.com/reset-password/tok-reset-1",
      "https://app.example.com/a?token=tok-query-2",
      "Bearer tok-bearer-3",
      "anna@example.com",
      "env-secret-value-4",
    ].join(" ");

    const output = String(
      redact(html, {
        ...LIMIT,
        maskEmails: true,
        secretValues: new Map([["env-secret-value-4", "MY_SECRET"]]),
      }),
    );

    expect(output.slice(20_000)).toBe(
      " https://app.example.com/reset-password/[REDACTED] https://app.example.com/a?token=[REDACTED] Bearer [REDACTED] an**@example.com [REDACTED:MY_SECRET]",
    );
  });

  it("hides a secret value that crosses the cut at 24,000", () => {
    const secret = "crossing-secret-value-0123456789";

    const output = String(
      redact(`${"x".repeat(23_990)}${secret}`, {
        ...LIMIT,
        secretValues: new Map([[secret, "KEY"]]),
      }),
    );

    expect(output).toBe(`${"x".repeat(23_990)}[REDACTED:[TRUNCATED 4]`);
  });

  it("hides a reset link that crosses the cut at 24,000", () => {
    const output = String(
      redact(
        `${"x".repeat(23_970)}/reset-password/tok-crossing-0123456789`,
        LIMIT,
      ),
    );

    expect(output).not.toContain("tok-");
    expect(output.startsWith("x".repeat(23_970))).toBe(true);
  });

  test.prop([
    fc.integer({ min: 1, max: 5000 }),
    fc.integer({ min: 0, max: 5000 }),
  ])("keeps the chosen number of characters and never more", (max, length) => {
    const output = String(redact("a".repeat(length), { maxStringLength: max }));

    expect(output.replace(/\[TRUNCATED \d+\]$/, "").length).toBe(
      Math.min(max, length),
    );
    expect(output.endsWith("]")).toBe(length > max);
  });
});
