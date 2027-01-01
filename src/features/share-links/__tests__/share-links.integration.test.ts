import { createHash, randomInt } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const { world, mockGetSession } = vi.hoisted(() => ({
  world: { headers: new Headers(), appUrl: "https://app.example.com" },
  mockGetSession: vi.fn(),
}));

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("next/headers", () => ({ headers: async () => world.headers }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "en" }));
vi.mock("@/i18n/routing", () => ({
  redirect: () => {
    throw new Error("NEXT_REDIRECT");
  },
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: { options: {}, api: { getSession: mockGetSession } },
}));
vi.mock("@/modules.data.generated", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/modules.data.generated")>();
  const { moduleNamed } = await import("./share-links-fixture");
  return { modules: [...original.modules, moduleNamed("test")] };
});
vi.mock("@/server-registry.generated", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/server-registry.generated")>();
  const { targetsOf } = await import("./share-links-fixture");
  const shared = {
    label: { en: "Record", pl: "Rekord" },
    permission: "test.share",
    path: (token: string) => `/shared/test/${token}`,
  };
  return {
    ...original,
    env: {
      ...original.env,
      get APP_URL() {
        return world.appUrl;
      },
    },
    moduleShareTargets: [
      targetsOf(
        "test",
        { ...shared, key: "test.record" },
        { ...shared, key: "test.form" },
      ),
    ],
  };
});

import { getOrgContext } from "@/shared/lib/auth/org-context";
import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { quotedIdentifier } from "@/test/integration/quoted-identifier";
import { createShareLink, deleteShareLinks, revokeShareLinks } from "../api";
import { withShareLink } from "../server";
import type { ShareLinkTransaction } from "../services/share-link-record";

const NOW = new Date("2027-03-01T10:00:00.000Z");
const IN_A_MONTH = new Date("2027-04-01T10:00:00.000Z");
const YESTERDAY = new Date("2027-02-28T10:00:00.000Z");
const RECORD = {
  target: "test.record",
  targetId: "0190a000-0000-7000-8000-0000000000d1",
};
const OTHER_RECORD = {
  target: "test.record",
  targetId: "0190a000-0000-7000-8000-0000000000d2",
};
const FORM = { target: "test.form", targetId: RECORD.targetId };
const CLOSED = { status: "closed" };
const TOO_MANY = { name: "DomainError", code: "share-links.too-many" };

interface Company {
  organizationId: string;
  userId: string;
}

let a: Company;
let b: Company;

async function company(name: string, createdAt: string): Promise<Company> {
  const { id: userId } = await createUser({
    email: `${name.toLowerCase()}@example.com`,
  });
  const { id } = await createOrganization({
    name,
    createdAt: new Date(createdAt),
    members: [{ userId, role: "owner" }],
  });
  return { organizationId: id, userId };
}

