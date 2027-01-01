import sharp from "sharp";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const { currentSession } = vi.hoisted(() => ({
  currentSession: {
    value: null as null | {
      user: { id: string; role: string };
      session: { id: string; activeOrganizationId: string };
    },
  },
}));

vi.mock("@/gato.config", () => ({
  default: {
    security: { requestTenantGuard: "error" },
    organizationRoles: {
      archivist: {
        base: "member",
        label: { en: "Archivist", pl: "Archiwista" },
        permissions: ["uploads.view-all"],
      },
    },
  },
}));
vi.mock("@/server-registry.generated", async () => {
  const { recordingUploadsRegistry } =
    await import("./server-upload-registry.fixture");
  return recordingUploadsRegistry();
});
vi.mock("@/modules.data.generated", async (importOriginal) => {
  const { withTestPurposes } = await import("./server-upload-registry.fixture");
  const { withReportFile } = await import("./server-only-purpose.fixture");
  return withReportFile(
    withTestPurposes(
      await importOriginal<typeof import("@/modules.data.generated")>(),
    ),
  );
});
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
  auth: { api: { getSession: async () => currentSession.value } },
}));

import { GET } from "@/app/api/uploads/[id]/route";
import { prisma } from "@/shared/lib/prisma";
import { createSession, createUser } from "@/test/integration/database";
import { deleteUpload, openUpload, saveUpload } from "../../api";
import { deleteUploadCommand } from "../commands/upload-commands";
import {
  declareReportFile,
  openReportFileToTheOrganization,
  removeReportFile,
} from "./server-only-purpose.fixture";
import {
  audited,
  delivered,
  forgetAnnouncements,
} from "./server-upload-registry.fixture";
import {
  allUploads,
  bytesOf,
  cleanUpAfter,
  closeStorage,
  inRequestOf,
  INVOICE,
  openStorage,
  openWorld,
  ORG_A,
  ORG_B,
  personOf,
  seedFile,
  type UploadWorld,
} from "./server-upload-world.fixture";

const NOT_FOUND = { ok: false, code: "uploads.not-found" };
const COMMAND_NOT_FOUND = {
  success: false,
  code: "uploads.not-found",
  error: "The file was not found",
};
const REFUSED_DOWNLOAD = { status: 404, headers: {}, text: "" };

type Person = "author" | "owner" | "admin" | "superadmin" | "stranger";

let world: UploadWorld;
let superadmin: string;
let openedKeys: string[];

async function signInAs(person: Person): Promise<void> {
  const people: Record<Person, [string, string, string]> = {
    author: [world.marek, "user", ORG_A],
    owner: [world.anna, "user", ORG_A],
    admin: [world.olga, "user", ORG_A],
    superadmin: [superadmin, "superadmin", ORG_A],
    stranger: [world.celina, "user", ORG_B],
  };
  const [userId, role, organizationId] = people[person];
  const { id } = await createSession({
    userId,
    activeOrganizationId: organizationId,
  });
  currentSession.value = {
    user: { id: userId, role },
    session: { id, activeOrganizationId: organizationId },
  };
}

async function seedReport(
  uploadedById: string | null = world.marek,
): Promise<{ id: string; key: string }> {
  const key = `orgs/${ORG_A}/report-file/report.pdf`;
  await world.storage.put(key, bytesOf(INVOICE), "application/pdf");
  return prisma.upload.create({
    data: {
      organizationId: ORG_A,
      uploadedById,
      purpose: "report-file",
      key,
      fileName: "report.pdf",
      mimeType: "application/pdf",
      size: 19,
      visibility: "SERVER",
    },
    select: { id: true, key: true },
  });
}

const seedOrdinary = (visibility: "PUBLIC" | "ORGANIZATION" = "ORGANIZATION") =>
  seedFile(world.storage, {
    organizationId: ORG_A,
    uploadedById: world.marek,
    name: "ordinary.pdf",
    visibility,
  });

async function saveReport(id?: string): Promise<string> {
  const saved = await inRequestOf(personOf(world.marek), (context) =>
    saveUpload(context, {
      id,
      purpose: "report-file",
      fileName: "report.pdf",
      content: bytesOf(INVOICE),
    }),
  );
  if (!saved.ok) {
    throw new Error(`The report was not saved: ${saved.code}`);
  }
  return saved.upload.id;
}

function watchOpenedObjects(): void {
  const memory = world.storage;
  openStorage(
    {
      get: (key) => {
        openedKeys.push(key);
        return memory.get(key);
      },
      getStream: (key) => {
        openedKeys.push(key);
        return memory.getStream(key);
      },
    },
    memory,
  );
}

async function download(id: string) {
  const response = await GET(
    new Request(`http://localhost/api/uploads/${id}`),
    { params: Promise.resolve({ id }) },
  );
  return {
    status: response.status,
    headers: Object.fromEntries(response.headers),
    text: await response.text(),
  };
}

