import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { consoleMessages } from "../messages";
import en from "../messages/en.json";
import pl from "../messages/pl.json";

const SERVICE_MODE = {
  banner: "Service mode: {name}",
  "dialog-title": "Service mode",
  "dialog-description":
    "You are changing data of organization {name} in service mode.",
  "dialog-cancel": "Cancel",
  "dialog-confirm": "Change",
};

const CONSOLE_NAMESPACES = new Set(Object.keys(en));

describe("consoleMessages", () => {
  it("keeps an app namespace as is", () => {
    const merged = consoleMessages("en", { serviceMode: SERVICE_MODE });

    expect(merged.serviceMode).toEqual({
      banner: "Service mode: {name}",
      "dialog-title": "Service mode",
      "dialog-description":
        "You are changing data of organization {name} in service mode.",
      "dialog-cancel": "Cancel",
      "dialog-confirm": "Change",
    });
  });

  it("keeps module namespaces next to the app ones", () => {
    const merged = consoleMessages("en", {
      serviceMode: { "dialog-confirm": "Change" },
      jobs: { title: "Jobs" },
      devtools: { mail: { empty: "No mail yet" } },
    });

    expect(merged.jobs).toEqual({ title: "Jobs" });
    expect(merged.devtools).toEqual({ mail: { empty: "No mail yet" } });
    expect(merged.serviceMode).toEqual({ "dialog-confirm": "Change" });
  });

  it("keeps the console's own English namespaces", () => {
    const merged = consoleMessages("en", { serviceMode: SERVICE_MODE });

    expect((merged.panel as { label: string }).label).toBe(
      "GatoJS dev console",
    );
    expect((merged.button as { open: string }).open).toBe(
      "Open GatoJS dev console",
    );
  });

  it("uses the Polish console messages for pl", () => {
    const merged = consoleMessages("pl", { serviceMode: SERVICE_MODE });

    expect((merged.panel as { label: string }).label).toBe(
      "Konsola deweloperska GatoJS",
    );
    expect(merged.serviceMode).toEqual(SERVICE_MODE);
  });

  it("lets a console namespace win over an app namespace with the same name", () => {
    const merged = consoleMessages("en", {
      panel: { label: "App panel", extra: "App only" },
    });

    expect((merged.panel as { label: string }).label).toBe(
      "GatoJS dev console",
    );
    expect((merged.panel as { extra?: string }).extra).toBeUndefined();
  });

  it("falls back to the English console messages for an unknown locale and keeps app messages", () => {
    const merged = consoleMessages("de", { serviceMode: SERVICE_MODE });

    expect((merged.panel as { label: string }).label).toBe(
      "GatoJS dev console",
    );
    expect(merged.serviceMode).toEqual(SERVICE_MODE);
  });

  it("returns only the console messages for empty app messages", () => {
    expect(consoleMessages("en", {})).toEqual(en);
    expect(consoleMessages("pl", {})).toEqual(pl);
  });

  it("does not change the app messages it was given", () => {
    const app = { panel: { label: "App panel" }, serviceMode: SERVICE_MODE };

    consoleMessages("en", app);

    expect(app).toEqual({
      panel: { label: "App panel" },
      serviceMode: SERVICE_MODE,
    });
  });

  test.prop([
    fc.dictionary(
      fc
        .string({ minLength: 1 })
        .filter((key) => !CONSOLE_NAMESPACES.has(key) && key !== "__proto__"),
      fc.dictionary(fc.string(), fc.string()),
    ),
    fc.constantFrom("en", "pl"),
  ])(
    "keeps every non-clashing app namespace and every console namespace",
    (app, locale) => {
      const merged = consoleMessages(locale, app);
      const own = locale === "pl" ? pl : en;

      for (const [key, value] of Object.entries(app)) {
        expect(merged[key]).toEqual(value);
      }
      for (const [key, value] of Object.entries(own)) {
        expect(merged[key]).toEqual(value);
      }
      expect(Object.keys(merged).length).toBe(
        Object.keys(app).length + Object.keys(own).length,
      );
    },
  );
});
