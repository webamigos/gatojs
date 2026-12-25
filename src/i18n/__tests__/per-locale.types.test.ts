import { describe, expect, expectTypeOf, it } from "vitest";
import {
  pickMessages,
  type EmailMessages,
  type LocalizedMessages,
} from "@/shared/lib/mail/define-email";
import { defineGatoConfig } from "@/shared/lib/modules/gato-config";
import type { Locale } from "../config";
import type { PerLocale } from "../per-locale";
import type { GeneratedLocale, ProjectLocale } from "../project-locales";

interface Strings {
  s: string;
}

type RequiredKeys<T> = {
  [K in keyof T]-?: object extends Pick<T, K> ? never : K;
}[keyof T];

describe("PerLocale", () => {
  it("has a key for every language of the project and requires none", () => {
    expectTypeOf<keyof PerLocale<string>>().toEqualTypeOf<
      Locale | GeneratedLocale
    >();
    expectTypeOf<ProjectLocale>().toEqualTypeOf<Locale | GeneratedLocale>();
    expectTypeOf<RequiredKeys<PerLocale<string>>>().toBeNever();
  });

  it("accepts an empty map and a map with one language", () => {
    const maps: PerLocale<string>[] = [{}, { en: "a" }, { pl: "b" }];

    expect(maps).toEqual([{}, { en: "a" }, { pl: "b" }]);
  });

  it("refuses a language that no project has", () => {
    // @ts-expect-error not-a-locale is not a ProjectLocale
    const map: PerLocale<string> = { "not-a-locale": "x" };

    expect(map).toEqual({ "not-a-locale": "x" });
  });
});

describe("EmailMessages", () => {
  it("need only English", () => {
    const email: EmailMessages<Strings> = { en: { s: "a" } };

    expectTypeOf<RequiredKeys<EmailMessages<Strings>>>().toEqualTypeOf<"en">();
    expect(pickMessages(email, "pl")).toEqual({ s: "a" });
  });

  it("refuse a map without English", () => {
    // @ts-expect-error en is required
    const email: EmailMessages<Strings> = { pl: { s: "a" } };

    expect(email).toEqual({ pl: { s: "a" } });
  });

  it("refuse a language that no project has", () => {
    const email: EmailMessages<Strings> = {
      en: { s: "a" },
      // @ts-expect-error not-a-locale is not a ProjectLocale
      "not-a-locale": { s: "b" },
    };

    expect(email).toHaveProperty("en");
  });
});

describe("LocalizedMessages", () => {
  it("require every language of the project and allow no other key", () => {
    expectTypeOf<
      RequiredKeys<LocalizedMessages<Strings>>
    >().toEqualTypeOf<GeneratedLocale>();
    expectTypeOf<keyof LocalizedMessages<Strings>>().toEqualTypeOf<
      Locale | GeneratedLocale
    >();
  });

  it("refuse an empty map", () => {
    // @ts-expect-error every language of the project is required
    const localized: LocalizedMessages<Strings> = {};

    expect(localized).toEqual({});
  });

  it("give the text of a project language without a check for undefined", () => {
    const subjectOf = (
      messages: LocalizedMessages<Strings>,
      locale: GeneratedLocale,
    ): string => messages[locale].s;

    expect(subjectOf).toBeTypeOf("function");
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
        // @ts-expect-error not-a-locale is not a ProjectLocale
        app: { description: { "not-a-locale": "x" } },
      }),
      defineGatoConfig({
        // @ts-expect-error not-a-locale is not a ProjectLocale
        branding: { email: { footer: { "not-a-locale": "x" } } },
      }),
      defineGatoConfig({
        organizationRoles: {
          accountant: {
            base: "member",
            // @ts-expect-error not-a-locale is not a ProjectLocale
            label: { "not-a-locale": "x" },
            permissions: [],
          },
        },
      }),
    ];

    expect(configs).toHaveLength(3);
  });
});
