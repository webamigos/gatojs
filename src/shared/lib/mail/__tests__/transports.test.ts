// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { checkEnv } from "@gatojs/env";

const recordingSend = vi.hoisted(() => vi.fn(async () => ({ id: "rec-1" })));
const recording = vi.hoisted(() => ({ id: "rec", send: recordingSend }));
const registry = vi.hoisted(() => ({
  transports: [] as { module: string; value: unknown }[],
  descriptors: [] as unknown[],
}));

vi.mock("nodemailer", () => ({
  default: { createTransport: vi.fn(() => ({ sendMail: vi.fn() })) },
}));
vi.mock("@/server-registry.generated", () => ({
  get moduleMailTransports() {
    return registry.transports;
  },
  get mailTransportDescriptors() {
    return registry.descriptors;
  },
  gatoConfig: {},
}));

type Transports = typeof import("@/shared/lib/mail/transports");

let transports: Transports;

const BASE_ENV = {
  DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/gato_test",
  BETTER_AUTH_SECRET: "s".repeat(32),
  APP_URL: "http://localhost:3000",
  EMAIL_FROM: "Acme <noreply@example.com>",
};

beforeEach(async () => {
  registry.transports = [{ module: "acme-mail", value: recording }];
  registry.descriptors = [{ id: "rec", module: "acme-mail", enabled: true }];
  vi.resetModules();
  transports = await import("@/shared/lib/mail/transports");
});

describe("loadMailTransports", () => {
  it("maps every registered transport by its id", async () => {
    const loaded = await transports.loadMailTransports();

    expect([...loaded.transports.keys()]).toEqual(["rec"]);
    expect(loaded.transports.get("rec")).toBe(recording);
  });

  it("returns the generated descriptors", async () => {
    const loaded = await transports.loadMailTransports();

    expect(loaded.descriptors).toEqual([
      { id: "rec", module: "acme-mail", enabled: true },
    ]);
  });

  it("returns an empty map and no descriptors when no module adds a transport", async () => {
    registry.transports = [];
    registry.descriptors = [];

    const loaded = await transports.loadMailTransports();

    expect(loaded.transports.size).toBe(0);
    expect(loaded.descriptors).toEqual([]);
  });
});

describe("transportFor", () => {
  it("picks the module transport named by the config", () => {
    const map = new Map([["rec", recording]]);

    expect(
      transports.transportFor({ provider: "transport", id: "rec" }, map),
    ).toBe(recording);
  });

  it("throws when the configured module transport is not loaded", () => {
    expect(() =>
      transports.transportFor({ provider: "transport", id: "rec" }, new Map()),
    ).toThrow(new Error('mail transport "rec" is not loaded'));
  });

  it("does not pick another module transport for an unknown id", () => {
    const map = new Map([["rec", recording]]);

    expect(() =>
      transports.transportFor({ provider: "transport", id: "ses" }, map),
    ).toThrow(new Error('mail transport "ses" is not loaded'));
  });

  it("gives the built-in SMTP transport for an SMTP URL", () => {
    const map = new Map([["rec", recording]]);

    expect(
      transports.transportFor(
        { provider: "smtp", transport: "smtp://localhost:1025" },
        map,
      ).id,
    ).toBe("smtp");
  });

  it("gives the built-in SMTP transport for SMTP host settings", () => {
    expect(
      transports.transportFor(
        {
          provider: "smtp",
          transport: { host: "relay.internal", port: 587, secure: false },
        },
        new Map(),
      ).id,
    ).toBe("smtp");
  });
});

describe("a transport of a disabled module", () => {
  it("stops the env check at startup", () => {
    expect(
      checkEnv({ ...BASE_ENV, MAIL_PROVIDER: "rec" }, [], {
        mailTransports: [{ id: "rec", module: "acme-mail", enabled: false }],
      }),
    ).toEqual({
      ok: false,
      issues: [
        {
          name: "MAIL_PROVIDER",
          message:
            'mail transport "rec" comes from module "acme-mail", which is disabled',
        },
      ],
    });
  });
});
