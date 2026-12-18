// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { readSnapshot } from "../snapshot";

vi.mock("@/server-registry.generated", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server-registry.generated")>()),
  mailTransportDescriptors: [
    { id: "ses", module: "mail-ses", enabled: true },
    {
      id: "resend",
      module: "mail-resend",
      enabled: true,
      detectFrom: "RESEND_API_KEY",
    },
  ],
}));

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("readSnapshot mail transports from the registry", () => {
  it("resolves the chosen module transport from the registry descriptors", () => {
    vi.stubEnv("MAIL_PROVIDER", "ses");

    expect(readSnapshot().providers.mail).toBe("ses");
  });

  it("reports misconfigured for an id the registry does not declare", () => {
    vi.stubEnv("MAIL_PROVIDER", "sess");

    expect(readSnapshot().providers.mail).toBe("misconfigured");
  });

  it("detects a transport from its variable in the registry descriptor", () => {
    vi.stubEnv("MAIL_PROVIDER", "");
    vi.stubEnv("SMTP_URL", "");
    vi.stubEnv("SMTP_HOST", "");
    vi.stubEnv("RESEND_API_KEY", "re_1");

    const snapshot = readSnapshot();

    expect(snapshot.providers.mail).toBe("resend");
    expect(JSON.stringify(snapshot)).not.toContain("re_1");
  });
});
