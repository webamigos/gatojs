import { createHmac } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("@/shared/lib/prisma", async (importOriginal) =>
  (await import("@/test/integration/query-scopes")).withSeenQueries(
    await importOriginal(),
  ),
);

import { GET } from "@/app/api/v1/organization/route";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { scopesOf, seenQueries } from "@/test/integration/query-scopes";

const KEY_A = "gato_project_live_scopeOrgA0001";
const KEY_B = "gato_project_live_scopeOrgB0002";

let orgA: { id: string };
let orgB: { id: string };

async function seedKey(
  organizationId: string,
  plaintext: string,
  revokedAt: Date | null = null,
): Promise<void> {
  await prisma.apiKey.create({
    data: {
      organizationId,
      name: "Key",
      displayPrefix: plaintext.slice(0, 24),
      hashedKey: createHmac("sha256", process.env.API_KEY_PEPPER ?? "")
        .update(plaintext)
        .digest("hex"),
      scopes: ["organization:read"],
      revokedAt,
    },
  });
}

const call = (key: string) =>
  GET(
    new Request("http://localhost/api/v1/organization", {
      headers: { authorization: `Bearer ${key}` },
    }),
  );

beforeEach(async () => {
  await resetDatabase();
  const owner = await createUser({ email: "owner@example.test" });
  orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: owner.id, role: "owner" }],
  });
  orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: owner.id, role: "owner" }],
  });
  seenQueries.length = 0;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("GET /api/v1/organization in the request scope", () => {
  it("reads A in the scope of A for a key of A", async () => {
    await seedKey(orgA.id, KEY_A);

    const response = await call(KEY_A);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      id: orgA.id,
      name: "Org A",
      slug: "org-a",
    });
    expect(scopesOf("Organization.findUniqueOrThrow")).toEqual([orgA.id]);
  });

  it("keeps two parallel calls with keys of A and B in their own scopes", async () => {
    await seedKey(orgA.id, KEY_A);
    await seedKey(orgB.id, KEY_B);

    const [a, b] = await Promise.all([call(KEY_A), call(KEY_B)]);

    await expect(a.json()).resolves.toMatchObject({ id: orgA.id });
    await expect(b.json()).resolves.toMatchObject({ id: orgB.id });
    const scopes = scopesOf("Organization.findUniqueOrThrow");
    expect(scopes).toHaveLength(2);
    expect(scopes).toEqual(expect.arrayContaining([orgA.id, orgB.id]));
  });

  it("answers 401 to a revoked key and reads no organization", async () => {
    await seedKey(orgA.id, KEY_A, new Date("2026-01-05T00:00:00.000Z"));

    const response = await call(KEY_A);

    expect(response.status).toBe(401);
    expect(scopesOf("Organization.findUniqueOrThrow")).toEqual([]);
  });
});
