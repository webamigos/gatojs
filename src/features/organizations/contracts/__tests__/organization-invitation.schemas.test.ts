import { describe, expect, it } from "vitest";
import { acceptInvitationSchema } from "../organization-invitation.schemas";

describe("acceptInvitationSchema", () => {
  it.each([
    ["a typical id", "inv-1"],
    ["a single character", "x"],
    ["exactly 128 characters", "x".repeat(128)],
  ])("accepts %s", (_label, invitationId) => {
    const result = acceptInvitationSchema.safeParse({ invitationId });

    expect(result.success).toBe(true);
    expect(result.data).toEqual({ invitationId });
  });

  it.each([
    ["an empty object", {}],
    ["an empty id", { invitationId: "" }],
    ["a numeric id", { invitationId: 5 }],
    ["a null id", { invitationId: null }],
    ["129 characters", { invitationId: "x".repeat(129) }],
    ["a bare string", "inv-1"],
    ["null", null],
    ["undefined", undefined],
  ])("rejects %s", (_label, input) => {
    expect(acceptInvitationSchema.safeParse(input).success).toBe(false);
  });
});
