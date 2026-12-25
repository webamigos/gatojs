import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { currentSession } = vi.hoisted(() => ({
  currentSession: {
    value: null as null | {
      user: { id: string; role: string };
      session: { id: string; activeOrganizationId: string | null };
    },
  },
}));

vi.mock("@/shared/lib/audit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/audit")>()),
  trackAudit: vi.fn(async () => undefined),
}));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next-intl/server", async () => {
  const { createIntlMock } =
    await import("@/shared/lib/commands/__tests__/intl-fixture");
  return createIntlMock({
    locale: "en",
    failTranslations: false,
    translationCalls: 0,
  });
});
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: vi.fn(async () => currentSession.value) } },
}));

import { mcpTools } from "@/features/notes/mcp-tools";
import { createNoteCommand } from "@/features/notes/services/commands/create-note-command";
import { deleteNoteCommand } from "@/features/notes/services/commands/delete-note-command";
import { getNoteQuery } from "@/features/notes/services/queries/get-note-query";
import { listNotesQuery } from "@/features/notes/services/queries/list-notes-query";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

const TOMORROW = new Date(Date.now() + 24 * 60 * 60 * 1000);
const YESTERDAY = new Date(Date.now() - 24 * 60 * 60 * 1000);

interface World {
  alice: { id: string };
  bob: { id: string };
  orgA: { id: string };
  orgB: { id: string };
}

let world: World;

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

async function seedNote(organizationId: string): Promise<{ id: string }> {
  return withoutTenantScope("test seed", () =>
    prisma.note.create({ data: { organizationId }, select: { id: true } }),
  );
}

async function notesOf(organizationId: string): Promise<string[]> {
  const notes = await withoutTenantScope("test assertion", () =>
    prisma.note.findMany({ where: { organizationId }, select: { id: true } }),
  );
  return notes.map((note) => note.id);
}

beforeEach(async () => {
  await resetDatabase();
  currentSession.value = null;
  const alice = await createUser({ email: "alice@example.com" });
  const bob = await createUser({ email: "bob@example.com" });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: YESTERDAY,
    members: [{ userId: alice.id, role: "member" }],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: YESTERDAY,
    members: [{ userId: bob.id, role: "owner" }],
  });
  world = { alice, bob, orgA, orgB };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("createNoteCommand across two organizations", () => {
  it("creates the note in the active organization only", async () => {
    const bNote = await seedNote(world.orgB.id);
    await signInAs(world.alice, world.orgA);

    const result = await createNoteCommand({});

    const aNotes = await notesOf(world.orgA.id);
    expect(aNotes).toHaveLength(1);
    expect(result).toEqual({ success: true, data: { id: aNotes[0] } });
    expect(await notesOf(world.orgB.id)).toEqual([bNote.id]);
  });

  it("a superadmin in service mode without confirmation creates nothing", async () => {
    const root = await createUser({
      email: "root@example.com",
      role: "superadmin",
    });
    await signInAs(root, world.orgA, "superadmin");

    const result = await createNoteCommand({});

    expect(result).toMatchObject({
      success: false,
      code: "core.service-mode-confirmation-required",
    });
    expect(await notesOf(world.orgA.id)).toEqual([]);
  });
});

describe("listNotesQuery across two organizations", () => {
  it("lists only the active organization's notes", async () => {
    const aNote = await seedNote(world.orgA.id);
    await seedNote(world.orgB.id);
    await signInAs(world.alice, world.orgA);

    const notes = await listNotesQuery();

    expect(notes.map((note) => note.id)).toEqual([aNote.id]);
  });

  it("returns an empty list when only the other organization has notes", async () => {
    await seedNote(world.orgB.id);
    await signInAs(world.alice, world.orgA);

    expect(await listNotesQuery()).toEqual([]);
  });
});

