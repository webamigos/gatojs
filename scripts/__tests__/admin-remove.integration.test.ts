import { execFile } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const { audited } = vi.hoisted(() => ({ audited: [] as unknown[] }));

vi.mock("@/server-registry.generated", async () => {
  const { queuedProbeRegistry } =
    await import("@/shared/lib/events/__tests__/queued-probe-registry");
  return queuedProbeRegistry({
    module: "users",
    declared: {},
    subscribedTo: ["users.removed"],
    subjectField: "userId",
    jobScope: "system",
    auditSinks: [
      async (entry) => {
        audited.push(entry);
      },
    ],
  });
});

import {
  clearOutbox,
  jobsInstalled,
  outboxRows,
  queuedProbe,
} from "@/shared/lib/events/__tests__/queued-probe-registry";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { adminRemove } from "../lib/admin-remove";
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);

const LAST_ADMIN_TEXT =
  "You cannot suspend, demote or remove the last active administrator";
const LAST_OWNER_TEXT =
  "You cannot remove the only owner of an organization. Transfer ownership or delete the organization first";

type CliResult = { code: number; stdout: string; stderr: string };

function exitCodeOf(error: { code?: unknown } | null): number {
  if (error === null) {
    return 0;
  }
  return typeof error.code === "number" ? error.code : 1;
}

function runCli(args: string[], stdin?: string): Promise<CliResult> {
  return new Promise((resolve) => {
    const child = execFile(
      path.join(repoRoot, "node_modules/.bin/tsx"),
      ["scripts/admin-remove.ts", ...args],
      { cwd: repoRoot, env: { ...process.env } },
      (error, stdout, stderr) => {
        const code = exitCodeOf(error);
        resolve({ code, stdout, stderr });
      },
    );
    child.stdin?.end(stdin ?? "");
  });
}

async function userExists(email: string): Promise<boolean> {
  return (await prisma.user.count({ where: { email } })) === 1;
}

async function banForever(email: string): Promise<void> {
  await prisma.user.update({
    where: { email },
    data: { banned: true, banReason: "test", banExpires: null },
  });
}

beforeEach(async () => {
  audited.length = 0;
  queuedProbe.reset();
  if (jobsInstalled) {
    await clearOutbox();
  }
  await resetDatabase();
});

afterAll(async () => {
  if (jobsInstalled) {
    await clearOutbox();
  }
  await prisma.$disconnect();
});

