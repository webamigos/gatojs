import { describe, expect, expectTypeOf, it } from "vitest";
import type { Locale } from "../config";
import {
  defineMessageOverrides,
  type MessageOverrides,
  type MessageOverridesFor,
} from "../message-overrides";
import type { GatoMessages, MessageLocale } from "../messages.generated";
import type { ProjectLocale } from "../project-locales";

describe("defineMessageOverrides types", () => {
  it("accepts an existing key", () => {
    expect(
      defineMessageOverrides({ en: { auth: { "sign-in-title": "x" } } }),
    ).toEqual({ en: { auth: { "sign-in-title": "x" } } });
  });

  it("rejects a misspelled key at type level", () => {
    // @ts-expect-error unknown message key
    defineMessageOverrides({ en: { auth: { "sign-in-titel": "x" } } });
  });

  it("rejects an unknown locale at type level", () => {
    // @ts-expect-error unknown locale
    defineMessageOverrides({ "not-a-locale": {} });
  });

  it("rejects a non-string message at type level", () => {
    // @ts-expect-error message must be a string
    defineMessageOverrides({ en: { auth: { "sign-in-title": 1 } } });
  });

  it("keys the generated messages type by every locale with message files", () => {
    expectTypeOf<keyof GatoMessages>().toEqualTypeOf<MessageLocale>();
  });

  it("keys the overrides by the languages of the project", () => {
    expectTypeOf<keyof MessageOverrides>().toEqualTypeOf<ProjectLocale>();
    expectTypeOf<ProjectLocale>().toExtend<MessageLocale>();
  });

  it("has messages for every project locale and for pl and en", () => {
    expectTypeOf<Locale>().toExtend<MessageLocale>();
    expectTypeOf<"pl" | "en">().toExtend<MessageLocale>();
  });

  it("types each locale's overrides from that locale's own messages", () => {
    expectTypeOf<NonNullable<MessageOverrides["en"]>>().toEqualTypeOf<
      MessageOverridesFor<GatoMessages["en"]>
    >();
    expectTypeOf<NonNullable<MessageOverrides["pl"]>>().toEqualTypeOf<
      MessageOverridesFor<GatoMessages["pl"]>
    >();
  });
});
