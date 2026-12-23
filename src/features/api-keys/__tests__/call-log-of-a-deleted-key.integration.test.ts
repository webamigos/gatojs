import { afterAll, beforeEach, expect, it } from "vitest";
import { flushCallLog, recordCall } from "@/shared/lib/call-log";
import { prisma } from "@/shared/lib/prisma";
import { createOrganization, resetDatabase } from "@/test/integration/database";

beforeEach(async () => {
  await resetDatabase();
});

afterAll(async () => {
  await resetDatabase();
  await prisma.$disconnect();
});

it("keeps the calls of an API key after the key is deleted", async () => {
  const { id: organizationId } = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [],
  });
  const { id: apiKeyId } = await prisma.apiKey.create({
    data: {
      organizationId,
      name: "CRM",
      displayPrefix: "gato_project_live_ab",
      hashedKey: "hash-of-the-crm-key",
    },
    select: { id: true },
  });
  recordCall({
    organizationId,
    credentialType: "api_key",
    credentialId: apiKeyId,
    userId: null,
    operation: "organization.read",
    method: "GET",
    status: 200,
    outcome: "ok",
    reason: null,
    durationMs: 12,
    correlationId: "0190a000-0000-7000-8000-000000000001",
    refusal: false,
  });
  await flushCallLog();
  await prisma.apiKey.deleteMany({ where: { id: apiKeyId, organizationId } });

  await expect(
    prisma.apiCallLog.findMany({
      where: { organizationId },
      select: { credentialId: true, outcome: true },
    }),
  ).resolves.toEqual([{ credentialId: apiKeyId, outcome: "ok" }]);
});
