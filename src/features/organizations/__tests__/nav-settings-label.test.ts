import { describe, expect, it } from "vitest";
import en from "../i18n/en.json";
import pl from "../i18n/pl.json";

describe("organizations settings navigation label", () => {
  it("is Ustawienia organizacji in Polish", () => {
    expect(pl["nav-settings"]).toBe("Ustawienia organizacji");
  });

  it("is Organization settings in English", () => {
    expect(en["nav-settings"]).toBe("Organization settings");
  });
});
