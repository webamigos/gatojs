// @vitest-environment node
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const ORG_A = "aaaaaaaaaaaaaaaaaaaaaaaa";
const ORG_B = "bbbbbbbbbbbbbbbbbbbbbbbb";
const PUBLIC_ID = "11111111-1111-4111-8111-111111111111";
const PRIVATE_ID = "22222222-2222-4222-8222-222222222222";
const MISSING_ID = "33333333-3333-4333-8333-333333333333";
const BYTES = new Uint8Array([1, 2, 3, 4]);

interface Row {
  id: string;
  organizationId: string;
  key: string;
  fileName: string;
  mimeType: string;
  visibility: "PUBLIC" | "ORGANIZATION";
}

const {
  mockGetSession,
  mockMemberFindFirst,
  mockOrganizationFindUnique,
  mockLoggerError,
  providerFailure,
  uploadStore,
  uploadQueries,
} = vi.hoisted(() => {
  const uploadStore = { rows: [] as Row[] };
  const matches = (row: Row, where: Record<string, unknown> | undefined) =>
    Object.entries(where ?? {}).every(
      ([field, value]) =>
        (row as unknown as Record<string, unknown>)[field] === value,
    );
  const find = vi.fn(
    async (args: { where?: Record<string, unknown> }) =>
      uploadStore.rows.find((row) => matches(row, args.where)) ?? null,
  );
  return {
    mockGetSession: vi.fn(),
    mockMemberFindFirst: vi.fn(),
    mockOrganizationFindUnique: vi.fn(),
    mockLoggerError: vi.fn(),
    providerFailure: { error: null as Error | null },
    uploadStore,
    uploadQueries: {
      findFirst: find,
      findUnique: find,
      findFirstOrThrow: find,
      findUniqueOrThrow: find,
      findMany: vi.fn(async (args: { where?: Record<string, unknown> }) =>
        uploadStore.rows.filter((row) => matches(row, args.where)),
      ),
    },
  };
});

vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "pl") }));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: mockGetSession } },
}));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    member: { findFirst: mockMemberFindFirst },
    organization: { findUnique: mockOrganizationFindUnique },
    upload: uploadQueries,
  },
}));
vi.mock("@/features/storage/api", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/features/storage/api")>();
  return {
    ...actual,
    openObject: (...args: Parameters<typeof actual.openObject>) =>
      providerFailure.error
        ? Promise.reject(providerFailure.error)
        : actual.openObject(...args),
  };
});
vi.mock("@/shared/lib/logger", () => ({
  logger: { warn: vi.fn(), error: mockLoggerError, info: vi.fn() },
}));

import { readUploadForDownload } from "../read-upload";

let storageRoot: string;

async function bytesIn(body: unknown): Promise<number[]> {
  return [
    ...new Uint8Array(await new Response(body as BodyInit).arrayBuffer()),
  ];
}

async function seedObject(key: string): Promise<void> {
  const file = join(storageRoot, key);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, BYTES);
}

beforeAll(async () => {
  storageRoot = await mkdtemp(join(tmpdir(), "read-upload-"));
  vi.stubEnv("STORAGE_PROVIDER", "local");
  vi.stubEnv("STORAGE_LOCAL_PATH", storageRoot);
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await rm(storageRoot, { recursive: true, force: true });
});

function signIn(activeOrganizationId: string | null): void {
  mockGetSession.mockResolvedValue({
    user: { id: "user-1", role: "user" },
    session: { activeOrganizationId },
  });
  mockMemberFindFirst.mockResolvedValue({
    role: "member",
    organization: { timezone: null },
  });
  mockOrganizationFindUnique.mockResolvedValue({ id: activeOrganizationId });
}

function queryCount(): number {
  return Object.values(uploadQueries).reduce(
    (sum, query) => sum + query.mock.calls.length,
    0,
  );
}

beforeEach(async () => {
  await rm(storageRoot, { recursive: true, force: true });
  await mkdir(storageRoot, { recursive: true });
  await seedObject(`orgs/${ORG_A}/editor-image/pub.jpg`);
  await seedObject(`orgs/${ORG_A}/private-scan/priv.pdf`);
  mockLoggerError.mockClear();
  providerFailure.error = null;
  uploadStore.rows = [
    {
      id: PUBLIC_ID,
      organizationId: ORG_A,
      key: `orgs/${ORG_A}/editor-image/pub.jpg`,
      fileName: "logo.png",
      mimeType: "image/png",
      visibility: "PUBLIC",
    },
    {
      id: PRIVATE_ID,
      organizationId: ORG_A,
      key: `orgs/${ORG_A}/private-scan/priv.pdf`,
      fileName: "raport.pdf",
      mimeType: "application/pdf",
      visibility: "ORGANIZATION",
    },
  ];
  mockGetSession.mockReset();
  mockGetSession.mockResolvedValue(null);
  mockMemberFindFirst.mockReset();
  mockOrganizationFindUnique.mockReset();
  Object.values(uploadQueries).forEach((query) => query.mockClear());
});

