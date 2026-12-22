import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mailSystem } = vi.hoisted(() => ({
  mailSystem: { failure: null as Error | null },
}));

vi.mock("@/shared/lib/prisma", async () => {
  const { memoryPrisma } =
    await import("@/features/webhooks/__tests__/memory-prisma-fixture");
  return { prisma: memoryPrisma };
});
vi.mock("@/server-registry.generated", async () => {
  const { deliveryRegistry, setUnitEnv } =
    await import("@/features/webhooks/__tests__/delivery-registry-fixture");
  setUnitEnv();
  return deliveryRegistry({ APP_URL: "https://app.example.com/" });
});
vi.mock("@/shared/lib/jobs/enqueue-job", async () => {
  const { recordEnqueue } =
    await import("@/features/webhooks/__tests__/queue-probe-fixture");
  return { enqueueJob: recordEnqueue };
});
vi.mock("@/shared/lib/mail", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/shared/lib/mail")>();
  return {
    ...original,
    sendEmail: async (...args: Parameters<typeof original.sendEmail>) => {
      if (mailSystem.failure !== null) {
        throw mailSystem.failure;
      }
      return original.sendEmail(...args);
    },
  };
});

import { captureMail, type MailCapture } from "@/shared/lib/mail/testing";
import { captureLogs, type LogCapture } from "@/test/logs";
import {
  asOrganizationJob,
  ENDPOINT_A,
  endpointState,
  ORG_A,
  organizationContext,
  resetDeliveryWorld,
  seedWebhookEndpoint,
} from "../../__tests__/delivery-world-fixture";
import { memoryHarness } from "../../__tests__/memory-prisma-fixture";
import { disableEndpoint } from "../endpoint-health";

function disable() {
  return asOrganizationJob(ORG_A, () =>
    disableEndpoint(ENDPOINT_A, "gone", organizationContext()),
  );
}

describe("the notice about a disabled endpoint", () => {
  let mail: MailCapture;
  let logs: LogCapture;

  beforeEach(async () => {
    mailSystem.failure = null;
    await resetDeliveryWorld(memoryHarness);
    await seedWebhookEndpoint();
    mail = captureMail();
    logs = captureLogs();
  });

  afterEach(() => {
    logs.restore();
    mail.restore();
  });

  it("links to the endpoint once when APP_URL ends with a slash", async () => {
    await disable();

    expect(mail.sent.map(({ props }) => props)).toMatchObject([
      {
        url: "https://app.example.com/webhooks/0190a000-0000-7000-8000-00000000e001",
      },
      {
        url: "https://app.example.com/webhooks/0190a000-0000-7000-8000-00000000e001",
      },
    ]);
  });

  it("that the mail system throws on is logged and leaves the endpoint disabled", async () => {
    mailSystem.failure = new Error("smtp down");

    await disable();

    expect(await endpointState()).toMatchObject({
      enabled: false,
      disabledReason: "gone",
    });
    expect(mail.sent).toEqual([]);
    const failures = logs.records.filter(
      ({ message }) => message === "webhook endpoint notice was not sent",
    );
    expect(failures).toMatchObject([
      { level: "error", attributes: { organizationId: ORG_A } },
      { level: "error", attributes: { organizationId: ORG_A } },
    ]);
  });
});
