import { describe, expect, expectTypeOf, it } from "vitest";
import { z } from "zod";
import type { UserRole } from "@/shared/lib/auth/roles";
import type { SelfContext } from "@/shared/lib/auth/self-context";
import { defineCommand, defineCommandHooks } from "../define-command";

const INPUT = z.object({ name: z.string() });

function selfCommands() {
  const undecided = {
    key: "account.x",
    module: "account",
    access: "self" as const,
    input: INPUT,
    failureCode: "account.name-save-failed",
    run: async (input: { name: string }, context: SelfContext) => ({
      success: true,
      data: { name: input.name, userId: context.userId },
    }),
  };
  return {
    decided: () =>
      defineCommand({ ...undecided, blockedWhenImpersonating: false }),
    undecided: () =>
      // @ts-expect-error a self command decides about impersonation
      defineCommand(undecided),
    inferred: () =>
      defineCommand({
        key: "account.x",
        module: "account",
        access: "self",
        blockedWhenImpersonating: true,
        input: INPUT,
        failureCode: "account.name-save-failed",
        events: ["account.profile-updated"],
        run: async (input, context, emit) => {
          expectTypeOf(input.name).toEqualTypeOf<string>();
          expectTypeOf(context.scope).toEqualTypeOf<"self">();
          expectTypeOf(context.impersonatedBy).toEqualTypeOf<string | null>();
          emit("account.profile-updated", {
            userId: context.userId,
            fields: ["name"],
          });
          // @ts-expect-error a self context has no organization
          void context.organizationId;
          return { success: true };
        },
      }),
    organization: () =>
      defineCommand({
        key: "account.y",
        module: "account",
        access: "member",
        input: INPUT,
        failureCode: "account.name-save-failed",
        run: async (_input, context) => {
          expectTypeOf(context.organizationId).toEqualTypeOf<string>();
          return { success: true };
        },
      }),
  };
}

function selfCommandEvents() {
  const definition = {
    key: "account.x",
    module: "account",
    access: "self" as const,
    blockedWhenImpersonating: false,
    input: INPUT,
    failureCode: "account.name-save-failed",
    run: async () => ({ success: true }),
  };
  const user = {
    ...definition,
    events: ["account.profile-updated", "users.role-changed"] as const,
  };
  const organization = {
    ...definition,
    events: ["organizations.timezone-changed"] as const,
  };
  const organizationWithUserId = {
    ...definition,
    events: ["auth.signed-up"] as const,
  };
  const mixed = {
    ...definition,
    events: [
      "account.profile-updated",
      "organizations.timezone-changed",
    ] as const,
  };
  return {
    user: () => defineCommand(user),
    organization: () =>
      // @ts-expect-error a self command declares only user events
      defineCommand(organization),
    organizationWithUserId: () =>
      // @ts-expect-error an organization event that names a user is not a user event
      defineCommand(organizationWithUserId),
    mixed: () =>
      // @ts-expect-error one organization event among user events is refused
      defineCommand(mixed),
    organizationCommand: () =>
      defineCommand({
        key: "account.y",
        module: "account",
        access: "member",
        input: INPUT,
        failureCode: "account.name-save-failed",
        events: ["account.profile-updated", "organizations.timezone-changed"],
        run: async () => ({ success: true }),
      }),
  };
}

function hooks() {
  return defineCommandHooks({
    "account.x": {
      id: "legal.reserved-names",
      scope: "self",
      before: (_input, context) => {
        expectTypeOf(context.scope).toEqualTypeOf<"self">();
        // @ts-expect-error a self context has no organization
        void context.organizationId;
      },
    },
    "users.ban": {
      id: "legal.ban",
      before: (_input, context) => {
        expectTypeOf(context.organizationId).toEqualTypeOf<string>();
      },
    },
  });
}

describe("types of a self command", () => {
  it("a self context has exactly the four self fields", () => {
    expectTypeOf<SelfContext>().toEqualTypeOf<{
      readonly scope: "self";
      readonly userId: string;
      readonly userRole: UserRole;
      readonly impersonatedBy: string | null;
    }>();
  });

  it("run and hooks get the context of their access and the impersonation decision is required", () => {
    expect(selfCommands).toBeTypeOf("function");
    expect(hooks).toBeTypeOf("function");
  });

  it("events of a self command are user events", () => {
    expect(selfCommandEvents).toBeTypeOf("function");
  });
});
