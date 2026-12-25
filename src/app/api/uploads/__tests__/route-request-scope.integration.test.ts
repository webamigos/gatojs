import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const io = vi.hoisted(() => ({
  session: {
    value: null as null | {
      user: { id: string; role: string };
      session: { id: string; activeOrganizationId: string | null };
    },
  },
  putObject: vi.fn(),
  putObjectStream: vi.fn(),
  openObject: vi.fn(),
  deleteObject: vi.fn(),
  seen: [] as { call: string; organizationId: string | undefined }[],
}));

async function recordScope(call: string): Promise<void> {
  const { currentRequestOrganization } =
    await import("@/shared/lib/tenant-scope/request-organization");
  io.seen.push({ call, organizationId: currentRequestOrganization() });
}

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("@/modules.data.generated", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/modules.data.generated")>();
  return {
    ...original,
    modules: [
      ...original.modules,
      {
        key: "test-reports",
        nav: [],
        routePrefixes: [],
        uploadPurposes: [
          {
            key: "test-report",
            mimeTypes: ["application/pdf"],
            maxBytes: 1000,
            visibility: "organization",
          },
        ],
      },
    ],
  };
});
vi.mock("@/shared/lib/prisma", async (importOriginal) =>
  (await import("@/test/integration/query-scopes")).withSeenQueries(
    await importOriginal(),
  ),
);
vi.mock("@/server-registry.generated", async () => {
  const { queuedProbeRegistry } =
    await import("@/shared/lib/events/__tests__/queued-probe-registry");
  const { events } = await import("@/features/uploads/events");
  return {
    ...queuedProbeRegistry({
      module: "uploads",
      declared: events,
      subscribedTo: [],
      subjectField: "uploadId",
      auditSinks: [() => recordScope("audit sink")],
    }),
    moduleSubscribers: [
      {
        module: "probe",
        value: {
          "uploads.created": {
            id: "probe.scope",
            run: () => recordScope("subscriber"),
          },
        },
      },
    ],
  };
});
vi.mock("@/features/storage/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/storage/api")>()),
  putObject: io.putObject,
  putObjectStream: io.putObjectStream,
  openObject: io.openObject,
  deleteObject: io.deleteObject,
}));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next-intl/server", async () => {
  const { createUploadsIntlMock } =
    await import("@/features/uploads/services/commands/__tests__/uploads-intl-fixture");
  return createUploadsIntlMock({
    locale: "en",
    failTranslations: false,
    translationCalls: 0,
  });
});
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: vi.fn(async () => io.session.value) } },
}));

import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { scopesOf, seenQueries } from "@/test/integration/query-scopes";
import { GET } from "../[id]/route";
import { POST as POST_RAW } from "../raw/route";
import { POST } from "../route";

const BYTES = new Uint8Array([10, 20, 30]);

interface World {
  alice: { id: string };
  root: { id: string };
  orgA: { id: string };
  orgB: { id: string };
}

let world: World;

async function signInAs(
  user: { id: string },
  organization: { id: string } | null,
  role = "user",
): Promise<void> {
  const activeOrganizationId = organization?.id ?? null;
  const session = await createSession({
    userId: user.id,
    activeOrganizationId,
  });
  io.session.value = {
    user: { id: user.id, role },
    session: { id: session.id, activeOrganizationId },
  };
}

async function post(fields: Record<string, string> = {}): Promise<Response> {
  const png = await sharp({
    create: {
      width: 20,
      height: 20,
      channels: 3,
      background: { r: 1, g: 2, b: 3 },
    },
  })
    .png()
    .toBuffer();
  const form = new FormData();
  form.set("file", new File([new Uint8Array(png)], "photo.png"));
  form.set("purpose", "editor-image");
  for (const [name, value] of Object.entries(fields)) {
    form.set(name, value);
  }
  return POST(
    new Request("http://localhost/api/uploads", {
      method: "POST",
      body: form,
      headers: { "content-length": "2000" },
    }),
  );
}

async function postRaw(headers: Record<string, string> = {}) {
  return POST_RAW(
    new Request(
      `http://localhost/api/uploads/raw?purpose=test-report&organizationId=${world.orgB.id}`,
      {
        method: "POST",
        body: new Blob(["%PDF-1.7\n1 0 obj\n"]).stream(),
        headers: {
          "content-type": "application/octet-stream",
          "content-length": "17",
          "x-file-name": "report.pdf",
          ...headers,
        },
        duplex: "half",
      } as RequestInit,
    ),
  );
}

