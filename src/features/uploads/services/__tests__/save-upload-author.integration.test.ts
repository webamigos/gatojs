import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { z } from "zod";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("@/server-registry.generated", async () => {
  const { recordingUploadsRegistry } =
    await import("./server-upload-registry.fixture");
  return recordingUploadsRegistry();
});
vi.mock("@/modules.data.generated", async (importOriginal) => {
  const { withTestPurposes } = await import("./server-upload-registry.fixture");
  return withTestPurposes(
    await importOriginal<typeof import("@/modules.data.generated")>(),
  );
});

import {
  createJobEnqueuer,
  createJobRegistry,
  defineJobs,
  type OrganizationJobContext,
} from "@/shared/lib/jobs";
import { createMemoryJobRuntime } from "@/shared/lib/jobs/testing";
import { prisma } from "@/shared/lib/prisma";
import { deleteUpload, openUpload, saveUpload } from "../../api";
import type { SaveUploadResult } from "../../contracts/server-upload.types";
import { audited, delivered } from "./server-upload-registry.fixture";
import {
  allUploads,
  bytesOf,
  closeStorage,
  inRequestOf,
  INVOICE,
  openWorld,
  ORG_A,
  personOf,
  seedFile,
  type UploadWorld,
} from "./server-upload-world.fixture";

const KEY_ID = "0190a000-0000-7000-8000-00000000c001";
const KEY_OF_A = {
  organizationId: ORG_A,
  apiKeyId: KEY_ID,
  scopes: ["documents:write"],
};

const invoice = () => ({
  purpose: "document",
  fileName: "invoice.pdf",
  content: bytesOf(INVOICE),
});

let world: UploadWorld;

async function runJob(
  actorUserId: string | null,
  work: (ctx: OrganizationJobContext) => Promise<unknown>,
) {
  const registry = createJobRegistry({
    jobs: [
      {
        module: "test-files",
        value: defineJobs({
          "test-files.work": {
            scope: "organization",
            payload: z.object({}),
            attempts: 1,
            run: (_payload, ctx) => work(ctx),
          },
        }),
      },
    ],
    schedules: [],
  });
  const runtime = createMemoryJobRuntime({ registry });
  const enqueue = createJobEnqueuer({
    registry: () => registry,
    runtimes: () => [runtime],
  });
  await enqueue(
    { organizationId: ORG_A, actorUserId, serviceMode: false },
    "test-files.work",
    {},
  );
  return runtime.drain();
}

async function saveAndAnnounce(
  save: Promise<SaveUploadResult>,
): Promise<string | null> {
  const saved = await save;
  if (!saved.ok) {
    return null;
  }
  await saved.afterCommit();
  return saved.upload.id;
}

beforeEach(async () => {
  world = await openWorld();
});

afterEach(closeStorage);

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the author of a file saved in a job", () => {
  it("is the person who started the job", async () => {
    const runs = await runJob(world.anna, (ctx) =>
      saveAndAnnounce(saveUpload(ctx, invoice())),
    );

    expect(runs).toMatchObject([{ status: "completed", error: null }]);
    expect(await allUploads()).toMatchObject([
      { organizationId: ORG_A, uploadedById: world.anna },
    ]);
    expect(delivered).toMatchObject([
      { name: "uploads.created", actorUserId: world.anna },
    ]);
    expect(audited).toMatchObject([
      {
        organizationId: ORG_A,
        actorUserId: world.anna,
        action: "upload.created",
        channel: "SYSTEM",
      },
    ]);
  });

  it("is nobody in a scheduled job", async () => {
    const runs = await runJob(null, (ctx) =>
      saveAndAnnounce(saveUpload(ctx, invoice())),
    );

    expect(runs).toMatchObject([{ status: "completed", error: null }]);
    expect(await allUploads()).toMatchObject([
      { organizationId: ORG_A, uploadedById: null },
    ]);
    expect(delivered).toMatchObject([
      { name: "uploads.created", actorUserId: null },
    ]);
    expect(audited).toMatchObject([
      { actorUserId: null, action: "upload.created", channel: "SYSTEM" },
    ]);
  });

  it("does not matter for reading and deleting a file in a scheduled job", async () => {
    const file = await seedFile(world.storage, {
      organizationId: ORG_A,
      uploadedById: world.anna,
      name: "seeded.pdf",
    });
    const texts: string[] = [];

    const runs = await runJob(null, async (ctx) => {
      const opened = await openUpload(ctx, file.id);
      if (opened.ok) {
        texts.push(await new Response(opened.body).text());
      }
      await deleteUpload(ctx, file.id);
    });

    expect(runs).toMatchObject([{ status: "completed", error: null }]);
    expect(texts).toEqual(["%PDF-1.7\ninvoice 17"]);
    expect(await allUploads()).toEqual([]);
    expect(world.storage.keys()).toEqual([]);
  });
});

