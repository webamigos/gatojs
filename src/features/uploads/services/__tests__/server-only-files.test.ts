// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const SERVER_ID = "11111111-1111-4111-8111-111111111111";
const ORDINARY_ID = "22222222-2222-4222-8222-222222222222";

type Row = Record<string, unknown> & { id: string; key: string };

const { io, prismaFake } = vi.hoisted(() => {
  const io = {
    rows: [] as Row[],
    role: "member",
    session: null as unknown,
    openedKeys: [] as string[],
    deletedKeys: [] as string[],
    audited: [] as unknown[],
    emitted: [] as unknown[],
  };

  function fits(value: unknown, condition: unknown): boolean {
    if (typeof condition !== "object" || condition === null) {
      return value === condition;
    }
    const {
      equals,
      in: among,
      not,
      notIn,
    } = condition as {
      equals?: unknown;
      in?: unknown[];
      not?: unknown;
      notIn?: unknown[];
    };
    return (
      (equals === undefined || value === equals) &&
      (among === undefined || among.includes(value)) &&
      (notIn === undefined || !notIn.includes(value)) &&
      (not === undefined || !fits(value, not))
    );
  }

  function matches(row: Row, where: Record<string, unknown> = {}): boolean {
    return Object.entries(where).every(([field, condition]) => {
      const parts = [condition].flat() as Record<string, unknown>[];
      if (field === "AND") {
        return parts.every((part) => matches(row, part));
      }
      if (field === "NOT") {
        return parts.every((part) => !matches(row, part));
      }
      return fits(row[field], condition);
    });
  }

  interface Query {
    where?: Record<string, unknown>;
    skip?: number;
    take?: number;
  }
  const rowsOf = ({ where }: Query) =>
    io.rows.filter((row) => matches(row, where));
  const first = async (query: Query) => rowsOf(query)[0] ?? null;
  const upload = {
    findFirst: first,
    findUnique: first,
    findMany: async (query: Query) => {
      const { skip = 0, take = Infinity } = query;
      return rowsOf(query).slice(skip, skip + take);
    },
    deleteMany: async (query: Query) => {
      const gone = rowsOf(query);
      io.rows = io.rows.filter((row) => !gone.includes(row));
      return { count: gone.length };
    },
  };
  const tables = {
    upload,
    member: {
      findFirst: async () => ({
        role: io.role,
        organization: { timezone: null },
      }),
    },
    organization: {
      findUnique: async () => ({ id: "org-a", timezone: null }),
    },
  };
  const prismaFake = {
    ...tables,
    $transaction: (work: (tx: unknown) => Promise<unknown>) => work(tables),
  };
  return { io, prismaFake };
});

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next-intl/server", async () => {
  const { createUploadsIntlMock } =
    await import("../commands/__tests__/uploads-intl-fixture");
  return createUploadsIntlMock({
    locale: "en",
    failTranslations: false,
    translationCalls: 0,
  });
});
vi.mock("@/i18n/routing", () => ({
  redirect: () => {
    throw new Error("NEXT_REDIRECT");
  },
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: async () => io.session } },
}));
vi.mock("@/shared/lib/prisma", () => ({ prisma: prismaFake }));
vi.mock("@/shared/lib/audit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/audit")>()),
  trackAudit: async (entry: unknown) => {
    io.audited.push(entry);
  },
}));
vi.mock("@/features/storage/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/storage/api")>()),
  openObject: async (_scope: unknown, key: string) => {
    io.openedKeys.push(key);
    return {
      body: new Response("content").body,
      contentType: "application/pdf",
      contentLength: 7,
    };
  },
  deleteObject: async (_scope: unknown, key: string) => {
    io.deletedKeys.push(key);
  },
}));
vi.mock("@/server-registry.generated", async () => {
  const { events } = await import("../../events");
  return {
    gatoConfig: {},
    auditSinks: [],
    jobRuntimes: [],
    moduleJobs: [],
    moduleSchedules: [],
    moduleCommandHooks: [],
    moduleEvents: [{ module: "uploads", value: events }],
    moduleSubscribers: [
      {
        module: "probe",
        value: {
          "uploads.deleted": {
            id: "probe.record",
            run: (event: unknown) => {
              io.emitted.push(event);
            },
          },
        },
      },
    ],
  };
});

import { deleteUploadCommand } from "../commands/upload-commands";
import { listUploadsQuery } from "../queries/list-uploads-query";
import { readUploadForDownload } from "../read-upload";

function row(id: string, visibility: string): Row {
  return {
    id,
    organizationId: "org-a",
    uploadedById: "user-1",
    purpose: "report-file",
    key: `orgs/org-a/report-file/${id}.pdf`,
    fileName: "report.pdf",
    mimeType: "application/pdf",
    size: 7,
    visibility,
    createdAt: new Date("2026-12-01T10:00:00.000Z"),
    uploadedBy: { name: "Anna" },
  };
}

beforeEach(() => {
  io.rows = [row(SERVER_ID, "SERVER"), row(ORDINARY_ID, "ORGANIZATION")];
  io.openedKeys = [];
  io.deletedKeys = [];
  io.audited = [];
  io.emitted = [];
  io.session = {
    user: { id: "user-1", role: "user" },
    session: { activeOrganizationId: "org-a" },
  };
});

describe.each(["member", "owner"])(
  "the ordinary entrances for an author who is %s",
  (role) => {
    beforeEach(() => {
      io.role = role;
    });

    it("do not give out a file of the server and do not open the storage for it", async () => {
      expect(await readUploadForDownload(SERVER_ID)).toEqual({ status: 404 });
      expect(io.openedKeys).toEqual([]);

      expect(await readUploadForDownload(ORDINARY_ID)).toMatchObject({
        status: 200,
      });
      expect(io.openedKeys).toEqual([
        "orgs/org-a/report-file/22222222-2222-4222-8222-222222222222.pdf",
      ]);
    });

    it("do not delete a file of the server", async () => {
      expect(await deleteUploadCommand({ id: SERVER_ID })).toEqual({
        success: false,
        code: "uploads.not-found",
        error: "The file was not found",
      });
      expect(io.rows).toHaveLength(2);
      expect(io.deletedKeys).toEqual([]);
      expect(io.audited).toEqual([]);
      expect(io.emitted).toEqual([]);

      expect(await deleteUploadCommand({ id: ORDINARY_ID })).toEqual({
        success: true,
      });
      expect(io.rows).toMatchObject([{ id: SERVER_ID }]);
      expect(io.deletedKeys).toHaveLength(1);
      expect(io.audited).toHaveLength(1);
      expect(io.emitted).toHaveLength(1);
    });

    it("do not list a file of the server or count it on a page", async () => {
      const { items, hasMore } = await listUploadsQuery({
        limit: 1,
        offset: 0,
      });

      expect(items).toMatchObject([
        { id: "22222222-2222-4222-8222-222222222222", name: "report.pdf" },
      ]);
      expect(items).toHaveLength(1);
      expect(hasMore).toBe(false);
    });
  },
);

describe("a file of the server without a session", () => {
  it("is not given out, next to a public file that is", async () => {
    io.session = null;
    io.rows = [row(SERVER_ID, "SERVER"), row(ORDINARY_ID, "PUBLIC")];

    expect(await readUploadForDownload(SERVER_ID)).toEqual({ status: 404 });
    expect(await readUploadForDownload(ORDINARY_ID)).toMatchObject({
      status: 200,
    });
    expect(io.openedKeys).toHaveLength(1);
  });
});
