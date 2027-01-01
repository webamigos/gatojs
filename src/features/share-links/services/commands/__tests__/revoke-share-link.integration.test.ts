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

vi.mock(
  "@/gato.config",
  async () =>
    (await import("../../../__tests__/openings-mocks")).guardThatRefuses,
);
vi.mock(
  "next/headers",
  async () => (await import("../../../__tests__/openings-mocks")).nextHeaders,
);
vi.mock(
  "next-intl/server",
  async () => (await import("../../../__tests__/openings-mocks")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () =>
    (await import("../../../__tests__/openings-mocks")).routingThatRedirects,
);
vi.mock("@/modules.data.generated", async (importOriginal) =>
  (await import("../../../__tests__/openings-mocks")).withTestModule(
    await importOriginal<typeof import("@/modules.data.generated")>(),
  ),
);
vi.mock("@/server-registry.generated", async (importOriginal) =>
  (await import("../../../__tests__/openings-mocks")).withTestTargets(
    await importOriginal<typeof import("@/server-registry.generated")>(),
  ),
);

import { prisma } from "@/shared/lib/prisma";
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";
import { turnEverythingOn, turnOff } from "../../../__tests__/openings-mocks";
import {
  ORG_A,
  ORG_B,
  ORG_B_IN_TOKEN,
  OTHER_SECRET_HASH,
  SECRET,
  TOKEN,
} from "../../../__tests__/share-links-fixture";
import {
  allowWrites,
  audits,
  createWorld,
  NOW,
  received,
  recordTraces,
  RECORD_ID,
  REDIRECT_TO_SIGN_IN,
  refuseWritesTo,
  seedLink,
  setTime,
  signInAs,
  signOut,
  storedLink,
  storedOpenings,
  UNKNOWN_ID,
  type World,
} from "../../../__tests__/openings-world";
import { withShareLink } from "../../../server";
import { revokeShareLink } from "../revoke-share-link";

const DENIED = {
  success: false,
  code: "core.denied",
  error: "You do not have permission",
};
const NOT_FOUND = {
  success: false,
  code: "core.record-not-found",
  error: "The record was not found",
};
const INVALID_INPUT = {
  success: false,
  code: "core.invalid-input",
  error: "Invalid data",
};
const CONFIRMATION_REQUIRED = {
  success: false,
  code: "core.service-mode-confirmation-required",
  error: "Confirm the change in service mode",
};
const CLOSE_FAILED = {
  success: false,
  code: "share-links.close-failed",
  error: "The link could not be closed. Try again",
};

let world: World;
let id: string;

function visit(token = TOKEN, target = "test.record") {
  return withShareLink({ token, target }, async ({ targetId }) => targetId);
}

async function expectStillOpen(): Promise<void> {
  expect(await storedLink(ORG_A, id)).toMatchObject({
    revokedAt: null,
    revokedById: null,
  });
  expect(await visit()).toEqual({ status: "open", value: RECORD_ID });
  expect(received).toEqual([]);
  expect(audits).toEqual([]);
}

beforeAll(recordTraces);

beforeEach(async () => {
  world = await createWorld();
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  id = await seedLink(ORG_A);
  signInAs(world.paula, ORG_A);
});

afterEach(async () => {
  vi.useRealTimers();
  turnEverythingOn();
  await allowWrites();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("closing a link", () => {
  it("saves the time and the person, with one event and one entry in the log of changes", async () => {
    expect(await revokeShareLink({ id })).toEqual({ success: true });

    expect(await storedLink(ORG_A, id)).toMatchObject({
      revokedAt: NOW,
      revokedById: world.paula.id,
    });
    expect(received).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "share-links.revoked",
        scope: "organization",
        organizationId: ORG_A,
        actorUserId: world.paula.id,
        serviceMode: false,
        impersonatedBy: null,
        payload: {
          shareLinkId: id,
          target: "test.record",
          targetId: RECORD_ID,
        },
      },
    ]);
    expect(audits).toEqual([
      {
        organizationId: ORG_A,
        actorUserId: world.paula.id,
        serviceMode: false,
        impersonatedBy: null,
        action: "share-links.revoked",
        entityType: "ShareLink",
        entityId: id,
        newData: { target: "test.record", targetId: RECORD_ID },
      },
    ]);
  });

  it("makes the next opening closed, with a row revoked", async () => {
    await revokeShareLink({ id });
    signOut();

    expect(await visit()).toEqual({ status: "closed" });
    expect(await storedOpenings(ORG_A)).toEqual([
      { shareLinkId: id, result: "revoked", openedAt: NOW },
    ]);
  });

  it("leaves another link of the record open", async () => {
    const other = await seedLink(ORG_A, { tokenHash: OTHER_SECRET_HASH });
    await revokeShareLink({ id });

    expect(await storedLink(ORG_A, other)).toMatchObject({ revokedAt: null });
  });

  it("again succeeds and keeps the first time and person", async () => {
    await revokeShareLink({ id });
    setTime("2027-03-05T10:00:00.000Z");
    signInAs(world.olga, ORG_A);

    expect(await revokeShareLink({ id })).toEqual({ success: true });
    expect(await storedLink(ORG_A, id)).toMatchObject({
      revokedAt: NOW,
      revokedById: world.paula.id,
    });
    expect(received).toHaveLength(1);
    expect(audits).toHaveLength(1);
  });

  it("several times at once succeeds with one event", async () => {
    const answers = await Promise.all([
      revokeShareLink({ id }),
      revokeShareLink({ id }),
      revokeShareLink({ id }),
      revokeShareLink({ id }),
    ]);

    expect(answers).toEqual([
      { success: true },
      { success: true },
      { success: true },
      { success: true },
    ]);
    expect(received).toHaveLength(1);
    expect(audits).toHaveLength(1);
  });

  it("says that it failed when the database fails", async () => {
    await refuseWritesTo("share_links");

    expect(await revokeShareLink({ id })).toEqual(CLOSE_FAILED);
    await expectStillOpen();
  });
});

