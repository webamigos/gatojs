// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server-registry.generated", async () => {
  const { messageRegistry } = await import("@/test/message-registry");
  const { recordingRegistry } = await import("./import-registry.fixture");
  return {
    ...messageRegistry(),
    moduleMailTransports: [],
    mailTransportDescriptors: [],
    moduleMailAttachmentSources: [],
    gatoConfig: {},
    ...recordingRegistry(),
  };
});
vi.mock("@/env", () => ({
  env: {
    MAIL_PROVIDER: "console",
    EMAIL_FROM: "Gato Project <noreply@example.com>",
    MAIL_MAX_MESSAGE_BYTES: 1_000_000,
    TARGET_ENV: "test",
  },
}));

import { trackAudit, type AuditEvent } from "@/shared/lib/audit";
import { emitEvent } from "@/shared/lib/events";
import { enqueueJob, runInJobScope } from "@/shared/lib/jobs";
import { sendEmail, type SendEmailInput } from "@/shared/lib/mail";
import { captureMail, type MailCapture } from "@/shared/lib/mail/testing";
import { runInOrganizationScope } from "@/shared/lib/tenant-scope";
import { currentImport, runInImportScope } from "../import-scope";
import {
  audited,
  delivered,
  enqueued,
  resetRegistryProbe,
} from "./import-registry.fixture";

const ORG = "0190a000-0000-7000-8000-00000000a001";
const DIRECT: SendEmailInput = {
  to: "customer@example.com",
  subject: "Hello",
  trustedHtml: "<p>Hello</p>",
  delivery: "direct",
};
const QUEUED: SendEmailInput = {
  ...DIRECT,
  delivery: "auto",
  organizationId: ORG,
};
const AUDIT: AuditEvent = {
  organizationId: ORG,
  actorUserId: "u1",
  action: "request.imported",
  entityType: "request",
};

type Around = <T>(work: () => Promise<T>) => Promise<T>;

const inOrganizationJob: Around = (work) =>
  runInOrganizationScope(ORG, () => runInJobScope(work));
const inImport =
  (dryRun: boolean): Around =>
  (work) =>
    inOrganizationJob(() => runInImportScope({ dryRun }, work));

const emit = () =>
  emitEvent(
    { organizationId: ORG, actorUserId: "u1" },
    "users.invitation-canceled",
    { invitationId: "invitation-1" },
  );
const enqueue = () =>
  enqueueJob(
    { organizationId: ORG, actorUserId: "u1", serviceMode: false },
    "probe.sync",
    { invitationId: "invitation-1" },
  );

let mail: MailCapture;

beforeEach(() => {
  resetRegistryProbe();
  mail = captureMail();
});

afterEach(() => {
  mail.restore();
});

describe.each<[string, Around, string | undefined]>([
  ["outside a job", (work) => work(), undefined],
  ["in an ordinary organization job", inOrganizationJob, "SYSTEM"],
  [
    "after an import that failed",
    async (work) => {
      await runInImportScope({ dryRun: false }, async () => {
        throw new Error("boom");
      }).catch(() => undefined);
      return work();
    },
    undefined,
  ],
])("without an import, %s", (_name, around, channel) => {
  it("emitEvent runs the subscribers and queues their jobs", async () => {
    await around(emit);

    expect(delivered).toMatchObject([
      {
        name: "users.invitation-canceled",
        organizationId: ORG,
        payload: { invitationId: "invitation-1" },
      },
    ]);
    expect(enqueued).toMatchObject([
      { job: "probe.sync", organizationId: ORG },
    ]);
  });

  it("enqueueJob queues the job", async () => {
    await expect(around(enqueue)).resolves.toEqual({
      outboxId: "outbox-1",
      duplicate: false,
    });

    expect(enqueued).toMatchObject([
      { job: "probe.sync", organizationId: ORG },
    ]);
  });

  it("sendEmail sends directly and through the queue", async () => {
    await expect(around(() => sendEmail(DIRECT))).resolves.toEqual({
      ok: true,
      queued: false,
      id: null,
    });
    await expect(around(() => sendEmail(QUEUED))).resolves.toEqual({
      ok: true,
      queued: true,
      id: null,
    });

    expect(enqueued).toMatchObject([
      { job: "jobs.send-mail", organizationId: ORG },
    ]);
  });

  it("trackAudit writes the entry with its usual channel", async () => {
    await around(() => trackAudit(AUDIT));

    expect(audited).toHaveLength(1);
    expect(audited[0]).toMatchObject({ action: "request.imported" });
    expect(audited[0]?.channel).toBe(channel);
  });
});