async function get(id: string): Promise<Response> {
  return GET(new Request(`http://localhost/api/uploads/${id}`), {
    params: Promise.resolve({ id }),
  });
}

async function seedUpload(
  organizationId: string,
  visibility: "PUBLIC" | "ORGANIZATION",
): Promise<string> {
  const id = randomUUID();
  await prisma.upload.create({
    data: {
      id,
      organizationId,
      uploadedById: null,
      purpose: "test",
      key: `orgs/${organizationId}/test/${id}.bin`,
      fileName: "report.pdf",
      mimeType: "application/pdf",
      size: 3,
      visibility,
    },
  });
  return id;
}

const countUploads = (organization: { id: string }) =>
  prisma.upload.count({ where: { organizationId: organization.id } });

beforeEach(async () => {
  await resetDatabase();
  io.session.value = null;
  io.putObject.mockImplementation(() => recordScope("putObject"));
  io.putObjectStream.mockImplementation(
    async (_scope: unknown, _key: unknown, body: ReadableStream) => {
      await recordScope("putObjectStream");
      await new Response(body).arrayBuffer();
      await recordScope("the end of the stream");
    },
  );
  io.openObject.mockImplementation(async () => {
    await recordScope("openObject");
    return {
      body: new Blob([BYTES]).stream(),
      contentType: "application/pdf",
      contentLength: 3,
    };
  });
  io.deleteObject.mockResolvedValue(undefined);
  const alice = await createUser({ email: "alice@a.example" });
  const root = await createUser({
    email: "root@x.example",
    role: "superadmin",
  });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: alice.id, role: "member" }],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [],
  });
  world = { alice, root, orgA, orgB };
  io.seen.length = 0;
  seenQueries.length = 0;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("POST /api/uploads", () => {
  it("stores the file of a user of A in A", async () => {
    await signInAs(world.alice, world.orgA);

    const response = await post();

    expect(response.status).toBe(201);
    expect(await countUploads(world.orgA)).toBe(1);
    expect(await countUploads(world.orgB)).toBe(0);
  });

  it("does all its work in the scope of A: the storage, the row, the audit and the event", async () => {
    await signInAs(world.alice, world.orgA);

    await post();

    expect(scopesOf("Upload.create")).toEqual([world.orgA.id]);
    expect(io.seen).toEqual([
      { call: "putObject", organizationId: world.orgA.id },
      { call: "audit sink", organizationId: world.orgA.id },
      { call: "subscriber", organizationId: world.orgA.id },
    ]);
  });

  it("ignores an organizationId of B in the form", async () => {
    await signInAs(world.alice, world.orgA);

    const response = await post({ organizationId: world.orgB.id });

    expect(response.status).toBe(201);
    expect(await countUploads(world.orgA)).toBe(1);
    expect(await countUploads(world.orgB)).toBe(0);
  });

  it("answers 401 without a session and stores nothing", async () => {
    const response = await post();

    expect(response.status).toBe(401);
    expect(io.putObject).not.toHaveBeenCalled();
    expect(await countUploads(world.orgA)).toBe(0);
  });

  it("answers 403 without an active organization and stores nothing", async () => {
    await signInAs(world.alice, null);

    const response = await post();

    expect(response.status).toBe(403);
    expect(io.putObject).not.toHaveBeenCalled();
    expect(await countUploads(world.orgA)).toBe(0);
  });

  it("answers 403 to a user of A whose session names B", async () => {
    await signInAs(world.alice, world.orgB);

    const response = await post();

    expect(response.status).toBe(403);
    expect(await countUploads(world.orgB)).toBe(0);
  });

  it("answers 403 in service mode without the confirmation and stores nothing", async () => {
    await signInAs(world.root, world.orgA, "superadmin");

    const response = await post();

    expect(response.status).toBe(403);
    expect(io.putObject).not.toHaveBeenCalled();
    expect(await countUploads(world.orgA)).toBe(0);
  });

  it("answers 403 in service mode of A with the confirmation of B", async () => {
    await signInAs(world.root, world.orgA, "superadmin");

    const response = await post({
      serviceModeConfirmation: JSON.stringify({
        serviceModeConfirmed: true,
        organizationId: world.orgB.id,
      }),
    });

    expect(response.status).toBe(403);
    expect(await countUploads(world.orgA)).toBe(0);
    expect(await countUploads(world.orgB)).toBe(0);
  });

  it("stores the file in the scope of A in service mode with the confirmation of A", async () => {
    await signInAs(world.root, world.orgA, "superadmin");

    const response = await post({
      serviceModeConfirmation: JSON.stringify({
        serviceModeConfirmed: true,
        organizationId: world.orgA.id,
      }),
    });

    expect(response.status).toBe(201);
    expect(scopesOf("Upload.create")).toEqual([world.orgA.id]);
  });
});

