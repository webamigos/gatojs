import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock(
  "next-intl/server",
  async () => (await import("./next-fixture")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./next-fixture")).routingThatRedirects,
);

import { moduleSubscribers } from "@/server-registry.generated";
import type { AnyDomainEvent } from "@/shared/lib/events/define-events";
import { prisma } from "@/shared/lib/prisma";
import { deleteRequestCommand } from "../services/commands/delete-request-command";
import { transitionRequestCommand } from "../services/commands/transition-request-command";
import {
  createWorld,
  historyOf,
  seedRequest,
  signInAs,
  statusOf,
  type World,
} from "./requests-fixture";

const NOT_FOUND = {
  success: false,
  code: "workflows.record-not-found",
  error: "The record was not found",
};

const CONFIRMATION_REQUIRED = {
  success: false,
  code: "core.service-mode-confirmation-required",
  error: "Confirm the change in service mode",
};

const UNKNOWN_ID = "0190a000-0000-7000-8000-00000000ffff";

const received: AnyDomainEvent[] = [];

const recorder = {
  module: "requests",
  value: {
    "requests.deleted": {
      id: "requests.record-deleted",
      run: async (event: AnyDomainEvent) => {
        received.push(event);
      },
    },
  },
};

let world: World;
let request: string;
let neighbour: string;
let foreign: string;

async function submittedRequest(
  person: World["anna"],
  organizationId: string,
  number: string,
): Promise<string> {
  const id = await seedRequest({
    organizationId,
    number,
    createdById: person.id,
  });
  await signInAs(person, organizationId);
  const { success } = await transitionRequestCommand({
    recordId: id,
    transition: "submit",
    from: "draft",
  });
  expect(success).toBe(true);
  return id;
}

async function expectKept(id: string): Promise<void> {
  expect(await statusOf(id)).toBe("submitted");
  expect(await historyOf(id)).toHaveLength(1);
}

async function refuseDeletesFrom(table: string): Promise<void> {
  await prisma.$executeRawUnsafe(
    `CREATE FUNCTION refuse_delete() RETURNS trigger LANGUAGE plpgsql AS
     $$ BEGIN RAISE EXCEPTION 'the test refuses this delete'; END $$`,
  );
  await prisma.$executeRawUnsafe(
    `CREATE TRIGGER refuse_delete BEFORE DELETE ON ${table}
     FOR EACH ROW EXECUTE FUNCTION refuse_delete()`,
  );
}

beforeAll(() => {
  (moduleSubscribers as unknown as object[]).push(recorder);
});

beforeEach(async () => {
  world = await createWorld();
  request = await submittedRequest(world.anna, world.orgA, "REQ/1/01/2027");
  neighbour = await submittedRequest(world.anna, world.orgA, "REQ/2/01/2027");
  foreign = await submittedRequest(world.celina, world.orgB, "REQ/1/01/2027");
  await signInAs(world.anna, world.orgA);
  received.length = 0;
});

afterEach(async () => {
  await prisma.$executeRawUnsafe(
    "DROP FUNCTION IF EXISTS refuse_delete() CASCADE",
  );
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("requests.delete", () => {
  it("deletes the request with its history and nothing else", async () => {
    expect(await deleteRequestCommand({ id: request })).toMatchObject({
      success: true,
    });
    expect(await statusOf(request)).toBeNull();
    expect(await historyOf(request)).toEqual([]);
    await expectKept(neighbour);
    await expectKept(foreign);
  });

  it("sends the event requests.deleted once", async () => {
    await deleteRequestCommand({ id: request });

    expect(received).toEqual([
      expect.objectContaining({
        name: "requests.deleted",
        organizationId: world.orgA,
        actorUserId: world.anna.id,
        payload: { requestId: request },
      }),
    ]);
  });

  it.each(["requests", "status_changes"])(
    "deletes nothing when the delete from %s fails",
    async (table) => {
      await refuseDeletesFrom(table);

      expect(await deleteRequestCommand({ id: request })).toEqual({
        success: false,
        code: "requests.delete-failed",
        error: "The request could not be deleted",
      });
      await expectKept(request);
      expect(received).toEqual([]);
    },
  );

  it("refuses the second of two equal calls", async () => {
    await deleteRequestCommand({ id: request });

    expect(await deleteRequestCommand({ id: request })).toEqual(NOT_FOUND);
    expect(received).toHaveLength(1);
  });

  it("does not find a request of another organization and keeps its history", async () => {
    expect(await deleteRequestCommand({ id: foreign })).toEqual(NOT_FOUND);
    await expectKept(foreign);
    expect(received).toEqual([]);
  });

  it("does not let a member delete, not even an own request", async () => {
    const own = await submittedRequest(
      world.basia,
      world.orgA,
      "REQ/3/01/2027",
    );
    received.length = 0;

    for (const id of [request, own]) {
      expect(await deleteRequestCommand({ id })).toEqual({
        success: false,
        code: "core.denied",
        error: "You do not have permission",
      });
      await expectKept(id);
    }
    expect(received).toEqual([]);
  });

  it("gives the same answer for a request that does not exist", async () => {
    expect(await deleteRequestCommand({ id: UNKNOWN_ID })).toEqual(NOT_FOUND);
  });

  it.each([null, {}, { id: "1" }, { id: 7 }])(
    "refuses the input %j",
    async (input) => {
      expect(await deleteRequestCommand(input)).toMatchObject({
        success: false,
      });
      await expectKept(request);
    },
  );

  it("deletes in service mode only with the confirmation of the organization", async () => {
    await signInAs(world.support, world.orgA);

    expect(await deleteRequestCommand({ id: request })).toEqual(
      CONFIRMATION_REQUIRED,
    );
    expect(
      await deleteRequestCommand(
        { id: request },
        { serviceModeConfirmed: true, organizationId: world.orgB },
      ),
    ).toEqual(CONFIRMATION_REQUIRED);
    await expectKept(request);
    expect(
      await deleteRequestCommand(
        { id: request },
        { serviceModeConfirmed: true, organizationId: world.orgA },
      ),
    ).toMatchObject({ success: true });
    expect(await statusOf(request)).toBeNull();
  });
});

describe("requests.delete without a session", () => {
  it("sends the visitor to the sign-in page", async () => {
    const { auth } = await import("@/shared/lib/auth");
    vi.mocked(auth.api.getSession).mockResolvedValue(null);

    await expect(deleteRequestCommand({ id: request })).rejects.toMatchObject({
      digest: "NEXT_REDIRECT;replace;/sign-in;307;",
    });
    await expectKept(request);
  });
});
