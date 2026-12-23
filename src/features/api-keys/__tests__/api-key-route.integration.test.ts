import { createHmac } from "node:crypto";
import { fc, test } from "@fast-check/vitest";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));

import { flushCallLog } from "@/shared/lib/call-log";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { apiKeyRoute } from "../services/api-key-route";

const KEY_A = "gato_project_live_routeOrgA0001";
const KEY_B = "gato_project_live_routeOrgB0002";
const NAMES_LIST = {
  module: "api-keys",
  scope: "organization:read",
  operation: "keys.list",
};

let orgA: string;
let orgB: string;
let keyA: string;
let keyB: string;

function hashOf(plaintext: string): string {
  return createHmac("sha256", process.env.API_KEY_PEPPER ?? "")
    .update(plaintext)
    .digest("hex");
}

async function seedKey(
  organizationId: string,
  name: string,
  plaintext: string,
): Promise<string> {
  const { id } = await prisma.apiKey.create({
    data: {
      organizationId,
      name,
      displayPrefix: "gato_project_live_",
      hashedKey: hashOf(plaintext),
      scopes: ["organization:read"],
    },
    select: { id: true },
  });
  return id;
}

function requestOf(key: string): Request {
  return new Request("http://localhost/api/v1/keys", {
    headers: { authorization: `Bearer ${key}` },
  });
}

async function keyNamesOf(organizationId: string): Promise<Response> {
  const keys = await prisma.apiKey.findMany({
    where: { organizationId },
    select: { name: true },
  });
  return Response.json(keys.map(({ name }) => name));
}

function rowsOf(organizationId: string) {
  return prisma.apiCallLog.findMany({ where: { organizationId } });
}

beforeEach(async () => {
  await flushCallLog();
  await resetDatabase();
  const owner = await createUser({ email: "owner@example.test" });
  ({ id: orgA } = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: owner.id, role: "owner" }],
  }));
  ({ id: orgB } = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: owner.id, role: "owner" }],
  }));
  keyA = await seedKey(orgA, "Key of A", KEY_A);
  keyB = await seedKey(orgB, "Key of B", KEY_B);
});

afterAll(async () => {
  await flushCallLog();
  await resetDatabase();
  await prisma.$disconnect();
});

describe("a handler in the scope of the organization of the key", () => {
  it("reads its own organization", async () => {
    const response = await apiKeyRoute(NAMES_LIST, ({ context }) =>
      keyNamesOf(context.organizationId),
    )(requestOf(KEY_A));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(["Key of A"]);
  });

  it("gets 500 for a query of another organization, with nothing of it in the answer", async () => {
    const response = await apiKeyRoute(NAMES_LIST, () => keyNamesOf(orgB))(
      requestOf(KEY_A),
    );

    expect(response.status).toBe(500);
    expect(await response.text()).toBe('{"error":"internal"}');
    await flushCallLog();
    await expect(rowsOf(orgA)).resolves.toMatchObject([
      { credentialId: keyA, status: 500, outcome: "error" },
    ]);
    await expect(rowsOf(orgB)).resolves.toEqual([]);
  });
});

describe("keys of A and B that call at the same time", () => {
  it("get their own data, and each organization its own 20 rows", async () => {
    const route = apiKeyRoute(NAMES_LIST, ({ context }) =>
      keyNamesOf(context.organizationId),
    );
    const calls = Array.from({ length: 20 }, () => [
      route(requestOf(KEY_A)).then((response) => response.text()),
      route(requestOf(KEY_B)).then((response) => response.text()),
    ]).flat();
    const answers = await Promise.all(calls);
    await flushCallLog();

    expect(answers.filter((text) => text === '["Key of A"]')).toHaveLength(20);
    expect(answers.filter((text) => text === '["Key of B"]')).toHaveLength(20);
    const [ofA, ofB] = [await rowsOf(orgA), await rowsOf(orgB)];
    expect(ofA).toHaveLength(20);
    expect(ofB).toHaveLength(20);
    expect(new Set(ofA.map((row) => row.credentialId))).toEqual(
      new Set([keyA]),
    );
    expect(new Set(ofB.map((row) => row.credentialId))).toEqual(
      new Set([keyB]),
    );
  });
});

describe("what a caller sends", () => {
  const secret = fc.stringMatching(/^[a-z0-9]{16}$/);

  test.prop(
    [
      fc.record({
        key: secret,
        path: secret,
        query: secret,
        header: secret,
        body: secret,
        fails: fc.boolean(),
      }),
    ],
    { numRuns: 25 },
  )("is in no column of the stored row", async (sent) => {
    const plaintext = `gato_project_live_${sent.key}`;
    const apiKeyId = await seedKey(orgA, "Property", plaintext);
    const route = apiKeyRoute<{ id: string }>(
      NAMES_LIST,
      async ({ request, params }) => {
        const text = `${params.id} ${await request.text()}`;
        if (sent.fails) {
          throw new Error(text);
        }
        return Response.json({ text });
      },
    );
    const response = await route(
      new Request(`http://localhost/api/v1/keys/${sent.path}?q=${sent.query}`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${plaintext}`,
          "content-type": "application/json",
          "x-test": sent.header,
          "x-correlation-id": sent.header,
        },
        body: JSON.stringify({ note: sent.body }),
      }),
      { params: Promise.resolve({ id: sent.path }) },
    );
    await flushCallLog();
    const rows = await prisma.apiCallLog.findMany({
      where: { organizationId: orgA, credentialId: apiKeyId },
    });
    await prisma.apiKey.delete({
      where: { id: apiKeyId, organizationId: orgA },
    });

    expect(response.status).toBe(sent.fails ? 500 : 200);
    expect(rows).toHaveLength(1);
    const stored = JSON.stringify(rows);
    for (const value of [
      sent.key,
      sent.path,
      sent.query,
      sent.header,
      sent.body,
      hashOf(plaintext),
      "gato_project_live",
      "http://",
    ]) {
      expect(stored).not.toContain(value);
    }
  });
});
