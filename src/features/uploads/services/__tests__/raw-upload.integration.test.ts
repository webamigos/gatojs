import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const { currentSession, mockTrackAudit } = vi.hoisted(() => ({
  mockTrackAudit: vi.fn(),
  currentSession: {
    value: null as null | {
      user: { id: string; role: string };
      session: { id: string; activeOrganizationId: string | null };
    },
  },
}));

vi.mock("@/modules.data.generated", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/modules.data.generated")>();
  return {
    ...original,
    modules: [
      ...original.modules,
      {
        key: "test-plans",
        nav: [],
        routePrefixes: [],
        uploadPurposes: [
          {
            key: "test-plan",
            mimeTypes: ["application/pdf"],
            textFormats: [
              {
                mimeType: "text/calendar",
                extension: "ics",
                startsWith: "BEGIN:VCALENDAR",
              },
            ],
            maxBytes: 8_388_608,
            visibility: "organization",
          },
        ],
      },
    ],
  };
});
vi.mock("@/shared/lib/audit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/audit")>()),
  trackAudit: (event: unknown) => mockTrackAudit(event),
}));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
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
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: vi.fn(async () => currentSession.value) } },
}));

import { GET } from "@/app/api/uploads/[id]/route";
import { POST } from "@/app/api/uploads/raw/route";
import {
  type ObjectStorage,
  withoutStorageScope,
} from "@/features/storage/api";
import {
  type InMemoryStorage,
  useInMemoryStorage,
} from "@/features/storage/testing";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { keepUntilTestEnds } from "@/test/keep-until-test-ends";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

const CALENDAR = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n";
const YESTERDAY = new Date(Date.now() - 24 * 60 * 60 * 1000);

interface World {
  alice: { id: string };
  bob: { id: string };
  root: { id: string };
  orgA: { id: string };
  orgB: { id: string };
}

let world: World;
let restoreStorage: (() => void) | undefined;

async function signInAs(
  user: { id: string },
  organization: { id: string },
  role = "user",
): Promise<void> {
  const session = await createSession({
    userId: user.id,
    activeOrganizationId: organization.id,
  });
  currentSession.value = {
    user: { id: user.id, role },
    session: { id: session.id, activeOrganizationId: organization.id },
  };
}

function send({
  body = CALENDAR,
  length = Buffer.byteLength(body as string),
  fileName = "plan.ics",
  headers = {},
  query = "",
  signal,
}: {
  body?: BodyInit;
  length?: number;
  fileName?: string;
  headers?: Record<string, string>;
  query?: string;
  signal?: AbortSignal;
} = {}): Promise<Response> {
  return POST(
    keepUntilTestEnds(
      new Request(
        `http://localhost/api/uploads/raw?purpose=test-plan${query}`,
        {
          method: "POST",
          body,
          signal,
          headers: {
            "content-type": "application/octet-stream",
            "content-length": String(length),
            "x-file-name": fileName,
            ...headers,
          },
          duplex: "half",
        } as RequestInit,
      ),
    ),
  );
}

function read(id: string): Promise<Response> {
  return GET(new Request(`http://localhost/api/uploads/${id}`), {
    params: Promise.resolve({ id }),
  });
}

async function withFaults(
  faults: (real: ObjectStorage) => Partial<ObjectStorage>,
): Promise<void> {
  await withoutStorageScope("test setup", async (real) => {
    const faulty = { ...real, ...faults(real) } as InMemoryStorage;
    restoreStorage = useInMemoryStorage(faulty).reset;
  });
}

function objectsOf(organization: { id: string }): Promise<string[]> {
  return withoutStorageScope("test assertion", async (provider) => {
    const page = await provider.list(`orgs/${organization.id}/`);
    return page.items.map((item) => item.key);
  });
}

const rowsOf = (organization: { id: string }) =>
  prisma.upload.findMany({ where: { organizationId: organization.id } });

const countAllRows = () =>
  withoutTenantScope("test assertion", () => prisma.upload.count());

beforeEach(async () => {
  await resetDatabase();
  mockTrackAudit.mockReset();
  mockTrackAudit.mockResolvedValue(undefined);
  currentSession.value = null;
  const alice = await createUser({ email: "alice@example.com" });
  const bob = await createUser({ email: "bob@example.com" });
  const root = await createUser({
    email: "root@example.com",
    role: "superadmin",
  });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: YESTERDAY,
    members: [{ userId: alice.id, role: "member" }],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: YESTERDAY,
    members: [{ userId: bob.id, role: "member" }],
  });
  world = { alice, bob, root, orgA, orgB };
});