describe("admin:remove", () => {
  it("fails with 'No user with email <email>' for an unknown email", async () => {
    const result = await runCli(["--email", "ghost@example.com", "--yes"]);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("No user with email ghost@example.com");
    expect(result.stdout).not.toContain("Removed");
  });

  it("refuses to remove the last active administrator", async () => {
    await createUser({ email: "only@example.com", role: "admin" });
    const result = await runCli(["--email", "only@example.com", "--yes"]);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain(LAST_ADMIN_TEXT);
    expect(await userExists("only@example.com")).toBe(true);
  });

  it("refuses to remove the last superadmin", async () => {
    await createUser({ email: "svc@example.com", role: "superadmin" });
    const result = await runCli(["--email", "svc@example.com", "--yes"]);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain(LAST_ADMIN_TEXT);
    expect(await userExists("svc@example.com")).toBe(true);
  });

  it("does not count a suspended administrator as a remaining one", async () => {
    await createUser({ email: "one@example.com", role: "admin" });
    await createUser({ email: "two@example.com", role: "admin" });
    await banForever("two@example.com");
    const result = await runCli(["--email", "one@example.com", "--yes"]);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain(LAST_ADMIN_TEXT);
    expect(await userExists("one@example.com")).toBe(true);
  });

  it("refuses to remove the sole owner of an organization", async () => {
    const owner = await createUser({ email: "owner@example.com" });
    await createOrganization({
      name: "Acme",
      createdAt: new Date(0),
      members: [{ userId: owner.id, role: "owner" }],
    });
    const result = await runCli(["--email", "owner@example.com", "--yes"]);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain(LAST_OWNER_TEXT);
    expect(await userExists("owner@example.com")).toBe(true);
  });

  it("removes a user with sessions and memberships and prints 'Removed <email>'", async () => {
    const owner = await createUser({ email: "owner@example.com" });
    const leaving = await createUser({ email: "leaving@example.com" });
    const bystander = await createUser({ email: "bystander@example.com" });
    const org = await createOrganization({
      name: "Acme",
      createdAt: new Date(0),
      members: [
        { userId: owner.id, role: "owner" },
        { userId: leaving.id, role: "member" },
        { userId: bystander.id, role: "member" },
      ],
    });
    await createSession({ userId: leaving.id, activeOrganizationId: org.id });
    await createSession({ userId: bystander.id, activeOrganizationId: org.id });

    const result = await runCli(["--email", "leaving@example.com", "--yes"]);

    expect(result.code).toBe(0);
    expect(result.stdout).toContain("Removed leaving@example.com");
    expect(await userExists("leaving@example.com")).toBe(false);
    expect(await prisma.session.count({ where: { userId: leaving.id } })).toBe(
      0,
    );
    expect(await prisma.member.count({ where: { userId: leaving.id } })).toBe(
      0,
    );
    expect(
      await prisma.session.count({ where: { userId: bystander.id } }),
    ).toBe(1);
    expect(
      await prisma.member.count({ where: { organizationId: org.id } }),
    ).toBe(2);
    expect(await prisma.user.count()).toBe(2);
  });

  it("removes a co-owner when another owner remains", async () => {
    const first = await createUser({ email: "first@example.com" });
    const second = await createUser({ email: "second@example.com" });
    await createOrganization({
      name: "Acme",
      createdAt: new Date(0),
      members: [
        { userId: first.id, role: "owner" },
        { userId: second.id, role: "owner" },
      ],
    });
    const result = await runCli(["--email", "second@example.com", "--yes"]);
    expect(result.code).toBe(0);
    expect(await userExists("second@example.com")).toBe(false);
    expect(await userExists("first@example.com")).toBe(true);
  });

  it("removes a superadmin when another active administrator remains", async () => {
    await createUser({ email: "svc@example.com", role: "superadmin" });
    await createUser({ email: "keeper@example.com", role: "admin" });
    const result = await runCli(["--email", "svc@example.com", "--yes"]);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("Removed svc@example.com");
    expect(await userExists("svc@example.com")).toBe(false);
    expect(await userExists("keeper@example.com")).toBe(true);
  });

  it("removes an administrator when another admin is a superadmin", async () => {
    await createUser({ email: "adm@example.com", role: "admin" });
    await createUser({ email: "svc@example.com", role: "superadmin" });
    const result = await runCli(["--email", "adm@example.com", "--yes"]);
    expect(result.code).toBe(0);
    expect(await userExists("adm@example.com")).toBe(false);
  });
});

describe("admin:remove confirmation prompt", () => {
  beforeEach(async () => {
    await createUser({ email: "keeper@example.com", role: "admin" });
    await createUser({ email: "target@example.com" });
  });

  it("removes the user when the answer is y", async () => {
    const result = await runCli(["--email", "target@example.com"], "y\n");
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("Removed target@example.com");
    expect(await userExists("target@example.com")).toBe(false);
  });

  it("exits 1 and keeps the user when the answer is n", async () => {
    const result = await runCli(["--email", "target@example.com"], "n\n");
    expect(result.code).toBe(1);
    expect(result.stdout).not.toContain("Removed");
    expect(await userExists("target@example.com")).toBe(true);
  });

  it("exits 1 and keeps the user on an empty answer", async () => {
    const result = await runCli(["--email", "target@example.com"], "\n");
    expect(result.code).toBe(1);
    expect(await userExists("target@example.com")).toBe(true);
  });

  it("exits 1 and keeps the user when stdin closes without an answer", async () => {
    const result = await runCli(["--email", "target@example.com"]);
    expect(result.code).toBe(1);
    expect(await userExists("target@example.com")).toBe(true);
  });

  it("exits 1 without --email", async () => {
    const result = await runCli(["--yes"]);
    expect(result.code).toBe(1);
    expect(await userExists("target@example.com")).toBe(true);
  });
});

async function createLeavingMember() {
  const owner = await createUser({ email: "owner@example.com" });
  const leaving = await createUser({ email: "leaving@example.com" });
  const members = [
    { userId: owner.id, role: "owner" as const },
    { userId: leaving.id, role: "member" as const },
  ];
  const acme = await createOrganization({
    name: "Acme",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members,
  });
  const globex = await createOrganization({
    name: "Globex",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members,
  });
  await createSession({ userId: leaving.id, activeOrganizationId: acme.id });
  return { leaving, acme, globex };
}

async function accountOf(userId: string) {
  return {
    users: await prisma.user.count({ where: { id: userId } }),
    memberships: await prisma.member.count({ where: { userId } }),
    sessions: await prisma.session.count({ where: { userId } }),
  };
}

function removeByEmail(email: string): Promise<void> {
  return adminRemove({ email, yes: true, confirm: async () => false });
}

