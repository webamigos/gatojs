import { describe, expect, expectTypeOf, it } from "vitest";
import {
  pickMessages,
  type EmailMessages,
  type LocalizedMessages,
} from "@/shared/lib/mail/define-email";
import { defineGatoConfig } from "@/shared/lib/modules/gato-config";
import type { MessageLocale } from "../messages.generated";
import type { PerLocale } from "../per-locale";

interface Strings {
  s: string;
}

describe("PerLocale", () => {
  it("is a partial map keyed by every locale with message files", () => {
    expectTypeOf<PerLocale<string>>().toEqualTypeOf<
      Partial<Record<MessageLocale, string>>
    >();
  });

  it("accepts an empty map and a map with one language", () => {
    const maps: PerLocale<string>[] = [{}, { en: "a" }, { pl: "b" }];

    expect(maps).toEqual([{}, { en: "a" }, { pl: "b" }]);
  });

  it("refuses a language that no project has", () => {
    // @ts-expect-error not-a-locale is not a MessageLocale
    const map: PerLocale<string> = { "not-a-locale": "x" };

    expect(map).toEqual({ "not-a-locale": "x" });
  });
});

describe("messages of an email template", () => {
  it("need only English", () => {
    const localized: LocalizedMessages<Strings> = { en: { s: "a" } };
    const email: EmailMessages<Strings> = { en: { s: "a" } };

    expect(pickMessages(localized, "pl")).toEqual({ s: "a" });
    expect(pickMessages(email, "pl")).toEqual({ s: "a" });
  });

  it("refuse a map without English", () => {
    // @ts-expect-error en is required
    const localized: LocalizedMessages<Strings> = { pl: { s: "a" } };
    // @ts-expect-error en is required
    const email: EmailMessages<Strings> = { pl: { s: "a" } };

    expect([localized, email]).toEqual([
      { pl: { s: "a" } },
      { pl: { s: "a" } },
    ]);
  });

  it("refuse a language that no project has", () => {
    const localized: LocalizedMessages<Strings> = {
      en: { s: "a" },
      // @ts-expect-error not-a-locale is not a MessageLocale
      "not-a-locale": { s: "b" },
    };
    const email: EmailMessages<Strings> = {
      en: { s: "a" },
      // @ts-expect-error not-a-locale is not a MessageLocale
      "not-a-locale": { s: "b" },
    };

    expect([localized, email]).toHaveLength(2);
  });
});

describe("text maps of the project config", () => {
  it("accept one language or more for the description, the mail footer and a role label", () => {
    const configs = [
      defineGatoConfig({ app: { description: { en: "A" } } }),
      defineGatoConfig({ app: { description: { en: "A", pl: "B" } } }),
      defineGatoConfig({ branding: { email: { footer: { en: "A" } } } }),
      defineGatoConfig({
        branding: { email: { footer: { en: "A", pl: "B" } } },
      }),
      defineGatoConfig({
        organizationRoles: {
          accountant: { base: "member", label: { en: "A" }, permissions: [] },
        },
      }),
      defineGatoConfig({
        organizationRoles: {
          accountant: {
            base: "member",
            label: { en: "A", pl: "B" },
            permissions: [],
          },
        },
      }),
    ];

    expect(configs).toHaveLength(6);
  });

  it("refuse a language that no project has in the description, the mail footer and a role label", () => {
    const configs = [
      defineGatoConfig({
        // @ts-expect-error not-a-locale is not a MessageLocale
        app: { description: { "not-a-locale": "x" } },
      }),
      defineGatoConfig({
        // @ts-expect-error not-a-locale is not a MessageLocale
        branding: { email: { footer: { "not-a-locale": "x" } } },
      }),
      defineGatoConfig({
        organizationRoles: {
          accountant: {
            base: "member",
            // @ts-expect-error not-a-locale is not a MessageLocale
            label: { "not-a-locale": "x" },
            permissions: [],
          },
        },
      }),
    ];

    expect(configs).toHaveLength(3);
  });
});
