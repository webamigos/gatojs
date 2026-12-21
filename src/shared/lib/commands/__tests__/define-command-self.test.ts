// @vitest-environment node
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { CommandError, defineCommand } from "../define-command";

function selfDefinition(extra: Record<string, unknown> = {}) {
  return {
    key: "account.x",
    module: "account",
    access: "self",
    blockedWhenImpersonating: false,
    input: z.object({ name: z.string() }),
    failureCode: "account.name-save-failed",
    run: async () => ({ success: true }),
    ...extra,
  };
}

function define(definition: Record<string, unknown>) {
  return defineCommand(definition as never) as Record<string, unknown>;
}

function thrown(definition: Record<string, unknown>): Error {
  try {
    define(definition);
  } catch (error) {
    return error as Error;
  }
  throw new Error("expected defineCommand to throw");
}

const scoped = () => z.string().meta({ organizationScoped: true });

describe("defineCommand: a self command", () => {
  it.each([[true], [false]])(
    "is accepted and frozen with blockedWhenImpersonating %j",
    (blockedWhenImpersonating) => {
      const command = define(selfDefinition({ blockedWhenImpersonating }));

      expect(Object.isFrozen(command)).toBe(true);
      expect(command.access).toBe("self");
      expect(command.blockedWhenImpersonating).toBe(blockedWhenImpersonating);
    },
  );

  it("must not declare a permission", () => {
    const error = thrown(selfDefinition({ permission: "account.edit" }));

    expect(error).toBeInstanceOf(CommandError);
    expect(error.message).toBe(
      "self command account.x must not declare a permission",
    );
  });

  it.each([
    ["required", z.string()],
    ["optional", z.string().optional()],
    ["marked", scoped()],
  ])("must not take organizationId, %s", (_case, organizationId) => {
    const error = thrown(
      selfDefinition({ input: z.object({ organizationId }) }),
    );

    expect(error).toBeInstanceOf(CommandError);
    expect(error.message).toBe(
      "self command account.x must not take organizationId",
    );
  });

  it.each([
    ["marked", scoped()],
    ["optional marked", scoped().optional()],
    ["nullable marked", scoped().nullable()],
    ["piped marked", scoped().pipe(z.string())],
  ])("must not take an organization-scoped field, %s", (_case, teamId) => {
    const error = thrown(
      selfDefinition({ input: z.object({ name: z.string(), teamId }) }),
    );

    expect(error).toBeInstanceOf(CommandError);
    expect(error.message).toBe(
      "self command account.x must not take an organization-scoped field: teamId",
    );
  });

  it("must set blockedWhenImpersonating", () => {
    const { blockedWhenImpersonating, ...definition } = selfDefinition();
    const error = thrown(definition);

    expect(blockedWhenImpersonating).toBe(false);
    expect(error).toBeInstanceOf(CommandError);
    expect(error.message).toBe(
      "self command account.x must set blockedWhenImpersonating",
    );
  });

  it("must not set blockedWhenImpersonating to undefined", () => {
    const error = thrown(
      selfDefinition({ blockedWhenImpersonating: undefined }),
    );

    expect(error).toBeInstanceOf(CommandError);
    expect(error.message).toBe(
      "self command account.x must set blockedWhenImpersonating",
    );
  });
});

describe("defineCommand: the self rules stop at self commands", () => {
  it.each([["member"], ["module"], ["global-admin"]])(
    "a %s command keeps its permission, its organization fields and an optional impersonation flag",
    (access) => {
      const command = define({
        key: "account.x",
        module: "account",
        access,
        permission: "account.edit",
        input: z.object({ organizationId: z.string(), teamId: scoped() }),
        failureCode: "account.name-save-failed",
        run: async () => ({ success: true }),
      });

      expect(command.permission).toBe("account.edit");
      expect(command.blockedWhenImpersonating).toBeUndefined();
    },
  );
});
