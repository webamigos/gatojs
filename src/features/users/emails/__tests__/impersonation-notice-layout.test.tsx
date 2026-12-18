// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import usersEn from "@/features/users/i18n/en.json";
import usersPl from "@/features/users/i18n/pl.json";

const envMock = vi.hoisted(() => ({
  MAIL_PROVIDER: "console" as const,
  EMAIL_FROM: "Gato Project <noreply@example.com>",
  APP_URL: "https://app.example.com",
  TARGET_ENV: "test" as string,
}));
const registry = vi.hoisted(() => ({
  config: {} as Record<string, unknown>,
}));

vi.mock("@/shared/lib/logger", () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));
vi.mock("@/env", () => ({
  env: envMock,
  get gatoConfig() {
    return registry.config;
  },
}));
vi.mock("@/server-registry.generated", async () => ({
  ...(await import("@/test/message-registry")).messageRegistry(),
  moduleJobs: [],
  moduleSchedules: [],
  jobRuntimes: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  get gatoConfig() {
    return registry.config;
  },
}));
vi.mock("@/shared/config/project", () => ({
  project: { name: "Northwind Mail Test", slug: "northwind-mail-test" },
}));
vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    organization: {
      findFirst: async (args: { where: { id: string } }) =>
        args.where.id === "org-a" ? { name: "Acme" } : null,
    },
  },
}));

type Mail = typeof import("@/shared/lib/mail");
type Testing = typeof import("@/shared/lib/mail/testing");
type Template = typeof import("../impersonation-notice");

let mail: Mail;
let capture: ReturnType<Testing["captureMail"]>;
let template: Template["impersonationNoticeEmail"];

const props = {
  organizationName: "Acme",
  startedAt: "13.12.2026, 10:00",
  latestEndAt: "13.12.2026, 10:30",
  actor: "service-team" as const,
};

async function sendNotice(locale: "pl" | "en", extra = {}) {
  const result = await mail.sendEmail({
    template,
    to: "target@example.com",
    props,
    locale,
    ...extra,
  });
  expect(result.ok).toBe(true);
  return capture.sent[0];
}

describe("impersonation notice on the shared layout", () => {
  beforeEach(async () => {
    registry.config = {};
    vi.resetModules();
    mail = await import("@/shared/lib/mail");
    const testing = await import("@/shared/lib/mail/testing");
    capture = testing.captureMail();
    template = (await import("../impersonation-notice"))
      .impersonationNoticeEmail;
  });

  afterEach(() => {
    capture.restore();
  });

  it("renders the layout colors and the project name", async () => {
    const sent = await sendNotice("pl");

    expect(sent?.html).toContain("#1a1a2e");
    expect(sent?.html).toContain("Northwind Mail Test");
  });

  it("keeps the subject and the sentences unchanged", async () => {
    const sent = await sendNotice("pl");

    expect(sent?.subject).toBe("Ktoś z zespołu wsparcia otworzył Twoje konto");
    expect(sent?.text).toContain(
      "Zespół wsparcia zalogował się na Twoje konto 13.12.2026, 10:00 w organizacji Acme.",
    );
    expect(sent?.text).toContain(
      "Sesja potrwa najdłużej do 13.12.2026, 10:30.",
    );
  });

  it("carries the configured email branding", async () => {
    registry.config = {
      branding: {
        email: {
          logo: { src: "/mail-logo.png", alt: "Acme", width: 120, height: 40 },
          colors: { accent: "#0a7cff" },
          footer: { en: "Acme Ltd, 1 Main St" },
        },
      },
    };

    const sent = await sendNotice("en");

    expect(sent?.html).toContain('src="https://app.example.com/mail-logo.png"');
    expect(sent?.html).toContain("#0a7cff");
    expect(sent?.html).toContain("Acme Ltd, 1 Main St");
  });

  it("is not sensitive", async () => {
    const sent = await sendNotice("en", { organizationId: "org-a" });

    expect(sent?.sensitive).toBe(false);
  });

  it("keeps no inline copy on the definition", () => {
    expect(template.messages).toBeUndefined();
  });

  it("keeps the subject copy under users.emails.impersonation-notice in both locales", () => {
    expect(usersPl.emails["impersonation-notice"]["subject-service-team"]).toBe(
      "Ktoś z zespołu wsparcia otworzył Twoje konto",
    );
    expect(usersEn.emails["impersonation-notice"]["subject-service-team"]).toBe(
      "The support team signed in to your account",
    );
  });
});
