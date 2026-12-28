import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { z } from "zod";

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock(
  "next-intl/server",
  async () => (await import("./next-fixture")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./next-fixture")).routingThatRedirects,
);

import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import { runArchive, runRestore } from "@/shared/lib/archive/run-archive";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import {
  defineImport,
  defineImportStep,
} from "@/shared/lib/import/define-import";
import { runImport } from "@/shared/lib/import/run-import";
import { prisma } from "@/shared/lib/prisma";
import { requestArchive } from "../request-archive";
import { archiveRequestCommand } from "../services/commands/archive-request-command";
import {
  audits,
  forgetArchiveTraces,
  received,
  recordArchiveTraces,
  seedArchive,
  storedArchive,
} from "./archive-fixture";
import {
  createWorld,
  savedNumbers,
  seedRequest,
  signInAs,
  type World,
} from "./requests-fixture";

const ROWS = [
  { id: "17", number: "REQ/1/03/2024", title: "Desk" },
  {
    id: "18",
    number: "REQ/2/03/2024",
    title: "Lamp",
    archivedAt: "2024-03-09T08:00:00.000Z",
  },
];

const requestRow = z.object({
  id: z.string(),
  number: z.string(),
  title: z.string(),
  archivedAt: z.coerce.date().optional(),
});

type RequestStep = Parameters<typeof defineImportStep<typeof requestRow>>[0];
type AfterRow = (...args: Parameters<RequestStep["write"]>) => Promise<unknown>;

let world: World;

function oldRequests({
  lookup = { archivedAt: anyArchiveState },
  afterRow = async () => undefined,
}: {
  lookup?: { archivedAt?: typeof anyArchiveState };
  afterRow?: AfterRow;
} = {}) {
  return defineImport({
    key: "old-app",
    steps: [
      defineImportStep({
        name: "requests",
        row: requestRow,
        write: async (tx, row, ctx) => {
          const { organizationId } = ctx;
          const id = ctx.id("request", row.id);
          const existing = await tx.request.findFirst({
            where: { id, organizationId, ...lookup },
            select: { id: true },
          });
          if (existing) {
            return "skipped";
          }
          await tx.request.create({
            data: {
              id,
              organizationId,
              number: row.number,
              title: row.title,
              ...(row.archivedAt && {
                archivedAt: row.archivedAt,
                archivedById: ctx.job.actorUserId,
                archiveReason: "Archived in the old app",
              }),
            },
          });
          await afterRow(tx, row, ctx);
          return "created";
        },
      }),
    ],
  });
}

function importInto(
  definition: ReturnType<typeof oldRequests>,
  dryRun: boolean,
  requests: readonly object[] = ROWS,
) {
  return runImport(definition, {
    organizationId: world.orgA,
    actorUserId: world.anna.id,
    rows: { requests },
    dryRun,
  });
}

async function idOf(number: string): Promise<string> {
  const { id } = await prisma.request.findFirstOrThrow({
    where: {
      number,
      organizationId: world.orgA,
      archivedAt: anyArchiveState,
    },
    select: { id: true },
  });
  return id;
}

beforeAll(recordArchiveTraces);

beforeEach(async () => {
  world = await createWorld();
  forgetArchiveTraces();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("an import of requests that writes the archive columns itself", () => {
  it("keeps the time of the old archive and leaves the other request active", async () => {
    expect(await importInto(oldRequests(), false)).toMatchObject({
      created: 2,
      skipped: 0,
      failure: null,
    });

    expect(await storedArchive(await idOf("REQ/2/03/2024"))).toMatchObject({
      archivedAt: "2024-03-09 08:00:00.000000",
      archivedById: world.anna.id,
      archiveReason: "Archived in the old app",
    });
    expect(await storedArchive(await idOf("REQ/1/03/2024"))).toMatchObject({
      archivedAt: null,
      archivedById: null,
      archiveReason: null,
    });
  });

  it.each([true, false])(
    "skips a request that somebody archived since, and does not bring it back (dry run: %s)",
    async (dryRun) => {
      await importInto(oldRequests(), false);
      const desk = await idOf("REQ/1/03/2024");
      await signInAs(world.anna, world.orgA);
      expect(
        await archiveRequestCommand({ recordId: desk, reason: "Duplicate" }),
      ).toMatchObject({ success: true });
      const archived = await storedArchive(desk);

      expect(await importInto(oldRequests(), dryRun)).toMatchObject({
        created: 0,
        skipped: 2,
        failure: null,
      });

      expect(archived).toMatchObject({
        archivedAt: expect.stringMatching(/^20/),
        archiveReason: "Duplicate",
      });
      expect(await storedArchive(desk)).toEqual(archived);
      expect(await savedNumbers(world.orgA)).toEqual([]);
    },
  );

  it("stops at an archived request when the step does not ask for archived ones", async () => {
    const forgetful = oldRequests({ lookup: {} });
    await importInto(forgetful, false);

    expect(await importInto(forgetful, false)).toMatchObject({
      created: 0,
      skipped: 1,
      failure: {
        step: "requests",
        row: 2,
        sourceId: "18",
        error: "PrismaClientKnownRequestError P2002",
      },
    });
  });
});

describe.each([true, false])(
  "a step that archives or restores through core (dry run: %s)",
  (dryRun) => {
    let context: OrgContext;
    let active: string;
    let archived: string;

    beforeEach(async () => {
      context = {
        userId: world.anna.id,
        organizationId: world.orgA,
        orgRole: "owner",
        memberRole: "owner",
        userRole: "user",
        serviceMode: false,
        impersonatedBy: null,
        timezone: "UTC",
      };
      active = await seedRequest({
        organizationId: world.orgA,
        number: "REQ/1/01/2027",
      });
      archived = await seedRequest({
        organizationId: world.orgA,
        number: "REQ/2/01/2027",
      });
      await seedArchive(archived, {
        archivedAt: "2027-01-04T10:00:00.000Z",
        archivedById: world.basia.id,
        reason: "Older",
      });
    });

    it.each([
      [
        "runArchive",
        () =>
          runArchive(
            requestArchive,
            context,
            { recordId: active },
            async () => undefined,
          ),
      ],
      [
        "runRestore",
        () =>
          runRestore(
            requestArchive,
            context,
            { recordId: archived },
            async () => undefined,
          ),
      ],
    ])("is told not to call %s, and nothing is written", async (call, run) => {
      const messages: string[] = [];
      const report = await importInto(
        oldRequests({
          afterRow: () =>
            run().catch((error: Error) => {
              messages.push(error.message);
              throw error;
            }),
        }),
        dryRun,
        [ROWS[0]],
      );

      expect(await storedArchive(active)).toMatchObject({
        archivedAt: null,
        archivedById: null,
        archiveReason: null,
      });
      expect(await storedArchive(archived)).toMatchObject({
        archivedAt: "2027-01-04 10:00:00.000000",
        archivedById: world.basia.id,
        archiveReason: "Older",
      });
      expect(await savedNumbers(world.orgA)).toEqual(["REQ/1/01/2027"]);
      expect(audits).toEqual([]);
      expect(received).toEqual([]);
      expect(report).toMatchObject({
        created: 0,
        failure: {
          step: "requests",
          row: 1,
          sourceId: "17",
          error: "ImportSideEffectError",
        },
      });
      expect(messages).toEqual([
        `${call} is not allowed in an import: write the archive columns (archivedAt, archivedById, archiveReason) with the tx of the step`,
      ]);
    });
  },
);
