import type { MailErrorCode } from "./errors";
import {
  getMailTap,
  getMailTransportOverride,
  setMailTap,
  setMailTransportOverride,
  type CapturedMail,
} from "./tap";
import type { MailTransport } from "./transport";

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
