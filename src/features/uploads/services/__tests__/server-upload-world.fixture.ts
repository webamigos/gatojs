import {
  ORG_A,
  ORG_B,
  seedImportWorld,
  type ImportWorld,
} from "@/shared/lib/import/__tests__/import-world.fixture";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import { createTestJobContext } from "@/shared/lib/jobs/testing";
import { prisma } from "@/shared/lib/prisma";
import {
  runInOrganizationScope,
  runInRequestOrganization,
  withoutTenantScope,
} from "@/shared/lib/tenant-scope";
import type { ObjectStorage } from "@/features/storage/api";
import {
  createInMemoryStorage,
  useInMemoryStorage as installStorage,
  type InMemoryStorage,
} from "@/features/storage/testing";
import { resetDatabase } from "@/test/integration/database";
import type {
  ServerUploadContext,
  UploadStream,
} from "../../contracts/server-upload.types";
import { deleteOrphanedUploads } from "../jobs/delete-orphaned-uploads";
import { forgetAnnouncements } from "./server-upload-registry.fixture";

export { ORG_A, ORG_B };

export const INVOICE = "%PDF-1.7\ninvoice 17";
export const INVOICE_SIZE = 19;
export const OTHER_INVOICE = "%PDF-1.7\nanother file";

export interface UploadWorld extends ImportWorld {
  storage: InMemoryStorage;
}

const NOTHING_TO_RESTORE = () => undefined;
let restoreStorage: () => void = NOTHING_TO_RESTORE;

export function openStorage(
  overrides: Partial<ObjectStorage> = {},
  memory: InMemoryStorage = createInMemoryStorage({ pageSize: 100 }),
): InMemoryStorage {
  closeStorage();
  const { reset } = installStorage({ ...memory, ...overrides });
  restoreStorage = reset;
  return memory;
}

export function closeStorage(): void {
  restoreStorage();
  restoreStorage = NOTHING_TO_RESTORE;
}

export async function openWorld(): Promise<UploadWorld> {
  await resetDatabase();
  forgetAnnouncements();
  const people = await seedImportWorld();
  return { ...people, storage: openStorage() };
}

export function personOf(userId: string, organizationId = ORG_A): OrgContext {
  return {
    userId,
    organizationId,
    orgRole: "owner",
    memberRole: "owner",
    userRole: "user",
    serviceMode: false,
    impersonatedBy: null,
    timezone: "UTC",
  };
}

export function inRequestOf<C extends ServerUploadContext, T>(
  context: C,
  run: (context: C) => Promise<T>,
): Promise<T> {
  return runInRequestOrganization(
    { organizationId: context.organizationId },
    () => run(context),
  );
}

export function bytesOf(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

export function pdfOfSize(size: number): Uint8Array {
  const content = new Uint8Array(size).fill(32);
  content.set(bytesOf("%PDF-1.7\n"));
  return content;
}

export function streamOf(
  chunks: readonly Uint8Array[],
  size: number,
): UploadStream {
  return {
    size,
    stream: new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) {
          controller.enqueue(chunk);
        }
        controller.close();
      },
    }),
  };
}

export interface WatchedStream {
  content: UploadStream;
  pulls(): number;
  cancellations(): number;
}

// WHY: without a queue the stream is pulled only when somebody reads it.
export function watchedStream(
  chunks: readonly Uint8Array[],
  size: number,
): WatchedStream {
  let pulls = 0;
  let cancellations = 0;
  const stream = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        const chunk = chunks[pulls];
        pulls += 1;
        if (chunk === undefined) {
          controller.close();
        } else {
          controller.enqueue(chunk);
        }
      },
      cancel() {
        cancellations += 1;
      },
    },
    { highWaterMark: 0 },
  );
  return {
    content: { stream, size },
    pulls: () => pulls,
    cancellations: () => cancellations,
  };
}