afterEach(async () => {
  restoreStorage?.();
  restoreStorage = undefined;
  for (const organization of [world.orgA, world.orgB]) {
    for (const key of await objectsOf(organization)) {
      await withoutStorageScope("test cleanup", (provider) =>
        provider.delete(key),
      );
    }
  }
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("raw uploads of two organizations", () => {
  it("stores the file of a user of A as one row and one object of A", async () => {
    await signInAs(world.alice, world.orgA);

    const response = await send({ query: `&organizationId=${world.orgB.id}` });

    expect(response.status).toBe(201);
    const rows = await rowsOf(world.orgA);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      organizationId: world.orgA.id,
      uploadedById: world.alice.id,
      purpose: "test-plan",
      key: `orgs/${world.orgA.id}/test-plan/${rows[0]!.id}.ics`,
      fileName: "plan.ics",
      mimeType: "text/calendar",
      size: 45,
      visibility: "ORGANIZATION",
    });
    expect(await objectsOf(world.orgA)).toEqual([rows[0]!.key]);
    expect(await rowsOf(world.orgB)).toEqual([]);
    expect(await objectsOf(world.orgB)).toEqual([]);
  });

  it("lets A read the file and answers 404 to a user of B and without a session", async () => {
    await signInAs(world.alice, world.orgA);
    await send();
    const { id } = (await rowsOf(world.orgA))[0]!;

    const own = await read(id);
    await signInAs(world.bob, world.orgB);
    const foreign = await read(id);
    currentSession.value = null;
    const anonymous = await read(id);

    expect(own.status).toBe(200);
    expect(own.headers.get("content-length")).toBe("45");
    expect(own.headers.get("content-type")).toBe("text/calendar");
    expect(await own.text()).toBe(CALENDAR);
    expect(foreign.status).toBe(404);
    expect(await foreign.text()).toBe("");
    expect(anonymous.status).toBe(404);
  });

  it("does not change the rows and the objects of A when B uploads", async () => {
    await signInAs(world.alice, world.orgA);
    await send();
    const before = await rowsOf(world.orgA);
    await signInAs(world.bob, world.orgB);

    const response = await send();

    expect(response.status).toBe(201);
    expect(await rowsOf(world.orgA)).toEqual(before);
    expect(await objectsOf(world.orgA)).toEqual([before[0]!.key]);
    expect(await rowsOf(world.orgB)).toHaveLength(1);
    expect(await objectsOf(world.orgB)).toHaveLength(1);
  });

  it("stores nothing for a user of A whose session names B", async () => {
    await signInAs(world.alice, world.orgB);

    const response = await send();

    expect(response.status).toBe(403);
    expect(await countAllRows()).toBe(0);
    expect(await objectsOf(world.orgB)).toEqual([]);
  });

  it("stores in service mode only with the confirmation of the active organization", async () => {
    await signInAs(world.root, world.orgA, "superadmin");
    const confirmationOf = (organization: { id: string }) => ({
      "x-service-mode-confirmation": JSON.stringify({
        serviceModeConfirmed: true,
        organizationId: organization.id,
      }),
    });

    const unconfirmed = await send();
    const foreign = await send({ headers: confirmationOf(world.orgB) });
    const rowsAfterTheRefusals = await countAllRows();
    const confirmed = await send({ headers: confirmationOf(world.orgA) });

    expect(unconfirmed.status).toBe(403);
    expect(foreign.status).toBe(403);
    expect(rowsAfterTheRefusals).toBe(0);
    expect(confirmed.status).toBe(201);
    expect(await rowsOf(world.orgA)).toHaveLength(1);
    expect(await rowsOf(world.orgB)).toEqual([]);
  });
});

describe("a large raw upload", () => {
  it("comes back byte for byte", async () => {
    await signInAs(world.alice, world.orgA);
    const content = new Uint8Array(6_000_000).map((_, index) => index % 251);
    content.set(new TextEncoder().encode("%PDF-1.7\n"));

    const response = await send({
      body: new Blob([content]).stream(),
      length: 6_000_000,
      fileName: "report.pdf",
    });
    const { id } = (await response.json()) as { id: string };
    const answer = await read(id);

    expect(response.status).toBe(201);
    expect(answer.headers.get("content-length")).toBe("6000000");
    const digest = createHash("sha256");
    digest.update(new Uint8Array(await answer.arrayBuffer()));
    expect(digest.digest("hex")).toBe(
      createHash("sha256").update(content).digest("hex"),
    );
  });
});

