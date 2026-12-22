import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const { encryption } = vi.hoisted(() => ({ encryption: { fails: false } }));

vi.mock("@/server-registry.generated", async () => {
  const { webhooksProbeRegistry } =
    await import("@/features/webhooks/__tests__/webhooks-registry-fixture");
  return webhooksProbeRegistry();
});
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
vi.mock("next-intl/server", async () => {
  const { createWebhooksIntlMock } =
    await import("@/features/webhooks/__tests__/webhooks-intl-fixture");
  return createWebhooksIntlMock();
});
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(({ href }: { href: string }) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), {
      digest: `NEXT_REDIRECT;replace;${href};307;`,
    });
  }),
}));
vi.mock("@/shared/lib/auth", async () => {
  const { currentSession } =
    await import("@/features/webhooks/__tests__/webhooks-world-fixture");
  return { auth: { api: { getSession: async () => currentSession.value } } };
});
vi.mock(
  "@/features/encryption/services/organization-encryption",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("@/features/encryption/services/organization-encryption")
      >();
    return {
      ...actual,
      encryptForOrganization: async (organizationId: string, text: string) => {
        if (encryption.fails) {
          throw new Error("encryption unavailable");
        }
        return actual.encryptForOrganization(organizationId, text);
      },
    };
  },
);

import {
  installDevtoolsSink,
  removeDevtoolsSink,
} from "@/shared/lib/devtools/probe";
import { prisma } from "@/shared/lib/prisma";
import { resetDatabase } from "@/test/integration/database";
import { captureLogs } from "@/test/logs";
import {
  deliveredEvents,
  webhooksProbe,
} from "../../../__tests__/webhooks-registry-fixture";
import {
  countEndpoints,
  currentSession,
  endpointRow,
  seedEndpoint,
  seedEndpoints,
  seedWorld,
  signInAs,
  type World,
} from "../../../__tests__/webhooks-world-fixture";
import { openSecrets } from "../../endpoint-secret";
import {
  createWebhookEndpoint,
  deleteWebhookEndpoint,
  rotateWebhookSecret,
  setWebhookEndpointEnabled,
  updateWebhookEndpoint,
} from "../endpoint-commands";

const INPUT = {
  url: "https://hooks.example.com/in",
  description: "ERP",
  events: ["organizations.member-added"],
};
const SECRET = /^whsec_[A-Za-z0-9+/]{43}=$/;
const UUID_V7 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const DENIED = {
  success: false,
  code: "core.denied",
  error: "You do not have permission",
};
const UNCONFIRMED = {
  success: false,
  code: "core.service-mode-confirmation-required",
  error: "Confirm the change in service mode",
};
const IMPERSONATED = {
  success: false,
  code: "core.impersonation-blocked",
  error:
    "This action is not available while you act as another user. Return to your own account first.",
};
const FAILED = {
  success: false,
  code: "webhooks.failed",
  error: "The webhook change could not be saved.",
};
const NOT_FOUND = {
  success: false,
  code: "webhooks.endpoint-not-found",
  error: "Endpoint not found.",
};
const ROTATION_PENDING = {
  success: false,
  code: "webhooks.rotation-pending",
  error:
    "The previous secret is still valid. Try again after it expires, or delete the endpoint and add it again.",
};

const INVALID_URL = {
  success: false,
  code: "webhooks.invalid-url",
  error: "Enter an https:// address of a public server.",
};
const OTHER_SPELLINGS_OF_THE_SEEDED_ADDRESS = [
  " https://seeded.example.com/in ",
  "https://seeded.example.com/i\nn",
  "HTTPS:SEEDED.example.com/in",
  "https://seeded.example.com:443/in",
];

const COMMANDS_ON_AN_ENDPOINT: [
  string,
  (id: string, confirmation?: unknown) => Promise<unknown>,
][] = [
  [
    "update",
    (id, confirmation) =>
      updateWebhookEndpoint({ id, description: "ERP 2" }, confirmation),
  ],
  [
    "disable",
    (id, confirmation) =>
      setWebhookEndpointEnabled({ id, enabled: false }, confirmation),
  ],
  ["rotate", (id, confirmation) => rotateWebhookSecret({ id }, confirmation)],
  ["delete", (id, confirmation) => deleteWebhookEndpoint({ id }, confirmation)],
];

let world: World;

function atTime(now: string): void {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(now) });
}

function expectNoTrace(): void {
  expect(deliveredEvents()).toEqual([]);
  expect(webhooksProbe.audits).toEqual([]);
}

async function createdByOwner(): Promise<{ id: string; secret: string }> {
  await signInAs(world.alice, world.orgA);
  const result = await createWebhookEndpoint(INPUT);
  webhooksProbe.reset();
  return { id: result.data?.id ?? "", secret: result.data?.secret ?? "" };
}

