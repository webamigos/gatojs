import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  applyMessageOverrides,
  defineMessageOverrides,
  MessageOverrideError,
  messageOverrideProblems,
} from "../message-overrides";

const baseEn = {
  auth: {
    "sign-in-title": "Sign in",
    "sign-in-description": "Use your email",
  },
  organizations: { "toast-invited": "Invitation sent to {email}" },
};

const basePl = {
  auth: {
    "sign-in-title": "Logowanie",
    "sign-in-description": "Użyj adresu e-mail",
  },
  organizations: { "toast-invited": "Wysłano zaproszenie do {email}" },
};

const knownNamespaces = ["auth", "organizations", "uploads"];
const locales = ["pl", "en"];

function problems(overrides: unknown): string[] {
  return messageOverrideProblems({
    base: { en: baseEn, pl: basePl },
    overrides,
    knownNamespaces,
    locales,
  });
}

const plainText = fc.stringMatching(/^[A-Za-z0-9 .,!]{0,20}$/);

describe("applyMessageOverrides", () => {
  it("replaces only the overridden key and keeps every other message", () => {
    expect(
      applyMessageOverrides(baseEn, {
        auth: { "sign-in-title": "Log in to Acme" },
      }),
    ).toEqual({
      auth: {
        "sign-in-title": "Log in to Acme",
        "sign-in-description": "Use your email",
      },
      organizations: { "toast-invited": "Invitation sent to {email}" },
    });
  });

  it("does not mutate the base messages", () => {
    const base = {
      auth: { "sign-in-title": "Sign in", "sign-in-description": "Use it" },
    };

    const result = applyMessageOverrides(base, {
      auth: { "sign-in-title": "Log in to Acme" },
    });

    expect(base).toEqual({
      auth: { "sign-in-title": "Sign in", "sign-in-description": "Use it" },
    });
    expect(result).not.toBe(base);
    expect(result.auth).not.toBe(base.auth);
  });

  it("returns messages equal to the base when there are no overrides", () => {
    expect(applyMessageOverrides(baseEn, undefined)).toEqual(baseEn);
  });

  it("returns a new object when there are no overrides", () => {
    expect(applyMessageOverrides(baseEn, undefined)).not.toBe(baseEn);
  });

  it("lets the override win over the base value", () => {
    const result = applyMessageOverrides(
      { auth: { "sign-in-title": "Sign in" } },
      { auth: { "sign-in-title": "Override" } },
    );

    expect((result.auth as Record<string, string>)["sign-in-title"]).toBe(
      "Override",
    );
  });

  it("skips a namespace that is absent from the base", () => {
    const result = applyMessageOverrides(baseEn, {
      uploads: { title: "Files" },
    });

    expect(result).toEqual(baseEn);
    expect(Object.keys(result)).not.toContain("uploads");
  });

  it("ignores own __proto__ and constructor keys without polluting prototypes", () => {
    const overrides = JSON.parse(
      '{"__proto__":{"polluted":"yes"},"auth":{"__proto__":"x","constructor":"y"}}',
    );

    const result = applyMessageOverrides(baseEn, overrides);

    expect(result).toEqual(baseEn);
    expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(({} as Record<string, unknown>).x).toBeUndefined();
  });

  it("ignores a namespace override that is not an object", () => {
    expect(applyMessageOverrides(baseEn, { auth: "x" })).toEqual(baseEn);
  });

  it("ignores a message override that is not a string", () => {
    expect(
      applyMessageOverrides(baseEn, { auth: { "sign-in-title": { a: "x" } } }),
    ).toEqual(baseEn);
  });

  test.prop([plainText])(
    "a string override lands at its key and leaves the sibling untouched",
    (text) => {
      const result = applyMessageOverrides(baseEn, {
        auth: { "sign-in-title": text },
      });

      expect(result.auth).toEqual({
        "sign-in-title": text,
        "sign-in-description": "Use your email",
      });
      expect(result.organizations).toEqual({
        "toast-invited": "Invitation sent to {email}",
      });
    },
  );

  test.prop([plainText])(
    "applying the same overrides twice changes nothing",
    (text) => {
      const overrides = { auth: { "sign-in-title": text } };

      const once = applyMessageOverrides(baseEn, overrides);

      expect(applyMessageOverrides(once, overrides)).toEqual(once);
    },
  );

  test.prop([plainText])("never changes the base it was given", (text) => {
    const base = { auth: { "sign-in-title": "Sign in" } };

    applyMessageOverrides(base, { auth: { "sign-in-title": text } });

    expect(base).toEqual({ auth: { "sign-in-title": "Sign in" } });
  });
});