describe.skipIf(!jobsInstalled)("adminRemove event", () => {
  it("commits one outbox row with the removal, delivers one user-scoped users.removed and audits both organizations", async () => {
    const { leaving, acme, globex } = await createLeavingMember();

    await removeByEmail("leaving@example.com");

    expect(await accountOf(leaving.id)).toEqual({
      users: 0,
      memberships: 0,
      sessions: 0,
    });
    expect(await outboxRows()).toEqual([
      {
        organizationId: null,
        payload: { subject: leaving.id },
        transaction: expect.stringMatching(/^[0-9]+$/),
      },
    ]);
    expect(queuedProbe.delivered).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "users.removed",
        scope: "user",
        organizationId: null,
        actorUserId: null,
        serviceMode: false,
        impersonatedBy: null,
        payload: { userId: leaving.id },
      },
    ]);
    expect(audited).toHaveLength(2);
    expect(audited).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          organizationId: acme.id,
          actorUserId: null,
          action: "user.removed",
          entityId: leaving.id,
        }),
        expect.objectContaining({
          organizationId: globex.id,
          actorUserId: null,
          action: "user.removed",
          entityId: leaving.id,
        }),
      ]),
    );
  });

  it("a failure after the outbox insert keeps the user, memberships and session and leaves no outbox row, event or audit entry", async () => {
    const { leaving } = await createLeavingMember();
    queuedProbe.failAfterInsert = true;

    await expect(removeByEmail("leaving@example.com")).rejects.toThrow(
      "failed after the outbox insert",
    );

    expect(queuedProbe.inserted).toBe(1);
    expect(await accountOf(leaving.id)).toEqual({
      users: 1,
      memberships: 2,
      sessions: 1,
    });
    expect(await outboxRows()).toEqual([]);
    expect(queuedProbe.delivered).toEqual([]);
    expect(audited).toEqual([]);
  });

  it("leaves no outbox row, event or audit entry when the last administrator is refused", async () => {
    await createUser({ email: "only@example.com", role: "admin" });

    await expect(removeByEmail("only@example.com")).rejects.toThrow(
      LAST_ADMIN_TEXT,
    );

    expect(await userExists("only@example.com")).toBe(true);
    expect(await outboxRows()).toEqual([]);
    expect(queuedProbe.delivered).toEqual([]);
    expect(audited).toEqual([]);
  });

  it("leaves no outbox row, event or audit entry when the sole owner is refused", async () => {
    await createLeavingMember();

    await expect(removeByEmail("owner@example.com")).rejects.toThrow(
      LAST_OWNER_TEXT,
    );

    expect(await userExists("owner@example.com")).toBe(true);
    expect(await outboxRows()).toEqual([]);
    expect(queuedProbe.delivered).toEqual([]);
    expect(audited).toEqual([]);
  });

  it("leaves no outbox row, event or audit entry for an unknown user", async () => {
    await expect(removeByEmail("ghost@example.com")).rejects.toThrow(
      "No user with email ghost@example.com",
    );

    expect(await outboxRows()).toEqual([]);
    expect(queuedProbe.delivered).toEqual([]);
    expect(audited).toEqual([]);
  });
});

describe.skipIf(!jobsInstalled)("admin:remove with a failing enqueue", () => {
  const originalArgv = process.argv;

  afterEach(() => {
    process.argv = originalArgv;
    vi.restoreAllMocks();
  });

  it("prints the error, exits 1 without 'Removed <email>' and keeps the user", async () => {
    const { leaving } = await createLeavingMember();
    queuedProbe.failAfterInsert = true;
    const printed: unknown[] = [];
    const outcomes: unknown[] = [];
    vi.spyOn(console, "log").mockImplementation((line: unknown) => {
      outcomes.push(line);
    });
    vi.spyOn(console, "error").mockImplementation((line: unknown) => {
      printed.push(line);
    });
    vi.spyOn(process, "exit").mockImplementation(((code: unknown) => {
      outcomes.push(`exit ${String(code)}`);
    }) as typeof process.exit);
    process.argv = [
      "node",
      "scripts/admin-remove.ts",
      "--email",
      "leaving@example.com",
      "--yes",
    ];

    await import("../admin-remove");
    await vi.waitFor(() => expect(outcomes).toHaveLength(1), {
      timeout: 10_000,
    });

    expect(outcomes).toEqual(["exit 1"]);
    expect(printed).toEqual(["failed after the outbox insert"]);
    expect(await accountOf(leaving.id)).toEqual({
      users: 1,
      memberships: 2,
      sessions: 1,
    });
  });
});
