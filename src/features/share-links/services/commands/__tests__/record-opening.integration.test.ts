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

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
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
import { turnEverythingOn, turnOff } from "../../../__tests__/openings-mocks";
import {
  MALFORMED_TOKENS,
  ORG_A,
  ORG_B,
  ORG_B_IN_TOKEN,
  OTHER_SECRET_HASH,
  SECRET,
  TOKEN,
  WRONG_TOKEN,
} from "../../../__tests__/share-links-fixture";
import {
  allowWrites,
  createWorld,
  LINK_SECRETS,
  listenToLog,
  NOW,
  received,
  recordTraces,
  RECORD_ID,
  refuseWritesTo,
  seedLink,
  setTime,
  signInAs,
  signOut,
  storedLink,
  storedOpenings,
  type World,
  YESTERDAY,
} from "../../../__tests__/openings-world";
import { withShareLink } from "../../../server";
import { revokeShareLink } from "../revoke-share-link";
import { listShareLinks } from "../../queries/list-share-links-query";
import { recordOpening } from "../record-opening";

const CLOSED = { status: "closed" };
const OPENING = { token: TOKEN, target: "test.record" };

let world: World;

function visit(token = TOKEN, target = "test.record") {
  return withShareLink({ token, target }, async ({ targetId }) => targetId);
}

beforeAll(recordTraces);

beforeEach(async () => {
  world = await createWorld();
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
});

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  turnEverythingOn();
  await allowWrites();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the message of a page that was shown", () => {
  it("saves one opening for a visitor without a session", async () => {
    const id = await seedLink(ORG_A);

    await expect(recordOpening(OPENING)).resolves.toBeUndefined();
    await recordOpening(OPENING);

    expect(await storedOpenings(ORG_A)).toEqual([
      { shareLinkId: id, result: "opened", openedAt: NOW },
    ]);
    expect(received).toMatchObject([
      {
        name: "share-links.opened",
        organizationId: ORG_A,
        actorUserId: null,
        payload: { shareLinkId: id, targetId: RECORD_ID },
      },
    ]);
  });

  it("saves an opening of A for a signed-in member of B, without the person", async () => {
    const id = await seedLink(ORG_A);
    signInAs(world.celina, ORG_B);

    await recordOpening(OPENING);

    expect(await storedOpenings(ORG_A)).toMatchObject([{ shareLinkId: id }]);
    expect(await storedOpenings(ORG_B)).toEqual([]);
    expect(received).toMatchObject([
      { organizationId: ORG_A, actorUserId: null },
    ]);
  });

  it("takes the link from the token and no id from the page", async () => {
    const id = await seedLink(ORG_A);
    const other = await seedLink(ORG_B, { tokenHash: OTHER_SECRET_HASH });

    await recordOpening({
      ...OPENING,
      id: other,
      shareLinkId: other,
      organizationId: ORG_B,
    });

    expect(await storedOpenings(ORG_A)).toMatchObject([{ shareLinkId: id }]);
    expect(await storedOpenings(ORG_B)).toEqual([]);
  });

  it.each<[string, unknown]>([
    ["nothing", undefined],
    ["null", null],
    ["text", TOKEN],
    ["an empty object", {}],
    ["no target", { token: TOKEN }],
    ["no token", { target: "test.record" }],
    ["a list in place of a token", { ...OPENING, token: [TOKEN] }],
    ["a number in place of a target", { ...OPENING, target: 7 }],
    ["a very long token", { ...OPENING, token: TOKEN.repeat(4) }],
    ["a token with another secret", { ...OPENING, token: WRONG_TOKEN }],
    [
      "a token with another organization",
      { ...OPENING, token: `${ORG_B_IN_TOKEN}${SECRET}` },
    ],
    ["another target", { ...OPENING, target: "test.form" }],
    ["a target that does not exist", { ...OPENING, target: "test.missing" }],
    ["a target without a feature", { ...OPENING, target: "record" }],
    ...MALFORMED_TOKENS.map(([label, token]): [string, unknown] => [
      `a token with ${label}`,
      { ...OPENING, token },
    ]),
  ])("with %s saves nothing and does not throw", async (_label, input) => {
    await seedLink(ORG_A);

    await expect(recordOpening(input)).resolves.toBeUndefined();

    expect(await storedOpenings(ORG_A)).toEqual([]);
    expect(await storedOpenings(ORG_B)).toEqual([]);
    expect(received).toEqual([]);
  });

  it.each(["share-links", "test"])(
    "saves nothing while the module %s is off",
    async (key) => {
      const id = await seedLink(ORG_A);
      turnOff(key);

      await expect(recordOpening(OPENING)).resolves.toBeUndefined();

      expect(await storedOpenings(ORG_A)).toEqual([]);
      expect(await storedLink(ORG_A, id)).toMatchObject({ lastOpenedAt: null });
      expect(received).toEqual([]);
    },
  );

  it("is not an opening when the link was closed in the meantime", async () => {
    const id = await seedLink(ORG_A, { revokedAt: YESTERDAY });

    await expect(recordOpening(OPENING)).resolves.toBeUndefined();

    expect(await storedOpenings(ORG_A)).toEqual([
      { shareLinkId: id, result: "revoked", openedAt: NOW },
    ]);
    expect(await storedLink(ORG_A, id)).toMatchObject({ lastOpenedAt: null });
    expect(received).toEqual([]);
  });

  it("ends quietly when saving fails, with a line in the log and no secret in it", async () => {
    await seedLink(ORG_A);
    await refuseWritesTo("share_link_openings");
    const log = listenToLog();

    await expect(recordOpening(OPENING)).resolves.toBeUndefined();

    expect(log()).not.toBe("[]");
    for (const secret of LINK_SECRETS) {
      expect(log()).not.toContain(secret);
    }
    expect(received).toEqual([]);
  });
});

