// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { MailOptionsError } from "@/shared/lib/mail";
import {
  MailTransportError,
  defineMailTransport,
  type MailTransport,
} from "@/shared/lib/mail/transport";

const send: MailTransport["send"] = async () => ({ id: null });

function definitionError(id: string): unknown {
  try {
    defineMailTransport({ id, send });
  } catch (thrown) {
    return thrown;
  }
  return undefined;
}

describe("defineMailTransport", () => {
  it("returns the very object it was given", () => {
    const transport = { id: "ses", send };

    expect(defineMailTransport(transport)).toBe(transport);
  });

  it("keeps detectFrom on the returned transport", () => {
    const transport = { id: "resend", detectFrom: "RESEND_API_KEY", send };

    expect(defineMailTransport(transport)).toEqual({
      id: "resend",
      detectFrom: "RESEND_API_KEY",
      send,
    });
  });

  it("accepts resend, which is no longer a built-in transport", () => {
    const transport = { id: "resend", send };

    expect(defineMailTransport(transport)).toBe(transport);
  });

  it("accepts a 2-character id and a 32-character id", () => {
    const short = { id: "ab", send };
    const long = { id: `a${"b".repeat(31)}`, send };

    expect(defineMailTransport(short)).toBe(short);
    expect(defineMailTransport(long)).toBe(long);
  });

  it.each([
    ["an uppercase id", "SES"],
    ["a 1-character id", "s"],
    ["a 33-character id", `a${"b".repeat(32)}`],
    ["an id starting with a digit", "1ses"],
    ["an id with an underscore", "acme_mail"],
    ["an empty id", ""],
  ])("refuses %s with MailOptionsError naming the pattern", (_label, id) => {
    const thrown = definitionError(id);

    expect(thrown).toBeInstanceOf(MailOptionsError);
    expect((thrown as Error).message).toBe(
      `mail transport id "${id}": must match ^[a-z][a-z0-9-]{1,31}$`,
    );
  });

  it("refuses SES with exactly the documented message", () => {
    expect(() => defineMailTransport({ id: "SES", send })).toThrow(
      'mail transport id "SES": must match ^[a-z][a-z0-9-]{1,31}$',
    );
  });

  it("refuses smtp as reserved for a built-in transport", () => {
    const thrown = definitionError("smtp");

    expect(thrown).toBeInstanceOf(MailOptionsError);
    expect((thrown as Error).message).toBe(
      'mail transport id "smtp" is reserved for a built-in transport',
    );
  });

  it("refuses console as reserved for a built-in transport", () => {
    const thrown = definitionError("console");

    expect(thrown).toBeInstanceOf(MailOptionsError);
    expect((thrown as Error).message).toBe(
      'mail transport id "console" is reserved for a built-in transport',
    );
  });

  test.prop([fc.stringMatching(/^[a-z][a-z0-9-]{1,31}$/)])(
    "returns any valid id that is not reserved unchanged",
    (id) => {
      fc.pre(id !== "smtp" && id !== "console");
      const transport = { id, send };

      expect(defineMailTransport(transport)).toBe(transport);
    },
  );

  test.prop([fc.string({ maxLength: 40 })])(
    "refuses every id outside the pattern",
    (id) => {
      fc.pre(!/^[a-z][a-z0-9-]{1,31}$/.test(id));

      expect(definitionError(id)).toBeInstanceOf(MailOptionsError);
    },
  );
});

describe("MailTransportError", () => {
  it("carries a permanent refusal with its status", () => {
    const failure = new MailTransportError("rejected", {
      permanent: true,
      status: "550",
    });

    expect(failure.name).toBe("MailTransportError");
    expect(failure.message).toBe("rejected");
    expect(failure.permanent).toBe(true);
    expect(failure.status).toBe("550");
    expect(failure).toBeInstanceOf(Error);
  });

  it("carries a transient failure without a status", () => {
    const failure = new MailTransportError("try later", { permanent: false });

    expect(failure.permanent).toBe(false);
    expect(failure.status).toBeUndefined();
  });

  it("keeps the cause it was given", () => {
    const cause = new Error("socket hang up");

    const failure = new MailTransportError("try later", {
      permanent: false,
      cause,
    });

    expect(failure.cause).toBe(cause);
  });

  it("is exported from the public mail entry", async () => {
    const mail = await import("@/shared/lib/mail");

    expect(mail.MailTransportError).toBe(MailTransportError);
    expect(mail.defineMailTransport).toBe(defineMailTransport);
  });
});
