// @vitest-environment node
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { world } = await vi.hoisted(async () => ({
  world: (await import("./upload-world")).createUploadWorld(),
}));

// WHY: in a real request React keeps the first answer of the session and the
// organization, so a second check that does not forget them checks nothing.
vi.mock("react", async (importOriginal) =>
  (await import("@/test/request-scope")).reactWithRequestScope(
    await importOriginal<object>(),
  ),
);
vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next-intl/server", async () => {
  const { createIntlMock } =
    await import("@/shared/lib/commands/__tests__/intl-fixture");
  return createIntlMock(world.intl);
});
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: () => world.readSession() } },
}));
vi.mock("@/shared/lib/prisma", () => ({ prisma: world.prisma }));
vi.mock("@/shared/lib/audit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/audit")>()),
  trackAudit: async (entry: unknown) => {
    world.auditEntries.push(entry);
  },
}));
vi.mock("@/shared/lib/logger", () => ({ logger: world.logger }));
vi.mock("@/modules.data.generated", async () => ({
  modules: (await import("./upload-world")).uploadModules,
}));
vi.mock("@/server-registry.generated", () => world.serverRegistry());

import {
  createInMemoryStorage,
  type InMemoryStorage,
  useInMemoryStorage as installStorage,
} from "@/features/storage/testing";
import { withRequest } from "@/test/request-scope";
import { POST } from "../route";
import {
  CONFIRMATION_OF_ORG_A,
  PDF,
  rawRequest,
  trackedBody,
} from "./upload-requests";
import { NO_TRACES } from "./upload-world";

const CONFIRMED = { "x-service-mode-confirmation": CONFIRMATION_OF_ORG_A };

const everStored: string[] = [];

function openStorage(afterStore: () => void = () => undefined): void {
  const memory = createInMemoryStorage();
  const recorded = (store: keyof Pick<InMemoryStorage, "put" | "putStream">) =>
    async function (...args: unknown[]) {
      await (memory[store] as (...input: unknown[]) => Promise<void>)(...args);
      everStored.push(...memory.keys());
      afterStore();
    };
  world.open(
    installStorage({
      ...memory,
      put: recorded("put"),
      putStream: recorded("putStream"),
    }),
  );
}

beforeEach(() => {
  everStored.length = 0;
  openStorage();
});

afterEach(() => {
  world.close();
});

function uploadWhile(
  change: () => void,
  headers: Record<string, string> = {},
): Promise<Response> {
  const body = trackedBody([
    PDF.slice(0, 10),
    async () => {
      change();
      return PDF.slice(10);
    },
  ]);
  return withRequest(() =>
    POST(
      rawRequest({
        body: body.stream,
        headers: { "content-length": "29", ...headers },
      }),
    ),
  );
}

async function smallPhoto(): Promise<Uint8Array> {
  return new Uint8Array(
    await sharp({
      create: { width: 60, height: 40, channels: 3, background: "#0a78c8" },
    })
      .png()
      .toBuffer(),
  );
}

const TOMORROW = () => new Date(Date.now() + 86_400_000);
const YESTERDAY = () => new Date(Date.now() - 86_400_000);

const changesOfAMember: [string, () => void, number][] = [
  ["the session ends", () => world.signOut(), 401],
  ["the user is banned for good", () => world.signIn({ banned: true }), 401],
  [
    "the user is banned until tomorrow",
    () => world.signIn({ banned: true, banExpires: TOMORROW() }),
    401,
  ],
  [
    "another organization becomes active",
    () => world.signIn({ organizationId: "org-b" }),
    403,
  ],
  [
    "no organization is active any more",
    () => world.signIn({ organizationId: null }),
    403,
  ],
  [
    "the user stops being a member",
    () => world.signIn({ memberRole: null }),
    403,
  ],
  [
    "another member of the organization signs in",
    () => world.signIn({ userId: "user-2" }),
    403,
  ],
  ["service mode begins", () => world.signInAsServiceAccount(), 403],
];

