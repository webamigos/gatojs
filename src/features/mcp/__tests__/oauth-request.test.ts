import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { signedOAuthRequest } from "../services/oauth-request";

const SECRET = "s".repeat(32);
const COMPLETE = {
  client_id: "client-1",
  redirect_uri: "https://client.example/cb",
  scope: "mcp:read offline_access",
  ba_pl: "session-1",
  exp: "32503680000",
};

function signed(parameters: Record<string, string>): string {
  const query = new URLSearchParams(parameters);
  query.sort();
  const signature = createHmac("sha256", SECRET)
    .update(query.toString())
    .digest("base64");
  query.set("sig", signature);
  return query.toString();
}

function signedWithout(name: keyof typeof COMPLETE): string {
  const parameters: Record<string, string> = { ...COMPLETE };
  delete parameters[name];
  return signed(parameters);
}

describe("a signed OAuth request", () => {
  it("names the client, the address, the scopes and the cleared session", async () => {
    expect(await signedOAuthRequest(signed(COMPLETE), SECRET)).toEqual({
      clientId: "client-1",
      redirectUri: "https://client.example/cb",
      scopes: ["mcp:read", "offline_access"],
      clearedSessionId: "session-1",
    });
  });

  it.each(["client_id", "redirect_uri"] as const)(
    "is no request without %s",
    async (name) => {
      expect(await signedOAuthRequest(signedWithout(name), SECRET)).toBeNull();
    },
  );

  it("has no scopes when it names none", async () => {
    expect(
      await signedOAuthRequest(signedWithout("scope"), SECRET),
    ).toMatchObject({ clientId: "client-1", scopes: [] });
  });

  it("was cleared for no session when it names none", async () => {
    expect(
      await signedOAuthRequest(signedWithout("ba_pl"), SECRET),
    ).toMatchObject({ clientId: "client-1", clearedSessionId: null });
  });

  it("is no request when it was signed with another secret", async () => {
    expect(
      await signedOAuthRequest(signed(COMPLETE), "t".repeat(32)),
    ).toBeNull();
  });
});