describe("getNoteQuery across two organizations", () => {
  it("returns a note of the active organization", async () => {
    const aNote = await seedNote(world.orgA.id);
    await signInAs(world.alice, world.orgA);

    expect((await getNoteQuery(aNote.id))?.id).toBe(aNote.id);
  });

  it("returns null for another organization's note", async () => {
    const bNote = await seedNote(world.orgB.id);
    await signInAs(world.alice, world.orgA);

    expect(await getNoteQuery(bNote.id)).toBeNull();
  });
});

function runTool(key: string, input: unknown): unknown {
  const { input: schema, run } = mcpTools.tools[key];
  return run(schema.parse(input));
}

describe("the MCP tools of notes across two organizations", () => {
  it("notes.list gives the active organization's notes with the declared fields only", async () => {
    const aNote = await seedNote(world.orgA.id);
    await seedNote(world.orgB.id);
    await signInAs(world.alice, world.orgA);

    expect(await runTool("notes.list", {})).toEqual({
      items: [
        {
          id: aNote.id,
          createdAt: expect.any(String),
          updatedAt: expect.any(String),
        },
      ],
      hasMore: false,
    });
  });

  it("notes.list gives the newest notes up to the limit", async () => {
    await seedNote(world.orgA.id);
    const newest = await withoutTenantScope("test seed", () =>
      prisma.note.create({
        data: { organizationId: world.orgA.id, createdAt: TOMORROW },
        select: { id: true },
      }),
    );
    await signInAs(world.alice, world.orgA);

    expect(await runTool("notes.list", { limit: 1 })).toMatchObject({
      items: [{ id: newest.id }],
      hasMore: true,
    });
  });

  it("notes.list pages through notes created at the same moment without a gap or a repeat", async () => {
    const ids = [
      "0192f0c1-0000-7000-8000-0000000000a1",
      "0192f0c1-0000-7000-8000-0000000000a3",
      "0192f0c1-0000-7000-8000-0000000000a2",
    ];
    await withoutTenantScope("test seed", () =>
      prisma.note.createMany({
        data: ids.map((id) => ({
          id,
          organizationId: world.orgA.id,
          createdAt: YESTERDAY,
        })),
      }),
    );
    await seedNote(world.orgB.id);
    await signInAs(world.alice, world.orgA);

    expect(await runTool("notes.list", { limit: 2 })).toMatchObject({
      items: [
        { id: "0192f0c1-0000-7000-8000-0000000000a3" },
        { id: "0192f0c1-0000-7000-8000-0000000000a2" },
      ],
      hasMore: true,
    });
    expect(await runTool("notes.list", { limit: 2, offset: 2 })).toMatchObject({
      items: [{ id: "0192f0c1-0000-7000-8000-0000000000a1" }],
      hasMore: false,
    });
  });

  it("notes.find gives the id of the active organization's note", async () => {
    const aNote = await seedNote(world.orgA.id);
    await signInAs(world.alice, world.orgA);

    expect(await runTool("notes.find", { id: aNote.id })).toEqual({
      item: { id: aNote.id },
    });
  });

  it.each(["notes.get", "notes.find"])(
    "%s gives null for another organization's note",
    async (key) => {
      const bNote = await seedNote(world.orgB.id);
      await signInAs(world.alice, world.orgA);

      expect(await runTool(key, { id: bNote.id })).toEqual({ item: null });
    },
  );
});

describe("deleteNoteCommand across two organizations", () => {
  it("deletes a note of the active organization", async () => {
    const aNote = await seedNote(world.orgA.id);
    await signInAs(world.alice, world.orgA);

    const result = await deleteNoteCommand({ id: aNote.id });

    expect(result).toEqual({ success: true, data: null });
    expect(await notesOf(world.orgA.id)).toEqual([]);
  });

  it("refuses another organization's note as not found and keeps it", async () => {
    const bNote = await seedNote(world.orgB.id);
    await signInAs(world.alice, world.orgA);

    const result = await deleteNoteCommand({ id: bNote.id });

    expect(result).toMatchObject({
      success: false,
      code: "notes.delete-note-not-found",
    });
    expect(await notesOf(world.orgB.id)).toEqual([bNote.id]);
  });
});