const changesOfAServiceAccount: [string, () => void, number][] = [
  ["the session ends", () => world.signOut(), 401],
  [
    "the account becomes a member, so service mode ends",
    () => world.signIn({ userRole: "superadmin", memberRole: "member" }),
    403,
  ],
  [
    "the account enters another organization",
    () =>
      world.signIn({
        userRole: "superadmin",
        memberRole: null,
        organizationId: "org-b",
      }),
    403,
  ],
  [
    "the account loses its global role",
    () => world.signIn({ userRole: "user", memberRole: null }),
    403,
  ],
];

describe("a raw upload whose sender loses access before the end of the body", () => {
  it.each(changesOfAMember)(
    "is refused and leaves nothing when %s",
    async (_, change, status) => {
      const response = await uploadWhile(change);

      expect(response.status).toBe(status);
      expect(world.traces()).toEqual(NO_TRACES);
    },
  );

  it.each(changesOfAServiceAccount)(
    "is refused and leaves nothing in service mode when %s",
    async (_, change, status) => {
      world.signInAsServiceAccount();

      const response = await uploadWhile(change, CONFIRMED);

      expect(response.status).toBe(status);
      expect(world.traces()).toEqual(NO_TRACES);
    },
  );

  it.each(changesOfAMember)(
    "is refused and the stored object is deleted when %s while the storage finishes",
    async (_, change, status) => {
      openStorage(change);

      const response = await uploadWhile(() => undefined);

      expect(response.status).toBe(status);
      expect(everStored).toHaveLength(1);
      expect(world.traces()).toEqual(NO_TRACES);
    },
  );

  it.each(changesOfAMember)(
    "is refused for a resized image too when %s",
    async (_, change, status) => {
      openStorage(change);
      const photo = await smallPhoto();

      const response = await withRequest(() =>
        POST(
          rawRequest({
            body: photo,
            query: "?purpose=photo",
            headers: { "x-file-name": "photo.png" },
          }),
        ),
      );

      expect(response.status).toBe(status);
      expect(everStored).toHaveLength(1);
      expect(world.traces()).toEqual(NO_TRACES);
    },
  );

  it.each([
    ["another user", { userId: "user-2" }],
    ["another organization", { organizationId: "org-b" }],
  ])(
    "is answered with the code unauthorized when the session is now of %s",
    async (_, session) => {
      const response = await uploadWhile(() => world.signIn(session));

      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error: "unauthorized" });
    },
  );

  it("leaves nothing when the session cannot be read the second time", async () => {
    const outcome = await uploadWhile(() => {
      world.failures.session = new Error("database down");
    }).then(
      (response) => response.status,
      () => 500,
    );

    expect(outcome).toBe(500);
    expect(world.traces()).toEqual(NO_TRACES);
  });
});

describe("a raw upload whose sender keeps access until the end of the body", () => {
  it.each([
    ["nothing changes", () => undefined],
    [
      "an old ban is long over",
      () => world.signIn({ banned: true, banExpires: YESTERDAY() }),
    ],
    [
      "the role in the organization changes",
      () => world.signIn({ memberRole: "admin" }),
    ],
  ])("is stored when %s", async (_, change) => {
    const response = await uploadWhile(change);

    expect(response.status).toBe(201);
    expect(world.rows).toEqual([
      expect.objectContaining({ organizationId: "org-a" }),
    ]);
    expect(world.storage().keys()).toEqual([world.rows[0]!.key]);
    expect(world.auditEntries).toHaveLength(1);
    expect(world.announced).toHaveLength(1);
  });

  it("is stored in service mode with the confirmation it came with", async () => {
    world.signInAsServiceAccount();

    const response = await uploadWhile(() => undefined, CONFIRMED);

    expect(response.status).toBe(201);
    expect(world.rows).toHaveLength(1);
    expect(world.auditEntries).toEqual([
      expect.objectContaining({ serviceMode: true, organizationId: "org-a" }),
    ]);
  });
});
