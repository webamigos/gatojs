// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;

const tables = vi.hoisted(() => ({
  user: {} as Record<string, Row>,
  organization: {} as Record<string, Row>,
  session: {} as Record<string, Row>,
  failUserLookup: false,
}));
const info = vi.hoisted(() => vi.fn());
const error = vi.hoisted(() => vi.fn());
const warn = vi.hoisted(() => vi.fn());
const debug = vi.hoisted(() => vi.fn());
const envMock = vi.hoisted(() => ({
  MAIL_PROVIDER: "console" as "smtp" | "resend" | "console" | undefined,
  RESEND_API_KEY: undefined as string | undefined,
  SMTP_URL: undefined as string | undefined,
  SMTP_HOST: undefined as string | undefined,
  SMTP_PORT: 587,
  SMTP_USER: undefined as string | undefined,
  SMTP_PASS: undefined as string | undefined,
  SMTP_SECURE: false,
  EMAIL_FROM: "Gato Project <noreply@example.com>",
  TARGET_ENV: "test" as string,
  IMPERSONATION_NOTIFY: true,
}));
const registry = vi.hoisted(() => ({
  gatoConfig: {} as { timezone?: string },
}));
const i18nConfig = vi.hoisted(() => ({ defaultLocale: "pl" as "pl" | "en" }));

vi.mock("@/shared/lib/logger", () => ({
  logger: { info, error, warn, debug },
}));
vi.mock("@/env", () => ({ env: envMock }));
vi.mock("@/server-registry.generated", async () => ({
  ...(await import("@/test/message-registry")).messageRegistry(),
  moduleJobs: [],
  moduleSchedules: [],
  jobRuntimes: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  get gatoConfig() {
    return registry.gatoConfig;
  },
}));
vi.mock("@/i18n/config", () => ({
  locales: ["pl", "en"],
  get defaultLocale() {
    return i18nConfig.defaultLocale;
  },
}));

function delegate(table: Record<string, Row>, isUser: boolean) {
  const find = async (args: { where: { id?: string } }) => {
    if (isUser && tables.failUserLookup) {
      throw new Error("database is down");
    }
    return table[args.where.id ?? ""] ?? null;
  };
  const findOrThrow = async (args: { where: { id?: string } }) => {
    const row = await find(args);
    if (row === null) {
      throw new Error("not found");
    }
    return row;
  };
  return {
    findUnique: find,
    findFirst: find,
    findUniqueOrThrow: findOrThrow,
    findFirstOrThrow: findOrThrow,
  };
}

vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    user: delegate(tables.user, true),
    organization: delegate(tables.organization, false),
    session: delegate(tables.session, false),
  },
}));

type Testing = typeof import("@/shared/lib/mail/testing");
type Subscriber = {
  id: string;
  run: (event: unknown) => Promise<void> | void;
};

let capture: ReturnType<Testing["captureMail"]>;
let subscriber: Subscriber;
let counter = 0;

const STARTED_AT = "2026-12-13T09:00:00.000Z";
const EXPIRES_AT = "2026-12-13T09:30:00.000Z";

const CLOCK_NOW = "2026-12-13T09:05:00.000Z";