beforeEach(async () => {
  encryption.fails = false;
  await resetDatabase();
  webhooksProbe.reset();
  currentSession.value = null;
  world = await seedWorld();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("createWebhookEndpoint", () => {
  it("stores the endpoint of the active organization with a sealed secret", async () => {
    await signInAs(world.alice, world.orgA);

    const result = await createWebhookEndpoint(INPUT);

    expect(result).toEqual({
      success: true,
      data: {
        id: expect.stringMatching(UUID_V7),
        secret: expect.stringMatching(SECRET),
      },
    });
    const secret = result.data?.secret ?? "";
    const row = await endpointRow(result.data?.id ?? "", world.orgA.id);
    expect(row).toMatchObject({
      organizationId: world.orgA.id,
      createdById: world.alice.id,
      url: "https://hooks.example.com/in",
      description: "ERP",
      events: ["organizations.member-added"],
      enabled: true,
      disabledReason: null,
      consecutiveFailures: 0,
      previousSecretCiphertext: null,
      previousSecretExpiresAt: null,
    });
    expect(JSON.stringify(row)).not.toContain(secret);
    expect(JSON.stringify(row)).not.toContain("whsec_");
    expect(await openSecrets(row, new Date())).toEqual([secret]);
  });

  it("writes one audit row with the host and the events only", async () => {
    await signInAs(world.alice, world.orgA);

    const result = await createWebhookEndpoint(INPUT);

    expect(webhooksProbe.audits).toHaveLength(1);
    expect(webhooksProbe.audits[0]).toMatchObject({
      organizationId: world.orgA.id,
      actorUserId: world.alice.id,
      action: "webhook.endpoint_created",
      entityType: "webhook_endpoint",
      entityId: result.data?.id,
      serviceMode: false,
      impersonatedBy: null,
    });
    expect(webhooksProbe.audits[0]?.newData).toEqual({
      host: "hooks.example.com",
      events: ["organizations.member-added"],
    });
  });

  it("emits one webhooks.endpoint-created without the secret and the URL path", async () => {
    await signInAs(world.alice, world.orgA);

    const result = await createWebhookEndpoint({
      ...INPUT,
      url: "https://hooks.example.com/hidden-path",
    });

    expect(deliveredEvents()).toEqual([
      {
        name: "webhooks.endpoint-created",
        payload: {
          endpointId: result.data?.id,
          host: "hooks.example.com",
          events: ["organizations.member-added"],
        },
      },
    ]);
    expect(webhooksProbe.delivered[0]).toMatchObject({
      organizationId: world.orgA.id,
      actorUserId: world.alice.id,
    });
  });

  it("names the host with its port in the event and the audit row", async () => {
    await signInAs(world.alice, world.orgA);

    const result = await createWebhookEndpoint({
      ...INPUT,
      url: "https://hooks.example.com:8443/in",
    });

    expect(deliveredEvents()).toEqual([
      {
        name: "webhooks.endpoint-created",
        payload: {
          endpointId: result.data?.id,
          host: "hooks.example.com:8443",
          events: ["organizations.member-added"],
        },
      },
    ]);
    expect(webhooksProbe.audits[0]?.newData).toEqual({
      host: "hooks.example.com:8443",
      events: ["organizations.member-added"],
    });
  });

  it.each([
    [" https://HOOKS.example.com/in ", "https://hooks.example.com/in"],
    ["https://hooks.example.com/i\nn", "https://hooks.example.com/in"],
    [
      "https://hooks.example.com/\u202ein",
      "https://hooks.example.com/%E2%80%AEin",
    ],
    ["https://hooks.example.com/\u0000in", "https://hooks.example.com/%00in"],
    ["HTTPS:hooks.example.com", "https://hooks.example.com/"],
  ])("saves %j as the parsed address %s", async (typed, parsed) => {
    await signInAs(world.alice, world.orgA);

    const result = await createWebhookEndpoint({ ...INPUT, url: typed });

    expect(result.success).toBe(true);
    expect((await endpointRow(result.data?.id ?? "", world.orgA.id)).url).toBe(
      parsed,
    );
    expect(webhooksProbe.audits[0]?.newData).toEqual({
      host: "hooks.example.com",
      events: ["organizations.member-added"],
    });
  });

  it.each([
    ["a direction override in the host", "https://ho\u202eoks.example.com/in"],
    [
      "more than 2048 characters once parsed",
      `https://hooks.example.com/${"\u017c".repeat(400)}`,
    ],
  ])("refuses an address with %s", async (_label, url) => {
    await signInAs(world.alice, world.orgA);

    expect(await createWebhookEndpoint({ ...INPUT, url })).toEqual(INVALID_URL);
    expect(await countEndpoints(world.orgA.id)).toBe(0);
    expectNoTrace();
  });

  it.each([
    ["a NUL", "ER\u0000P"],
    ["a direction override", "ER\u202eP"],
    ["a tab", "ER\tP"],
  ])(
    "refuses a description with %s before the database",
    async (_label, description) => {
      const logs = captureLogs();
      await signInAs(world.alice, world.orgA);
      try {
        expect(await createWebhookEndpoint({ ...INPUT, description })).toEqual(
          FAILED,
        );
      } finally {
        logs.restore();
      }

      expect(logs.records).toEqual([]);
      expect(await countEndpoints(world.orgA.id)).toBe(0);
      expectNoTrace();
    },
  );

  it("gives two endpoints two different secrets", async () => {
    await signInAs(world.alice, world.orgA);

    const first = await createWebhookEndpoint(INPUT);
    const second = await createWebhookEndpoint(INPUT);

    expect(second.success).toBe(true);
    expect(second.data?.secret).not.toBe(first.data?.secret);
  });

  it("is open to an organization admin", async () => {
    await signInAs(world.adam, world.orgA);

    expect((await createWebhookEndpoint(INPUT)).success).toBe(true);
  });

  it.each([
    [
      "the metadata address",
      { ...INPUT, url: "https://169.254.169.254/latest" },
      "webhooks.invalid-url",
      "Enter an https:// address of a public server.",
    ],
    [
      "a private address",
      { ...INPUT, url: "https://10.0.0.5/in" },
      "webhooks.invalid-url",
      "Enter an https:// address of a public server.",
    ],
    [
      "a missing address",
      { description: "ERP", events: ["organizations.member-added"] },
      "webhooks.invalid-url",
      "Enter an https:// address of a public server.",
    ],
    [
      "an event that is not a webhook event",
      { ...INPUT, events: ["users.banned"] },
      "webhooks.unknown-event",
      "Choose events from the list.",
    ],
    [
      "an event of the module itself",
      { ...INPUT, events: ["webhooks.endpoint-created"] },
      "webhooks.unknown-event",
      "Choose events from the list.",
    ],
    [
      "no events",
      { ...INPUT, events: [] },
      "webhooks.no-events",
      "Choose at least one event.",
    ],
    [
      "a description of 201 characters",
      { ...INPUT, description: "x".repeat(201) },
      "webhooks.failed",
      "The webhook change could not be saved.",
    ],
    [
      "a blank description",
      { ...INPUT, description: "   " },
      "webhooks.failed",
      "The webhook change could not be saved.",
    ],
    [
      "a private address before an empty event list",
      { ...INPUT, url: "https://10.0.0.5/in", events: [] },
      "webhooks.invalid-url",
      "Enter an https:// address of a public server.",
    ],
    [
      "a private address before an unknown event",
      { ...INPUT, url: "https://10.0.0.5/in", events: ["users.banned"] },
      "webhooks.invalid-url",
      "Enter an https:// address of a public server.",
    ],
    [
      "an unknown event before a blank description",
      { ...INPUT, description: "   ", events: ["users.banned"] },
      "webhooks.unknown-event",
      "Choose events from the list.",
    ],
  ])("refuses %s", async (_label, input, code, error) => {
    await signInAs(world.alice, world.orgA);

    expect(await createWebhookEndpoint(input)).toEqual({
      success: false,
      code,
      error,
    });
    expect(await countEndpoints(world.orgA.id)).toBe(0);
    expectNoTrace();
  });

  it("creates the tenth endpoint and refuses the eleventh", async () => {
    await seedEndpoints(world.orgA.id, 9);
    await seedEndpoints(world.orgB.id, 3);
    await signInAs(world.alice, world.orgA);

    expect((await createWebhookEndpoint(INPUT)).success).toBe(true);
    webhooksProbe.reset();
    expect(await createWebhookEndpoint(INPUT)).toEqual({
      success: false,
      code: "webhooks.limit-reached",
      error: "An organization can have at most 10 endpoints.",
    });

    expect(await countEndpoints(world.orgA.id)).toBe(10);
    expectNoTrace();
  });

  it("counts disabled endpoints towards the limit", async () => {
    await seedEndpoints(world.orgA.id, 9);
    await seedEndpoint(world.orgA.id, { enabled: false });
    await signInAs(world.alice, world.orgA);

    expect(await createWebhookEndpoint(INPUT)).toMatchObject({
      code: "webhooks.limit-reached",
    });
  });

  it("stores nothing when the secret cannot be encrypted", async () => {
    encryption.fails = true;
    await signInAs(world.alice, world.orgA);

    expect(await createWebhookEndpoint(INPUT)).toEqual(FAILED);
    expect(await countEndpoints(world.orgA.id)).toBe(0);
    expectNoTrace();
  });
});

describe("updateWebhookEndpoint", () => {
  it("changes only the description and says so in the event", async () => {
    const { id } = await createdByOwner();
    const before = await endpointRow(id, world.orgA.id);

    expect(await updateWebhookEndpoint({ id, description: "ERP 2" })).toEqual({
      success: true,
    });

    expect(await endpointRow(id, world.orgA.id)).toEqual({
      ...before,
      description: "ERP 2",
      updatedAt: expect.any(Date),
    });
    expect(deliveredEvents()).toEqual([
      {
        name: "webhooks.endpoint-updated",
        payload: { endpointId: id, changed: ["description"] },
      },
    ]);
    expect(webhooksProbe.audits).toHaveLength(1);
    expect(webhooksProbe.audits[0]).toMatchObject({
      organizationId: world.orgA.id,
      actorUserId: world.alice.id,
      action: "webhook.endpoint_updated",
      entityType: "webhook_endpoint",
      entityId: id,
    });
    expect(webhooksProbe.audits[0]?.newData).toEqual({
      changed: ["description"],
    });
    expect(webhooksProbe.audits[0]?.oldData).toBeUndefined();
  });

  it("audits a changed address with the old and the new host only", async () => {
    const { id } = await createdByOwner();

    expect(
      await updateWebhookEndpoint({
        id,
        url: "https://other.example.com/in?token=abc",
      }),
    ).toEqual({ success: true });

    expect(webhooksProbe.audits).toHaveLength(1);
    const audit = webhooksProbe.audits[0];
    expect(audit).toMatchObject({
      action: "webhook.endpoint_updated",
      entityType: "webhook_endpoint",
      entityId: id,
    });
    const withoutRandomIds = JSON.stringify({
      ...audit,
      entityId: null,
      organizationId: null,
      actorUserId: null,
    });
    expect(withoutRandomIds).not.toContain("/in");
    expect(withoutRandomIds).not.toContain("abc");
    expect(audit?.oldData).toStrictEqual({ host: "hooks.example.com" });
    expect(audit?.newData).toStrictEqual({
      changed: ["url"],
      host: "other.example.com",
    });
  });

  it("audits a changed path with the same host twice and no path", async () => {
    const { id } = await createdByOwner();

    expect(
      await updateWebhookEndpoint({
        id,
        url: "https://hooks.example.com/hidden-path",
      }),
    ).toEqual({ success: true });

    expect(webhooksProbe.audits).toHaveLength(1);
    expect(webhooksProbe.audits[0]?.oldData).toEqual({
      host: "hooks.example.com",
    });
    expect(webhooksProbe.audits[0]?.newData).toEqual({
      changed: ["url"],
      host: "hooks.example.com",
    });
  });

  it.each([
    ["removed", ["organizations.member-added"]],
    [
      "replaced",
      ["organizations.member-added", "organizations.member-removed"],
    ],
  ])("saves an event list with one event %s", async (_label, events) => {
    const { id } = await seedEndpoint(world.orgA.id, {
      events: ["organizations.member-added", "users.invited"],
    });
    await signInAs(world.alice, world.orgA);

    expect(await updateWebhookEndpoint({ id, events })).toEqual({
      success: true,
    });

    expect((await endpointRow(id, world.orgA.id)).events).toEqual(events);
    expect(deliveredEvents()).toEqual([
      {
        name: "webhooks.endpoint-updated",
        payload: { endpointId: id, changed: ["events"] },
      },
    ]);
    expect(webhooksProbe.audits).toHaveLength(1);
    expect(webhooksProbe.audits[0]?.oldData).toEqual({
      events: ["organizations.member-added", "users.invited"],
    });
    expect(webhooksProbe.audits[0]?.newData).toEqual({
      changed: ["events"],
      events,
    });
  });

  it("audits only the description when the events come in another order", async () => {
    const { id } = await seedEndpoint(world.orgA.id, {
      events: ["organizations.member-added", "users.invited"],
    });
    await signInAs(world.alice, world.orgA);

    expect(
      await updateWebhookEndpoint({
        id,
        description: "ERP 2",
        events: ["users.invited", "organizations.member-added"],
      }),
    ).toEqual({ success: true });

    expect((await endpointRow(id, world.orgA.id)).events).toEqual([
      "organizations.member-added",
      "users.invited",
    ]);
    expect(webhooksProbe.audits).toHaveLength(1);
    expect(webhooksProbe.audits[0]?.oldData).toBeUndefined();
    expect(webhooksProbe.audits[0]?.newData).toEqual({
      changed: ["description"],
    });
  });

  it("saves a new address in its parsed form", async () => {
    const { id } = await createdByOwner();

    expect(
      await updateWebhookEndpoint({ id, url: "HTTPS:other.example.com" }),
    ).toEqual({ success: true });

    expect((await endpointRow(id, world.orgA.id)).url).toBe(
      "https://other.example.com/",
    );
    expect(webhooksProbe.audits[0]?.newData).toEqual({
      changed: ["url"],
      host: "other.example.com",
    });
  });

  it.each(OTHER_SPELLINGS_OF_THE_SEEDED_ADDRESS)(
    "accepts the current address spelled %j without a trace",
    async (url) => {
      const { id } = await seedEndpoint(world.orgA.id);
      const before = await endpointRow(id, world.orgA.id);
      await signInAs(world.alice, world.orgA);

      expect(await updateWebhookEndpoint({ id, url })).toEqual({
        success: true,
      });

      expect(await endpointRow(id, world.orgA.id)).toEqual(before);
      expectNoTrace();
    },
  );

  it("does not report a repeated address next to a new description", async () => {
    const { id } = await seedEndpoint(world.orgA.id);
    await signInAs(world.alice, world.orgA);

    expect(
      await updateWebhookEndpoint({
        id,
        url: "https://seeded.example.com/in",
        description: "ERP 2",
      }),
    ).toEqual({ success: true });

    expect(deliveredEvents()).toEqual([
      {
        name: "webhooks.endpoint-updated",
        payload: { endpointId: id, changed: ["description"] },
      },
    ]);
    expect(webhooksProbe.audits).toHaveLength(1);
    expect(webhooksProbe.audits[0]?.newData).toEqual({
      changed: ["description"],
    });
    expect(webhooksProbe.audits[0]?.oldData).toBeUndefined();
  });

  it.each([
    ["the same address", { url: "https://seeded.example.com/in" }],
    ["the same description", { description: "Seeded" }],
    [
      "the same events in another order",
      { events: ["users.invited", "organizations.member-added"] },
    ],
    [
      "every value the same",
      {
        url: "https://seeded.example.com/in",
        description: "Seeded",
        events: ["organizations.member-added", "users.invited"],
      },
    ],
  ])("accepts %s without a trace", async (_label, change) => {
    const { id } = await seedEndpoint(world.orgA.id, {
      events: ["organizations.member-added", "users.invited"],
    });
    const before = await endpointRow(id, world.orgA.id);
    await signInAs(world.alice, world.orgA);

    expect(await updateWebhookEndpoint({ id, ...change })).toEqual({
      success: true,
    });

    expect(await endpointRow(id, world.orgA.id)).toEqual(before);
    expectNoTrace();
  });

  it("changes the address and the events without putting the URL in the event", async () => {
    const { id } = await createdByOwner();

    expect(
      await updateWebhookEndpoint({
        id,
        url: "https://new.example.com/hidden-path",
        events: ["users.invited"],
      }),
    ).toEqual({ success: true });

    expect(await endpointRow(id, world.orgA.id)).toMatchObject({
      url: "https://new.example.com/hidden-path",
      description: "ERP",
      events: ["users.invited"],
    });
    expect(deliveredEvents()).toEqual([
      {
        name: "webhooks.endpoint-updated",
        payload: { endpointId: id, changed: ["url", "events"] },
      },
    ]);
    expect(webhooksProbe.audits).toHaveLength(1);
    expect(webhooksProbe.audits[0]?.oldData).toEqual({
      host: "hooks.example.com",
      events: ["organizations.member-added"],
    });
    expect(webhooksProbe.audits[0]?.newData).toEqual({
      changed: ["url", "events"],
      host: "new.example.com",
      events: ["users.invited"],
    });
  });

  it.each([
    [
      "the metadata address",
      { url: "https://169.254.169.254/latest" },
      "webhooks.invalid-url",
    ],
    [
      "a private address",
      { url: "https://10.0.0.5/in" },
      "webhooks.invalid-url",
    ],
    [
      "an event that is not a webhook event",
      { events: ["users.banned"] },
      "webhooks.unknown-event",
    ],
    ["no events", { events: [] }, "webhooks.no-events"],
    ["an empty description", { description: "" }, "webhooks.failed"],
    ["a blank description", { description: "   " }, "webhooks.failed"],
    [
      "a NUL in the description",
      { description: "ER\u0000P" },
      "webhooks.failed",
    ],
    [
      "a direction override in the host",
      { url: "https://ho\u202eoks.example.com/in" },
      "webhooks.invalid-url",
    ],
    [
      "a private address before an empty event list",
      { url: "https://10.0.0.5/in", events: [] },
      "webhooks.invalid-url",
    ],
  ])("refuses %s and keeps the row", async (_label, change, code) => {
    const { id } = await createdByOwner();
    const before = await endpointRow(id, world.orgA.id);

    expect(await updateWebhookEndpoint({ id, ...change })).toMatchObject({
      success: false,
      code,
    });
    expect(await endpointRow(id, world.orgA.id)).toEqual(before);
    expectNoTrace();
  });
});

describe("setWebhookEndpointEnabled", () => {
  it("disables with the reason manual", async () => {
    const { id } = await createdByOwner();
    atTime("2026-12-19T10:00:00.000Z");

    expect(await setWebhookEndpointEnabled({ id, enabled: false })).toEqual({
      success: true,
    });

    expect(await endpointRow(id, world.orgA.id)).toMatchObject({
      enabled: false,
      disabledReason: "manual",
      disabledAt: new Date("2026-12-19T10:00:00.000Z"),
    });
    expect(deliveredEvents()).toEqual([
      {
        name: "webhooks.endpoint-disabled",
        payload: { endpointId: id, reason: "manual" },
      },
    ]);
    expect(webhooksProbe.audits).toHaveLength(1);
    expect(webhooksProbe.audits[0]).toMatchObject({
      action: "webhook.endpoint_disabled",
      entityType: "webhook_endpoint",
      entityId: id,
    });
  });

  it("enabling an endpoint disabled after failures resets its counters", async () => {
    const { id } = await seedEndpoint(world.orgA.id, {
      enabled: false,
      disabledReason: "failures",
      disabledAt: new Date("2026-12-18T10:00:00.000Z"),
      consecutiveFailures: 25,
      firstFailureAt: new Date("2026-12-10T10:00:00.000Z"),
      lastSuccessAt: new Date("2026-12-09T10:00:00.000Z"),
    });
    await signInAs(world.alice, world.orgA);

    expect(await setWebhookEndpointEnabled({ id, enabled: true })).toEqual({
      success: true,
    });

    expect(await endpointRow(id, world.orgA.id)).toMatchObject({
      enabled: true,
      consecutiveFailures: 0,
      firstFailureAt: null,
      disabledReason: null,
      disabledAt: null,
      lastSuccessAt: new Date("2026-12-09T10:00:00.000Z"),
    });
    expect(deliveredEvents()).toEqual([
      { name: "webhooks.endpoint-enabled", payload: { endpointId: id } },
    ]);
    expect(webhooksProbe.audits).toHaveLength(1);
    expect(webhooksProbe.audits[0]).toMatchObject({
      action: "webhook.endpoint_enabled",
      entityId: id,
    });
  });

  it("disabling a disabled endpoint keeps its reason and leaves no trace", async () => {
    const { id } = await seedEndpoint(world.orgA.id, {
      enabled: false,
      disabledReason: "failures",
      disabledAt: new Date("2026-12-18T10:00:00.000Z"),
      consecutiveFailures: 25,
    });
    const before = await endpointRow(id, world.orgA.id);
    await signInAs(world.alice, world.orgA);

    expect(await setWebhookEndpointEnabled({ id, enabled: false })).toEqual({
      success: true,
    });

    const after = await endpointRow(id, world.orgA.id);
    expect(after.disabledReason).toBe("failures");
    expect(after).toEqual(before);
    expectNoTrace();
  });

  it("enabling an enabled endpoint keeps its failure counter and leaves no trace", async () => {
    const { id } = await seedEndpoint(world.orgA.id, {
      consecutiveFailures: 3,
      firstFailureAt: new Date("2026-12-18T10:00:00.000Z"),
    });
    const before = await endpointRow(id, world.orgA.id);
    await signInAs(world.alice, world.orgA);

    expect(await setWebhookEndpointEnabled({ id, enabled: true })).toEqual({
      success: true,
    });

    const after = await endpointRow(id, world.orgA.id);
    expect(after.consecutiveFailures).toBe(3);
    expect(after).toEqual(before);
    expectNoTrace();
  });

  it("disabling leaves a pending delivery and its claim as they are", async () => {
    const { id } = await createdByOwner();
    const { id: deliveryId } = await prisma.webhookDelivery.create({
      data: {
        organizationId: world.orgA.id,
        endpointId: id,
        sequence: 0,
        status: "pending",
        attempts: 0,
        claimToken: "claim-a",
        claimedUntil: new Date("2026-12-19T10:01:00.000Z"),
      },
      select: { id: true },
    });
    const before = await prisma.webhookDelivery.findUniqueOrThrow({
      where: { id: deliveryId, organizationId: world.orgA.id },
    });

    await setWebhookEndpointEnabled({ id, enabled: false });

    expect((await endpointRow(id, world.orgA.id)).enabled).toBe(false);
    const after = await prisma.webhookDelivery.findUniqueOrThrow({
      where: { id: deliveryId, organizationId: world.orgA.id },
    });
    expect(after).toEqual(before);
    expect(after).toMatchObject({
      status: "pending",
      claimToken: "claim-a",
      claimedUntil: new Date("2026-12-19T10:01:00.000Z"),
    });
  });

  it("refuses an enabled value that is not a boolean", async () => {
    const { id } = await createdByOwner();

    expect(await setWebhookEndpointEnabled({ id, enabled: "false" })).toEqual(
      FAILED,
    );
    expect((await endpointRow(id, world.orgA.id)).enabled).toBe(true);
    expectNoTrace();
  });
});

describe("rotateWebhookSecret", () => {
  async function rotatedAtTen() {
    const { id, secret: first } = await createdByOwner();
    atTime("2026-12-19T10:00:00.000Z");
    const result = await rotateWebhookSecret({ id });
    return { id, first, second: result.data?.secret ?? "", result };
  }

  it("returns a new secret and keeps the previous one for 24 hours", async () => {
    const { id, first, second, result } = await rotatedAtTen();

    expect(result.success).toBe(true);
    expect(second).toMatch(SECRET);
    expect(second).not.toBe(first);
    const row = await endpointRow(id, world.orgA.id);
    expect(row.previousSecretExpiresAt?.toISOString()).toBe(
      "2026-12-20T10:00:00.000Z",
    );
    expect(JSON.stringify(row)).not.toContain("whsec_");
    expect(await openSecrets(row, new Date("2026-12-19T12:00:00Z"))).toEqual([
      second,
      first,
    ]);
    expect(await openSecrets(row, new Date("2026-12-20T10:00:01Z"))).toEqual([
      second,
    ]);
  });

  it("emits and audits the rotation without any secret", async () => {
    const { id, first, second } = await rotatedAtTen();

    expect(deliveredEvents()).toEqual([
      { name: "webhooks.secret-rotated", payload: { endpointId: id } },
    ]);
    expect(webhooksProbe.audits).toHaveLength(1);
    expect(webhooksProbe.audits[0]).toMatchObject({
      action: "webhook.secret_rotated",
      entityType: "webhook_endpoint",
      entityId: id,
    });
    const audited = JSON.stringify(webhooksProbe.audits);
    const row = await endpointRow(id, world.orgA.id);
    expect(audited).not.toContain(first);
    expect(audited).not.toContain(second);
    expect(audited).not.toContain(row.secretCiphertext);
  });

  it.each(["2026-12-19T11:00:00.000Z", "2026-12-20T09:59:59.999Z"])(
    "refuses a second rotation at %s and changes nothing",
    async (now) => {
      const { id, first, second } = await rotatedAtTen();
      const before = await endpointRow(id, world.orgA.id);
      webhooksProbe.reset();
      vi.setSystemTime(new Date(now));

      expect(await rotateWebhookSecret({ id })).toEqual(ROTATION_PENDING);

      const after = await endpointRow(id, world.orgA.id);
      expect(after).toEqual(before);
      expect(
        await openSecrets(after, new Date("2026-12-19T12:00:00Z")),
      ).toEqual([second, first]);
      expectNoTrace();
    },
  );

  it.each([
    ["2026-12-20T10:00:00.000Z", "2026-12-21T10:00:00.000Z"],
    ["2026-12-20T10:00:01.000Z", "2026-12-21T10:00:01.000Z"],
  ])(
    "rotates again at %s, once the previous secret expired",
    async (now, expiresAt) => {
      const { id, second } = await rotatedAtTen();
      vi.setSystemTime(new Date(now));

      const result = await rotateWebhookSecret({ id });

      expect(result.success).toBe(true);
      const row = await endpointRow(id, world.orgA.id);
      expect(row.previousSecretExpiresAt?.toISOString()).toBe(expiresAt);
      expect(await openSecrets(row, new Date(now))).toEqual([
        result.data?.secret,
        second,
      ]);
    },
  );

  it("changes nothing when the new secret cannot be encrypted", async () => {
    const { id } = await createdByOwner();
    const before = await endpointRow(id, world.orgA.id);
    encryption.fails = true;

    expect(await rotateWebhookSecret({ id })).toEqual(FAILED);
    expect(await endpointRow(id, world.orgA.id)).toEqual(before);
    expectNoTrace();
  });
});

describe("deleteWebhookEndpoint", () => {
  it("deletes the endpoint with its log and keeps the other endpoints", async () => {
    const { id } = await createdByOwner();
    const { id: otherId } = await seedEndpoint(world.orgA.id);
    const { id: deliveryId } = await prisma.webhookDelivery.create({
      data: {
        organizationId: world.orgA.id,
        endpointId: id,
        sequence: 0,
        status: "failed",
        attempts: 1,
      },
      select: { id: true },
    });
    await prisma.webhookAttempt.create({
      data: {
        organizationId: world.orgA.id,
        deliveryId,
        number: 1,
        startedAt: new Date("2026-12-19T10:00:00.000Z"),
        durationMs: 90,
      },
    });

    expect(await deleteWebhookEndpoint({ id })).toEqual({ success: true });

    expect(
      await prisma.webhookEndpoint.findMany({
        where: { organizationId: world.orgA.id },
        select: { id: true },
      }),
    ).toEqual([{ id: otherId }]);
    expect(
      await prisma.webhookDelivery.count({
        where: { organizationId: world.orgA.id },
      }),
    ).toBe(0);
    expect(
      await prisma.webhookAttempt.count({
        where: { organizationId: world.orgA.id },
      }),
    ).toBe(0);
    expect(deliveredEvents()).toEqual([
      { name: "webhooks.endpoint-deleted", payload: { endpointId: id } },
    ]);
    expect(webhooksProbe.audits).toHaveLength(1);
    expect(webhooksProbe.audits[0]).toMatchObject({
      action: "webhook.endpoint_deleted",
      entityType: "webhook_endpoint",
      entityId: id,
    });
    expect(webhooksProbe.audits[0]?.oldData).toEqual({
      host: "hooks.example.com",
      events: ["organizations.member-added"],
    });
  });

  it("finds nothing the second time and emits nothing more", async () => {
    const { id } = await createdByOwner();
    await deleteWebhookEndpoint({ id });
    webhooksProbe.reset();

    expect(await deleteWebhookEndpoint({ id })).toEqual(NOT_FOUND);
    expectNoTrace();
  });
});

describe.each(COMMANDS_ON_AN_ENDPOINT)(
  "%s of an endpoint",
  (_name, runCommandOn) => {
    it("finds no endpoint under an unknown id", async () => {
      await signInAs(world.alice, world.orgA);

      expect(
        await runCommandOn("00000000-0000-4000-8000-000000000000"),
      ).toEqual(NOT_FOUND);
      expectNoTrace();
    });

    it("refuses an id that is not a UUID", async () => {
      await signInAs(world.alice, world.orgA);

      expect(await runCommandOn("e-1")).toEqual(FAILED);
      expectNoTrace();
    });

    it("is denied to a member", async () => {
      const { id } = await seedEndpoint(world.orgA.id);
      const before = await endpointRow(id, world.orgA.id);
      await signInAs(world.carol, world.orgA);

      expect(await runCommandOn(id)).toEqual(DENIED);
      expect(await endpointRow(id, world.orgA.id)).toEqual(before);
      expectNoTrace();
    });

    it("needs a session", async () => {
      const { id } = await seedEndpoint(world.orgA.id);
      const before = await endpointRow(id, world.orgA.id);

      await expect(runCommandOn(id)).rejects.toThrow("NEXT_REDIRECT");
      expect(await endpointRow(id, world.orgA.id)).toEqual(before);
      expectNoTrace();
    });

    it("needs a confirmation of the active organization in service mode", async () => {
      const { id } = await seedEndpoint(world.orgA.id);
      const before = await endpointRow(id, world.orgA.id);
      await signInAs(world.superadmin, world.orgA, { role: "superadmin" });

      expect(await runCommandOn(id)).toEqual(UNCONFIRMED);
      expect(
        await runCommandOn(id, {
          serviceModeConfirmed: true,
          organizationId: world.orgB.id,
        }),
      ).toEqual(UNCONFIRMED);
      expect(await endpointRow(id, world.orgA.id)).toEqual(before);
      expectNoTrace();

      expect(
        await runCommandOn(id, {
          serviceModeConfirmed: true,
          organizationId: world.orgA.id,
        }),
      ).toMatchObject({ success: true });
      expect(webhooksProbe.audits).toHaveLength(1);
      expect(webhooksProbe.audits[0]).toMatchObject({ serviceMode: true });
    });
  },
);

describe("who may create an endpoint", () => {
  it("not a member", async () => {
    await signInAs(world.carol, world.orgA);

    expect(await createWebhookEndpoint(INPUT)).toEqual(DENIED);
    expect(await countEndpoints(world.orgA.id)).toBe(0);
    expectNoTrace();
  });

  it("nobody without a session", async () => {
    await expect(createWebhookEndpoint(INPUT)).rejects.toThrow("NEXT_REDIRECT");
    expect(await countEndpoints(world.orgA.id)).toBe(0);
  });

  it("a superadmin in service mode only with the confirmation", async () => {
    await signInAs(world.superadmin, world.orgA, { role: "superadmin" });

    expect(await createWebhookEndpoint(INPUT)).toEqual(UNCONFIRMED);
    expect(await countEndpoints(world.orgA.id)).toBe(0);
    expectNoTrace();

    const confirmed = await createWebhookEndpoint(INPUT, {
      serviceModeConfirmed: true,
      organizationId: world.orgA.id,
    });

    expect(confirmed.success).toBe(true);
    expect(await countEndpoints(world.orgA.id)).toBe(1);
    expect(webhooksProbe.audits).toHaveLength(1);
    expect(webhooksProbe.audits[0]).toMatchObject({
      action: "webhook.endpoint_created",
      serviceMode: true,
    });
  });
});

describe("while impersonating", () => {
  it("create is blocked", async () => {
    await signInAs(world.alice, world.orgA, {
      impersonatedBy: world.superadmin.id,
    });

    expect(await createWebhookEndpoint(INPUT)).toEqual(IMPERSONATED);
    expect(await countEndpoints(world.orgA.id)).toBe(0);
    expectNoTrace();
  });

  it("rotate is blocked and keeps the row", async () => {
    const { id } = await seedEndpoint(world.orgA.id);
    const before = await endpointRow(id, world.orgA.id);
    await signInAs(world.alice, world.orgA, {
      impersonatedBy: world.superadmin.id,
    });

    expect(await rotateWebhookSecret({ id })).toEqual(IMPERSONATED);
    expect(await endpointRow(id, world.orgA.id)).toEqual(before);
    expectNoTrace();
  });

  it.each([
    ["another host", { url: "https://other.example.com/in" }],
    ["another path only", { url: "https://seeded.example.com/other" }],
    ["the path in other letters", { url: "https://seeded.example.com/IN" }],
    [
      "another host together with a new description",
      { url: "https://other.example.com/in", description: "ERP 2" },
    ],
    [
      "another host together with new events",
      { url: "https://other.example.com/in", events: ["users.invited"] },
    ],
  ])("an update to %s is blocked and keeps the row", async (_label, change) => {
    const { id } = await seedEndpoint(world.orgA.id);
    const before = await endpointRow(id, world.orgA.id);
    await signInAs(world.alice, world.orgA, {
      impersonatedBy: world.superadmin.id,
    });

    expect(await updateWebhookEndpoint({ id, ...change })).toEqual(
      IMPERSONATED,
    );
    expect(await endpointRow(id, world.orgA.id)).toEqual(before);
    expectNoTrace();
  });

  it.each([
    [
      "the description",
      { description: "ERP 2" },
      { description: "ERP 2", events: ["organizations.member-added"] },
      ["description"],
    ],
    [
      "the events",
      { events: ["users.invited"] },
      { description: "Seeded", events: ["users.invited"] },
      ["events"],
    ],
    [
      "the description with the current address repeated",
      { url: "https://seeded.example.com/in", description: "ERP 2" },
      { description: "ERP 2", events: ["organizations.member-added"] },
      ["description"],
    ],
  ])("an update of %s is saved", async (_label, change, saved, changed) => {
    const { id } = await seedEndpoint(world.orgA.id);
    await signInAs(world.alice, world.orgA, {
      impersonatedBy: world.superadmin.id,
    });

    expect(await updateWebhookEndpoint({ id, ...change })).toEqual({
      success: true,
    });
    expect(await endpointRow(id, world.orgA.id)).toMatchObject({
      url: "https://seeded.example.com/in",
      ...saved,
    });
    expect(deliveredEvents()).toEqual([
      {
        name: "webhooks.endpoint-updated",
        payload: { endpointId: id, changed },
      },
    ]);
  });

  it.each(OTHER_SPELLINGS_OF_THE_SEEDED_ADDRESS)(
    "an update that repeats the current address as %j is saved",
    async (url) => {
      const { id } = await seedEndpoint(world.orgA.id);
      await signInAs(world.alice, world.orgA, {
        impersonatedBy: world.superadmin.id,
      });

      expect(await updateWebhookEndpoint({ id, url })).toEqual({
        success: true,
      });
      expectNoTrace();
      expect(
        await updateWebhookEndpoint({ id, url, description: "ERP 2" }),
      ).toEqual({ success: true });

      expect(await endpointRow(id, world.orgA.id)).toMatchObject({
        url: "https://seeded.example.com/in",
        description: "ERP 2",
      });
      expect(deliveredEvents()).toEqual([
        {
          name: "webhooks.endpoint-updated",
          payload: { endpointId: id, changed: ["description"] },
        },
      ]);
    },
  );

  it("an update of the events is audited with both lists and the impersonator", async () => {
    const { id } = await seedEndpoint(world.orgA.id);
    await signInAs(world.alice, world.orgA, {
      impersonatedBy: world.superadmin.id,
    });

    expect(
      await updateWebhookEndpoint({ id, events: ["users.invited"] }),
    ).toEqual({ success: true });

    expect(webhooksProbe.audits).toHaveLength(1);
    expect(webhooksProbe.audits[0]).toMatchObject({
      actorUserId: world.alice.id,
      impersonatedBy: world.superadmin.id,
      oldData: { events: ["organizations.member-added"] },
      newData: { changed: ["events"], events: ["users.invited"] },
    });
  });

  it.each(COMMANDS_ON_AN_ENDPOINT.filter(([name]) => name !== "rotate"))(
    "%s is allowed and audited with the impersonator",
    async (_name, run) => {
      const { id } = await seedEndpoint(world.orgA.id);
      await signInAs(world.alice, world.orgA, {
        impersonatedBy: world.superadmin.id,
      });

      expect(await run(id)).toEqual({ success: true });
      expect(webhooksProbe.audits).toHaveLength(1);
      expect(webhooksProbe.audits[0]).toMatchObject({
        actorUserId: world.alice.id,
        impersonatedBy: world.superadmin.id,
      });
    },
  );
});

describe("the secret stays out of every record", () => {
  it("appears in no log line, dev console entry, event or audit row", async () => {
    const logs = captureLogs();
    const consoleEntries: unknown[] = [];
    installDevtoolsSink(
      { record: (kind, data) => consoleEntries.push({ kind, data }) },
      () => undefined,
    );
    await signInAs(world.alice, world.orgA);
    let secrets: (string | undefined)[];
    try {
      const created = await createWebhookEndpoint(INPUT);
      const rotated = await rotateWebhookSecret({ id: created.data?.id });
      secrets = [created.data?.secret, rotated.data?.secret];
    } finally {
      removeDevtoolsSink();
      logs.restore();
    }

    expect(secrets).toEqual([
      expect.stringMatching(SECRET),
      expect.stringMatching(SECRET),
    ]);
    expect(consoleEntries.length).toBeGreaterThan(0);
    const records = JSON.stringify([
      logs.records,
      consoleEntries,
      webhooksProbe.audits,
      webhooksProbe.delivered,
    ]);
    expect(records).not.toContain("whsec_");
  });
});
