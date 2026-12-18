// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mailTransportMessage } from "@/shared/lib/mail/testing";

const emailsSend = vi.hoisted(() => vi.fn());
const resendConstructed = vi.hoisted(() => vi.fn());

vi.mock("resend", () => ({
  Resend: class {
    emails = { send: emailsSend };
    constructor(apiKey: string) {
      resendConstructed(apiKey);
    }
  },
}));

type TransportModule = typeof import("../mail-transport");

let transportModule: TransportModule;

const featureDir = path.resolve(import.meta.dirname, "..");

function source(relativePath: string): string {
  return readFileSync(path.join(featureDir, relativePath), "utf8");
}

beforeEach(async () => {
  emailsSend.mockReset();
  emailsSend.mockResolvedValue({ data: { id: "re-1" }, error: null });
  resendConstructed.mockReset();
  vi.stubEnv("RESEND_API_KEY", "re_key_1");
  vi.resetModules();
  transportModule = await import("../mail-transport");
});

describe("the mail-resend transport definition", () => {
  it("has id resend and is detected from RESEND_API_KEY", () => {
    expect(transportModule.mailTransport.id).toBe("resend");
    expect(transportModule.mailTransport.detectFrom).toBe("RESEND_API_KEY");
  });

  it("delivers through the Resend SDK client", async () => {
    const { message, context } = mailTransportMessage({
      context: { idempotencyKey: "job-7" },
    });

    const result = await transportModule.mailTransport.send(message, context);

    expect(result).toEqual({ id: "re-1" });
    expect(emailsSend).toHaveBeenCalledTimes(1);
    expect(emailsSend.mock.calls[0]?.[1]).toStrictEqual({
      idempotencyKey: "job-7",
    });
  });

  it("creates the Resend client once with the key from RESEND_API_KEY for two sends", async () => {
    const first = mailTransportMessage();
    const second = mailTransportMessage();

    await transportModule.mailTransport.send(first.message, first.context);
    await transportModule.mailTransport.send(second.message, second.context);

    expect(resendConstructed).toHaveBeenCalledTimes(1);
    expect(resendConstructed).toHaveBeenCalledWith("re_key_1");
    expect(emailsSend).toHaveBeenCalledTimes(2);
  });

  it("creates the Resend client once for two concurrent sends", async () => {
    const first = mailTransportMessage();
    const second = mailTransportMessage();

    await Promise.all([
      transportModule.mailTransport.send(first.message, first.context),
      transportModule.mailTransport.send(second.message, second.context),
    ]);

    expect(resendConstructed).toHaveBeenCalledTimes(1);
  });

  it("tries to create the client again on the next send after the SDK constructor throws", async () => {
    resendConstructed.mockImplementationOnce(() => {
      throw new Error("bad key format");
    });
    const first = mailTransportMessage();
    const second = mailTransportMessage();

    await expect(
      transportModule.mailTransport.send(first.message, first.context),
    ).rejects.toThrow("bad key format");
    const result = await transportModule.mailTransport.send(
      second.message,
      second.context,
    );

    expect(result).toEqual({ id: "re-1" });
    expect(resendConstructed).toHaveBeenCalledTimes(2);
  });

  it("does not create the client before the first send", () => {
    expect(resendConstructed).not.toHaveBeenCalled();
  });
});

describe("loading the transport module", () => {
  it("has no static import of resend in mail-transport.ts", () => {
    expect(source("mail-transport.ts")).not.toMatch(
      /^\s*import(?!\s+type)[^;]*?from\s+["']resend["']/m,
    );
    expect(source("mail-transport.ts")).not.toMatch(
      /^\s*import\s+["']resend["']/m,
    );
  });

  it("loads resend with a dynamic import in mail-transport.ts", () => {
    expect(source("mail-transport.ts")).toMatch(
      /import\(\s*["']resend["']\s*\)/,
    );
  });

  it("has no static import of resend in the transport service either", () => {
    expect(source("services/resend-transport.ts")).not.toMatch(
      /^\s*import(?!\s+type)[^;]*?from\s+["']resend["']/m,
    );
  });
});
