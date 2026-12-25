// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/shared/lib/logger", () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));
vi.mock("@/env", () => ({
  env: {
    MAIL_PROVIDER: "console",
    EMAIL_FROM: "Shop <noreply@example.com>",
    APP_URL: "https://app.example.com",
    TARGET_ENV: "test",
  },
  gatoConfig: {},
}));
vi.mock("@/server-registry.generated", async () => ({
  ...(await import("@/test/message-registry")).messageRegistry(),
  moduleJobs: [],
  moduleSchedules: [],
  jobRuntimes: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  gatoConfig: {},
}));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: { organization: { findFirst: async () => null } },
}));

import { sendEmail } from "@/shared/lib/mail";
import { captureMail } from "@/shared/lib/mail/testing";
import { invoiceIssuedEmail } from "../emails/invoice-issued";
import { invoiceOverdueEmail } from "../emails/invoice-overdue";

let capture: ReturnType<typeof captureMail>;

beforeEach(() => {
  capture = captureMail();
});

afterEach(() => {
  capture.restore();
});

describe("invoices.invoice-issued", () => {
  it("takes the English text from the module messages", async () => {
    await sendEmail({
      template: invoiceIssuedEmail,
      to: "ann@example.com",
      props: { number: "FV/1" },
      locale: "en",
    });

    expect(capture.sent[0]?.subject).toBe("Invoice FV/1 issued");
    expect(capture.sent[0]?.html).toContain("Invoice FV/1 is ready.");
  });

  it("takes the Polish text from the module messages", async () => {
    await sendEmail({
      template: invoiceIssuedEmail,
      to: "ann@example.com",
      props: { number: "FV/1" },
      locale: "pl",
    });

    expect(capture.sent[0]?.subject).toBe("Wystawiono fakturę FV/1");
    expect(capture.sent[0]?.html).toContain("Faktura FV/1 jest gotowa.");
  });
});

describe("invoices.invoice-overdue", () => {
  it("sends the English text to a reader of another language", async () => {
    await sendEmail({
      template: invoiceOverdueEmail,
      to: "ann@example.com",
      props: { number: "FV/1", days: 3 },
      locale: "pl",
    });

    expect(capture.sent[0]?.subject).toBe("Your invoice is overdue");
    expect(capture.sent[0]?.html).toContain(
      "Please pay this invoice: FV/1 (3)",
    );
  });
});
