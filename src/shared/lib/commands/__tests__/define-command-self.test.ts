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

const owned = () => z.object({ organizationId: z.string() });

interface TreeNode {
  label: string;
  children: TreeNode[];
}

const tree: z.ZodType<TreeNode> = z.lazy(() =>
  z.object({ label: z.string(), children: z.array(tree) }),
);

interface OwnedNode {
  children: OwnedNode[];
  organizationId: string;
}

const ownedTree: z.ZodType<OwnedNode> = z.lazy(() =>
  z.object({ children: z.array(ownedTree), organizationId: z.string() }),
);

const NESTED_ORGANIZATION_ID: [string, z.ZodType][] = [
  ["a nested object", owned()],
  ["an object two levels down", z.object({ inner: owned() })],
  [
    "an optional key of a nested object",
    z.object({ organizationId: z.string().optional() }),
  ],
  ["an array item", z.array(owned())],
  ["a tuple item", z.tuple([z.string(), owned()])],
  ["a tuple rest item", z.tuple([z.string()], owned())],
  ["the first union member", z.union([owned(), z.string()])],
  ["the last union member", z.union([z.string(), owned()])],
  [
    "a discriminated union member",
    z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("own") }),
      z.object({ kind: z.literal("team"), organizationId: z.string() }),
    ]),
  ],
  [
    "the left side of an intersection",
    z.intersection(owned(), z.object({ label: z.string() })),
  ],
  [
    "the right side of an intersection",
    z.intersection(z.object({ label: z.string() }), owned()),
  ],
  ["a record value", z.record(z.string(), owned())],
  ["an optional object", owned().optional()],
  ["a nullable object", owned().nullable()],
  ["an object with a default", owned().default({ organizationId: "org-1" })],
  ["a readonly object", owned().readonly()],
  ["a transformed object", owned().transform((value) => value)],
  ["the input of a pipe", owned().pipe(z.any())],
  ["the output of a pipe", z.any().pipe(owned())],
  ["a preprocessed object", z.preprocess((value) => value, owned())],
  ["a lazy object", z.lazy(() => owned())],
  ["a recursive object", ownedTree],
  [
    "a mix of wrappers",
    z.array(z.union([z.null(), owned().optional()])).nullable(),
  ],
];

const LOOSE_ROOTS: [string, z.ZodType][] = [
  ["z.looseObject", z.looseObject({ name: z.string() })],
  ["loose()", z.object({ name: z.string() }).loose()],
  [
    "a catchall of unknown",
    z.object({ name: z.string() }).catchall(z.unknown()),
  ],
  [
    "a catchall of strings",
    z.object({ name: z.string() }).catchall(z.string()),
  ],
];

describe("defineCommand: organizationId deep in a self command's input", () => {
  it.each(NESTED_ORGANIZATION_ID)("is refused in %s", (_case, details) => {
    const error = thrown(
      selfDefinition({ input: z.object({ name: z.string(), details }) }),
    );

    expect(error).toBeInstanceOf(CommandError);
    expect(error.message).toBe(
      "self command account.x must not take organizationId",
    );
  });

  it.each([
    ["a nested object", z.object({ label: z.string() })],
    ["an array of objects", z.array(z.object({ label: z.string() }))],
    ["a union", z.union([z.string(), z.object({ label: z.string() })])],
    ["a transformed object", z.object({ a: z.string() }).transform(String)],
    ["a record", z.record(z.string(), z.number())],
    ["a recursive schema", tree],
    ["a similar key", z.object({ organizationIdentifier: z.string() })],
    ["organizationId as a value", z.enum(["organizationId", "name"])],
  ])("a schema without that key is accepted: %s", (_case, details) => {
    const command = define(
      selfDefinition({ input: z.object({ name: z.string(), details }) }),
    );

    expect(command.key).toBe("account.x");
  });
});

describe("defineCommand: unknown keys in a self command's input", () => {
  it.each(LOOSE_ROOTS)("%s is refused", (_case, input) => {
    const error = thrown(selfDefinition({ input }));

    expect(error).toBeInstanceOf(CommandError);
    expect(error.message).toBe(
      "self command account.x must not let unknown input keys through",
    );
  });

  it.each([
    ["z.object", z.object({ name: z.string() })],
    ["z.strictObject", z.strictObject({ name: z.string() })],
    ["an empty object", z.object({})],
  ])("%s is accepted", (_case, input) => {
    expect(define(selfDefinition({ input })).key).toBe("account.x");
  });
});

describe("defineCommand: organization commands keep the inputs refused for self commands", () => {
  const defineFor = (access: string, input: z.ZodType) =>
    define({
      key: "account.x",
      module: "account",
      access,
      input,
      failureCode: "account.name-save-failed",
      run: async () => ({ success: true }),
    });

  it.each(NESTED_ORGANIZATION_ID)("organizationId in %s", (_case, details) => {
    expect(defineFor("member", z.object({ details })).access).toBe("member");
  });

  it.each(LOOSE_ROOTS)("%s", (_case, input) => {
    expect(defineFor("global-admin", input).access).toBe("global-admin");
  });
});