function startedEvent(
  overrides: {
    sessionId?: string;
    actor?: string;
    targetUserId?: string;
    organizationId?: string;
    expiresAt?: string;
    createdAt?: string;
    sessionUserId?: string;
    sessionImpersonatedBy?: string | null;
    withoutSession?: boolean;
  } = {},
) {
  const targetUserId = overrides.targetUserId ?? "u-target";
  const actor = overrides.actor ?? "u-super";
  const sessionId = overrides.sessionId ?? `s-${(counter += 1)}`;
  const expiresAt = overrides.expiresAt ?? EXPIRES_AT;
  if (!overrides.withoutSession) {
    tables.session[sessionId] = {
      id: sessionId,
      userId: overrides.sessionUserId ?? targetUserId,
      createdAt: new Date(overrides.createdAt ?? STARTED_AT),
      expiresAt: new Date(expiresAt),
      impersonatedBy:
        overrides.sessionImpersonatedBy === undefined
          ? actor
          : overrides.sessionImpersonatedBy,
    };
  }
  return Object.freeze({
    id: "0190a000-0000-7000-8000-000000000001",
    occurredAt: "2026-12-19T10:00:00.000Z",
    name: "users.impersonation-started",
    organizationId: overrides.organizationId ?? "org-acme",
    actorUserId: actor,
    serviceMode: false,
    impersonatedBy: null,
    payload: Object.freeze({
      targetUserId,
      reason: "TICKET-42",
      sessionId,
      expiresAt,
    }),
  });
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(CLOCK_NOW));
  for (const key of Object.keys(tables.session)) {
    delete tables.session[key];
  }
  tables.failUserLookup = false;
  tables.user["u-target"] = {
    id: "u-target",
    email: "target@example.com",
    name: "Target Person",
    role: "user",
  };
  tables.user["u-super"] = {
    id: "u-super",
    email: "super@example.com",
    name: "Super Person",
    role: "superadmin",
  };
  tables.user["u-admin"] = {
    id: "u-admin",
    email: "admin@example.com",
    name: "Admin Person",
    role: "admin",
  };
  tables.user["u-nomail"] = {
    id: "u-nomail",
    email: "",
    name: "No Mail",
    role: "user",
  };
  tables.organization["org-acme"] = {
    id: "org-acme",
    name: "Initech Tools",
    slug: "acme",
    timezone: "Europe/Warsaw",
  };
  tables.session["s-fixed"] = {
    id: "s-fixed",
    userId: "u-target",
    createdAt: new Date(STARTED_AT),
    expiresAt: new Date(EXPIRES_AT),
    impersonatedBy: "u-super",
  };
  envMock.IMPERSONATION_NOTIFY = true;
  i18nConfig.defaultLocale = "pl";
  registry.gatoConfig = {};
  info.mockReset();
  error.mockReset();
  warn.mockReset();
  vi.resetModules();
  const testing = await import("@/shared/lib/mail/testing");
  capture = testing.captureMail();
  const { subscribers } = await import("../subscribers");
  const entry = (subscribers as Record<string, unknown>)[
    "users.impersonation-started"
  ];
  const list = (Array.isArray(entry) ? entry : [entry]) as Subscriber[];
  expect(list).toHaveLength(1);
  subscriber = list[0];
});

afterEach(() => {
  capture.restore();
  vi.useRealTimers();
});

describe("users impersonation notice subscriber: what is sent", () => {
  it("superadmin impersonates u-target in an organization: one Polish mail with the support-team subject", async () => {
    await subscriber.run(startedEvent());
    expect(capture.sent).toHaveLength(1);
    const sent = capture.sent[0];
    expect(sent.templateId).toBe("users.impersonation-notice");
    expect(sent.to).toBe("target@example.com");
    expect(sent.locale).toBe("pl");
    expect(sent.subject).toBe("Ktoś z zespołu wsparcia otworzył Twoje konto");
    expect(sent.delivery).toBe("console");
    expect(sent.html).toContain("Initech Tools");
  });

  it("the target locale is the app default: en when the default is en", async () => {
    i18nConfig.defaultLocale = "en";
    await subscriber.run(startedEvent());
    expect(capture.sent).toHaveLength(1);
    expect(capture.sent[0].locale).toBe("en");
    expect(capture.sent[0].subject).toBe(
      "The support team signed in to your account",
    );
  });

  it("an admin actor gets the administrator wording", async () => {
    i18nConfig.defaultLocale = "en";
    await subscriber.run(startedEvent({ actor: "u-admin" }));
    expect(capture.sent).toHaveLength(1);
    expect(capture.sent[0].subject).toBe(
      "An administrator of your organization signed in to your account",
    );
    expect(capture.sent[0].text).not.toContain("The support team");
  });

  it("the superadmin wording never leaks into an admin mail in Polish", async () => {
    await subscriber.run(startedEvent({ actor: "u-admin" }));
    expect(capture.sent[0].subject).toBe(
      "Administrator Twojej organizacji otworzył Twoje konto",
    );
  });

  it("shows the start and the latest end in the organization's timezone", async () => {
    await subscriber.run(startedEvent());
    const text = capture.sent[0].text;
    expect(text).toContain("10:00");
    expect(text).toContain("10:30");
    expect(text).not.toContain("09:30");
    expect(text).not.toContain("09:00");
  });

  it("the end time follows the event's expiresAt", async () => {
    await subscriber.run(
      startedEvent({ expiresAt: "2026-12-13T11:45:00.000Z" }),
    );
    expect(capture.sent[0].text).toContain("12:45");
    expect(capture.sent[0].text).not.toContain("10:30");
  });

  it("the organization name comes from the event's organization", async () => {
    tables.organization["org-globex"] = {
      id: "org-globex",
      name: "Globex",
      slug: "globex",
      timezone: "Europe/Warsaw",
    };
    await subscriber.run(startedEvent({ organizationId: "org-globex" }));
    expect(capture.sent[0].html).toContain("Globex");
    expect(capture.sent[0].html).not.toContain("Initech Tools");
  });
});

