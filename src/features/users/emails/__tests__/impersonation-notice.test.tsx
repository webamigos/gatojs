// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
}));

vi.mock("@/shared/lib/logger", () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));
vi.mock("@/env", () => ({ env: envMock }));
vi.mock("@/server-registry.generated", async () => ({
  ...(await import("@/test/message-registry")).messageRegistry(),
  moduleJobs: [],
  moduleSchedules: [],
  jobRuntimes: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  gatoConfig: {},
}));

type Mail = typeof import("@/shared/lib/mail");
type Testing = typeof import("@/shared/lib/mail/testing");
type Template = typeof import("../impersonation-notice");

let mail: Mail;
let capture: ReturnType<Testing["captureMail"]>;
let template: Template["impersonationNoticeEmail"];

const baseProps = {
  organizationName: "Acme",
  startedAt: "13.12.2026, 10:00",
  latestEndAt: "13.12.2026, 10:30",
  actor: "service-team" as "service-team" | "administrator",
};

async function render(locale: "pl" | "en", props: Record<string, unknown>) {
  const result = await mail.sendEmail({
    template,
    to: "target@example.com",
    props: props as never,
    locale,
  });
  expect(result.ok).toBe(true);
  return capture.sent[0];
}

describe("impersonationNoticeEmail", () => {
  beforeEach(async () => {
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

  it("is a users-owned template with the id users.impersonation-notice and is not sensitive", () => {
    expect(template.id).toBe("users.impersonation-notice");
    expect(template.sensitive ?? false).toBe(false);
  });

  it("en, service team: subject and body say the support team signed in, with start, end and organization", async () => {
    const sent = await render("en", baseProps);
    expect(sent.subject).toBe("The support team signed in to your account");
    expect(sent.text).toContain(
      "The support team signed in to your account 13.12.2026, 10:00 in Acme.",
    );
    expect(sent.text).toContain(
      "The session lasts until 13.12.2026, 10:30 at the latest.",
    );
    expect(sent.html).toContain("Acme");
  });

  it("pl, service team: Polish subject and body", async () => {
    const sent = await render("pl", baseProps);
    expect(sent.subject).toBe("Ktoś z zespołu wsparcia otworzył Twoje konto");
    expect(sent.text).toContain(
      "Zespół wsparcia zalogował się na Twoje konto 13.12.2026, 10:00 w organizacji Acme.",
    );
    expect(sent.text).toContain("Sesja potrwa najdłużej do 13.12.2026, 10:30.");
  });

  it("en, administrator: subject and sentence name an administrator of the organization", async () => {
    const sent = await render("en", { ...baseProps, actor: "administrator" });
    expect(sent.subject).toBe(
      "An administrator of your organization signed in to your account",
    );
    expect(sent.text).toContain(
      "An administrator of your organization signed in to your account 13.12.2026, 10:00 in Acme.",
    );
    expect(sent.text).not.toContain("The support team");
  });

  it("pl, administrator: Polish subject and sentence", async () => {
    const sent = await render("pl", { ...baseProps, actor: "administrator" });
    expect(sent.subject).toBe(
      "Administrator Twojej organizacji otworzył Twoje konto",
    );
    expect(sent.text).toContain(
      "Administrator Twojej organizacji zalogował się na Twoje konto 13.12.2026, 10:00 w organizacji Acme.",
    );
    expect(sent.text).not.toContain("Zespół wsparcia");
  });

  it("service team mail never mentions an administrator of the organization", async () => {
    const sent = await render("en", baseProps);
    expect(sent.text).not.toContain("administrator of your organization");
    expect(sent.subject).not.toContain("administrator");
  });

  it("en with a contact ends with the contact line", async () => {
    const sent = await render("en", {
      ...baseProps,
      contact: "help@example.com",
    });
    expect(sent.text).toContain(
      "If you did not expect this, contact help@example.com.",
    );
  });

  it("pl with a contact ends with the Polish contact line", async () => {
    const sent = await render("pl", {
      ...baseProps,
      contact: "help@example.com",
    });
    expect(sent.text).toContain(
      "Jeśli się tego nie spodziewałeś, skontaktuj się z help@example.com.",
    );
  });

  it("without a contact the contact line is omitted and nothing prints undefined", async () => {
    const sent = await render("en", baseProps);
    expect(sent.text).not.toContain("If you did not expect this");
    expect(sent.text).not.toContain("undefined");
    expect(sent.html).not.toContain("undefined");
  });

  it("an organization name with markup is escaped in the html", async () => {
    const sent = await render("en", {
      ...baseProps,
      organizationName: "<script>alert(1)</script>",
    });
    expect(sent.html).not.toContain("<script>alert(1)</script>");
  });

  it("props that name an actor, a reason or an address are not part of the contract", () => {
    const keys = Object.keys(
      (template.props as unknown as { shape: Record<string, unknown> }).shape,
    ).sort();
    expect(
      keys.every((key) =>
        [
          "actor",
          "contact",
          "latestEndAt",
          "organizationName",
          "startedAt",
        ].includes(key),
      ),
    ).toBe(true);
    expect(keys).toEqual(
      expect.arrayContaining([
        "actor",
        "latestEndAt",
        "organizationName",
        "startedAt",
      ]),
    );
  });

  it("an unknown actor value is refused", () => {
    expect(
      template.props.safeParse({ ...baseProps, actor: "stranger" }).success,
    ).toBe(false);
  });
});