beforeEach(async () => {
  declareReportFile();
  currentSession.value = null;
  openedKeys = [];
  world = await openWorld();
  const root = await createUser({
    email: "root@example.com",
    role: "superadmin",
  });
  superadmin = root.id;
});

afterEach(closeStorage);

afterAll(async () => {
  await prisma.$disconnect();
});

describe("saving a file on the server", () => {
  it("records a file of a purpose of the server as SERVER, next to the other values", async () => {
    const image = await sharp({
      create: { width: 4, height: 4, channels: 3, background: "#336699" },
    })
      .png()
      .toBuffer();
    const files = [
      { purpose: "report-file", fileName: "a.pdf", content: bytesOf(INVOICE) },
      { purpose: "document", fileName: "b.pdf", content: bytesOf(INVOICE) },
      {
        purpose: "avatar",
        fileName: "c.png",
        content: new Uint8Array(image),
      },
    ];

    for (const file of files) {
      const saved = await inRequestOf(personOf(world.anna), (context) =>
        saveUpload(context, file),
      );
      expect(saved.ok).toBe(true);
    }

    const rows = await allUploads();
    expect(
      rows.map(({ purpose, visibility }) => [purpose, visibility]),
    ).toEqual([
      ["report-file", "SERVER"],
      ["document", "ORGANIZATION"],
      ["avatar", "PUBLIC"],
    ]);
  });

  it("records SERVER also with an id of the caller in the transaction of the caller", async () => {
    const id = "5b6f9c1e-3f0a-5c7d-9e21-0a4f6d2b8c11";

    const saved = await inRequestOf(personOf(world.anna), (context) =>
      prisma.$transaction((tx) =>
        saveUpload(
          context,
          {
            id,
            purpose: "report-file",
            fileName: "report.pdf",
            content: bytesOf(INVOICE),
          },
          { tx },
        ),
      ),
    );

    expect(saved).toMatchObject({
      ok: true,
      upload: {
        id: "5b6f9c1e-3f0a-5c7d-9e21-0a4f6d2b8c11",
        url: "/api/uploads/5b6f9c1e-3f0a-5c7d-9e21-0a4f6d2b8c11",
      },
    });
    expect(await allUploads()).toMatchObject([{ id, visibility: "SERVER" }]);
  });
});

describe("GET /api/uploads/{id} of a file of the server", () => {
  it.each([
    ["the author", "author", "ORGANIZATION"],
    ["an owner", "owner", "ORGANIZATION"],
    ["an admin", "admin", "ORGANIZATION"],
    ["a superadmin in service mode", "superadmin", "ORGANIZATION"],
    ["a person of another organization", "stranger", "PUBLIC"],
    ["a person without a session", null, "PUBLIC"],
  ] as const)(
    "is 404 for %s, who can open an ordinary file, and the storage stays closed",
    async (_name, person, visibility) => {
      const report = await seedReport();
      const ordinary = await seedOrdinary(visibility);
      if (person !== null) {
        await signInAs(person);
      }
      watchOpenedObjects();

      expect(await download(report.id)).toEqual(REFUSED_DOWNLOAD);
      expect(openedKeys).toEqual([]);

      expect(await download(ordinary.id)).toMatchObject({
        status: 200,
        text: "%PDF-1.7\ninvoice 17",
      });
      expect(openedKeys).toEqual([ordinary.key]);
    },
  );

  it("is the same answer as for an id that no file has", async () => {
    await signInAs("author");

    expect(await download("5b6f9c1e-3f0a-7c7d-9e21-0a4f6d2b8c99")).toEqual(
      REFUSED_DOWNLOAD,
    );
  });

  it("is 404 for the person who has just saved it", async () => {
    const id = await saveReport();
    await signInAs("author");

    expect(await download(id)).toEqual(REFUSED_DOWNLOAD);
  });

  it.each([
    ["is gone from the code", removeReportFile],
    ["is open to the organization now", openReportFileToTheOrganization],
  ])("stays 404 when its purpose %s", async (_name, change) => {
    const id = await saveReport();
    await signInAs("author");

    change();

    expect(await download(id)).toEqual(REFUSED_DOWNLOAD);
    expect(await allUploads()).toMatchObject([{ id, visibility: "SERVER" }]);
  });
});

describe("openUpload of a file of the server", () => {
  it("gives the file to code that works for its organization, whoever saved it", async () => {
    const report = await seedReport();

    const opened = await inRequestOf(personOf(world.olga), (context) =>
      openUpload(context, report.id),
    );

    expect(opened).toEqual({
      ok: true,
      upload: {
        id: report.id,
        url: `/api/uploads/${report.id}`,
        fileName: "report.pdf",
        mimeType: "application/pdf",
        size: 19,
      },
      body: expect.any(ReadableStream),
    });
    if (opened.ok) {
      expect(await new Response(opened.body).text()).toBe(
        "%PDF-1.7\ninvoice 17",
      );
    }
  });

  it("does not find it in another organization", async () => {
    const report = await seedReport();
    watchOpenedObjects();

    const opened = await inRequestOf(personOf(world.celina, ORG_B), (context) =>
      openUpload(context, report.id),
    );

    expect(opened).toEqual(NOT_FOUND);
    expect(openedKeys).toEqual([]);
  });
});

