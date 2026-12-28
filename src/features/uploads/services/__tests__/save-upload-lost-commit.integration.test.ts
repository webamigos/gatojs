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

import { prisma } from "@/shared/lib/prisma";
import { captureLogs, type LogCapture } from "@/test/logs";
import { saveUpload } from "../../api";
import type { SaveUploadInput } from "../../contracts/server-upload.types";
import { endDatabaseOutage, loseNextCommit } from "./lost-commit.fixture";
import { audited, delivered } from "./server-upload-registry.fixture";
import {
  allUploads,
  bytesOf,
  cleanUpAfter,
  closeStorage,
  filesOfRows,
  inRequestOf,
  INVOICE,
  openWorld,
  ORG_A,
  OTHER_INVOICE,
  personOf,
  type UploadWorld,
} from "./server-upload-world.fixture";

const FILE_ID = "5b6f9c1e-3f0a-5c7d-9e21-0a4f6d2b8c11";
const STORAGE_FAILED = { ok: false, code: "uploads.storage-failed" };
const EXISTS = { ok: false, code: "uploads.exists" };

let world: UploadWorld;
let logs: LogCapture;

function save(input: Partial<SaveUploadInput> = {}) {
  return inRequestOf(personOf(world.anna), (context) =>
    saveUpload(context, {
      purpose: "document",
      fileName: "invoice.pdf",
      content: bytesOf(INVOICE),
      ...input,
    }),
  );
}

beforeEach(async () => {
  world = await openWorld();
  logs = captureLogs();
});

afterEach(() => {
  endDatabaseOutage();
  logs.restore();
  closeStorage();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("saveUpload when the row is committed and the answer is lost", () => {
  it.each([
    ["with an id of the caller", { id: FILE_ID }],
    ["without an id", {}],
  ])("succeeds and keeps the file %s", async (_name, input) => {
    const outage = loseNextCommit({ committed: true });

    const saved = await save(input);

    expect(outage.commitsLost()).toBe(1);
    const [row] = await allUploads();
    expect(saved).toMatchObject({
      ok: true,
      upload: {
        id: row?.id,
        fileName: "invoice.pdf",
        mimeType: "application/pdf",
        size: 19,
      },
    });
    expect(await filesOfRows(world.storage)).toEqual([
      { id: row?.id, fileName: "invoice.pdf", text: "%PDF-1.7\ninvoice 17" },
    ]);
  });

  it("tells the subscribers and the audit log once, also when afterCommit is called again", async () => {
    loseNextCommit({ committed: true });

    const saved = await save({ id: FILE_ID });
    if (saved.ok) {
      await inRequestOf(personOf(world.anna), () => saved.afterCommit());
    }

    expect(delivered).toHaveLength(1);
    expect(delivered[0]).toMatchObject({
      name: "uploads.created",
      organizationId: ORG_A,
      actorUserId: world.anna,
      payload: { uploadId: FILE_ID, purpose: "document", size: 19 },
    });
    expect(audited).toHaveLength(1);
    expect(audited[0]).toMatchObject({
      action: "upload.created",
      organizationId: ORG_A,
      entityId: FILE_ID,
    });
  });

  it("answers a second save with the id truthfully: the file is there", async () => {
    loseNextCommit({ committed: true });
    await save({ id: FILE_ID });

    const again = await save({ id: FILE_ID, content: bytesOf(OTHER_INVOICE) });

    expect(again).toEqual(EXISTS);
    expect(await filesOfRows(world.storage)).toEqual([
      { id: FILE_ID, fileName: "invoice.pdf", text: "%PDF-1.7\ninvoice 17" },
    ]);
    expect(delivered).toHaveLength(1);
    expect(audited).toHaveLength(1);
  });
});

describe("saveUpload when the commit itself is lost", () => {
  it.each([
    ["with an id of the caller", { id: FILE_ID }],
    ["without an id", {}],
  ])("fails and removes the file %s", async (_name, input) => {
    const outage = loseNextCommit({ committed: false });

    const saved = await save(input);

    expect(outage.commitsLost()).toBe(1);
    expect(saved).toEqual(STORAGE_FAILED);
    expect(await allUploads()).toEqual([]);
    expect(world.storage.keys()).toEqual([]);
    expect(delivered).toEqual([]);
    expect(audited).toEqual([]);
  });

  it("does not take the row of another save with the same id for its own", async () => {
    const outage = loseNextCommit({
      committed: false,
      meanwhile: () =>
        save({
          id: FILE_ID,
          fileName: "other.pdf",
          content: bytesOf(OTHER_INVOICE),
        }),
    });

    const saved = await save({ id: FILE_ID });

    expect(outage.commitsLost()).toBe(1);
    expect(saved).toEqual(STORAGE_FAILED);
    expect(await filesOfRows(world.storage)).toEqual([
      { id: FILE_ID, fileName: "other.pdf", text: "%PDF-1.7\nanother file" },
    ]);
    expect(world.storage.keys()).toHaveLength(1);
    expect(delivered).toHaveLength(1);
    expect(audited).toHaveLength(1);
  });
});

describe("saveUpload when the database cannot be asked about the row", () => {
  it("fails and leaves the file of a committed row, also after the cleanup", async () => {
    const outage = loseNextCommit({ committed: true, databaseStaysDown: true });

    const saved = await save({ id: FILE_ID });
    outage.end();

    expect(outage.queriesRefused()).toBeGreaterThan(0);
    expect(saved).toEqual(STORAGE_FAILED);
    await cleanUpAfter(24.1);
    expect(await filesOfRows(world.storage)).toEqual([
      { id: FILE_ID, fileName: "invoice.pdf", text: "%PDF-1.7\ninvoice 17" },
    ]);
  });

  it("fails and leaves a file without a row to the cleanup", async () => {
    const outage = loseNextCommit({
      committed: false,
      databaseStaysDown: true,
    });

    const saved = await save({ id: FILE_ID });
    outage.end();

    expect(saved).toEqual(STORAGE_FAILED);
    expect(await allUploads()).toEqual([]);
    expect(world.storage.keys()).toHaveLength(1);
    await cleanUpAfter(24.1);
    expect(world.storage.keys()).toEqual([]);
    expect(delivered).toEqual([]);
    expect(audited).toEqual([]);
  });

  it("logs that the file was left, without the key of the file", async () => {
    const outage = loseNextCommit({ committed: true, databaseStaysDown: true });

    await save({ id: FILE_ID });
    outage.end();

    const problems = logs.records.filter(
      ({ level, message }) =>
        (level === "warn" || level === "error") &&
        message !== "upload record create failed",
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]?.message).toBe(
      "upload row could not be checked, so its file stays",
    );
    expect(problems[0]?.attributes).toMatchObject({
      organizationId: ORG_A,
      uploadId: FILE_ID,
    });
    const text = JSON.stringify(logs.records);
    expect(text).not.toContain("orgs/");
    expect(text).not.toContain("invoice.pdf");
  });
});
