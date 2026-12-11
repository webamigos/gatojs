import { afterEach, describe, expect, it, vi } from "vitest";
import { test as propTest, fc } from "@fast-check/vitest";
import {
  DEFAULT_SETTINGS,
  STORAGE_KEY,
  parseSettings,
  readSettings,
  writeSettings,
} from "../storage";

const LITERAL_DEFAULTS = {
  open: false,
  height: null,
  maximized: false,
  activeTab: "commands",
  shortcut: "Alt+Shift+G",
  thisPageOnly: false,
  buttonOffset: 16,
  hideButton: false,
};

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

describe("parseSettings literal defaults", () => {
  it("returns the full default object for null", () => {
    expect(parseSettings(null)).toEqual(LITERAL_DEFAULTS);
    expect(DEFAULT_SETTINGS).toEqual(LITERAL_DEFAULTS);
  });

  it("falls back to the default tab for an empty tab name", () => {
    expect(parseSettings('{"activeTab":""}').activeTab).toBe("commands");
  });

  it("falls back to the default shortcut for an empty shortcut", () => {
    expect(parseSettings('{"shortcut":""}').shortcut).toBe("Alt+Shift+G");
  });

  it("gives a null height for a number that is not finite", () => {
    expect(parseSettings('{"height":1e999}').height).toBeNull();
  });

  it("gives the default offset for a number that is not finite", () => {
    expect(parseSettings('{"buttonOffset":-1e999}').buttonOffset).toBe(16);
  });
});

describe("writeSettings and readSettings", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("stores the settings as JSON under the key and reports success", () => {
    window.localStorage.clear();

    const written = writeSettings({
      ...LITERAL_DEFAULTS,
      open: true,
      height: 412,
    } as Parameters<typeof writeSettings>[0]);

    expect(written).toBe(true);
    expect(window.localStorage.getItem("gato.devtools.v1")).toBe(
      '{"open":true,"height":412,"maximized":false,"activeTab":"commands","shortcut":"Alt+Shift+G","thisPageOnly":false,"buttonOffset":16,"hideButton":false}',
    );
  });

  it("reports failure when storing throws", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });

    expect(writeSettings(DEFAULT_SETTINGS)).toBe(false);
  });

  it("reads what is stored", () => {
    window.localStorage.setItem(
      "gato.devtools.v1",
      '{"height":412,"activeTab":"events"}',
    );

    expect(readSettings()).toEqual({
      ...LITERAL_DEFAULTS,
      height: 412,
      activeTab: "events",
    });
  });

  it("falls back to the defaults when reading throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });

    expect(readSettings()).toEqual(LITERAL_DEFAULTS);
  });
});