describe("messageOverrideProblems", () => {
  it("accepts a valid override for one locale", () => {
    expect(
      problems({ pl: { auth: { "sign-in-title": "Zaloguj się do Acme" } } }),
    ).toEqual([]);
  });

  it("accepts an empty overrides object", () => {
    expect(problems({})).toEqual([]);
  });

  it("reports a misspelled key", () => {
    expect(problems({ en: { auth: { "sign-in-titel": "x" } } })).toEqual([
      "en.auth.sign-in-titel: unknown message key",
    ]);
  });

  it("reports a namespace that does not exist anywhere", () => {
    expect(problems({ en: { austh: { "sign-in-title": "x" } } })).toEqual([
      "en.austh: unknown message key",
    ]);
  });

  it("reports a locale the project does not have", () => {
    expect(
      problems({ "not-a-locale": { auth: { "sign-in-title": "x" } } }),
    ).toEqual(["not-a-locale: unknown locale"]);
  });

  it("reports a namespace given as a string", () => {
    expect(problems({ en: { auth: "x" } })).toEqual([
      "en.auth: must be an object of messages",
    ]);
  });

  it("reports an object where a message string is expected", () => {
    expect(problems({ en: { auth: { "sign-in-title": { a: "x" } } } })).toEqual(
      ["en.auth.sign-in-title: must be a string"],
    );
  });

  it("reports a number where a message string is expected", () => {
    expect(problems({ en: { auth: { "sign-in-title": 5 } } })).toEqual([
      "en.auth.sign-in-title: must be a string",
    ]);
  });

  it("reports a placeholder the original message does not have", () => {
    expect(
      problems({
        en: { organizations: { "toast-invited": "Invite sent to {mail}" } },
      }),
    ).toEqual([
      "en.organizations.toast-invited: unknown placeholder {mail}; allowed: {email}",
    ]);
  });

  it("allows an override that drops a placeholder", () => {
    expect(
      problems({
        en: { organizations: { "toast-invited": "Invite sent" } },
      }),
    ).toEqual([]);
  });

  it("allows an override that keeps the placeholder", () => {
    expect(
      problems({
        en: { organizations: { "toast-invited": "Sent to {email} just now" } },
      }),
    ).toEqual([]);
  });

  it("reports a message that is not valid ICU", () => {
    expect(
      problems({
        en: { organizations: { "toast-invited": "Invite sent to {email" } },
      }),
    ).toEqual(["en.organizations.toast-invited: not a valid ICU message"]);
  });

  it("accepts a known namespace that is absent from the base because its module is disabled", () => {
    expect(problems({ en: { uploads: { title: "Files" } } })).toEqual([]);
  });

  it("reports prototype keys as unknown even though every object inherits them", () => {
    const overrides = JSON.parse(
      '{"en":{"auth":{"__proto__":"x","constructor":"y"}}}',
    );

    expect(problems(overrides)).toEqual([
      "en.auth.__proto__: unknown message key",
      "en.auth.constructor: unknown message key",
    ]);
    expect(({} as Record<string, unknown>).x).toBeUndefined();
  });

  it("reports a prototype key used as a namespace", () => {
    const overrides = JSON.parse('{"en":{"__proto__":{"polluted":"yes"}}}');

    expect(problems(overrides)).toEqual(["en.__proto__: unknown message key"]);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("reports every problem, locales sorted first and then keys", () => {
    expect(
      problems({
        "not-a-locale": {},
        en: { auth: { "sign-in-titel": "x" } },
      }),
    ).toEqual([
      "en.auth.sign-in-titel: unknown message key",
      "not-a-locale: unknown locale",
    ]);
  });

  it("sorts namespaces and keys within a locale", () => {
    expect(
      problems({
        en: {
          organizations: { zzz: "x" },
          auth: { b: "x", a: "x" },
        },
      }),
    ).toEqual([
      "en.auth.a: unknown message key",
      "en.auth.b: unknown message key",
      "en.organizations.zzz: unknown message key",
    ]);
  });

  it("reports problems of several locales in one run", () => {
    expect(
      problems({
        pl: { auth: { "sign-in-titel": "x" } },
        en: { austh: {} },
      }),
    ).toEqual([
      "en.austh: unknown message key",
      "pl.auth.sign-in-titel: unknown message key",
    ]);
  });

  it("reports a locale given as a string", () => {
    expect(problems({ en: "x" })).toEqual([
      "en: must be an object of messages",
    ]);
  });

  it("reports a key whose base value is not a string as unknown", () => {
    expect(
      messageOverrideProblems({
        base: { en: { auth: { x: 5 } } },
        overrides: { en: { auth: { x: "y" } } },
        knownNamespaces: ["auth"],
        locales: ["en"],
      }),
    ).toEqual(["en.auth.x: unknown message key"]);
  });

  it.each([["x"], [null], [5], [["en"]]])(
    "rejects overrides that are not an object keyed by locale: %j",
    (overrides) => {
      expect(problems(overrides)).toEqual([
        "overrides: must be an object keyed by locale",
      ]);
    },
  );

  test.prop([plainText])(
    "any plain text is a valid override of a message without placeholders",
    (text) => {
      expect(problems({ en: { auth: { "sign-in-title": text } } })).toEqual([]);
    },
  );

  test.prop([
    fc.stringMatching(/^[a-z]{1,8}$/).filter((name) => name !== "email"),
  ])("any placeholder other than the original one is reported", (name) => {
    expect(
      problems({
        en: { organizations: { "toast-invited": `Hello {${name}}` } },
      }),
    ).toEqual([
      `en.organizations.toast-invited: unknown placeholder {${name}}; allowed: {email}`,
    ]);
  });

  test.prop([plainText, plainText])(
    "text around the original placeholder never produces a problem",
    (before, after) => {
      expect(
        problems({
          en: {
            organizations: { "toast-invited": `${before}{email}${after}` },
          },
        }),
      ).toEqual([]);
    },
  );

  test.prop([fc.stringMatching(/^[a-z]{1,8}$/)])(
    "a misspelled key is reported for any key that does not exist",
    (key) => {
      fc.pre(key !== "sign-in-title" && key !== "sign-in-description");

      expect(problems({ en: { auth: { [`x${key}`]: "text" } } })).toEqual([
        `en.auth.x${key}: unknown message key`,
      ]);
    },
  );
});

describe("defineMessageOverrides", () => {
  it("returns the same object it was given", () => {
    const overrides = { en: { auth: { "sign-in-title": "Log in" } } };

    expect(defineMessageOverrides(overrides)).toBe(overrides);
  });
});

describe("MessageOverrideError", () => {
  it("has its own name and keeps the message", () => {
    const error = new MessageOverrideError("broken");

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("MessageOverrideError");
    expect(error.message).toBe("broken");
  });
});

describe("messageOverrideProblems: rich-text tags", () => {
  function tagProblems(original: string, override: string): string[] {
    return messageOverrideProblems({
      base: { en: { legal: { consent: original } } },
      overrides: { en: { legal: { consent: override } } },
      knownNamespaces: ["legal"],
      locales: ["en"],
    });
  }

  it("reports an unknown tag in tag syntax", () => {
    expect(
      tagProblems("Read <b>the terms</b>", "Read <strong>the terms</strong>"),
    ).toEqual(["en.legal.consent: unknown placeholder <strong>; allowed: <b>"]);
  });

  it("names an allowed tag in tag syntax when an argument is unknown", () => {
    expect(tagProblems("Read <b>the terms</b>", "Read {terms}")).toEqual([
      "en.legal.consent: unknown placeholder {terms}; allowed: <b>",
    ]);
  });

  it("reports an argument used where the original has a tag of the same name", () => {
    expect(
      tagProblems("Accept <link>the terms</link>", "Accept {link}"),
    ).toEqual([
      "en.legal.consent: unknown placeholder {link}; allowed: <link>",
    ]);
  });

  it("reports a tag used where the original has an argument of the same name", () => {
    expect(
      tagProblems(
        "Accept the terms at {link}",
        "Accept <link>the terms</link>",
      ),
    ).toEqual([
      "en.legal.consent: unknown placeholder <link>; allowed: {link}",
    ]);
  });

  it("reports any placeholder when the original has none", () => {
    expect(tagProblems("Plain", "{x}")).toEqual([
      "en.legal.consent: unknown placeholder {x}; allowed: none",
    ]);
  });

  it("lists allowed arguments sorted", () => {
    expect(tagProblems("{b} {a}", "{c}")).toEqual([
      "en.legal.consent: unknown placeholder {c}; allowed: {a}, {b}",
    ]);
  });

  it("lists allowed tags sorted", () => {
    expect(tagProblems("<i>x</i> <b>y</b>", "<u>z</u>")).toEqual([
      "en.legal.consent: unknown placeholder <u>; allowed: <b>, <i>",
    ]);
  });

  it("allows nothing when the original does not parse", () => {
    expect(tagProblems("Broken {", "{x}")).toEqual([
      "en.legal.consent: unknown placeholder {x}; allowed: none",
    ]);
  });

  it("allows an override that drops a tag", () => {
    expect(tagProblems("Read <b>the terms</b>", "Read the terms")).toEqual([]);
  });

  it("allows an override that keeps the tag and the argument", () => {
    expect(
      tagProblems(
        "Hi {name}, read <b>the terms</b>",
        "<b>Terms</b> for {name}",
      ),
    ).toEqual([]);
  });
});

describe("messageOverrideProblems: line breaks in email subjects", () => {
  const emailBase = {
    auth: {
      emails: {
        "password-reset": {
          subject: "Reset your password",
          footer: "The link expires in 48 hours.",
        },
      },
    },
    users: {
      emails: {
        "impersonation-notice": {
          "subject-administrator": "An administrator signed in",
        },
      },
    },
  };

  function emailProblems(overrides: unknown): string[] {
    return messageOverrideProblems({
      base: { en: emailBase, pl: emailBase },
      overrides,
      knownNamespaces: ["auth", "users"],
      locales,
    });
  }

  it("rejects a line feed in an email subject override", () => {
    expect(
      emailProblems({
        en: {
          auth: {
            emails: {
              "password-reset": { subject: "A\nBcc: x@example.com" },
            },
          },
        },
      }),
    ).toEqual([
      "en.auth.emails.password-reset.subject: line breaks are not allowed in an email subject",
    ]);
  });

  it("rejects a carriage return in an email subject override", () => {
    expect(
      emailProblems({
        pl: {
          auth: {
            emails: { "password-reset": { subject: "A\rB" } },
          },
        },
      }),
    ).toEqual([
      "pl.auth.emails.password-reset.subject: line breaks are not allowed in an email subject",
    ]);
  });

  it("rejects a line break in a prefixed subject key", () => {
    expect(
      emailProblems({
        en: {
          users: {
            emails: {
              "impersonation-notice": { "subject-administrator": "A\nB" },
            },
          },
        },
      }),
    ).toEqual([
      "en.users.emails.impersonation-notice.subject-administrator: line breaks are not allowed in an email subject",
    ]);
  });

  it("allows a line break in a non-subject email key", () => {
    expect(
      emailProblems({
        en: {
          auth: {
            emails: { "password-reset": { footer: "Line one\nLine two" } },
          },
        },
      }),
    ).toEqual([]);
  });

  it("accepts a single-line subject override", () => {
    expect(
      emailProblems({
        en: {
          auth: {
            emails: {
              "password-reset": { subject: "Reset your Acme password" },
            },
          },
        },
      }),
    ).toEqual([]);
  });
});
