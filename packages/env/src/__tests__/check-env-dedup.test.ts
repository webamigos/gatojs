import { describe, expect, it } from "vitest";
import { z } from "zod";
import { checkEnv } from "../index";

const core = {
  DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/wa",
  BETTER_AUTH_SECRET: "s".repeat(32),
  APP_URL: "http://localhost:3000",
  EMAIL_FROM: "Gato Project <noreply@example.com>",
};

function rejecting(name: string, message: string) {
  return z.object({
    [name]: z.string().refine(() => false, message),
  });
}

describe("checkEnv issue deduplication", () => {
  it("reports an identical name and message from two schemas once", () => {
    const result = checkEnv({ ...core, FOO: "x" }, [
      rejecting("FOO", "is bad"),
      rejecting("FOO", "is bad"),
    ]);

    expect(result).toEqual({
      ok: false,
      issues: [{ name: "FOO", message: "is bad" }],
    });
  });

  it("keeps two different messages for the same name", () => {
    const result = checkEnv({ ...core, FOO: "x" }, [
      rejecting("FOO", "is bad"),
      rejecting("FOO", "is also bad"),
    ]);

    expect(result).toEqual({
      ok: false,
      issues: [
        { name: "FOO", message: "is bad" },
        { name: "FOO", message: "is also bad" },
      ],
    });
  });

  it("keeps the same message for two different names", () => {
    const result = checkEnv({ ...core, FOO: "x", BAR: "y" }, [
      rejecting("FOO", "is bad"),
      rejecting("BAR", "is bad"),
    ]);

    expect(result).toEqual({
      ok: false,
      issues: [
        { name: "FOO", message: "is bad" },
        { name: "BAR", message: "is bad" },
      ],
    });
  });

  it("reports a core issue and a module issue of the same name and message once", () => {
    const result = checkEnv({ ...core, APP_URL: "ftp://x" }, [
      z.object({ APP_URL: z.string().refine(() => false, "Invalid URL") }),
    ]);

    expect(result.ok).toBe(false);
    const issues = result.ok ? [] : result.issues;
    const keys = issues.map((issue) => `${issue.name}:${issue.message}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
