import { createHmac } from "node:crypto";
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
vi.mock("@/modules.data.generated", async (importOriginal) => {
  const { withTestPurposes } =
    await import("@/features/uploads/services/__tests__/server-upload-registry.fixture");
  return withTestPurposes(
    await importOriginal<typeof import("@/modules.data.generated")>(),
  );
});

import { apiKeyRoute } from "@/features/api-keys/services/api-key-route";
import { deleteUpload, openUpload, saveUpload } from "@/features/uploads/api";
import {
  allUploads,
  closeStorage,
  INVOICE,
  openWorld,
  ORG_A,
  ORG_B,
  seedFile,
  storedText,
  type UploadWorld,
} from "@/features/uploads/services/__tests__/server-upload-world.fixture";
import { flushCallLog } from "@/shared/lib/call-log";
import { prisma } from "@/shared/lib/prisma";

const KEY_A = "gato_project_live_uploadOrgA001";
const KEY_B = "gato_project_live_uploadOrgB002";
const ROUTE = { module: "uploads", scope: "organization:read" };

let world: UploadWorld;
let keyIdOfA: string;

async function seedKey(
  organizationId: string,
  plaintext: string,
): Promise<string> {
  const { id } = await prisma.apiKey.create({
    data: {
      organizationId,
      name: "Scanner",
      displayPrefix: "gato_project_live_",
      hashedKey: createHmac("sha256", process.env.API_KEY_PEPPER ?? "")
        .update(plaintext)
        .digest("hex"),
      scopes: ["organization:read"],
    },
    select: { id: true },
  });
  return id;
}

function requestWith(key: string, body?: string): Request {
  return new Request("http://localhost/api/v1/documents", {
    method: "POST",
    headers: { authorization: `Bearer ${key}` },
    body,
  });
}

const saveDocument = apiKeyRoute(
  { ...ROUTE, operation: "documents.create" },
  async ({ request, context }) => {
    const saved = await saveUpload(context, {
      purpose: "document",
      fileName: "scan.pdf",
      content: { stream: request.body ?? new Blob().stream(), size: 19 },
    });
    if (!saved.ok) {
      return Response.json({ error: saved.code }, { status: 422 });
    }
    await saved.afterCommit();
    return Response.json({ id: saved.upload.id }, { status: 201 });
  },
);

beforeEach(async () => {
  await flushCallLog();
  world = await openWorld();
  keyIdOfA = await seedKey(ORG_A, KEY_A);
  await seedKey(ORG_B, KEY_B);
});

afterEach(closeStorage);

afterAll(async () => {
  await flushCallLog();
  await prisma.$disconnect();
});

describe("a route for an API key that saves a file", () => {
  it("saves the body without an author, with the key in the audit log", async () => {
    const response = await saveDocument(requestWith(KEY_A, INVOICE));

    expect(response.status).toBe(201);
    const { id } = (await response.json()) as { id: string };
    const key = `orgs/${ORG_A}/document/${id}.pdf`;
    expect(await allUploads()).toMatchObject([
      { id, organizationId: ORG_A, uploadedById: null, key },
    ]);
    expect(await storedText(world.storage, key)).toBe("%PDF-1.7\ninvoice 17");
    expect(
      await prisma.auditLog.findMany({
        where: { organizationId: ORG_A },
        select: {
          action: true,
          entityId: true,
          userId: true,
          channel: true,
          credentialId: true,
        },
      }),
    ).toEqual([
      {
        action: "upload.created",
        entityId: id,
        userId: null,
        channel: "API",
        credentialId: keyIdOfA,
      },
    ]);
  });

  it("cannot read or delete a file of another organization", async () => {
    const file = await seedFile(world.storage, {
      organizationId: ORG_A,
      uploadedById: world.anna,
      name: "seeded.pdf",
    });
    const route = apiKeyRoute(
      { ...ROUTE, operation: "documents.remove" },
      async ({ context }) =>
        Response.json([
          await openUpload(context, file.id),
          await deleteUpload(context, file.id),
        ]),
    );

    const response = await route(requestWith(KEY_B));

    expect(await response.json()).toEqual([
      { ok: false, code: "uploads.not-found" },
      { ok: false, code: "uploads.not-found" },
    ]);
    expect(await allUploads()).toMatchObject([{ id: file.id }]);
    expect(world.storage.keys()).toEqual([file.key]);
  });
});
