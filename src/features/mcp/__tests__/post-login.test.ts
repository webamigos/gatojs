import { runWithRequestState } from "@better-auth/core/context";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("@/shared/lib/prisma", async () => {
  const { flowPrisma } = await import("./connect-flow-fixture");
  return { prisma: flowPrisma };
});
vi.mock("@better-auth/oauth-provider", async (importOriginal) => {
  const { flowState } = await import("./connect-flow-fixture");
  return { ...(await importOriginal<object>()), ...flowState };
});

import { consentApproval } from "../services/consent-approval";
import { currentOAuthRequest } from "../services/oauth-request";
import { consentReference } from "../services/post-login";
import { organizationClaims } from "../services/token-claims";
import {
  ALFA_ID,
  BETA_ID,
  flow,
  membershipIn,
  resetFlow,
  SESSION_ID,
  USER_ID,
} from "./connect-flow-fixture";

const NOW = new Date("2027-01-15T10:00:00.000Z");
const ANNA = { user: { id: USER_ID }, session: { id: SESSION_ID } };
const NO_CONSENT =
  /^refused:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

async function referenceOf(approvedOrganizationId?: string): Promise<string> {
  return await runWithRequestState(new WeakMap(), async () => {
    if (approvedOrganizationId !== undefined) {
      await consentApproval.set({
        userId: USER_ID,
        clientId: "client-1",
        organizationId: approvedOrganizationId,
        scopes: ["mcp:read"],
      });
    }
    return consentReference(ANNA);
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  resetFlow();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the organization a consent is looked up in", () => {
  it("is the one the person approved, before the one chosen last", async () => {
    flow.memberships = [membershipIn(ALFA_ID), membershipIn(BETA_ID)];
    flow.selection = { organizationId: BETA_ID, createdAt: NOW };

    expect(await referenceOf(ALFA_ID)).toBe(ALFA_ID);
  });

  it("is the chosen one before an approval", async () => {
    flow.memberships = [membershipIn(ALFA_ID), membershipIn(BETA_ID)];
    flow.selection = { organizationId: BETA_ID, createdAt: NOW };

    expect(await referenceOf()).toBe(BETA_ID);
  });

  it("is the only one the person belongs to", async () => {
    expect(await referenceOf()).toBe(ALFA_ID);
  });

  it.each<[string, () => void]>([
    [
      "nothing was chosen",
      () => {
        flow.memberships = [membershipIn(ALFA_ID), membershipIn(BETA_ID)];
      },
    ],
    [
      "there is no OAuth request",
      () => {
        flow.state = null;
      },
    ],
    [
      "the account is suspended",
      () => {
        flow.memberships = [membershipIn(ALFA_ID, { banned: true })];
      },
    ],
  ])("is a value no consent can have when %s", async (_label, change) => {
    change();

    const references = [await referenceOf(), await referenceOf()];

    expect(references).toEqual([
      expect.stringMatching(NO_CONSENT),
      expect.stringMatching(NO_CONSENT),
    ]);
    expect(references[0]).not.toBe(references[1]);
  });

  it("is such a value too when the person left the approved one", async () => {
    expect(await referenceOf(BETA_ID)).toMatch(NO_CONSENT);
  });
});

describe("the OAuth request of the flow", () => {
  it("does not exist outside a flow", async () => {
    flow.state = null;

    expect(await currentOAuthRequest()).toBeNull();
  });
});

describe("the organization in an access token", () => {
  it("is the one of the consent", async () => {
    expect(
      await organizationClaims({ user: { id: USER_ID }, referenceId: ALFA_ID }),
    ).toEqual({ org_id: ALFA_ID });
  });

  it.each([
    ["there is no user", { user: null, referenceId: ALFA_ID }],
    ["the user is not named", { referenceId: ALFA_ID }],
    ["the consent has no organization", { user: { id: USER_ID } }],
    [
      "the consent names an empty one",
      { user: { id: USER_ID }, referenceId: "" },
    ],
    [
      "the user is not a member",
      { user: { id: USER_ID }, referenceId: BETA_ID },
    ],
  ])("is refused with the token when %s", async (_label, token) => {
    await expect(organizationClaims(token)).rejects.toMatchObject({
      status: "BAD_REQUEST",
      body: {
        error: "invalid_grant",
        error_description:
          "the user can no longer connect in this organization",
      },
    });
  });
});
