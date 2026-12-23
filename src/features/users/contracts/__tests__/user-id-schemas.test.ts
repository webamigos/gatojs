import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { testId } from "@/test/ids";
import { startImpersonationSchema } from "../user-impersonation.schemas";
import { removeUserSchema } from "../user-remove.schemas";
import { setUserRoleSchema } from "../user-role.schemas";
import {
  banUserSchema,
  resetTwoFactorSchema,
  revokeSessionsSchema,
  sendPasswordResetSchema,
  unbanUserSchema,
} from "../user-suspension.schemas";

type AnySchema = {
  safeParse: (input: unknown) => {
    success: boolean;
    data?: unknown;
  };
};

const SCHEMAS: [string, AnySchema, Record<string, unknown>][] = [
  ["setUserRoleSchema", setUserRoleSchema, { role: "admin" }],
  ["removeUserSchema", removeUserSchema, {}],
  ["startImpersonationSchema", startImpersonationSchema, { reason: "T-1" }],
  ["banUserSchema", banUserSchema, { reason: "spam", duration: "7d" }],
  ["unbanUserSchema", unbanUserSchema, {}],
  ["sendPasswordResetSchema", sendPasswordResetSchema, {}],
  ["revokeSessionsSchema", revokeSessionsSchema, {}],
  ["resetTwoFactorSchema", resetTwoFactorSchema, {}],
];

describe.each(SCHEMAS)("%s userId", (_name, schema, rest) => {
  it.each([
    "user-1",
    "u1",
    "x",
    "clx0d9k2b0000abcd12345678",
    "87590a0b-b019-8fe3-a98a-a0a463001a0",
    "87590a0b-b019-8fe3-a98a-a0a463001a0dd",
    "87590a0bb0198fe3a98aa0a463001a0d",
  ])("rejects the malformed id %j", (userId) => {
    expect(schema.safeParse({ ...rest, userId }).success).toBe(false);
  });

  it("accepts a well-formed id unchanged", () => {
    const result = schema.safeParse({ ...rest, userId: testId("target") });

    expect(result.success).toBe(true);
    expect(result.data).toMatchObject({ userId: testId("target") });
  });

  it("lower-cases an upper-case id", () => {
    const result = schema.safeParse({
      ...rest,
      userId: "87590A0B-B019-8FE3-A98A-A0A463001A0D",
    });

    expect(result.success).toBe(true);
    expect(result.data).toMatchObject({
      userId: "87590a0b-b019-8fe3-a98a-a0a463001a0d",
    });
  });
});

describe("user id schemas, properties", () => {
  test.prop([fc.uuid()])(
    "any UUID in upper case parses to its lower-case form in every schema",
    (userId) => {
      for (const [, schema, rest] of SCHEMAS) {
        expect(
          schema.safeParse({ ...rest, userId: userId.toUpperCase() }).data,
        ).toMatchObject({ userId });
      }
    },
  );

  test.prop([
    fc
      .string({ maxLength: 60 })
      .filter(
        (value) =>
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
            value,
          ),
      ),
  ])("any string that is not a UUID is rejected in every schema", (userId) => {
    for (const [, schema, rest] of SCHEMAS) {
      expect(schema.safeParse({ ...rest, userId }).success).toBe(false);
    }
  });
});
