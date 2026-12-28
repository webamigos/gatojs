import {
  ORG_A,
  ORG_B,
  seedImportWorld,
  type ImportWorld,
} from "@/shared/lib/import/__tests__/import-world.fixture";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import {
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