describe("users impersonation notice subscriber: what is never sent", () => {
  it("the subject, html and text hold no reason, actor name, actor email or IP", async () => {
    await subscriber.run(startedEvent());
    const sent = capture.sent[0];
    const everything = `${sent.subject}\n${sent.html}\n${sent.text}`;
    expect(everything).not.toContain("TICKET-42");
    expect(everything).not.toContain("Super Person");
    expect(everything).not.toContain("super@example.com");
    expect(everything).not.toContain("203.0.113.9");
  });

  it("the same holds for an admin actor", async () => {
    await subscriber.run(startedEvent({ actor: "u-admin" }));
    const sent = capture.sent[0];
    const everything = `${sent.subject}\n${sent.html}\n${sent.text}`;
    expect(everything).not.toContain("TICKET-42");
    expect(everything).not.toContain("Admin Person");
    expect(everything).not.toContain("admin@example.com");
  });

  it("the template props carry no reason, name, email or IP", async () => {
    await subscriber.run(startedEvent());
    const props = capture.sent[0].props as Record<string, unknown>;
    const serialized = JSON.stringify(props);
    expect(serialized).not.toContain("TICKET-42");
    expect(serialized).not.toContain("Super Person");
    expect(serialized).not.toContain("super@example.com");
    expect(
      Object.keys(props).every((key) =>
        [
          "actor",
          "contact",
          "latestEndAt",
          "organizationName",
          "startedAt",
        ].includes(key),
      ),
    ).toBe(true);
  });

  it("IMPERSONATION_NOTIFY=false sends nothing and does not throw", async () => {
    envMock.IMPERSONATION_NOTIFY = false;
    await expect(subscriber.run(startedEvent())).resolves.toBeUndefined();
    expect(capture.sent).toHaveLength(0);
  });

  it("IMPERSONATION_NOTIFY=true sends", async () => {
    envMock.IMPERSONATION_NOTIFY = true;
    await subscriber.run(startedEvent());
    expect(capture.sent).toHaveLength(1);
  });

  it("a target with an empty email gets no mail, a warning is logged and the run resolves", async () => {
    await expect(
      subscriber.run(startedEvent({ targetUserId: "u-nomail" })),
    ).resolves.toBeUndefined();
    expect(capture.sent).toHaveLength(0);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("an unknown target user gets no mail and the run resolves", async () => {
    await expect(
      subscriber.run(startedEvent({ targetUserId: "u-ghost" })),
    ).resolves.toBeUndefined();
    expect(capture.sent).toHaveLength(0);
  });
});

describe("users impersonation notice subscriber: once per session", () => {
  it("the same event delivered twice sends one mail", async () => {
    const event = startedEvent({ sessionId: "s-twice" });
    await subscriber.run(event);
    await subscriber.run(event);
    expect(capture.sent).toHaveLength(1);
  });

  it("two different sessions of the same target send two mails", async () => {
    await subscriber.run(startedEvent({ sessionId: "s-one" }));
    await subscriber.run(startedEvent({ sessionId: "s-two" }));
    expect(capture.sent).toHaveLength(2);
  });

  it("two sessions started at once send exactly one mail each", async () => {
    await Promise.all([
      subscriber.run(startedEvent({ sessionId: "s-a" })),
      subscriber.run(startedEvent({ sessionId: "s-a" })),
      subscriber.run(startedEvent({ sessionId: "s-b" })),
    ]);
    expect(capture.sent).toHaveLength(2);
  });
});

describe("users impersonation notice subscriber: failures never block the start", () => {
  it("a provider failure resolves and logs one error", async () => {
    capture.restore();
    capture = (await import("@/shared/lib/mail/testing")).captureMail({
      fail: "mail.provider-failed",
    });
    await expect(subscriber.run(startedEvent())).resolves.toBeUndefined();
    expect(error).toHaveBeenCalledTimes(1);
  });

  it("a provider failure does not put the reason or the actor's identity in the log", async () => {
    capture.restore();
    capture = (await import("@/shared/lib/mail/testing")).captureMail({
      fail: "mail.provider-failed",
    });
    await subscriber.run(startedEvent());
    const logged = JSON.stringify(error.mock.calls);
    expect(logged).not.toContain("TICKET-42");
    expect(logged).not.toContain("target@example.com");
  });

  it("a failing user lookup resolves, sends nothing and logs an error", async () => {
    tables.failUserLookup = true;
    await expect(subscriber.run(startedEvent())).resolves.toBeUndefined();
    expect(capture.sent).toHaveLength(0);
    expect(error).toHaveBeenCalled();
  });
});

async function deliverThroughBus(
  overrides: {
    actor?: string;
    actorMembership?: boolean;
    sessionId?: string;
    activeOrganizationId?: string;
  } = {},
) {
  const { buildImpersonationStarted } =
    await import("@/shared/lib/auth/impersonation-events");
  const { coreEvents } = await import("@/shared/lib/events/core-events");
  const { createEventBus } = await import("@/shared/lib/events/event-bus");
  const { subscribers } = await import("../subscribers");
  const sessionId = overrides.sessionId ?? "s-real";
  const actor = overrides.actor ?? "u-super";
  tables.session[sessionId] = {
    id: sessionId,
    userId: "u-target",
    createdAt: new Date(STARTED_AT),
    expiresAt: new Date(EXPIRES_AT),
    impersonatedBy: actor,
  };
  const emit = buildImpersonationStarted(
    {
      id: sessionId,
      userId: "u-target",
      impersonatedBy: actor,
      impersonationReason: "TICKET-42",
      activeOrganizationId: overrides.activeOrganizationId ?? "org-acme",
      createdAt: new Date(STARTED_AT),
      expiresAt: new Date(EXPIRES_AT),
    },
    overrides.actorMembership ?? false,
  );
  if (emit === null) {
    throw new Error("the builder returned null");
  }
  const bus = createEventBus({
    core: coreEvents,
    events: [],
    subscribers: [{ module: "users", value: subscribers }],
  } as unknown as Parameters<typeof createEventBus>[0]);
  await bus.emit(emit.origin, emit.name, emit.payload);
}

describe("users impersonation notice subscriber: the real start event", () => {
  it("the event built by buildImpersonationStarted and delivered by the bus sends exactly one mail to the target", async () => {
    await deliverThroughBus();
    expect(capture.sent).toHaveLength(1);
    expect(capture.sent[0].to).toBe("target@example.com");
    expect(capture.sent[0].templateId).toBe("users.impersonation-notice");
    expect(capture.sent[0].subject).toBe(
      "Ktoś z zespołu wsparcia otworzył Twoje konto",
    );
    expect(error).not.toHaveBeenCalled();
  });

  it("the same real event with an admin actor sends the administrator wording", async () => {
    i18nConfig.defaultLocale = "en";
    await deliverThroughBus({ actor: "u-admin", actorMembership: true });
    expect(capture.sent).toHaveLength(1);
    expect(capture.sent[0].subject).toBe(
      "An administrator of your organization signed in to your account",
    );
  });

  it("the real event delivered twice by the bus sends one mail", async () => {
    await deliverThroughBus({ sessionId: "s-real-twice" });
    await deliverThroughBus({ sessionId: "s-real-twice" });
    expect(capture.sent).toHaveLength(1);
  });

  it("the real event carries the actor in actorUserId and null in impersonatedBy", async () => {
    const received: Record<string, unknown>[] = [];
    const { buildImpersonationStarted } =
      await import("@/shared/lib/auth/impersonation-events");
    const { coreEvents } = await import("@/shared/lib/events/core-events");
    const { createEventBus } = await import("@/shared/lib/events/event-bus");
    const emit = buildImpersonationStarted(
      {
        id: "s-shape",
        userId: "u-target",
        impersonatedBy: "u-super",
        activeOrganizationId: "org-acme",
        createdAt: new Date(STARTED_AT),
        expiresAt: new Date(EXPIRES_AT),
      },
      false,
    );
    const bus = createEventBus({
      core: coreEvents,
      events: [],
      subscribers: [
        {
          module: "probe",
          value: {
            "users.impersonation-started": {
              id: "probe.record",
              run: (event: unknown) => {
                received.push(event as Record<string, unknown>);
              },
            },
          },
        },
      ],
    } as unknown as Parameters<typeof createEventBus>[0]);
    await bus.emit(emit!.origin, emit!.name, emit!.payload);
    expect(received).toHaveLength(1);
    expect(received[0].actorUserId).toBe("u-super");
    expect(received[0].impersonatedBy).toBeNull();
  });
});

describe("users impersonation notice subscriber: the session is verified", () => {
  it("a missing session sends no mail and logs one warning without personal data", async () => {
    await expect(
      subscriber.run(startedEvent({ withoutSession: true })),
    ).resolves.toBeUndefined();
    expect(capture.sent).toHaveLength(0);
    expect(warn).toHaveBeenCalledTimes(1);
    const logged = JSON.stringify(warn.mock.calls);
    expect(logged).not.toContain("target@example.com");
    expect(logged).not.toContain("TICKET-42");
  });

  it("a session that belongs to another user sends no mail and logs one warning", async () => {
    await subscriber.run(startedEvent({ sessionUserId: "u-admin" }));
    expect(capture.sent).toHaveLength(0);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("a session without impersonatedBy sends no mail and logs one warning", async () => {
    await subscriber.run(startedEvent({ sessionImpersonatedBy: null }));
    expect(capture.sent).toHaveLength(0);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("a verified session logs no warning", async () => {
    await subscriber.run(startedEvent());
    expect(capture.sent).toHaveLength(1);
    expect(warn).not.toHaveBeenCalled();
  });

  it("startedAt comes from the session's createdAt, not from the clock", async () => {
    await subscriber.run(
      startedEvent({ createdAt: "2026-12-13T08:00:00.000Z" }),
    );
    const props = capture.sent[0].props as Record<string, unknown>;
    expect(props.startedAt).toBe("13.12.2026, 09:00");
  });
});

describe("users impersonation notice subscriber: dedupe window", () => {
  // WHY: fillers have no session, so each takes the cheap mismatch path (no mail)
  // yet still occupies a slot in the window of 1000 remembered session ids.
  async function rememberFillers(count: number) {
    for (let index = 1; index <= count; index += 1) {
      await subscriber.run(
        startedEvent({ sessionId: `s-cap-${index}`, withoutSession: true }),
      );
    }
  }

  it("1000 distinct sessions then a replay of the first sends no second mail", async () => {
    await subscriber.run(startedEvent({ sessionId: "s-cap-0" }));
    await rememberFillers(999);
    expect(capture.sent).toHaveLength(1);
    await subscriber.run(startedEvent({ sessionId: "s-cap-0" }));
    expect(capture.sent).toHaveLength(1);
  });

  it("a 1001st distinct session evicts the first: replaying it sends again", async () => {
    await subscriber.run(startedEvent({ sessionId: "s-cap-0" }));
    await rememberFillers(1000);
    expect(capture.sent).toHaveLength(1);
    await subscriber.run(startedEvent({ sessionId: "s-cap-0" }));
    expect(capture.sent).toHaveLength(2);
  });
});

describe("users impersonation notice subscriber: missing data and formatting", () => {
  it("an unknown target resolves, sends nothing and logs no error", async () => {
    await expect(
      subscriber.run(startedEvent({ targetUserId: "u-ghost" })),
    ).resolves.toBeUndefined();
    expect(capture.sent).toHaveLength(0);
    expect(error).not.toHaveBeenCalled();
  });

  it("a missing organization and a missing actor still send with an empty name, UTC and the administrator actor", async () => {
    await subscriber.run(
      startedEvent({ organizationId: "org-ghost", actor: "u-ghost" }),
    );
    expect(capture.sent).toHaveLength(1);
    const props = capture.sent[0].props as Record<string, unknown>;
    expect(props.organizationName).toBe("");
    expect(props.actor).toBe("administrator");
    expect(props.startedAt).toBe("13.12.2026, 09:00");
    expect(props.latestEndAt).toBe("13.12.2026, 09:30");
  });

  it("a superadmin actor yields the service-team actor prop", async () => {
    await subscriber.run(startedEvent());
    const props = capture.sent[0].props as Record<string, unknown>;
    expect(props.actor).toBe("service-team");
  });

  it("pl locale with the America/New_York organization timezone formats start and end", async () => {
    tables.organization["org-acme"].timezone = "America/New_York";
    await subscriber.run(startedEvent());
    const props = capture.sent[0].props as Record<string, unknown>;
    expect(props.startedAt).toBe("13.12.2026, 04:00");
    expect(props.latestEndAt).toBe("13.12.2026, 04:30");
  });

  it("en locale with the America/New_York organization timezone formats start and end", async () => {
    i18nConfig.defaultLocale = "en";
    tables.organization["org-acme"].timezone = "America/New_York";
    await subscriber.run(startedEvent());
    const props = capture.sent[0].props as Record<string, unknown>;
    expect(props.startedAt).toMatch(/^12\/13\/26, 4:00\sAM$/);
    expect(props.latestEndAt).toMatch(/^12\/13\/26, 4:30\sAM$/);
  });

  it.each([
    [
      "the app default for an organization without a timezone",
      {
        organization: null,
        app: "Europe/Warsaw",
        startedAt: "15.01.2026, 13:00",
        latestEndAt: "15.01.2026, 13:30",
      },
    ],
    [
      "the organization's own timezone over the app default",
      {
        organization: "America/New_York",
        app: "Europe/Warsaw",
        startedAt: "15.01.2026, 07:00",
        latestEndAt: "15.01.2026, 07:30",
      },
    ],
    [
      "UTC when neither the organization nor the app has a timezone",
      {
        organization: null,
        app: undefined,
        startedAt: "15.01.2026, 12:00",
        latestEndAt: "15.01.2026, 12:30",
      },
    ],
  ])(
    "formats start and end in %s",
    async (_zone, { organization, app, startedAt, latestEndAt }) => {
      registry.gatoConfig = app === undefined ? {} : { timezone: app };
      tables.organization["org-acme"].timezone = organization;

      await subscriber.run(
        startedEvent({
          createdAt: "2026-01-15T12:00:00.000Z",
          expiresAt: "2026-01-15T12:30:00.000Z",
        }),
      );

      expect(capture.sent).toHaveLength(1);
      expect(capture.sent[0].props).toMatchObject({ startedAt, latestEndAt });
      expect(capture.sent[0].text).toContain(startedAt);
      expect(capture.sent[0].text).toContain(latestEndAt);
    },
  );

  it("a successful send logs no error", async () => {
    await subscriber.run(startedEvent());
    expect(capture.sent).toHaveLength(1);
    expect(error).not.toHaveBeenCalled();
  });
});

describe("users impersonation notice subscriber: log lines carry the organization", () => {
  it("a session that does not match logs the session id and the organization id", async () => {
    await subscriber.run(
      startedEvent({ sessionId: "s-1", sessionUserId: "u-admin" }),
    );

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      "Impersonation notice skipped: session does not match",
      { sessionId: "s-1", organizationId: "org-acme" },
    );
  });

  it("a target without an email logs the session id and the organization id", async () => {
    await subscriber.run(
      startedEvent({ sessionId: "s-2", targetUserId: "u-nomail" }),
    );

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      "Impersonation notice skipped: the user has no email",
      { sessionId: "s-2", organizationId: "org-acme" },
    );
  });

  it("a provider failure logs the session id, the code and the organization id", async () => {
    capture.restore();
    capture = (await import("@/shared/lib/mail/testing")).captureMail({
      fail: "mail.provider-failed",
    });

    await subscriber.run(startedEvent({ sessionId: "s-3" }));

    expect(error).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledWith("Impersonation notice was not sent", {
      sessionId: "s-3",
      code: "mail.provider-failed",
      organizationId: "org-acme",
    });
  });

  it("a failing lookup logs the session id, the organization id and the error", async () => {
    tables.failUserLookup = true;

    await subscriber.run(startedEvent({ sessionId: "s-4" }));

    expect(error).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledWith("Impersonation notice failed", {
      sessionId: "s-4",
      organizationId: "org-acme",
      err: expect.objectContaining({ message: "database is down" }),
    });
  });
});
