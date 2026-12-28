import { beforeEach, expect, it, vi } from "vitest";

const { database } = vi.hoisted(() => ({
  database: { rows: [] as { id: string }[] },
}));

vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    invitation: { findMany: async () => database.rows },
    statusChange: { findMany: async () => [] },
  },
}));
vi.mock("@/gato.config", async () => {
  const { waitingConfig } =
    await import("../../__tests__/waiting-access-fixture");
  return { default: waitingConfig };
});
vi.mock("@/server-registry.generated", async () => {
  const { waitingRegistry } =
    await import("../../__tests__/waiting-registry-fixture");
  return waitingRegistry();
});
vi.mock("@/modules.data.generated", async () => {
  const { waitingModules } =
    await import("../../__tests__/waiting-access-fixture");
  return { modules: waitingModules };
});

import type { OrgContext } from "@/shared/lib/auth/org-context";
import {
  invoices,
  registerOnly,
} from "../../__tests__/waiting-registry-fixture";
import { waitingRecords } from "../waiting-records";

const ACME = "0190a000-0000-7000-8000-00000000000a";
const BETA = "0190a000-0000-7000-8000-00000000000b";

const HEAD: OrgContext = {
  userId: "0190a000-0000-7000-8000-000000000001",
  organizationId: ACME,
  orgRole: "member",
  memberRole: "head",
  userRole: "user",
  serviceMode: false,
  impersonatedBy: null,
  timezone: "Europe/Warsaw",
};

const described: string[] = [];

function rowOf(id: string, organizationId: string) {
  return {
    id,
    organizationId,
    status: "submitted",
    role: "500",
    email: "supplier@example.com",
    inviterId: "0190a000-0000-7000-8000-000000000002",
    createdAt: new Date("2027-03-01T10:00:00.000Z"),
  };
}

beforeEach(() => {
  described.length = 0;
  registerOnly({
    invoices: [
      invoices({
        describe: ({ id }) => {
          described.push(id);
          return { label: "FV", href: `/invoices/${id}` };
        },
      }),
    ],
  });
});

it("a row of another organization is left out without a trace, also when the database returns it", async () => {
  const own = "0190a000-0000-7000-8000-0000000000a1";
  const foreign = "0190a000-0000-7000-8000-0000000000b1";
  database.rows = [rowOf(foreign, BETA), rowOf(own, ACME)];

  expect(await waitingRecords(HEAD, { limit: 50 })).toMatchObject({
    rows: [{ recordId: own }],
    limited: false,
    incomplete: false,
  });
  expect(described).toEqual([own]);
});
