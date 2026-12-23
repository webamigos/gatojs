import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "@fast-check/vitest";
import fc from "fast-check";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockPrisma, authOptions } = vi.hoisted(() => ({
  mockPrisma: { user: { findUnique: vi.fn() }, $transaction: vi.fn() },
  authOptions: { secondaryStorage: undefined as unknown },
}));

vi.mock("@/shared/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("@/shared/lib/auth", () => ({ auth: { options: authOptions } }));
vi.mock("@/shared/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

import {
  AdminResetTwoFactorError,
  adminResetTwoFactor,
  parseAdminResetTwoFactorArgs,
} from "../lib/admin-reset-two-factor";

const ANNA = { id: "u1", email: "anna@example.com", role: "user" };

beforeEach(() => {
  mockPrisma.user.findUnique.mockReset();
  mockPrisma.$transaction.mockReset();
  authOptions.secondaryStorage = undefined;
});

describe("parseAdminResetTwoFactorArgs", () => {
  it("reads the email and leaves yes off", () => {
    expect(
      parseAdminResetTwoFactorArgs(["--email", "anna@example.com"]),
    ).toEqual({ email: "anna@example.com", yes: false });
  });

  it("reads --yes", () => {
    expect(
      parseAdminResetTwoFactorArgs(["--email", "anna@example.com", "--yes"]),
    ).toEqual({ email: "anna@example.com", yes: true });
  });

  it.each([[["--yes"]], [["--email", ""]], [[]]])(
    "refuses %j without an address",
    (argv) => {
      expect(() => parseAdminResetTwoFactorArgs(argv)).toThrow("Pass --email");
    },
  );

  it("refuses an unknown option", () => {
    expect(() =>
      parseAdminResetTwoFactorArgs(["--email", "anna@example.com", "--all"]),
    ).toThrow("--all");
  });

  test.prop([fc.emailAddress()])(
    "returns the address unchanged and never turns yes on by itself",
    (email) => {
      fc.pre(!email.startsWith("-"));
      expect(parseAdminResetTwoFactorArgs(["--email", email])).toEqual({
        email,
        yes: false,
      });
    },
  );
});

describe("adminResetTwoFactor before any write", () => {
  it("does not ask about an unknown address and names it", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(null);
    const confirm = vi.fn(async () => true);

    const error = await adminResetTwoFactor({
      email: "x@example.com",
      yes: false,
      confirm,
    }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AdminResetTwoFactorError);
    expect(error).toMatchObject({
      name: "AdminResetTwoFactorError",
      message: "No user with email x@example.com",
    });
    expect(confirm).not.toHaveBeenCalled();
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it("asks once, names the address and writes nothing when declined", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(ANNA);
    const questions: string[] = [];

    await expect(
      adminResetTwoFactor({
        email: "anna@example.com",
        yes: false,
        confirm: async (question) => {
          questions.push(question);
          return false;
        },
      }),
    ).rejects.toThrow("Aborted");

    expect(questions).toHaveLength(1);
    expect(questions[0]).toContain("anna@example.com");
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it("refuses a project whose sessions are in a secondary storage", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(ANNA);
    authOptions.secondaryStorage = { get: vi.fn(), set: vi.fn() };

    const error = await adminResetTwoFactor({
      email: "anna@example.com",
      yes: true,
      confirm: async () => false,
    }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AdminResetTwoFactorError);
    expect((error as Error).message).toContain(
      "Secondary storage keeps sessions",
    );
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });
});

describe("package.json", () => {
  it("runs the script as admin:reset-two-factor", () => {
    const { scripts } = JSON.parse(
      readFileSync(path.resolve(import.meta.dirname, "../../package.json"), {
        encoding: "utf8",
      }),
    ) as { scripts: Record<string, string> };

    expect(scripts["admin:reset-two-factor"]).toBe(
      "tsx scripts/admin-reset-two-factor.ts",
    );
  });
});
