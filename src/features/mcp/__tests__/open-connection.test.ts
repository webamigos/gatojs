import { describe, expect, it, vi } from "vitest";

const { SECRET } = vi.hoisted(() => ({ SECRET: "s".repeat(32) }));

vi.mock("@/shared/lib/auth", () => ({
  auth: { $context: Promise.resolve({ secret: SECRET }) },
}));

import { openConnection } from "../services/open-connection";
import { signedQuery } from "./signed-query-fixture";

type StoredSession = NonNullable<Parameters<typeof openConnection>[0]>;

const LINK = signedQuery(
  {
    client_id: "client-1",
    redirect_uri: "https://client.example/cb",
    scope: "mcp:read offline_access",
    ba_pl: "session-1",
    exp: "32503680000",
  },
  SECRET,
);
const EXPIRED_LINK = signedQuery(
  {
    client_id: "client-1",
    redirect_uri: "https://client.example/cb",
    exp: "1000000000",
  },
  SECRET,
);

function sessionOfAnna(impersonatedBy: string | null = null): StoredSession {
  return {
    session: { id: "session-1", impersonatedBy },
    user: { id: "user-1", email: "anna@example.com" },
  } as unknown as StoredSession;
}

describe("a signed link of a connection", () => {
  it("opens for a signed-in person, with the client the link names", async () => {
    expect(await openConnection(sessionOfAnna(), LINK)).toEqual({
      refusal: null,
      connection: {
        sessionId: "session-1",
        userId: "user-1",
        clientId: "client-1",
      },
      request: {
        clientId: "client-1",
        redirectUri: "https://client.example/cb",
        scopes: ["mcp:read", "offline_access"],
        clearedSessionId: "session-1",
      },
      email: "anna@example.com",
    });
  });

  it("asks for a sign-in without a session", async () => {
    expect(await openConnection(null, LINK)).toEqual({ refusal: "signed-out" });
  });

  it.each([
    ["whose time has passed", EXPIRED_LINK],
    ["with an extra parameter", `${LINK}&client_id=client-2`],
    ["without a signature", "client_id=client-1"],
    ["that is empty", ""],
  ])("has expired for everybody when it is one %s", async (_label, link) => {
    expect(await openConnection(sessionOfAnna(), link)).toEqual({
      refusal: "expired",
    });
    expect(await openConnection(null, link)).toEqual({ refusal: "expired" });
  });

  it("does not open while another user acts as the person", async () => {
    expect(await openConnection(sessionOfAnna("admin-1"), LINK)).toEqual({
      refusal: "impersonating",
    });
    expect(await openConnection(sessionOfAnna("admin-1"), "")).toEqual({
      refusal: "impersonating",
    });
  });
});
