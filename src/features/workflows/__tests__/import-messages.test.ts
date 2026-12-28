import { describe, expect, it } from "vitest";
import en from "../i18n/en.json";
import pl from "../i18n/pl.json";

describe("the texts of an imported history", () => {
  it.each([
    ["en", en, "The record already has a history"],
    ["pl", pl, "Rekord ma już historię"],
  ])("say in %s that the history exists", (_locale, messages, text) => {
    expect(messages).toHaveProperty(["errors", "history-exists"], text);
  });

  it.each([
    ["en", en, "The imported history is not valid"],
    ["pl", pl, "Importowana historia jest nieprawidłowa"],
  ])("say in %s that the history is not valid", (_locale, messages, text) => {
    expect(messages).toHaveProperty(["errors", "import-invalid"], text);
  });
});
