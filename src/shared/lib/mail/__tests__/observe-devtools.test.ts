// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  installDevtoolsSink,
  removeDevtoolsSink,
} from "@/shared/lib/devtools/probe";
import type { CapturedMail } from "@/shared/lib/mail/tap";

type Observe = typeof import("@/shared/lib/mail/observe");
type Testing = typeof import("@/shared/lib/mail/testing");

const ENTRY: CapturedMail = {
  templateId: "test.greeting",
  props: { name: "Ann", secretProp: "prop-secret-777" },
  locale: "en",
  to: "ann@example.com",
  subject: "Hello Ann",
  html: "<p>Hello Ann</p>",
  text: "Hello Ann plain-text-marker",
  delivery: "queued",
  sensitive: false,
  organizationId: "org-a",
  replyTo: "support@example.com",
  error: null,
};

const SENSITIVE_ENTRY: CapturedMail = {
  ...ENTRY,
  templateId: "auth.reset-password",
  subject: "Reset your password",
  html: '<a href="https://app.example.com/reset-password/tok123">Reset</a>',
  text: "https://app.example.com/reset-password/tok123",
  props: { url: "https://app.example.com/reset-password/tok123" },
  sensitive: true,
};

let observe: Observe;
let testing: Testing;
const record = vi.fn();
const onError = vi.fn();

beforeEach(async () => {
  vi.resetModules();
  record.mockReset();
  onError.mockReset();
  observe = await import("@/shared/lib/mail/observe");
  testing = await import("@/shared/lib/mail/testing");
});

afterEach(() => {
  removeDevtoolsSink();
});

describe("observeMail feeds the dev console", () => {
  it("records one devtools.mail entry with a masked recipient and the preview html", () => {
    installDevtoolsSink({ record }, onError);

    observe.observeMail({ ...ENTRY });

    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith("devtools.mail", {
      templateId: "test.greeting",
      to: "an*@example.com",
      subject: "Hello Ann",
      locale: "en",
      delivery: "queued",
      organizationId: "org-a",
      sensitive: false,
      html: "<p>Hello Ann</p>",
      attachments: [],
      error: null,
      transport: null,
    });
  });

  it("never puts the full address, props, plain text or reply-to into the entry", () => {
    installDevtoolsSink({ record }, onError);

    observe.observeMail({ ...ENTRY });

    const serialized = JSON.stringify(record.mock.calls);
    expect(serialized).not.toContain("ann@example.com");
    expect(serialized).not.toContain("prop-secret-777");
    expect(serialized).not.toContain("plain-text-marker");
    expect(serialized).not.toContain("support@example.com");
  });

  it("records a null html and no secret for a sensitive mail but keeps the row fields", () => {
    installDevtoolsSink({ record }, onError);

    observe.observeMail({ ...SENSITIVE_ENTRY });

    expect(record).toHaveBeenCalledWith("devtools.mail", {
      templateId: "auth.reset-password",
      to: "an*@example.com",
      subject: "Reset your password",
      locale: "en",
      delivery: "queued",
      organizationId: "org-a",
      sensitive: true,
      html: null,
      attachments: [],
      error: null,
      transport: null,
    });
    expect(JSON.stringify(record.mock.calls)).not.toContain("tok123");
  });

  it("carries the delivery decision and the error code of a failed mail", () => {
    installDevtoolsSink({ record }, onError);

    observe.observeMail({
      ...ENTRY,
      delivery: "direct",
      error: "mail.provider-failed",
    });

    expect(record.mock.calls[0]?.[1]).toMatchObject({
      delivery: "direct",
      error: "mail.provider-failed",
    });
  });

  it("records a console delivery and a mail without a template or organization", () => {
    installDevtoolsSink({ record }, onError);

    observe.observeMail({
      ...ENTRY,
      templateId: null,
      organizationId: null,
      delivery: "console",
    });

    expect(record.mock.calls[0]?.[1]).toMatchObject({
      templateId: null,
      organizationId: null,
      delivery: "console",
    });
  });

  it("records one entry per observed mail, in call order", () => {
    installDevtoolsSink({ record }, onError);

    observe.observeMail({ ...ENTRY, subject: "One" });
    observe.observeMail({ ...ENTRY, subject: "Two" });

    expect(record.mock.calls.map((call) => call[1].subject)).toEqual([
      "One",
      "Two",
    ]);
  });
});

describe("observeMail transport", () => {
  it("records the transport id it is given", () => {
    installDevtoolsSink({ record }, onError);

    observe.observeMail({ ...ENTRY, delivery: "direct" }, "rec");

    expect(record.mock.calls[0]?.[1]).toMatchObject({ transport: "rec" });
  });

  it("records a null transport when none is given or null is given", () => {
    installDevtoolsSink({ record }, onError);

    observe.observeMail({ ...ENTRY });
    observe.observeMail({ ...ENTRY }, null);

    expect(record.mock.calls.map((call) => call[1].transport)).toEqual([
      null,
      null,
    ]);
  });

  it("does not add the transport to the captured mail", () => {
    const capture = testing.captureMail();

    observe.observeMail({ ...ENTRY }, "rec");

    expect(capture.sent).toEqual([ENTRY]);
    capture.restore();
  });
});

describe("observeMail without a console", () => {
  it("does not throw and builds nothing when no sink and no tap are installed", () => {
    let reads = 0;
    const watched = {
      ...ENTRY,
      get to() {
        reads += 1;
        return "ann@example.com";
      },
      get html() {
        reads += 1;
        return "<p>Hello Ann</p>";
      },
    } as CapturedMail;

    expect(observe.observeMail(watched)).toBeUndefined();
    expect(reads).toBe(0);
  });

  it("records nothing after the sink is removed", () => {
    installDevtoolsSink({ record }, onError);
    removeDevtoolsSink();

    observe.observeMail({ ...ENTRY });

    expect(record).not.toHaveBeenCalled();
  });

  it("keeps the capture working when the sink throws, and reports the kind once", () => {
    const capture = testing.captureMail();
    installDevtoolsSink(
      {
        record: () => {
          throw new Error("sink down");
        },
      },
      onError,
    );

    expect(() => {
      observe.observeMail({ ...ENTRY });
      observe.observeMail({ ...ENTRY });
    }).not.toThrow();

    expect(capture.sent).toHaveLength(2);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith("devtools.mail");
    capture.restore();
  });

  it("feeds both the capture and the console when both are active", () => {
    const capture = testing.captureMail();
    installDevtoolsSink({ record }, onError);

    observe.observeMail({ ...ENTRY });

    expect(capture.sent).toEqual([ENTRY]);
    expect(record).toHaveBeenCalledTimes(1);
    capture.restore();
  });
});
