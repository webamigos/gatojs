import { describe, expect, expectTypeOf, it } from "vitest";
import type { OrganizationJobContext, SystemJobContext } from "../define-jobs";
import { createTestJobContext } from "../testing";

function organizationService(ctx: OrganizationJobContext): string {
  return ctx.organizationId;
}

function systemService(ctx: SystemJobContext): string | null {
  return ctx.organizationId ?? null;
}

function contextFor(organizationId?: string) {
  return createTestJobContext({ organizationId });
}

describe("the context of createTestJobContext at compile time", () => {
  it("is taken by a service that needs an organization, without a cast", () => {
    const ctx = createTestJobContext({
      organizationId: "org-a",
      actorUserId: "u1",
      timezone: "Europe/Warsaw",
    });

    expect(organizationService(ctx)).toBe("org-a");
    expectTypeOf(ctx.organizationId).toEqualTypeOf<string>();
  });

  it("is the context of a system job when no organization is given", () => {
    expect(systemService(createTestJobContext())).toBeNull();
    expect(systemService(createTestJobContext({ actorUserId: "u1" }))).toBe(
      null,
    );
    expectTypeOf(createTestJobContext()).toExtend<SystemJobContext>();
  });

  it("is not the context of an organization job when no organization is given", () => {
    expectTypeOf(createTestJobContext()).not.toExtend<OrganizationJobContext>();
    expectTypeOf(
      createTestJobContext({ actorUserId: "u1" }),
    ).not.toExtend<OrganizationJobContext>();
  });

  it("is not the context of a system job when an organization is given", () => {
    expectTypeOf(
      createTestJobContext({ organizationId: "org-a" }),
    ).not.toExtend<SystemJobContext>();
  });

  it("can be either when the organization may be missing", () => {
    expect(contextFor("org-a").organizationId).toBe("org-a");
    expect(contextFor().organizationId).toBeUndefined();
    expectTypeOf(contextFor).returns.not.toExtend<OrganizationJobContext>();
    expectTypeOf(contextFor).returns.not.toExtend<SystemJobContext>();
  });

  it("still records what the handler enqueued and its stages", () => {
    const ctx = createTestJobContext({ organizationId: "org-a" });

    expectTypeOf(ctx.stages).toEqualTypeOf<readonly string[]>();
    expectTypeOf<
      (typeof ctx.enqueued)[number]["name"]
    >().toEqualTypeOf<string>();
    expect(ctx.enqueued).toStrictEqual([]);
  });
});