describe("the permission of the target", () => {
  it("is needed to close a link", async () => {
    signInAs(world.quinn, ORG_A);

    expect(await revokeShareLink({ id })).toEqual(DENIED);
    await expectStillOpen();
  });

  it("is the one of this kind of link and not of another", async () => {
    const form = await seedLink(ORG_A, {
      target: "test.form",
      tokenHash: OTHER_SECRET_HASH,
    });

    expect(await revokeShareLink({ id: form })).toEqual(DENIED);
    signInAs(world.quinn, ORG_A);
    expect(await revokeShareLink({ id: form })).toEqual({ success: true });
    expect(await storedLink(ORG_A, form)).toMatchObject({
      revokedById: world.quinn.id,
    });
  });

  it("is checked also for a link that is already closed", async () => {
    await revokeShareLink({ id });
    signInAs(world.quinn, ORG_A);

    expect(await revokeShareLink({ id })).toEqual(DENIED);
  });
});

describe("a link that cannot be closed", () => {
  it("is one of another organization, and it still works", async () => {
    const ofB = await seedLink(ORG_B);

    expect(await revokeShareLink({ id: ofB })).toEqual(NOT_FOUND);
    expect(await storedLink(ORG_B, ofB)).toMatchObject({
      revokedAt: null,
      revokedById: null,
    });
    expect(await visit(`${ORG_B_IN_TOKEN}${SECRET}`)).toEqual({
      status: "open",
      value: RECORD_ID,
    });
    await expectStillOpen();
  });

  it("is one that does not exist", async () => {
    expect(await revokeShareLink({ id: UNKNOWN_ID })).toEqual(NOT_FOUND);
    await expectStillOpen();
  });

  it.each<[string, unknown]>([
    ["nothing", undefined],
    ["null", null],
    ["an empty object", {}],
    ["a text that is not an id", { id: "link-1" }],
    ["an empty id", { id: "" }],
    ["a number", { id: 7 }],
    ["a filter", { id: { not: "" } }],
  ])("is one given as %s", async (_label, input) => {
    expect(await revokeShareLink(input)).toEqual(INVALID_INPUT);
    await expectStillOpen();
  });

  it("is any link while the module is off", async () => {
    turnOff("share-links");
    expect(await revokeShareLink({ id })).toEqual(CLOSE_FAILED);

    turnEverythingOn();
    await expectStillOpen();
  });

  it("is any link for a person without a session", async () => {
    signOut();

    await expect(revokeShareLink({ id })).rejects.toMatchObject(
      REDIRECT_TO_SIGN_IN,
    );
    await expectStillOpen();
  });
});

describe("service mode", () => {
  beforeEach(() => signInAs(world.support, ORG_A));

  it.each<[string, unknown]>([
    ["no confirmation", undefined],
    [
      "the confirmation of another organization",
      { serviceModeConfirmed: true, organizationId: ORG_B },
    ],
  ])("with %s closes nothing", async (_label, confirmation) => {
    expect(await revokeShareLink({ id }, confirmation)).toEqual(
      CONFIRMATION_REQUIRED,
    );
    await expectStillOpen();
  });

  it("with the confirmation closes the link, and the event says so", async () => {
    expect(
      await revokeShareLink(
        { id },
        { serviceModeConfirmed: true, organizationId: ORG_A },
      ),
    ).toEqual({ success: true });
    expect(received).toMatchObject([
      { actorUserId: world.support.id, serviceMode: true },
    ]);
  });
});
