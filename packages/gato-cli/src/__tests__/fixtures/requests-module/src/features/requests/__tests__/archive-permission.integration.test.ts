import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: {
    security: { requestTenantGuard: "error" },
    organizationRoles: {
      cleaner: {
        base: "member",
        label: { en: "Cleaner", pl: "Porz\u0105dkowy" },
        permissions: ["requests.delete"],
      },
      archivist: {
        base: "member",
        label: { en: "Archivist", pl: "Archiwista" },
        permissions: ["requests.archive"],
      },
    },
  },
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock(
  "next-intl/server",
  async () => (await import("./next-fixture")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./next-fixture")).routingThatRedirects,
);

import { prisma } from "@/shared/lib/prisma";
import { archiveRequestCommand } from "../services/commands/archive-request-command";
import { deleteRequestCommand } from "../services/commands/delete-request-command";
import { restoreRequestCommand } from "../services/commands/restore-request-command";
import { seedArchive, storedArchive } from "./archive-fixture";
import {
  createWorld,
  seedRequest,
  signInAs,
  type World,
} from "./requests-fixture";

const DENIED = {
  success: false,
  code: "core.denied",
  error: "You do not have permission",
};

let world: World;
let active: string;
let archived: string;

async function signInWithRole(role: string): Promise<void> {
  await prisma.member.updateMany({
    where: { userId: world.basia.id, organizationId: world.orgA },
    data: { role },
  });
  await signInAs(world.basia, world.orgA);
}

beforeEach(async () => {
  world = await createWorld();
  active = await seedRequest({
    organizationId: world.orgA,
    number: "REQ/1/01/2027",
  });
  archived = await seedRequest({
    organizationId: world.orgA,
    number: "REQ/2/01/2027",
  });
  await seedArchive(archived, {
    archivedAt: "2027-01-04T10:00:00.000Z",
    archivedById: world.anna.id,
    reason: "Older",
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a role that may only delete requests", () => {
  beforeEach(() => signInWithRole("cleaner"));

  it("cannot archive or restore one", async () => {
    expect(await archiveRequestCommand({ recordId: active })).toEqual(DENIED);
    expect(await restoreRequestCommand({ recordId: archived })).toEqual(DENIED);

    expect(await storedArchive(active)).toMatchObject({
      archivedAt: null,
      archivedById: null,
    });
    expect(await storedArchive(archived)).toMatchObject({
      archivedAt: "2027-01-04 10:00:00.000000",
      archivedById: world.anna.id,
      archiveReason: "Older",
    });
  });

  it("can delete one", async () => {
    expect(await deleteRequestCommand({ id: active })).toMatchObject({
      success: true,
    });
    expect(await storedArchive(active)).toBeUndefined();
  });
});

describe("a role that may only archive requests", () => {
  beforeEach(() => signInWithRole("archivist"));

  it("can archive and restore one", async () => {
    expect(await archiveRequestCommand({ recordId: active })).toEqual({
      success: true,
      data: { recordId: active },
    });
    expect((await storedArchive(active))?.archivedById).toBe(world.basia.id);

    expect(await restoreRequestCommand({ recordId: archived })).toEqual({
      success: true,
      data: { recordId: archived },
    });
    expect((await storedArchive(archived))?.archivedAt).toBeNull();
  });

  it("cannot delete one", async () => {
    expect(await deleteRequestCommand({ id: archived })).toEqual(DENIED);
    expect(await storedArchive(archived)).toBeDefined();
  });
});