beforeEach(async () => {
  await resetDatabase();
  a = await company("Alfa", "2026-01-01T00:00:00.000Z");
  b = await company("Beta", "2026-02-01T00:00:00.000Z");
  world.appUrl = "https://app.example.com";
  world.headers = new Headers({
    "x-forwarded-for": `10.${randomInt(256)}.${randomInt(256)}.${randomInt(256)}`,
  });
  mockGetSession.mockResolvedValue(null);
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

afterAll(async () => {
  await prisma.$disconnect();
});

function asCommand<T>(
  who: Company,
  fn: (tx: ShareLinkTransaction) => Promise<T>,
): Promise<T> {
  return runInRequestOrganization(who, () => prisma.$transaction(fn));
}

function create(who: Company, record = RECORD, expiresAt = IN_A_MONTH) {
  return asCommand(who, (tx) =>
    createShareLink(tx, who, { ...record, expiresAt }),
  );
}

function revoke(who: Company, record = RECORD) {
  return asCommand(who, (tx) => revokeShareLinks(tx, who, record));
}

function remove(who: Company, record = RECORD) {
  return asCommand(who, (tx) => deleteShareLinks(tx, who, record));
}

function tokenOf({ url }: { url: string }): string {
  return url.slice(url.lastIndexOf("/") + 1);
}

function open(made: { url: string }, target = "test.record") {
  return withShareLink(
    { token: tokenOf(made), target },
    async ({ targetId }) => targetId,
  );
}

function linksOf({ organizationId }: Company) {
  return prisma.shareLink.findMany({
    where: { organizationId },
    orderBy: { id: "asc" },
  });
}

async function saveLinks(
  who: Company,
  count: number,
  overrides: { expiresAt?: Date; revokedAt?: Date; target?: string } = {},
  targetId = RECORD.targetId,
): Promise<void> {
  const before = await prisma.shareLink.count({
    where: { organizationId: who.organizationId },
  });
  await prisma.shareLink.createMany({
    data: Array.from({ length: count }, (_, index) => ({
      organizationId: who.organizationId,
      target: RECORD.target,
      targetId,
      tokenHash: `saved-${before + index}`,
      expiresAt: IN_A_MONTH,
      ...overrides,
    })),
  });
}

async function tablesWith(text: string): Promise<string[]> {
  const tables = await prisma.$queryRaw<{ name: string }[]>`
    SELECT table_name::text AS name FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    ORDER BY table_name`;
  const found = await prisma.$queryRawUnsafe<{ name: string }[]>(
    tables
      .map(
        ({ name }) =>
          `SELECT '${name}' AS name WHERE EXISTS (SELECT 1 FROM ${quotedIdentifier(name)} AS line WHERE position($1 in line::text) > 0)`,
      )
      .join(" UNION ALL "),
    text,
  );
  return found.map(({ name }) => name);
}

describe("a new link", () => {
  it.each(["https://app.example.com", "https://app.example.com/"])(
    "has the address of the app %s, the path of the target and 65 characters",
    async (appUrl) => {
      world.appUrl = appUrl;
      const made = await create(a);

      expect(made).toEqual({
        id: expect.stringMatching(/^[0-9a-f-]{36}$/),
        url: expect.stringMatching(
          /^https:\/\/app\.example\.com\/shared\/test\/[A-Za-z0-9_-]{65}$/,
        ),
      });
    },
  );

  it("is saved with its record, end and author, and only the hash of its secret", async () => {
    const made = await create(a);
    const secret = tokenOf(made).slice(22);

    expect(await linksOf(a)).toEqual([
      {
        id: made.id,
        organizationId: a.organizationId,
        target: "test.record",
        targetId: RECORD.targetId,
        tokenHash: createHash("sha256").update(secret).digest("hex"),
        expiresAt: IN_A_MONTH,
        revokedAt: null,
        revokedById: null,
        createdById: a.userId,
        createdAt: expect.any(Date),
        lastOpenedAt: null,
      },
    ]);
    expect(await linksOf(b)).toEqual([]);
    expect(await tablesWith(made.id)).toEqual(["share_links"]);
    expect(await tablesWith(secret)).toEqual([]);
    expect(await tablesWith(tokenOf(made))).toEqual([]);
  });

  it("does not exist when its command fails later", async () => {
    let made = { url: "" };

    await expect(
      asCommand(a, async (tx) => {
        made = await createShareLink(tx, a, {
          ...RECORD,
          expiresAt: IN_A_MONTH,
        });
        throw new Error("the command failed");
      }),
    ).rejects.toThrow("the command failed");

    expect(tokenOf(made)).toHaveLength(65);
    expect(await linksOf(a)).toEqual([]);
    expect(await open(made)).toEqual(CLOSED);
  });

  it.each([
    ["in the past", new Date("2027-02-28T10:00:00.000Z")],
    ["now", new Date("2027-03-01T10:00:00.000Z")],
    ["in 11 years", new Date("2038-03-01T10:00:00.000Z")],
    ["a millisecond after 10 years", new Date("2037-03-01T10:00:00.001Z")],
  ])("is not saved with an end %s", async (_label, expiresAt) => {
    await expect(create(a, RECORD, expiresAt)).rejects.toMatchObject({
      name: "ShareLinkError",
    });
    expect(await linksOf(a)).toEqual([]);
  });

  it("may end in exactly 10 years", async () => {
    const tenYears = new Date("2037-03-01T10:00:00.000Z");
    await create(a, RECORD, tenYears);

    expect(await linksOf(a)).toMatchObject([{ expiresAt: tenYears }]);
  });
});

describe("a visitor without a session", () => {
  it("opens the record of A, and the page reads A but never B", async () => {
    const made = await create(a);
    const members = (organizationId: string) =>
      prisma.member.findMany({
        where: { organizationId },
        select: { userId: true },
      });
    const refused = { name: "TenantScopeError" };

    const answer = await withShareLink(
      { token: tokenOf(made), target: "test.record" },
      async (link) => {
        await expect(members(b.organizationId)).rejects.toMatchObject(refused);
        await expect(linksOf(b)).rejects.toMatchObject(refused);
        await expect(
          prisma.shareLink.deleteMany({
            where: { organizationId: b.organizationId },
          }),
        ).rejects.toMatchObject(refused);
        return { link, members: await members(link.organizationId) };
      },
    );

    expect(answer).toEqual({
      status: "open",
      value: {
        link: {
          id: made.id,
          organizationId: a.organizationId,
          targetId: RECORD.targetId,
        },
        members: [{ userId: a.userId }],
      },
    });
  });

  it("gets nothing with the other organization in the token, in both directions", async () => {
    const ofA = await create(a);
    const ofB = await create(b, OTHER_RECORD);
    const swapped = (organization: string, secret: string) => ({
      url: `/${organization.slice(0, 22)}${secret.slice(22)}`,
    });

    expect(await open(swapped(tokenOf(ofB), tokenOf(ofA)))).toEqual(CLOSED);
    expect(await open(swapped(tokenOf(ofA), tokenOf(ofB)))).toEqual(CLOSED);
    expect(await open(ofA)).toEqual({ status: "open", value: RECORD.targetId });
    expect(await open(ofB)).toEqual({
      status: "open",
      value: OTHER_RECORD.targetId,
    });
  });

  it("gets nothing at the end of the link, and the record a millisecond earlier", async () => {
    const made = await create(a);

    vi.setSystemTime(new Date("2027-04-01T09:59:59.999Z"));
    expect(await open(made)).toMatchObject({ status: "open" });
    vi.setSystemTime(new Date("2027-04-01T10:00:00.000Z"));
    expect(await open(made)).toEqual(CLOSED);
  });

  it("gets nothing on the page of another target", async () => {
    const made = await create(a);

    expect(await open(made, "test.form")).toEqual(CLOSED);
  });
});

describe("a member of B who is signed in", () => {
  it("opens the link of A with the data of A and has no session there", async () => {
    const made = await create(a);
    mockGetSession.mockResolvedValue({
      user: { id: b.userId, role: "user" },
      session: { activeOrganizationId: b.organizationId },
    });
    await expect(getOrgContext()).resolves.toMatchObject(b);

    expect(
      await withShareLink(
        { token: tokenOf(made), target: "test.record" },
        async ({ organizationId }) => {
          await expect(getOrgContext()).rejects.toMatchObject({
            name: "NoSessionHereError",
          });
          return prisma.organization.findUnique({
            where: { id: organizationId },
            select: { name: true },
          });
        },
      ),
    ).toEqual({ status: "open", value: { name: "Alfa" } });
  });
});

describe("the limit of working links", () => {
  it("is 10 for a record, and a closed link makes room", async () => {
    await saveLinks(a, 9);
    await create(a);

    await expect(create(a)).rejects.toMatchObject(TOO_MANY);
    expect(await linksOf(a)).toHaveLength(10);

    const [first] = await linksOf(a);
    await prisma.shareLink.update({
      where: { id: first?.id, organizationId: a.organizationId },
      data: { revokedAt: NOW },
    });
    expect(tokenOf(await create(a))).toHaveLength(65);
    await expect(create(a)).rejects.toMatchObject(TOO_MANY);
  });

  it("counts only working links of the same record", async () => {
    await saveLinks(a, 9);
    await saveLinks(a, 5, { revokedAt: YESTERDAY });
    await saveLinks(a, 5, { expiresAt: YESTERDAY });
    await saveLinks(a, 1, { expiresAt: NOW });
    await saveLinks(a, 10, { target: "test.form" });
    await saveLinks(a, 10, {}, OTHER_RECORD.targetId);
    await saveLinks(b, 10);

    expect(tokenOf(await create(a))).toHaveLength(65);
    await expect(create(a)).rejects.toMatchObject(TOO_MANY);
  });

  it("does not stop the same record id in the other organization", async () => {
    await saveLinks(b, 10);

    await expect(create(b)).rejects.toMatchObject(TOO_MANY);
    expect(tokenOf(await create(a))).toHaveLength(65);
  });

  it("gives 10 links and not 11 when two commands run at the same moment", async () => {
    await saveLinks(a, 9);
    let firstMade: () => void = () => undefined;
    const made = new Promise<void>((resolve) => {
      firstMade = resolve;
    });
    const first = asCommand(a, async (tx) => {
      const link = await createShareLink(tx, a, {
        ...RECORD,
        expiresAt: IN_A_MONTH,
      }).finally(firstMade);
      await pause(400);
      return link;
    });
    await Promise.race([made, first.catch(() => undefined)]);
    const [one, two] = await Promise.allSettled([first, create(a)]);

    expect(one.status).toBe("fulfilled");
    expect(two).toMatchObject({ status: "rejected", reason: TOO_MANY });
    expect(await linksOf(a)).toHaveLength(10);
  });
});

describe("closing the links of a record", () => {
  it("closes the three that work and gives their ids", async () => {
    const expired = await create(a, RECORD, new Date("2027-03-01T11:00:00Z"));
    vi.setSystemTime(new Date("2027-03-01T12:00:00.000Z"));
    const active = [await create(a), await create(a), await create(a)];
    const form = await create(a, FORM);
    const other = await create(a, OTHER_RECORD);
    const ofB = await create(b);

    const { ids } = await revoke(a);

    expect([...ids].sort()).toEqual(active.map(({ id }) => id).sort());
    for (const link of active) {
      expect(await open(link)).toEqual(CLOSED);
    }
    expect(await open(form, "test.form")).toMatchObject({ status: "open" });
    expect(await open(other)).toMatchObject({ status: "open" });
    expect(await open(ofB)).toMatchObject({ status: "open" });

    const rows = new Map((await linksOf(a)).map((row) => [row.id, row]));
    for (const { id } of active) {
      expect(rows.get(id)).toMatchObject({
        revokedAt: new Date("2027-03-01T12:00:00.000Z"),
        revokedById: a.userId,
      });
    }
    for (const { id } of [expired, form, other]) {
      expect(rows.get(id)).toMatchObject({
        revokedAt: null,
        revokedById: null,
      });
    }
    expect(await linksOf(b)).toMatchObject([
      { revokedAt: null, revokedById: null },
    ]);
  });

  it("keeps the first time and person of a link closed before", async () => {
    const made = await create(a);
    await revoke(a);
    vi.setSystemTime(new Date("2027-03-05T10:00:00.000Z"));
    const { id: second } = await createUser({ email: "second@example.com" });

    expect(await revoke({ ...a, userId: second })).toEqual({ ids: [] });
    expect(await linksOf(a)).toMatchObject([
      { id: made.id, revokedAt: NOW, revokedById: a.userId },
    ]);
  });

  it("gives no ids when nothing works", async () => {
    expect(await revoke(a)).toEqual({ ids: [] });
  });

  it("closes nothing when the command fails later", async () => {
    const made = await create(a);

    await expect(
      asCommand(a, async (tx) => {
        await revokeShareLinks(tx, a, RECORD);
        throw new Error("the command failed");
      }),
    ).rejects.toThrow("the command failed");
    expect(await open(made)).toMatchObject({ status: "open" });
  });
});

describe("deleting the links of a record", () => {
  it("takes its links and openings, and leaves all others", async () => {
    const working = await create(a);
    const form = await create(a, FORM);
    const other = await create(a, OTHER_RECORD);
    const ofB = await create(b);
    await saveLinks(a, 1, { revokedAt: YESTERDAY });
    await saveLinks(a, 1, { expiresAt: YESTERDAY });
    await prisma.shareLinkOpening.createMany({
      data: [
        { ...a, shareLinkId: working.id },
        { ...b, shareLinkId: ofB.id },
      ].map(({ organizationId, shareLinkId }) => ({
        organizationId,
        shareLinkId,
        openedAt: NOW,
        result: "opened",
      })),
    });

    await expect(remove(a)).resolves.toBeUndefined();

    expect(await open(working)).toEqual(CLOSED);
    expect((await linksOf(a)).map(({ id }) => id).sort()).toEqual(
      [form.id, other.id].sort(),
    );
    expect(await open(ofB)).toMatchObject({ status: "open" });
    const openings = ({ organizationId }: Company) =>
      prisma.shareLinkOpening.count({ where: { organizationId } });
    expect([await openings(a), await openings(b)]).toEqual([0, 1]);
  });

  it("of B does not touch the same record id of A", async () => {
    const ofA = await create(a);
    const ofB = await create(b);
    await remove(b);

    expect(await open(ofB)).toEqual(CLOSED);
    expect(await open(ofA)).toMatchObject({ status: "open" });
  });
});

describe("the table of links", () => {
  it("cannot be read without an organization", async () => {
    await expect(
      prisma.shareLink.findFirst({ where: { tokenHash: "saved-0" } }),
    ).rejects.toMatchObject({ name: "TenantScopeError" });
  });

  it("keeps a working link when the person who made it is removed", async () => {
    const { id: userId } = await createUser({ email: "leaver@example.com" });
    const made = await create({ ...a, userId });
    await prisma.user.delete({ where: { id: userId } });

    expect(await linksOf(a)).toMatchObject([{ createdById: null }]);
    expect(await open(made)).toMatchObject({ status: "open" });
  });

  it("loses the links of a deleted organization only", async () => {
    const ofA = await create(a);
    const ofB = await create(b);
    await prisma.organization.delete({ where: { id: a.organizationId } });

    expect(await linksOf(a)).toEqual([]);
    expect(await open(ofA)).toEqual(CLOSED);
    expect(await open(ofB)).toMatchObject({ status: "open" });
  });
});

describe("the log of the app", () => {
  it("never has a token, a secret, a hash or a path of a link", async () => {
    const lines: unknown[] = [];
    for (const level of ["debug", "info", "warn", "error"] as const) {
      vi.spyOn(logger, level).mockImplementation((...line: unknown[]) => {
        lines.push(...line);
      });
    }
    const made = await create(a);
    const token = tokenOf(made);
    const last = token.endsWith("A") ? "B" : "A";
    await open(made);
    await open({ url: `/${token.slice(0, 64)}${last}` });
    await open(made, "test.form");
    await revoke(a);
    await open(made);
    await saveLinks(a, 10);
    await create(a).catch(() => undefined);
    await remove(a);
    const text = lines
      .map((part) =>
        part instanceof Error ? `${part.stack}` : JSON.stringify(part),
      )
      .join("\n");

    expect(lines.length).toBeGreaterThan(0);
    for (const secret of [
      token,
      token.slice(22),
      createHash("sha256").update(token.slice(22)).digest("hex"),
      "/shared/",
    ]) {
      expect(text).not.toContain(secret);
    }
  });
});
