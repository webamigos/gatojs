import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", async () => {
  const { optionalModulesOff } = await import("./optional-modules-fixture");
  return {
    default: {
      security: { requestTenantGuard: "error" },
      modules: optionalModulesOff("jobs", "webhooks"),
    },
  };
});
vi.mock("@/i18n/routing", () => ({
  redirect: () => {
    throw new Error("a call was redirected");
  },
}));
vi.mock("@/features/mcp/services/server-factory", async () => {
  const { createProbeServer } = await import("./mcp-probe-fixture");
  return { createMcpServer: createProbeServer };
});

import { prisma } from "@/shared/lib/prisma";
import { seenCalls } from "./mcp-probe-fixture";
import { callMcp, seedWorldOfTheEndpoint } from "./mcp-route-fixture";
import {
  createProofKey,
  secondsNow,
  tokenFor,
  type Holder,
  type ProofKey,
} from "./mcp-token-fixture";
import { registeredClientId, rowsOf, storeConsent } from "./oauth-flow-fixture";

const DPOP_CHALLENGE =
  /^DPoP error="invalid_(token|dpop_proof)", algs="EdDSA [A-Z0-9 ]+"$/;

let holder: Holder;
let key: ProofKey;
let token: string;

function callWith(
  headers: Record<string, string>,
  url?: string,
): Promise<Response> {
  return callMcp({ headers, url });
}

function bound(proof: string): Record<string, string> {
  return { authorization: `DPoP ${token}`, dpop: proof };
}

async function expectRefusedProof(response: Response): Promise<void> {
  expect(response.status).toBe(401);
  expect(response.headers.get("www-authenticate")).toMatch(DPOP_CHALLENGE);
  expect(await response.json()).toEqual({ error: "unauthorized" });
  expect(seenCalls).toEqual([]);
}

beforeEach(async () => {
  const world = await seedWorldOfTheEndpoint();
  holder = {
    userId: world.basiaId,
    clientId: await registeredClientId(),
    organizationId: world.alfaId,
  };
  await storeConsent(holder);
  key = createProofKey();
  token = await tokenFor(holder, { cnf: { jkt: key.thumbprint } });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a token bound to a key", () => {
  it("works with a proof of that key", async () => {
    const response = await callWith(bound(key.proof(token)));

    expect(response.status).toBe(200);
    expect(seenCalls).toHaveLength(1);
  });

  it("works with a proof that is 290 seconds old", async () => {
    const proof = key.proof(token, { iat: secondsNow() - 290 });

    expect((await callWith(bound(proof))).status).toBe(200);
  });

  it("works behind a proxy, for the public address in the proof", async () => {
    const response = await callWith(
      bound(key.proof(token, { htu: "http://localhost:3000/api/mcp" })),
      "http://internal:3000/api/mcp",
    );

    expect(response.status).toBe(200);
  });

  it("is refused with the internal address in the proof", async () => {
    await expectRefusedProof(
      await callWith(
        bound(key.proof(token, { htu: "http://internal:3000/api/mcp" })),
        "http://internal:3000/api/mcp",
      ),
    );
  });

  it("is refused as a plain bearer token, with and without the proof", async () => {
    const authorization = `Bearer ${token}`;

    await expectRefusedProof(await callWith({ authorization }));
    await expectRefusedProof(
      await callWith({ authorization, dpop: key.proof(token) }),
    );
  });

  it("is refused without a proof", async () => {
    await expectRefusedProof(
      await callWith({ authorization: `DPoP ${token}` }),
    );
  });

  it("is refused with the proof of another key", async () => {
    await expectRefusedProof(
      await callWith(bound(createProofKey().proof(token))),
    );
  });

  it.each([
    ["for GET", { htm: "GET" }],
    ["for another host", { htu: "https://other.example/api/mcp" }],
    ["for another path", { htu: "http://localhost:3000/api/other" }],
    ["for another token", { ath: "a".repeat(43) }],
    ["without the hash of the token", { ath: undefined }],
    ["without an id", { jti: undefined }],
  ])("is refused with a proof %s", async (_name, changed) => {
    await expectRefusedProof(await callWith(bound(key.proof(token, changed))));
  });

  it("is refused with a proof that is 301 seconds old", async () => {
    const proof = key.proof(token, { iat: secondsNow() - 301 });

    await expectRefusedProof(await callWith(bound(proof)));
  });

  it("is refused with a proof that was used before", async () => {
    const headers = bound(key.proof(token));
    expect((await callWith(headers)).status).toBe(200);
    seenCalls.length = 0;

    await expectRefusedProof(await callWith(headers));
  });

  it("accepts one of two calls sent at once with one proof", async () => {
    const headers = bound(key.proof(token));

    const answers = await Promise.all([callWith(headers), callWith(headers)]);

    expect(answers.map(({ status }) => status).sort()).toEqual([200, 401]);
    expect(seenCalls).toHaveLength(1);
  });

  it("leaves the used proof in the database, where every instance sees it", async () => {
    await callWith(bound(key.proof(token)));

    const used = (await rowsOf("verification")).filter(({ identifier }) =>
      String(identifier).startsWith("dpop-proof:"),
    );
    expect(used).toHaveLength(1);
  });
});

describe("a token that is not bound to a key", () => {
  it("is refused in the DPoP scheme", async () => {
    token = await tokenFor(holder);

    await expectRefusedProof(await callWith(bound(key.proof(token))));
  });
});