describe("the check of a link", () => {
  it.each([
    ["expired", { expiresAt: NOW }],
    ["revoked", { revokedAt: YESTERDAY }],
    ["revoked", { revokedAt: YESTERDAY, expiresAt: YESTERDAY }],
  ])("saves one attempt %s in a minute", async (result, fields) => {
    const id = await seedLink(ORG_A, fields);

    expect(await visit()).toEqual(CLOSED);
    setTime("2027-03-01T10:01:00.000Z");
    expect(await visit()).toEqual(CLOSED);

    expect(await storedOpenings(ORG_A)).toEqual([
      { shareLinkId: id, result, openedAt: NOW },
    ]);
    expect(await storedLink(ORG_A, id)).toMatchObject({ lastOpenedAt: null });
    expect(received).toEqual([]);
  });

  it("saves the attempt of a signed-in member of B in A", async () => {
    await seedLink(ORG_A, { expiresAt: YESTERDAY });
    signInAs(world.celina, ORG_B);

    expect(await visit()).toEqual(CLOSED);

    expect(await storedOpenings(ORG_A)).toMatchObject([{ result: "expired" }]);
    expect(await storedOpenings(ORG_B)).toEqual([]);
  });

  it("answers closed also when the attempt cannot be saved", async () => {
    const id = await seedLink(ORG_A, { expiresAt: YESTERDAY });
    await refuseWritesTo("share_link_openings");
    const log = listenToLog();

    expect(await visit()).toEqual(CLOSED);

    expect(log()).toContain(id);
    for (const secret of LINK_SECRETS) {
      expect(log()).not.toContain(secret);
    }
  });

  it("saves nothing for an unknown token or the page of another target", async () => {
    await seedLink(ORG_A, { expiresAt: YESTERDAY });

    expect(await visit(WRONG_TOKEN)).toEqual(CLOSED);
    expect(await visit(TOKEN, "test.form")).toEqual(CLOSED);

    expect(await storedOpenings(ORG_A)).toEqual([]);
  });

  it("saves nothing for a working link that was only read by a program", async () => {
    const id = await seedLink(ORG_A);

    expect(await visit()).toEqual({ status: "open", value: RECORD_ID });

    expect(await storedOpenings(ORG_A)).toEqual([]);
    expect(await storedLink(ORG_A, id)).toMatchObject({ lastOpenedAt: null });
    expect(received).toEqual([]);
  });
});

describe("the log of the app", () => {
  it("has no token, hash or path of a link after openings, closing and refusals", async () => {
    const log = listenToLog();
    const id = await seedLink(ORG_A);
    await recordOpening(OPENING);
    await recordOpening({ ...OPENING, token: WRONG_TOKEN });
    await recordOpening({ ...OPENING, target: "test.missing" });
    await recordOpening({ token: TOKEN });
    signInAs(world.quinn, ORG_A);
    await revokeShareLink({ id });
    await listShareLinks({ target: "test.record", targetId: RECORD_ID }).catch(
      () => undefined,
    );
    signInAs(world.paula, ORG_A);
    await listShareLinks({ target: "test.record", targetId: RECORD_ID });
    await revokeShareLink({ id: TOKEN });
    await refuseWritesTo("share_links");
    await revokeShareLink({ id });
    await allowWrites();
    await revokeShareLink({ id });
    signOut();
    await recordOpening(OPENING);
    await visit();

    expect(log()).not.toBe("[]");
    for (const secret of LINK_SECRETS) {
      expect(log()).not.toContain(secret);
    }
  });
});
