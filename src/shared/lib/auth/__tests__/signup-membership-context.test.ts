import { describe, expect, it } from "vitest";
import {
  readSignupMembership,
  rememberSignupMembership,
} from "../signup-membership-context";

describe("readSignupMembership", () => {
  it.each([
    ["null", null],
    ["undefined", undefined],
    ["napis", "x"],
    ["liczba", 42],
  ])(
    "kontekst nie będący obiektem (%s) → null bez wyjątku",
    (_label, context) => {
      expect(() => readSignupMembership(context)).not.toThrow();
      expect(readSignupMembership(context)).toBeNull();
    },
  );

  it("a context nothing was remembered for → null", () => {
    expect(readSignupMembership({})).toBeNull();
  });

  it("a signupMembership property on the context is not read", () => {
    expect(
      readSignupMembership({
        signupMembership: {
          action: "join",
          organizationId: "o1",
          role: "member",
        },
      }),
    ).toBeNull();
  });

  it("a remembered join membership is read back from the same context", () => {
    const context = {};
    const membership = {
      action: "join",
      organizationId: "o1",
      role: "member",
    } as const;

    rememberSignupMembership(context, membership);

    expect(readSignupMembership(context)).toEqual({
      action: "join",
      organizationId: "o1",
      role: "member",
    });
  });

  it("a remembered create membership is read back from the same context", () => {
    const context = {};

    rememberSignupMembership(context, {
      action: "create",
      organizationName: "X",
      role: "owner",
    });

    expect(readSignupMembership(context)).toEqual({
      action: "create",
      organizationName: "X",
      role: "owner",
    });
  });

  it("a membership remembered for one context is not visible from another", () => {
    const first = { path: "/sign-up/email" };
    const second = { path: "/sign-up/email" };

    rememberSignupMembership(first, {
      action: "join",
      organizationId: "o1",
      role: "member",
    });

    expect(readSignupMembership(second)).toBeNull();
  });

  it("two contexts keep their own memberships", () => {
    const first = {};
    const second = {};

    rememberSignupMembership(first, {
      action: "join",
      organizationId: "o1",
      role: "member",
    });
    rememberSignupMembership(second, {
      action: "join",
      organizationId: "o2",
      role: "admin",
    });

    expect(readSignupMembership(first)).toEqual({
      action: "join",
      organizationId: "o1",
      role: "member",
    });
    expect(readSignupMembership(second)).toEqual({
      action: "join",
      organizationId: "o2",
      role: "admin",
    });
  });
});
