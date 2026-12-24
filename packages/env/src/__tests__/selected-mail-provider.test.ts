import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { selectedMailProvider, type MailTransportDescriptor } from "../index";

const RESEND: MailTransportDescriptor = {
  id: "resend",
  module: "mail-resend",
  enabled: true,
  detectFrom: "RESEND_API_KEY",
};

const anyText = fc.option(fc.string(), { nil: undefined });

describe("selectedMailProvider", () => {
  it.each([
    ["smtp without a host", { MAIL_PROVIDER: "smtp" }, "smtp"],
    ["nothing", {}, undefined],
    ["SMTP_URL", { SMTP_URL: "smtp://x" }, "smtp"],
    ["SMTP_HOST", { SMTP_HOST: "h" }, "smtp"],
    [
      "console next to SMTP_URL",
      { MAIL_PROVIDER: "console", SMTP_URL: "smtp://x" },
      "console",
    ],
  ])("with %s", (_, env, provider) => {
    expect(selectedMailProvider(env)).toBe(provider);
  });

  it("detects an enabled transport from its variable", () => {
    expect(
      selectedMailProvider(
        { RESEND_API_KEY: "re_1" },
        { mailTransports: [RESEND] },
      ),
    ).toBe("resend");
  });

  it("does not detect a disabled transport", () => {
    expect(
      selectedMailProvider(
        { RESEND_API_KEY: "re_1" },
        { mailTransports: [{ ...RESEND, enabled: false }] },
      ),
    ).toBeUndefined();
  });

  it("does not detect a transport whose variable is unset", () => {
    expect(
      selectedMailProvider({}, { mailTransports: [RESEND] }),
    ).toBeUndefined();
  });

  test.prop([anyText, anyText, anyText])(
    "never throws for an explicit smtp, whatever the SMTP settings hold",
    (url, host, user) => {
      expect(
        selectedMailProvider({
          MAIL_PROVIDER: "smtp",
          SMTP_URL: url,
          SMTP_HOST: host,
          SMTP_USER: user,
        }),
      ).toBe("smtp");
    },
  );
});
