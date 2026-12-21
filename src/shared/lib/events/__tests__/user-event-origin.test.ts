import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import {
  isUserEventSchema,
  userEvent,
  userEventOrigin,
} from "../define-events";

describe("userEventOrigin", () => {
  it("keeps the user as actor and the impersonator, with no organization", () => {
    expect(
      userEventOrigin({ userId: "u-1", impersonatedBy: "a-1" }),
    ).toStrictEqual({
      organizationId: null,
      actorUserId: "u-1",
      impersonatedBy: "a-1",
    });
  });

  it("drops the organization and the service mode of an organization context", () => {
    const context: OrgContext = {
      userId: "u-2",
      organizationId: "org-1",
      orgRole: "owner",
      memberRole: "owner",
      userRole: "superadmin",
      serviceMode: true,
      timezone: "UTC",
      impersonatedBy: null,
    };

    expect(userEventOrigin(context)).toStrictEqual({
      organizationId: null,
      actorUserId: "u-2",
      impersonatedBy: null,
    });
  });

  test.prop([
    fc.record({
      userId: fc.string({ minLength: 1 }),
      organizationId: fc.string({ minLength: 1 }),
      serviceMode: fc.boolean(),
      impersonatedBy: fc.option(fc.string({ minLength: 1 })),
    }),
  ])("any source gives exactly the three origin keys", (source) => {
    expect(userEventOrigin(source)).toStrictEqual({
      organizationId: null,
      actorUserId: source.userId,
      impersonatedBy: source.impersonatedBy,
    });
  });
});

describe("userEvent", () => {
  it("marks the schema it is given and returns one that still parses", () => {
    const schema = userEvent(z.object({ userId: z.string() }));

    expect(isUserEventSchema(schema)).toBe(true);
    expect(schema.parse({ userId: "u-1", extra: 1 })).toEqual({
      userId: "u-1",
    });
    expect(schema.safeParse({}).success).toBe(false);
  });

  it("does not mark a schema of the same shape that was not wrapped", () => {
    userEvent(z.object({ userId: z.string() }));

    expect(isUserEventSchema(z.object({ userId: z.string() }))).toBe(false);
  });
});

describe("the events entry point", () => {
  it("exports userEvent and userEventOrigin", async () => {
    const entry = await import("@/shared/lib/events");

    expect(entry).toHaveProperty("userEvent", expect.any(Function));
    expect(entry).toHaveProperty("userEventOrigin", expect.any(Function));
  });
});
