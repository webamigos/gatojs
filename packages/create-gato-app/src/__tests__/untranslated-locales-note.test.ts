import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { untranslatedLocalesNote } from "../locale-code.js";

describe("untranslatedLocalesNote", () => {
  it("names the one language that GatoJS does not ship", () => {
    expect(untranslatedLocalesNote(["en", "de"], ["en", "pl"])).toBe(
      "These languages start as English copies: de. Translate src/app/messages/<code>.json and src/features/*/i18n/<code>.json.",
    );
  });

  it("lists several languages with commas", () => {
    expect(untranslatedLocalesNote(["de", "fr"], ["en", "pl"])).toBe(
      "These languages start as English copies: de, fr. Translate src/app/messages/<code>.json and src/features/*/i18n/<code>.json.",
    );
  });

  it("takes a regional code for another language than its base", () => {
    expect(untranslatedLocalesNote(["pt-BR"], ["en", "pt"])).toBe(
      "These languages start as English copies: pt-BR. Translate src/app/messages/<code>.json and src/features/*/i18n/<code>.json.",
    );
  });

  it("is null when GatoJS ships every chosen language", () => {
    expect(untranslatedLocalesNote(["en", "pl"], ["en", "pl"])).toBeNull();
  });

  it("is null when the shipped languages are not known", () => {
    expect(untranslatedLocalesNote(["en", "de"], [])).toBeNull();
  });

  test.prop([
    fc.uniqueArray(fc.constantFrom("en", "pl", "de", "fr", "pt-BR", "es-419")),
  ])(
    "is null whenever the shipped languages include the chosen ones",
    (all) => {
      expect(untranslatedLocalesNote(all, [...all, "cs"])).toBeNull();
    },
  );
});
