import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { testId } from "@/test/ids";
import { acceptInvitationSchema } from "../organization-invitation.schemas";

const ID = "11111111-1111-4111-8111-111111111111";
const PROOF = "kC70qL7cFIh1Kqhf1RbilgroltsN_kOuz2FS4ixEllk";

describe("acceptInvitationSchema", () => {
  it("keeps a link value with its proof as it is", () => {
    expect(
      acceptInvitationSchema.parse({ invitationId: `${ID}_${PROOF}` }),
    ).toEqual({
      invitationId:
        "11111111-1111-4111-8111-111111111111_kC70qL7cFIh1Kqhf1RbilgroltsN_kOuz2FS4ixEllk",
    });
  });

  it.each([
    ["an empty proof", `${ID}_`],
    ["a one-character proof", `${ID}_x`],
    ["a dot before the proof", `${ID}.${PROOF}`],
    ["a shorter proof", `${ID}_${PROOF.slice(1)}`],
    ["a longer proof", `${ID}_${PROOF}a`],
    ["a proof without an id", `_${PROOF}`],
    ["a character outside base64url", `${ID}_${PROOF.slice(0, 42)}=`],
    ["text before the value", ` ${ID}_${PROOF}`],
    ["a line break after the value", `${ID}_${PROOF}\n`],
  ])("rejects a link value with %s", (_label, invitationId) => {
    expect(acceptInvitationSchema.safeParse({ invitationId }).success).toBe(
      false,
    );
  });

  it("accepts a well-formed invitation id", () => {
    const invitationId = testId("inv-1");

    const result = acceptInvitationSchema.safeParse({ invitationId });

    expect(result.success).toBe(true);
    expect(result.data).toEqual({ invitationId });
  });

  it("lower-cases an upper-case invitation id", () => {
    expect(
      acceptInvitationSchema.parse({
        invitationId: "01A27925-0900-7000-8000-000000000000",
      }),
    ).toEqual({ invitationId: "01a27925-0900-7000-8000-000000000000" });
  });

  it.each([
    ["an empty object", {}],
    ["an empty id", { invitationId: "" }],
    ["a numeric id", { invitationId: 5 }],
    ["a null id", { invitationId: null }],
    ["a typical non-UUID id", { invitationId: "inv-1" }],
    ["a single character", { invitationId: "x" }],
    ["the id from the plan", { invitationId: "nie-istnieje" }],
    ["a cuid", { invitationId: "clx0d9k2b0000abcd12345678" }],
    ["128 characters", { invitationId: "x".repeat(128) }],
    ["a bare string", "inv-1"],
    ["null", null],
    ["undefined", undefined],
  ])("rejects %s", (_label, input) => {
    expect(acceptInvitationSchema.safeParse(input).success).toBe(false);
  });

  it("reports a malformed link value as one custom issue of invitationId", () => {
    expect(
      acceptInvitationSchema.safeParse({ invitationId: "inv-1" }).error?.issues,
    ).toMatchObject([{ code: "custom", path: ["invitationId"] }]);
  });

  test.prop([fc.uuid()])(
    "any UUID parses to its lower-case form",
    (invitationId) => {
      expect(
        acceptInvitationSchema.parse({
          invitationId: invitationId.toUpperCase(),
        }),
      ).toEqual({ invitationId });
    },
  );
});