describe("POST /api/uploads/raw", () => {
  it("does all its work in the scope of A: the storage, the row, the audit and the event", async () => {
    await signInAs(world.alice, world.orgA);

    const response = await postRaw();

    expect(response.status).toBe(201);
    expect(scopesOf("Upload.create")).toEqual([world.orgA.id]);
    expect(io.seen).toEqual([
      { call: "putObjectStream", organizationId: world.orgA.id },
      { call: "the end of the stream", organizationId: world.orgA.id },
      { call: "audit sink", organizationId: world.orgA.id },
      { call: "subscriber", organizationId: world.orgA.id },
    ]);
    expect(await countUploads(world.orgA)).toBe(1);
    expect(await countUploads(world.orgB)).toBe(0);
  });

  it("answers 403 to a user of A whose session names B and stores nothing", async () => {
    await signInAs(world.alice, world.orgB);

    const response = await postRaw();

    expect(response.status).toBe(403);
    expect(io.putObjectStream).not.toHaveBeenCalled();
    expect(await countUploads(world.orgB)).toBe(0);
  });

  it("answers 403 in service mode of A with the confirmation of B, and 201 with the one of A", async () => {
    await signInAs(world.root, world.orgA, "superadmin");
    const confirmationOf = (organization: { id: string }) => ({
      "x-service-mode-confirmation": JSON.stringify({
        serviceModeConfirmed: true,
        organizationId: organization.id,
      }),
    });

    const unconfirmed = await postRaw();
    const foreign = await postRaw(confirmationOf(world.orgB));
    const rowsAfterTheRefusals = await countUploads(world.orgA);
    const confirmed = await postRaw(confirmationOf(world.orgA));

    expect(unconfirmed.status).toBe(403);
    expect(foreign.status).toBe(403);
    expect(rowsAfterTheRefusals).toBe(0);
    expect(confirmed.status).toBe(201);
    expect(scopesOf("Upload.create")).toEqual([world.orgA.id]);
  });
});

describe("GET /api/uploads/<id>", () => {
  it("answers 404 to a user of A for a private file of B and does not read it", async () => {
    const id = await seedUpload(world.orgB.id, "ORGANIZATION");
    await signInAs(world.alice, world.orgA);

    const response = await get(id);

    expect(response.status).toBe(404);
    expect(io.openObject).not.toHaveBeenCalled();
  });

  it("answers 404 without a session for a private file and does not read it", async () => {
    const id = await seedUpload(world.orgA.id, "ORGANIZATION");

    const response = await get(id);

    expect(response.status).toBe(404);
    expect(io.openObject).not.toHaveBeenCalled();
  });

  it("answers 200 to a user of A for a public file of B, without a scope", async () => {
    const id = await seedUpload(world.orgB.id, "PUBLIC");
    await signInAs(world.alice, world.orgA);

    const response = await get(id);

    expect(response.status).toBe(200);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(BYTES);
    expect(io.seen).toEqual([
      { call: "openObject", organizationId: undefined },
    ]);
  });

  it("reads a private file of A for a user of A in the scope of A", async () => {
    const id = await seedUpload(world.orgA.id, "ORGANIZATION");
    await signInAs(world.alice, world.orgA);

    const response = await get(id);

    expect(response.status).toBe(200);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(BYTES);
    expect(io.seen).toEqual([
      { call: "openObject", organizationId: world.orgA.id },
    ]);
  });
});