describe("the command uploads.delete on a file of the server", () => {
  it.each([
    ["the author", "author"],
    ["an owner, who may delete files of others", "owner"],
    ["an admin, who may delete files of others", "admin"],
    ["a superadmin in service mode with a confirmation", "superadmin"],
  ] as const)(
    "does not find it for %s, who can delete an ordinary file",
    async (_name, person) => {
      const report = await seedReport();
      const ordinary = await seedOrdinary();
      await signInAs(person);
      const confirmation = {
        serviceModeConfirmed: true,
        organizationId: ORG_A,
      };

      const refused = await deleteUploadCommand(
        { id: report.id },
        confirmation,
      );

      expect(refused).toEqual(COMMAND_NOT_FOUND);
      expect(await allUploads()).toHaveLength(2);
      expect(world.storage.keys()).toEqual([ordinary.key, report.key]);
      expect(audited).toEqual([]);
      expect(delivered).toEqual([]);

      const deleted = await deleteUploadCommand(
        { id: ordinary.id },
        confirmation,
      );

      expect(deleted).toEqual({ success: true });
      expect(await allUploads()).toMatchObject([{ id: report.id }]);
      expect(world.storage.keys()).toEqual([report.key]);
      expect(audited).toMatchObject([
        { action: "upload.deleted", entityId: ordinary.id },
      ]);
      expect(delivered).toMatchObject([
        { name: "uploads.deleted", payload: { uploadId: ordinary.id } },
      ]);
    },
  );

  it("does not tell a person who sees all files that the file exists", async () => {
    const report = await seedReport(world.anna);
    const ordinary = await seedFile(world.storage, {
      organizationId: ORG_A,
      uploadedById: world.anna,
      name: "ordinary.pdf",
    });
    await prisma.member.updateMany({
      where: { userId: world.marek, organizationId: ORG_A },
      data: { role: "archivist" },
    });
    await signInAs("author");

    expect(await deleteUploadCommand({ id: report.id })).toEqual(
      COMMAND_NOT_FOUND,
    );
    expect(await deleteUploadCommand({ id: ordinary.id })).toEqual({
      success: false,
      code: "uploads.delete-denied",
      error: "You do not have permission to delete this file",
    });
    expect(await allUploads()).toHaveLength(2);
  });

  it("does not find it after its purpose is gone from the code", async () => {
    const id = await saveReport();
    await signInAs("owner");
    forgetAnnouncements();

    removeReportFile();

    expect(await deleteUploadCommand({ id })).toEqual(COMMAND_NOT_FOUND);
    expect(await allUploads()).toMatchObject([{ id }]);
    expect(audited).toEqual([]);
    expect(delivered).toEqual([]);
  });
});

describe("deleteUpload of a file of the server", () => {
  it("deletes the row and the object once, with one event and one audit entry", async () => {
    const report = await seedReport();
    const deleteReport = () =>
      inRequestOf(personOf(world.olga), (context) =>
        deleteUpload(context, report.id),
      );

    expect(await deleteReport()).toEqual({
      ok: true,
      afterCommit: expect.any(Function),
    });
    expect(await deleteReport()).toEqual(NOT_FOUND);

    expect(await allUploads()).toEqual([]);
    expect(world.storage.keys()).toEqual([]);
    expect(delivered).toMatchObject([
      { name: "uploads.deleted", payload: { uploadId: report.id } },
    ]);
    expect(audited).toMatchObject([
      {
        action: "upload.deleted",
        entityId: report.id,
        oldData: { purpose: "report-file", key: report.key, size: 19 },
      },
    ]);
  });

  it("does not find it in another organization, and the file stays", async () => {
    const report = await seedReport();

    const deleted = await inRequestOf(
      personOf(world.celina, ORG_B),
      (context) => deleteUpload(context, report.id),
    );

    expect(deleted).toEqual(NOT_FOUND);
    expect(await allUploads()).toMatchObject([{ id: report.id }]);
    expect(world.storage.keys()).toEqual([report.key]);
    expect(audited).toEqual([]);
    expect(delivered).toEqual([]);
  });
});

describe("the clean-up of files without a row", () => {
  it("deletes an old object of the purpose of the server without a row and keeps the one with a row", async () => {
    const report = await seedReport();
    await world.storage.put(
      `orgs/${ORG_A}/report-file/orphan.pdf`,
      bytesOf(INVOICE),
      "application/pdf",
    );
    await world.storage.put(
      `orgs/${ORG_B}/report-file/orphan.pdf`,
      bytesOf(INVOICE),
      "application/pdf",
    );

    await cleanUpAfter(48);

    expect(world.storage.keys()).toEqual([
      report.key,
      `orgs/${ORG_B}/report-file/orphan.pdf`,
    ]);
    expect(await allUploads()).toMatchObject([{ id: report.id }]);
  });
});