describe.each([true, false])("in an import with dryRun: %s", (dryRun) => {
  const around = inImport(dryRun);

  it.each([
    ["enqueueJob", "enqueueJob", enqueue],
    ["sendEmail directly", "sendEmail", () => sendEmail(DIRECT)],
    ["sendEmail through the queue", "sendEmail", () => sendEmail(QUEUED)],
    [
      "sendEmail with sensitive content",
      "sendEmail",
      () => sendEmail({ ...DIRECT, sensitive: true }),
    ],
    [
      "sendEmail to an invalid address",
      "sendEmail",
      () => sendEmail({ ...DIRECT, to: "nobody" }),
    ],
  ])("%s is refused and names the call", async (_name, call, work) => {
    const refusal: unknown = await around<unknown>(work).catch(
      (error: unknown) => error,
    );

    expect(refusal).toBeInstanceOf(Error);
    expect(refusal).toMatchObject({
      name: "ImportSideEffectError",
      message: expect.stringContaining(call),
    });
    expect((refusal as Error).message).not.toContain("customer@example.com");
    expect(mail.sent).toEqual([]);
    expect(enqueued).toEqual([]);
  });

  it("emitEvent reaches no subscriber, counts the event and still answers the caller", async () => {
    const counted = await around(async () => {
      const { afterCommit } = await emit();
      await afterCommit();
      await emit();
      return currentImport()?.eventsDropped;
    });

    expect(counted).toBe(2);
    expect(delivered).toEqual([]);
    expect(enqueued).toEqual([]);
  });
});

describe("trackAudit in an import", () => {
  it("writes the entry of a real run with the channel SYSTEM", async () => {
    const dropped = await inImport(false)(async () => {
      await trackAudit(AUDIT);
      return currentImport()?.auditDropped;
    });

    expect(dropped).toBe(0);
    expect(audited).toMatchObject([
      { action: "request.imported", channel: "SYSTEM" },
    ]);
  });

  it("writes the entry of a real run to a sink that the caller passes", async () => {
    const seen: AuditEvent[] = [];

    await inImport(false)(() =>
      trackAudit(AUDIT, [
        async (event) => {
          seen.push(event);
        },
      ]),
    );

    expect(seen).toMatchObject([
      { action: "request.imported", channel: "SYSTEM" },
    ]);
    expect(audited).toEqual([]);
  });

  it("only counts the entry of a dry run", async () => {
    const dropped = await inImport(true)(async () => {
      await trackAudit(AUDIT);
      return currentImport()?.auditDropped;
    });

    expect(dropped).toBe(1);
    expect(audited).toEqual([]);
  });

  it("does not write to a sink that the caller passes in a dry run", async () => {
    const sink = vi.fn(async () => undefined);

    await inImport(true)(() => trackAudit(AUDIT, [sink]));

    expect(sink).not.toHaveBeenCalled();
  });
});

describe("work next to an import that waits", () => {
  it("still sends mail, queues jobs, runs subscribers and writes audit entries", async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const running = inImport(true)(() => held);

    await emit();
    await enqueue();
    await sendEmail(DIRECT);
    await trackAudit(AUDIT);
    release();
    await running;

    expect(delivered).toHaveLength(1);
    expect(enqueued).toHaveLength(2);
    expect(mail.sent).toHaveLength(1);
    expect(audited).toHaveLength(1);
  });
});