describe("a job of a person whose account was deleted since", () => {
  async function expectOneFileOfNobody(): Promise<void> {
    const rows = await allUploads();
    expect(rows).toMatchObject([
      { organizationId: ORG_A, uploadedById: null, fileName: "invoice.pdf" },
    ]);
    expect(world.storage.keys()).toEqual([
      `orgs/${ORG_A}/document/${rows[0]?.id}.pdf`,
    ]);
    expect(delivered).toMatchObject([
      { name: "uploads.created", organizationId: ORG_A, actorUserId: null },
    ]);
    expect(audited).toMatchObject([
      {
        organizationId: ORG_A,
        actorUserId: null,
        action: "upload.created",
        entityId: rows[0]?.id,
        channel: "SYSTEM",
      },
    ]);
  }

  beforeEach(async () => {
    await prisma.user.delete({ where: { id: world.marek } });
  });

  it("saves the file without an author", async () => {
    const runs = await runJob(world.marek, (ctx) =>
      saveAndAnnounce(saveUpload(ctx, invoice())),
    );

    expect(runs).toMatchObject([{ status: "completed", error: null }]);
    await expectOneFileOfNobody();
  });

  it("saves the file without an author in a transaction that stays usable", async () => {
    const counts: number[] = [];

    const runs = await runJob(world.marek, async (ctx) => {
      const saved = await prisma.$transaction(async (tx) => {
        const result = await saveUpload(ctx, invoice(), { tx });
        counts.push(
          await tx.upload.count({ where: { organizationId: ORG_A } }),
        );
        return result;
      });
      if (saved.ok) {
        await saved.afterCommit();
      }
    });

    expect(runs).toMatchObject([{ status: "completed", error: null }]);
    expect(counts).toEqual([1]);
    await expectOneFileOfNobody();
  });
});

describe("a deletion in a job of a person whose account was deleted since", () => {
  it("is announced and audited without a user", async () => {
    const file = await seedFile(world.storage, {
      organizationId: ORG_A,
      uploadedById: world.anna,
      name: "seeded.pdf",
    });
    await prisma.user.delete({ where: { id: world.marek } });

    const runs = await runJob(world.marek, (ctx) => deleteUpload(ctx, file.id));

    expect(runs).toMatchObject([{ status: "completed", error: null }]);
    expect(await allUploads()).toEqual([]);
    expect(world.storage.keys()).toEqual([]);
    expect(delivered).toMatchObject([
      {
        name: "uploads.deleted",
        organizationId: ORG_A,
        actorUserId: null,
        payload: { uploadId: file.id },
      },
    ]);
    expect(audited).toMatchObject([
      {
        organizationId: ORG_A,
        actorUserId: null,
        action: "upload.deleted",
        entityId: file.id,
        channel: "SYSTEM",
      },
    ]);
  });
});

describe("the author of a file saved with an API key", () => {
  it("is nobody, and the audit entry has the key", async () => {
    const id = await inRequestOf(KEY_OF_A, (context) =>
      saveAndAnnounce(saveUpload(context, invoice())),
    );

    expect(await allUploads()).toMatchObject([
      { id, organizationId: ORG_A, uploadedById: null },
    ]);
    expect(delivered).toMatchObject([
      { name: "uploads.created", organizationId: ORG_A, actorUserId: null },
    ]);
    expect(audited).toMatchObject([
      {
        organizationId: ORG_A,
        actorUserId: null,
        action: "upload.created",
        entityId: id,
        channel: "API",
        credentialId: KEY_ID,
      },
    ]);
  });

  it("is nobody for a deletion, and the audit entry has the key", async () => {
    const file = await seedFile(world.storage, {
      organizationId: ORG_A,
      uploadedById: world.anna,
      name: "seeded.pdf",
    });

    await inRequestOf(KEY_OF_A, (context) => deleteUpload(context, file.id));

    expect(audited).toMatchObject([
      {
        organizationId: ORG_A,
        actorUserId: null,
        action: "upload.deleted",
        entityId: file.id,
        channel: "API",
        credentialId: KEY_ID,
      },
    ]);
  });
});

describe("a person who acts for somebody else", () => {
  it("is named in the event and in the audit entry", async () => {
    const context = {
      ...personOf(world.anna),
      serviceMode: true,
      impersonatedBy: world.olga,
    };

    await inRequestOf(context, () =>
      saveAndAnnounce(saveUpload(context, invoice())),
    );

    expect(delivered).toMatchObject([
      {
        actorUserId: world.anna,
        serviceMode: true,
        impersonatedBy: world.olga,
      },
    ]);
    expect(audited).toMatchObject([
      {
        actorUserId: world.anna,
        serviceMode: true,
        impersonatedBy: world.olga,
      },
    ]);
  });
});
