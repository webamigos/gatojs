import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("@/server-registry.generated", async () => {
  const { queuedProbeRegistry } =
    await import("@/shared/lib/events/__tests__/queued-probe-registry");
  const { recordAudit } = await import("./server-upload-registry.fixture");
  const { events } = await import("../../events");
  return queuedProbeRegistry({
    module: "uploads",
    declared: events,
    subscribedTo: ["uploads.created", "uploads.deleted"],
    subjectField: "uploadId",
    auditSinks: [recordAudit],
  });
});
vi.mock("@/modules.data.generated", async (importOriginal) => {
  const { withTestPurposes } = await import("./server-upload-registry.fixture");
  return withTestPurposes(
    await importOriginal<typeof import("@/modules.data.generated")>(),
  );
});

import {
  clearOutbox,
  jobsInstalled,
  outboxRows,
  queuedProbe,
  writingTransaction,
} from "@/shared/lib/events/__tests__/queued-probe-registry";
import { prisma } from "@/shared/lib/prisma";
import { deleteUpload, saveUpload } from "../../api";
import type { UploadTransaction } from "../../contracts/server-upload.types";
import { endDatabaseOutage, loseNextCommit } from "./lost-commit.fixture";
import { audited } from "./server-upload-registry.fixture";
import {
  allUploads,
  bytesOf,
  closeStorage,
  inRequestOf,
  INVOICE,
  openWorld,
  ORG_A,
  personOf,
  rolledBack,
  seedFile,
  type UploadWorld,
} from "./server-upload-world.fixture";

const FILE_ID = "5b6f9c1e-3f0a-5c7d-9e21-0a4f6d2b8c11";

let world: UploadWorld;

function saveIn(tx?: UploadTransaction) {
  return saveUpload(
    personOf(world.anna),
    {
      purpose: "document",
      fileName: "invoice.pdf",
      content: bytesOf(INVOICE),
      id: FILE_ID,
    },
    { tx },
  );
}

function inRequest<T>(run: () => Promise<T>): Promise<T> {
  return inRequestOf(personOf(world.anna), run);
}

beforeEach(async () => {
  if (jobsInstalled) {
    await clearOutbox();
  }
  queuedProbe.reset();
  world = await openWorld();
});

afterEach(() => {
  endDatabaseOutage();
  closeStorage();
});

afterAll(async () => {
  if (jobsInstalled) {
    await clearOutbox();
  }
  await prisma.$disconnect();
});

describe.skipIf(!jobsInstalled)("a queued subscriber of saveUpload", () => {
  it.each([
    ["its own transaction", () => saveIn()],
    ["the transaction of the caller", () => prisma.$transaction(saveIn)],
  ])("is written with the row in %s", async (_name, save) => {
    const saved = await inRequest(save);

    expect(saved.ok).toBe(true);
    const outbox = await outboxRows();
    expect(outbox).toEqual([
      {
        organizationId: ORG_A,
        payload: { subject: FILE_ID },
        transaction: expect.any(String),
      },
    ]);
    expect(await writingTransaction("uploads", FILE_ID)).toBe(
      outbox[0]?.transaction,
    );
  });

  it("is written once when the answer to the commit is lost", async () => {
    const outage = loseNextCommit({ committed: true });

    const saved = await inRequest(() => saveIn());

    expect(outage.commitsLost()).toBe(1);
    expect(await outboxRows()).toMatchObject([
      { organizationId: ORG_A, payload: { subject: FILE_ID } },
    ]);
    expect(saved.ok).toBe(true);
    expect(queuedProbe.inserted).toBe(1);
    expect(queuedProbe.delivered).toHaveLength(1);
    expect(audited).toHaveLength(1);
  });

  it("is not written when the caller rolls back", async () => {
    await inRequest(() =>
      rolledBack(async (tx) => {
        await saveIn(tx);
      }),
    );

    expect(queuedProbe.inserted).toBe(1);
    expect(await outboxRows()).toEqual([]);
    expect(await allUploads()).toEqual([]);
    expect(queuedProbe.delivered).toEqual([]);
    expect(audited).toEqual([]);
  });

  it("that fails leaves no row, no file and no audit entry", async () => {
    queuedProbe.failAfterInsert = true;

    const saved = await inRequest(() => saveIn());

    expect(saved).toEqual({ ok: false, code: "uploads.storage-failed" });
    expect(queuedProbe.inserted).toBe(1);
    expect(await allUploads()).toEqual([]);
    expect(await outboxRows()).toEqual([]);
    expect(world.storage.keys()).toEqual([]);
    expect(audited).toEqual([]);
  });

  it("that fails leaves no row in the transaction of the caller", async () => {
    queuedProbe.failAfterInsert = true;

    await inRequest(() =>
      Promise.allSettled([prisma.$transaction((tx) => saveIn(tx))]),
    );

    expect(queuedProbe.inserted).toBe(1);
    expect(await allUploads()).toEqual([]);
    expect(audited).toEqual([]);
    expect(queuedProbe.delivered).toEqual([]);
  });
});

describe.skipIf(!jobsInstalled)("a queued subscriber of deleteUpload", () => {
  it("that fails keeps the row and the file", async () => {
    const file = await seedFile(world.storage, {
      organizationId: ORG_A,
      uploadedById: world.anna,
      name: "seeded.pdf",
    });
    queuedProbe.failAfterInsert = true;

    await inRequest(() =>
      Promise.allSettled([deleteUpload(personOf(world.anna), file.id)]),
    );

    expect(queuedProbe.inserted).toBe(1);
    expect(await allUploads()).toMatchObject([{ id: file.id }]);
    expect(world.storage.keys()).toEqual([file.key]);
    expect(await outboxRows()).toEqual([]);
    expect(audited).toEqual([]);
  });
});
