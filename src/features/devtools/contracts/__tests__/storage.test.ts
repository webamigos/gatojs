import { describe, expect, it } from "vitest";
import { test as propTest, fc } from "@fast-check/vitest";
import { DEFAULT_SETTINGS, STORAGE_KEY, parseSettings } from "../storage";

describe("storage defaults", () => {
  it("uses the versioned key", () => {
    expect(STORAGE_KEY).toBe("gato.devtools.v1");
  });

  it("starts closed with the default shortcut and a visible button", () => {
    expect(DEFAULT_SETTINGS.open).toBe(false);
    expect(DEFAULT_SETTINGS.height).toBeNull();
    expect(DEFAULT_SETTINGS.maximized).toBe(false);
    expect(DEFAULT_SETTINGS.shortcut).toBe("Alt+Shift+G");
    expect(DEFAULT_SETTINGS.hideButton).toBe(false);
  });
});

describe("parseSettings", () => {
  it("returns the defaults for null", () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
  });

  it("returns the defaults for broken JSON", () => {
    expect(parseSettings("{")).toEqual(DEFAULT_SETTINGS);
  });

  it("returns the defaults for JSON that is not an object", () => {
    expect(parseSettings("null")).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings("42")).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings("[]")).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('"x"')).toEqual(DEFAULT_SETTINGS);
  });

  it("returns the defaults for an empty string", () => {
    expect(parseSettings("")).toEqual(DEFAULT_SETTINGS);
  });

  it("falls back per field and keeps the valid ones", () => {
    expect(parseSettings('{"height":"x"}')).toEqual(DEFAULT_SETTINGS);
    const parsed = parseSettings(
      '{"height":"x","activeTab":"events","shortcut":"Alt+Shift+H"}',
    );
    expect(parsed.height).toBeNull();
    expect(parsed.activeTab).toBe("events");
    expect(parsed.shortcut).toBe("Alt+Shift+H");
  });

  it("reads a valid height and tab", () => {
    const parsed = parseSettings('{"height":412,"activeTab":"events"}');
    expect(parsed.height).toBe(412);
    expect(parsed.activeTab).toBe("events");
  });

  it("reads open, maximized and thisPageOnly booleans", () => {
    const parsed = parseSettings(
      '{"open":true,"maximized":true,"thisPageOnly":true}',
    );
    expect(parsed.open).toBe(true);
    expect(parsed.maximized).toBe(true);
    expect(parsed.thisPageOnly).toBe(true);
  });

  it("falls back for a boolean field holding a string", () => {
    expect(parseSettings('{"open":"yes"}').open).toBe(false);
    expect(parseSettings('{"maximized":1}').maximized).toBe(false);
  });

  it("reads the button offset and falls back for a wrong type", () => {
    expect(parseSettings('{"buttonOffset":120}').buttonOffset).toBe(120);
    expect(parseSettings('{"buttonOffset":"120"}').buttonOffset).toBe(
      DEFAULT_SETTINGS.buttonOffset,
    );
  });

  it("never lets a stored value hide the button", () => {
    expect(parseSettings('{"hideButton":true}').hideButton).toBe(false);
  });

  it("falls back for a non-string shortcut or tab", () => {
    expect(parseSettings('{"shortcut":5}').shortcut).toBe("Alt+Shift+G");
    expect(parseSettings('{"activeTab":null}').activeTab).toBe(
      DEFAULT_SETTINGS.activeTab,
    );
  });

  propTest.prop([fc.string()])("never throws on any string", (raw) => {
    const parsed = parseSettings(raw);
    expect(typeof parsed.open).toBe("boolean");
    expect(typeof parsed.maximized).toBe("boolean");
    expect(typeof parsed.shortcut).toBe("string");
    expect(typeof parsed.activeTab).toBe("string");
    expect(parsed.hideButton).toBe(false);
    expect(parsed.height === null || typeof parsed.height === "number").toBe(
      true,
    );
  });

  propTest.prop([fc.jsonValue()])("never throws on any JSON value", (value) => {
    const parsed = parseSettings(JSON.stringify(value));
    expect(parsed.hideButton).toBe(false);
    expect(typeof parsed.buttonOffset).toBe("number");
  });

  propTest.prop([fc.integer({ min: 120, max: 800 })])(
    "reads back a stored height unchanged",
    (height) => {
      expect(parseSettings(JSON.stringify({ height })).height).toBe(height);
    },
  );
});
