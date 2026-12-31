import { describe, expect, it } from "vitest";
import { defineFlag } from "../define-flag";
import { flagLabel } from "../flag-label";
import { aiSummary } from "./flags-fixture";

const onlyEnglish = defineFlag({
  key: "projects.english-only",
  label: { en: "English only" },
  default: false,
  removeBy: "2027-06-30",
});

const onlyGerman = defineFlag({
  key: "projects.german-only",
  label: { de: "Nur Deutsch" },
  default: false,
  removeBy: "2027-06-30",
});

describe("the label of a flag", () => {
  it("is in the language of the page, also when it is not the default one", () => {
    expect(flagLabel(aiSummary, "pl", "en")).toBe("Podsumowanie AI");
    expect(flagLabel(aiSummary, "en", "pl")).toBe("AI summary");
  });

  it("is in the default language when the language of the page is missing", () => {
    expect(flagLabel(onlyEnglish, "pl", "en")).toBe("English only");
  });

  it("is the key when both languages are missing", () => {
    expect(flagLabel(onlyGerman, "pl", "en")).toBe("projects.german-only");
  });
});
