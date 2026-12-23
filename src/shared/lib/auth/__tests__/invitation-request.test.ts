import { describe, expect, it, vi } from "vitest";

vi.mock("@/env", () => ({ env: { BETTER_AUTH_SECRET: "s".repeat(48) } }));
vi.mock("@/shared/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/server-registry.generated", async () => ({
  ...(await import("@/test/message-registry")).messageRegistry(),
  gatoConfig: {},
  authPlugins: [],
  auditSinks: [],
  moduleEvents: [],
  moduleSubscribers: [],
}));

import { readInvitationRequest } from "../invitation-request";

const ID = "11111111-1111-4111-8111-111111111111";
const PROOF = "kC70qL7cFIh1Kqhf1RbilgroltsN_kOuz2FS4ixEllk";
const LINK_VALUE = `${ID}_${PROOF}`;
const OTHER = "22222222-2222-4222-8222-222222222222";

describe("readInvitationRequest", () => {
  it("reads the body of /organization/accept-invitation", () => {
    expect(
      readInvitationRequest({
        path: "/organization/accept-invitation",
        body: { invitationId: LINK_VALUE, id: OTHER },
        query: { invitationId: OTHER, id: OTHER },
      }),
    ).toEqual({
      invitation: {
        id: "11111111-1111-4111-8111-111111111111",
        proof: "kC70qL7cFIh1Kqhf1RbilgroltsN_kOuz2FS4ixEllk",
      },
      bareIdContext: {
        body: { invitationId: "11111111-1111-4111-8111-111111111111" },
      },
    });
  });

  it("reads the body of /organization/reject-invitation", () => {
    expect(
      readInvitationRequest({
        path: "/organization/reject-invitation",
        body: { invitationId: LINK_VALUE, id: OTHER },
        query: { invitationId: OTHER, id: OTHER },
      }),
    ).toEqual({
      invitation: {
        id: "11111111-1111-4111-8111-111111111111",
        proof: "kC70qL7cFIh1Kqhf1RbilgroltsN_kOuz2FS4ixEllk",
      },
      bareIdContext: {
        body: { invitationId: "11111111-1111-4111-8111-111111111111" },
      },
    });
  });

  it("reads the query of /organization/get-invitation", () => {
    expect(
      readInvitationRequest({
        path: "/organization/get-invitation",
        body: { invitationId: OTHER, id: OTHER },
        query: { id: LINK_VALUE, invitationId: OTHER },
      }),
    ).toEqual({
      invitation: {
        id: "11111111-1111-4111-8111-111111111111",
        proof: "kC70qL7cFIh1Kqhf1RbilgroltsN_kOuz2FS4ixEllk",
      },
      bareIdContext: { query: { id: "11111111-1111-4111-8111-111111111111" } },
    });
  });

  it("reads a bare id without a proof", () => {
    expect(
      readInvitationRequest({
        path: "/organization/accept-invitation",
        body: { invitationId: ID },
        query: undefined,
      }),
    ).toEqual({
      invitation: { id: "11111111-1111-4111-8111-111111111111", proof: null },
      bareIdContext: {
        body: { invitationId: "11111111-1111-4111-8111-111111111111" },
      },
    });
  });

  it.each([
    "/organization/cancel-invitation",
    "/organization/invite-member",
    "/organization/list-invitations",
    "/organization/accept-invitation/",
    "/sign-up/email",
    "",
  ])("reads nothing from the path %j", (path) => {
    expect(
      readInvitationRequest({
        path,
        body: { invitationId: LINK_VALUE },
        query: { id: LINK_VALUE },
      }),
    ).toBeNull();
  });

  it.each([
    ["null", null],
    ["missing", undefined],
    ["a string", LINK_VALUE],
    ["a number", 5],
    ["an empty object", {}],
    ["an object with an id that is not a text", { invitationId: 5, id: 5 }],
    ["an object with a malformed id", { invitationId: "inv-1", id: "inv-1" }],
  ])("reads nothing when the body or the query is %s", (_label, source) => {
    for (const path of [
      "/organization/accept-invitation",
      "/organization/reject-invitation",
      "/organization/get-invitation",
    ]) {
      expect(
        readInvitationRequest({ path, body: source, query: source }),
      ).toBeNull();
    }
  });
});
