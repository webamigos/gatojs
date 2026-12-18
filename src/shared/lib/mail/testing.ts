import type { MailErrorCode } from "./errors";
import {
  getMailTap,
  getMailTransportOverride,
  setMailTap,
  setMailTransportOverride,
  type CapturedMail,
} from "./tap";
import type {
  MailTransport,
  MailTransportContext,
  MailTransportMessage,
} from "./transport";

export type { CapturedMail } from "./tap";

export type MailCapture = {
  readonly sent: readonly CapturedMail[];
  clear(): void;
  restore(): void;
};

export function captureMail(
  options: { fail?: MailErrorCode } = {},
): MailCapture {
  if (getMailTap() !== null) {
    throw new Error("captureMail is already active");
  }
  const entries: CapturedMail[] = [];
  const tap = {
    record: (entry: CapturedMail) => {
      entries.push(entry);
    },
    failWith: options.fail ?? null,
  };
  setMailTap(tap);
  return {
    get sent() {
      return entries;
    },
    clear: () => {
      entries.length = 0;
    },
    restore: () => {
      if (getMailTap() === tap) {
        setMailTap(null);
      }
    },
  };
}

export function useMailTransport(transport: MailTransport): {
  restore(): void;
} {
  if (getMailTransportOverride() !== null) {
    throw new Error("useMailTransport is already active");
  }
  setMailTransportOverride(transport);
  return {
    restore: () => {
      if (getMailTransportOverride() === transport) {
        setMailTransportOverride(null);
      }
    },
  };
}

export function mailTransportMessage(
  overrides: {
    message?: Partial<MailTransportMessage>;
    context?: Partial<MailTransportContext>;
  } = {},
): { message: MailTransportMessage; context: MailTransportContext } {
  return {
    message: {
      from: { address: "noreply@example.com", name: "Gato Project" },
      to: "jan@example.com",
      subject: "Test message",
      html: "<p>Test message</p>",
      text: "Test message",
      headers: { "Auto-Submitted": "auto-generated" },
      attachments: [],
      ...overrides.message,
    },
    context: {
      templateId: "test.message",
      sensitive: false,
      delivery: "direct",
      idempotencyKey: "test-idempotency-key",
      attempt: 1,
      signal: new AbortController().signal,
      ...overrides.context,
    },
  };
}