describe("readUploadForDownload", () => {
  it("zwraca 404 dla id, które nie jest uuid, bez zapytania do bazy i storage", async () => {
    const result = await readUploadForDownload("../../etc/passwd");

    expect(result).toEqual({ status: 404 });
    expect(queryCount()).toBe(0);
  });

  it("zwraca 404 dla nieistniejącego rekordu", async () => {
    const result = await readUploadForDownload(MISSING_ID);

    expect(result).toEqual({ status: 404 });
  });

  it("plik PUBLIC bez sesji daje 200 z nagłówkami z rekordu i nosniff", async () => {
    const result = await readUploadForDownload(PUBLIC_ID);

    expect(result.status).toBe(200);
    if (result.status !== 200) {
      return;
    }
    expect(await bytesIn(result.body)).toEqual([1, 2, 3, 4]);
    expect(result.headers).toMatchObject({
      "Content-Type": "image/png",
      "Content-Disposition":
        "inline; filename=\"logo.png\"; filename*=UTF-8''logo.png",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "public, max-age=31536000, immutable",
      "Content-Security-Policy": "sandbox; default-src 'none'",
    });
  });

  it("plik PUBLIC jest dostępny także z aktywną inną organizacją", async () => {
    signIn(ORG_B);

    const result = await readUploadForDownload(PUBLIC_ID);

    expect(result.status).toBe(200);
  });

  it("plik ORGANIZATION bez sesji daje 404 i nie czyta storage", async () => {
    const result = await readUploadForDownload(PRIVATE_ID);

    expect(result).toEqual({ status: 404 });
  });

  it("plik ORGANIZATION z aktywną organizacją pliku daje 200 z private, no-store, żeby przeglądarka nie oddała pliku po wylogowaniu", async () => {
    signIn(ORG_A);

    const result = await readUploadForDownload(PRIVATE_ID);

    expect(result.status).toBe(200);
    if (result.status !== 200) {
      return;
    }
    expect(await bytesIn(result.body)).toEqual([1, 2, 3, 4]);
    expect(result.headers).toMatchObject({
      "Content-Type": "application/pdf",
      "Content-Disposition":
        "inline; filename=\"raport.pdf\"; filename*=UTF-8''raport.pdf",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
      "Content-Security-Policy": "sandbox; default-src 'none'",
    });
  });

  it("plik ORGANIZATION z aktywną inną organizacją daje 404 i nie czyta storage", async () => {
    signIn(ORG_B);

    const result = await readUploadForDownload(PRIVATE_ID);

    expect(result).toEqual({ status: 404 });
  });

  it("plik ORGANIZATION z sesją bez aktywnej organizacji daje 404", async () => {
    signIn(null);

    const result = await readUploadForDownload(PRIVATE_ID);

    expect(result).toEqual({ status: 404 });
  });

  it("zwraca 404, gdy obiekt zniknął ze storage", async () => {
    await rm(join(storageRoot, `orgs/${ORG_A}/editor-image/pub.jpg`));

    const result = await readUploadForDownload(PUBLIC_ID);

    expect(result).toEqual({ status: 404 });
  });

  it("nazwa pliku z cudzysłowem i nową linią nie trafia surowa do Content-Disposition", async () => {
    uploadStore.rows[0]!.fileName = 'a"\r\nSet-Cookie: x=1.png';

    const result = await readUploadForDownload(PUBLIC_ID);

    expect(result.status).toBe(200);
    if (result.status === 200) {
      const disposition = result.headers["Content-Disposition"]!;
      expect(disposition).not.toMatch(/[\r\n]/);
      expect(disposition).toBe(
        "inline; filename=\"a___Set-Cookie: x=1.png\"; filename*=UTF-8''a%22%0D%0ASet-Cookie%3A%20x%3D1.png",
      );
    }
  });

  it("czyta plik PUBLIC organizacji A także po zalogowaniu do organizacji B, bo zakres pochodzi z rekordu", async () => {
    signIn(ORG_B);

    const result = await readUploadForDownload(PUBLIC_ID);

    expect(result.status).toBe(200);
  });

  it("returns 404 and logs an error with the upload id for a forged key of another organization", async () => {
    await seedObject(`orgs/${ORG_B}/editor-image/x.png`);
    uploadStore.rows[0]!.key = `orgs/${ORG_B}/editor-image/x.png`;

    const result = await readUploadForDownload(PUBLIC_ID);

    expect(result).toEqual({ status: 404 });
    expect(mockLoggerError).toHaveBeenCalledTimes(1);
    expect(mockLoggerError.mock.calls[0]![0]).toBe(
      "upload key rejected by storage scope",
    );
    expect(JSON.stringify(mockLoggerError.mock.calls[0])).toContain(PUBLIC_ID);
  });

  it("returns 404 for a forged key that points into the global scope", async () => {
    await seedObject("global/avatars/u1.png");
    uploadStore.rows[0]!.key = "global/avatars/u1.png";

    const result = await readUploadForDownload(PUBLIC_ID);

    expect(result).toEqual({ status: 404 });
    expect(mockLoggerError).toHaveBeenCalledTimes(1);
  });

  it("returns 404 and logs an error with the upload id when the stored purpose key is not a valid namespace", async () => {
    await seedObject(`orgs/${ORG_A}/profile_image/x.png`);
    uploadStore.rows[0]!.key = `orgs/${ORG_A}/profile_image/x.png`;

    const result = await readUploadForDownload(PUBLIC_ID);

    expect(result).toEqual({ status: 404 });
    expect(mockLoggerError).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(mockLoggerError.mock.calls[0])).toContain(PUBLIC_ID);
  });

  it("does not log an error for an object that is simply missing", async () => {
    await rm(join(storageRoot, `orgs/${ORG_A}/editor-image/pub.jpg`));

    await readUploadForDownload(PUBLIC_ID);

    expect(mockLoggerError).not.toHaveBeenCalled();
  });

  it("rethrows a provider error that is not a scope or key error instead of answering 404", async () => {
    const failure = new Error("disk failure");
    providerFailure.error = failure;

    await expect(readUploadForDownload(PUBLIC_ID)).rejects.toBe(failure);
    expect(mockLoggerError).not.toHaveBeenCalled();
  });
});