export interface StalledStream {
  content: UploadStream;
  stalled: Promise<void>;
  release(): void;
  cancellations(): number;
}

const stalledStreams: StalledStream[] = [];

export function releaseStalledStreams(): void {
  for (const { release } of stalledStreams.splice(0)) {
    release();
  }
}

function signalled(): { done: Promise<void>; finish(): void } {
  let finish: () => void = () => undefined;
  const done = new Promise<void>((resolve) => {
    finish = resolve;
  });
  return { done, finish };
}

export const STALLED_SIZE = 1_048_676;

// WHY: the type check reads 1 MB, so a read after that comes from the write to the storage.
export function stalledStream(
  where: "in the type check" | "in the write" = "in the write",
): StalledStream {
  const start = pdfOfSize(1_048_576);
  const rest = new Uint8Array(100).fill(32);
  const stalled = signalled();
  const released = signalled();
  const stallsAt = where === "in the write" ? 1 : 0;
  let pulls = 0;
  let cancellations = 0;
  const stream = new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        const pull = pulls;
        pulls += 1;
        if (pull === stallsAt) {
          stalled.finish();
          await released.done;
        }
        if (cancellations > 0) {
          return;
        }
        if (pull > 1) {
          controller.close();
        } else {
          controller.enqueue(pull === 0 ? start : rest);
        }
      },
      cancel() {
        cancellations += 1;
      },
    },
    { highWaterMark: 0 },
  );
  const file: StalledStream = {
    content: { stream, size: STALLED_SIZE },
    stalled: stalled.done,
    release: released.finish,
    cancellations: () => cancellations,
  };
  stalledStreams.push(file);
  return file;
}

export function cleanUpAfter(hours: number): Promise<void> {
  return runInOrganizationScope(ORG_A, () =>
    deleteOrphanedUploads(
      { graceHours: 24, maxObjectsPerRun: 100 },
      createTestJobContext({
        organizationId: ORG_A,
        enqueuedAt: new Date(Date.now() + hours * 3_600_000),
      }),
    ),
  );
}

export async function storedText(
  storage: InMemoryStorage,
  key: string,
): Promise<string | null> {
  const stored = await storage.get(key);
  return stored === null ? null : new TextDecoder().decode(stored.body);
}

export function allUploads() {
  return withoutTenantScope("test: the files of every organization", () =>
    prisma.upload.findMany({ orderBy: { createdAt: "asc" } }),
  );
}

export async function filesOfRows(storage: InMemoryStorage) {
  const rows = await allUploads();
  return Promise.all(
    rows.map(async ({ id, fileName, key }) => ({
      id,
      fileName,
      text: await storedText(storage, key),
    })),
  );
}

export async function seedFile(
  storage: InMemoryStorage,
  input: {
    organizationId: string;
    uploadedById: string | null;
    name: string;
    key?: string;
    visibility?: "PUBLIC" | "ORGANIZATION";
  },
): Promise<{ id: string; key: string }> {
  const { organizationId, uploadedById, name, visibility } = input;
  const key = input.key ?? `orgs/${organizationId}/document/${name}`;
  if (input.key === undefined) {
    await storage.put(key, bytesOf(INVOICE), "application/pdf");
  }
  return prisma.upload.create({
    data: {
      organizationId,
      uploadedById,
      purpose: "document",
      key,
      fileName: name,
      mimeType: "application/pdf",
      size: 19,
      visibility: visibility ?? "ORGANIZATION",
    },
    select: { id: true, key: true },
  });
}

export function rolledBack(
  work: (
    tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
  ) => Promise<void>,
): Promise<unknown> {
  return prisma
    .$transaction(async (tx) => {
      await work(tx);
      throw new CallerChangedItsMind();
    })
    .catch((error: unknown) => {
      if (!(error instanceof CallerChangedItsMind)) {
        throw error;
      }
    });
}

class CallerChangedItsMind extends Error {
  name = "CallerChangedItsMind";
}
