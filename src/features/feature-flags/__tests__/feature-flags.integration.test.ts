import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));

import { prisma } from "@/shared/lib/prisma";
import {
  runInOrganizationScope,
  runInRequestOrganization,
  withoutTenantScope,
} from "@/shared/lib/tenant-scope";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { isFlagEnabled } from "../api";
import { savedFlagValues } from "../services/saved-flag-values";
import { aiSummary, pdfExport } from "./flags-fixture";

const AI_SUMMARY = "projects.ai-summary";

let admin: string;
let orgA: string;
let orgB: string;

beforeEach(async () => {
  await resetDatabase();
  await prisma.featureFlagValue.deleteMany();
  const owner = await createUser({ email: "anna@example.com" });
  admin = (await createUser({ email: "admin@example.com", role: "admin" })).id;
  const members = [{ userId: owner.id, role: "owner" as const }];
  orgA = (
    await createOrganization({
      name: "Org A",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      members,
    })
  ).id;
  orgB = (
    await createOrganization({
      name: "Org B",
      createdAt: new Date("2026-02-01T00:00:00.000Z"),
      members,
    })
  ).id;
  savedFlagValues().forget();
});

afterAll(async () => {
  await prisma.$disconnect();
});

function saveForApp(state: string) {
  return prisma.featureFlagValue.create({
    data: { key: AI_SUMMARY, state, updatedById: admin },
  });
}

function saveForOrganization(organizationId: string, enabled: boolean) {
  return prisma.featureFlagOrganizationValue.create({
    data: { organizationId, key: AI_SUMMARY, enabled, updatedById: admin },
  });
}

const scopes = [
  ["a job", runInOrganizationScope],
  [
    "a request",
    <T>(organizationId: string, fn: () => Promise<T>) =>
      runInRequestOrganization({ organizationId }, fn),
  ],
] as const;

describe("a question with two organizations", () => {
  it("gets the defaults from empty tables", async () => {
    expect(await isFlagEnabled(aiSummary, orgA)).toBe(false);
    expect(await isFlagEnabled(pdfExport, orgA)).toBe(true);
  });

  it("gives the value of A only to A", async () => {
    await saveForOrganization(orgA, true);

    expect(await isFlagEnabled(aiSummary, orgA)).toBe(true);
    expect(await isFlagEnabled(aiSummary, orgB)).toBe(false);
    expect(await isFlagEnabled(aiSummary, null)).toBe(false);
  });

  it("gives the value of the app to an organization without its own value", async () => {
    await saveForApp("on");
    await saveForOrganization(orgA, false);

    expect(await isFlagEnabled(aiSummary, orgA)).toBe(false);
    expect(await isFlagEnabled(aiSummary, orgB)).toBe(true);
    expect(await isFlagEnabled(aiSummary, null)).toBe(true);
  });

  it("is false for all when the flag is off for everybody", async () => {
    await saveForApp("off-for-everybody");
    await saveForOrganization(orgA, true);

    expect(await isFlagEnabled(aiSummary, orgA)).toBe(false);
    expect(await isFlagEnabled(aiSummary, orgB)).toBe(false);
  });
});

describe.each(scopes)("in %s of organization A", (_name, runInScope) => {
  it("reads the value of A", async () => {
    await saveForOrganization(orgA, true);

    expect(await runInScope(orgA, () => isFlagEnabled(aiSummary, orgA))).toBe(
      true,
    );
  });

  it("reads the value of the app", async () => {
    await saveForApp("on");

    expect(await runInScope(orgA, () => isFlagEnabled(aiSummary, orgA))).toBe(
      true,
    );
  });

  it("refuses a question about B, also when the memory has the answer", async () => {
    await saveForOrganization(orgB, true);

    await expect(
      runInScope(orgA, () => isFlagEnabled(aiSummary, orgB)),
    ).rejects.toMatchObject({ name: "TenantScopeError" });
    expect(await isFlagEnabled(aiSummary, orgB)).toBe(true);
    await expect(
      runInScope(orgA, () => isFlagEnabled(aiSummary, orgB)),
    ).rejects.toMatchObject({ name: "TenantScopeError" });
  });
});

describe("the table of values of organizations", () => {
  const keysOf = (organizationId: string) =>
    prisma.featureFlagOrganizationValue.findMany({
      where: { organizationId },
      select: { key: true, enabled: true },
    });

  it("cannot be read without an organization", async () => {
    await expect(
      prisma.featureFlagOrganizationValue.findMany({
        where: { key: AI_SUMMARY },
      }),
    ).rejects.toMatchObject({ name: "TenantScopeError" });
  });

  it("has one row for an organization and a key", async () => {
    await saveForOrganization(orgA, true);
    await saveForOrganization(orgB, false);

    await expect(saveForOrganization(orgA, false)).rejects.toMatchObject({
      code: "P2002",
    });
    expect(await keysOf(orgA)).toEqual([{ key: AI_SUMMARY, enabled: true }]);
    expect(await keysOf(orgB)).toEqual([{ key: AI_SUMMARY, enabled: false }]);
  });

  it("loses the rows of a deleted organization and keeps all others", async () => {
    await saveForApp("on");
    await saveForOrganization(orgA, true);
    await saveForOrganization(orgB, true);
    await prisma.organization.delete({ where: { id: orgA } });

    expect(
      await withoutTenantScope("the rows that are left", () =>
        prisma.featureFlagOrganizationValue.findMany({
          select: { organizationId: true },
        }),
      ),
    ).toEqual([{ organizationId: orgB }]);
    expect(await prisma.featureFlagValue.count()).toBe(1);
  });

  it("keeps a value without its author when the user is removed", async () => {
    await saveForOrganization(orgA, true);
    await prisma.user.delete({ where: { id: admin } });

    expect(
      await prisma.featureFlagOrganizationValue.findMany({
        where: { organizationId: orgA },
        select: { enabled: true, updatedById: true },
      }),
    ).toEqual([{ enabled: true, updatedById: null }]);
  });
});

describe("the table of values of the app", () => {
  it("has one row for a key", async () => {
    await saveForApp("on");

    await expect(saveForApp("off-for-everybody")).rejects.toMatchObject({
      code: "P2002",
    });
    expect(
      await prisma.featureFlagValue.findMany({
        select: { key: true, state: true },
      }),
    ).toEqual([{ key: AI_SUMMARY, state: "on" }]);
  });

  it("keeps a value without its author when the user is removed", async () => {
    await saveForApp("on");
    await prisma.user.delete({ where: { id: admin } });

    expect(
      await prisma.featureFlagValue.findMany({
        select: { state: true, updatedById: true },
      }),
    ).toEqual([{ state: "on", updatedById: null }]);
  });
});