describe("a raw upload that fails", () => {
  beforeEach(async () => {
    await signInAs(world.alice, world.orgA);
  });

  it.each([
    ["ends early", 46],
    ["is longer than its Content-Length", 44],
  ])("leaves no row and no object when the body %s", async (_, length) => {
    const response = await send({ length });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid_input" });
    expect(await countAllRows()).toBe(0);
    expect(await objectsOf(world.orgA)).toEqual([]);
    expect(mockTrackAudit).not.toHaveBeenCalled();
  });

  it("leaves no row and no object when the sender goes away in the middle", async () => {
    const caller = new AbortController();
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const firstPartTaken = vi.fn<() => void>();
    const body = new ReadableStream<Uint8Array>({
      pull: () => firstPartTaken(),
      start(created) {
        controller = created;
        const first = new Uint8Array(2_000_000);
        first.set(new TextEncoder().encode("%PDF-1.7\n"));
        controller.enqueue(first);
      },
    });
    const answer = send({
      body,
      length: 4_000_000,
      fileName: "report.pdf",
      signal: caller.signal,
    }).catch(() => undefined);
    await vi.waitFor(() => expect(firstPartTaken).toHaveBeenCalled());
    await delay(200);

    controller.error(new Error("aborted"));
    caller.abort();
    await answer;

    expect(await countAllRows()).toBe(0);
    expect(await objectsOf(world.orgA)).toEqual([]);
  });

  it("deletes the object that the storage kept although it reported a failure", async () => {
    const written: string[] = [];
    await withFaults((real) => ({
      putStream: async (key, ...rest) => {
        await real.putStream(key, ...rest);
        written.push(...(await objectsOf(world.orgA)));
        throw new Error("connection reset");
      },
    }));

    const response = await send();

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "storage_failed" });
    expect(written).toHaveLength(1);
    expect(await objectsOf(world.orgA)).toEqual([]);
    expect(await countAllRows()).toBe(0);
  });

  async function whileTheObjectIsStored(
    change: (key: string) => Promise<unknown>,
  ): Promise<string[]> {
    const written: string[] = [];
    await withFaults((real) => ({
      putStream: async (key, ...rest) => {
        await real.putStream(key, ...rest);
        written.push(...(await objectsOf(world.orgA)));
        await change(key);
      },
    }));
    return written;
  }

  it("deletes the object when the database refuses the row", async () => {
    const written = await whileTheObjectIsStored((key) =>
      withoutTenantScope("test: another organization has the key", () =>
        prisma.upload.create({
          data: {
            organizationId: world.orgB.id,
            uploadedById: world.bob.id,
            purpose: "test-plan",
            key,
            fileName: "taken.ics",
            mimeType: "text/calendar",
            size: 1,
            visibility: "ORGANIZATION",
          },
        }),
      ),
    );

    const response = await send();

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "storage_failed" });
    expect(written).toHaveLength(1);
    expect(await objectsOf(world.orgA)).toEqual([]);
    expect(await rowsOf(world.orgA)).toEqual([]);
    expect(await rowsOf(world.orgB)).toHaveLength(1);
    expect(mockTrackAudit).not.toHaveBeenCalled();
  });

  it.each<[string, () => Promise<unknown>, number]>([
    [
      "the organization disappears",
      () =>
        withoutTenantScope("test: the organization disappears", () =>
          prisma.organization.delete({ where: { id: world.orgA.id } }),
        ),
      403,
    ],
    [
      "the sender is removed from the organization",
      () =>
        prisma.member.deleteMany({
          where: { organizationId: world.orgA.id, userId: world.alice.id },
        }),
      403,
    ],
    [
      "the active organization of the sender changes",
      () => signInAs(world.alice, world.orgB),
      403,
    ],
    [
      "the session ends",
      async () => {
        currentSession.value = null;
      },
      401,
    ],
  ])(
    "deletes the object and writes no row when %s before the end",
    async (_, change, status) => {
      const written = await whileTheObjectIsStored(change);

      const response = await send();

      expect(response.status).toBe(status);
      expect(written).toHaveLength(1);
      expect(await objectsOf(world.orgA)).toEqual([]);
      expect(await objectsOf(world.orgB)).toEqual([]);
      expect(await countAllRows()).toBe(0);
      expect(mockTrackAudit).not.toHaveBeenCalled();
    },
  );
});
