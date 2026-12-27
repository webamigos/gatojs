// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Settings } from "../../contracts/storage";
import { createSettingsStore } from "../settings-store";

const KEY = "gato.devtools.v1";
const OTHER_TAB: Settings = {
  open: true,
  height: 700,
  maximized: true,
  activeTab: "commands",
  shortcut: "Ctrl+Shift+K",
  thisPageOnly: true,
  buttonOffset: 140,
  hideButton: false,
};

const cleanups: (() => void)[] = [];

function tab(listener: () => void = () => undefined) {
  const store = createSettingsStore();
  cleanups.push(store.subscribe(listener));
  return store;
}

function fromOtherTab(newValue: string | null, key: string | null = KEY) {
  window.dispatchEvent(new StorageEvent("storage", { key, newValue }));
}

function stored(): unknown {
  return JSON.parse(window.localStorage.getItem(KEY) ?? "null");
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup());
  vi.restoreAllMocks();
});

describe("a change of the settings in another tab", () => {
  it("arrives and tells the listeners", () => {
    const listener = vi.fn();
    const store = tab(listener);

    fromOtherTab(JSON.stringify(OTHER_TAB));

    expect(store.getSnapshot()).toMatchObject({
      shortcut: "Ctrl+Shift+K",
      thisPageOnly: true,
      buttonOffset: 140,
    });
    expect(listener).toHaveBeenCalled();
  });

  it("neither opens nor resizes a closed console", () => {
    const store = tab();

    fromOtherTab(JSON.stringify(OTHER_TAB));

    expect(store.getSnapshot()).toMatchObject({
      open: false,
      height: null,
      maximized: false,
    });
  });

  it("neither closes nor resizes an open console", () => {
    window.localStorage.setItem(KEY, '{"open":true,"height":412}');
    const store = tab();

    fromOtherTab(JSON.stringify({ ...OTHER_TAB, open: false, height: 200 }));

    expect(store.getSnapshot()).toMatchObject({ open: true, height: 412 });
  });

  it("is kept together with a change made here before", () => {
    const first = tab();
    const second = tab();

    first.update((current) => ({ ...current, shortcut: "Alt+K" }));
    fromOtherTab(window.localStorage.getItem(KEY));
    second.update((current) => ({ ...current, thisPageOnly: true }));
    fromOtherTab(window.localStorage.getItem(KEY));

    const both = { shortcut: "Alt+K", thisPageOnly: true };
    expect(first.getSnapshot()).toMatchObject(both);
    expect(second.getSnapshot()).toMatchObject(both);
    expect(stored()).toMatchObject(both);
  });

  it("is not written back, so two tabs do not answer each other for ever", () => {
    tab();
    const write = vi.spyOn(Storage.prototype, "setItem");

    fromOtherTab(JSON.stringify(OTHER_TAB));

    expect(write).not.toHaveBeenCalled();
  });
});

describe("an event that holds no settings", () => {
  it.each([
    ["broken JSON", "{broken", KEY],
    ["nothing", null, KEY],
    ["a number", "5", KEY],
    ["null", "null", KEY],
    ["the settings of another key", JSON.stringify(OTHER_TAB), "theme"],
    ["a cleared storage", null, null],
  ])("with %s changes nothing", (_name, value, key) => {
    window.localStorage.setItem(
      KEY,
      '{"open":true,"shortcut":"Alt+K","thisPageOnly":true}',
    );
    const store = tab();

    fromOtherTab(value, key);

    expect(store.getSnapshot()).toMatchObject({
      open: true,
      shortcut: "Alt+K",
      thisPageOnly: true,
    });
  });
});

describe("the storage listener", () => {
  it("stays for the other subscriber when one leaves", () => {
    const store = createSettingsStore();
    const stays = vi.fn();
    const leave = store.subscribe(() => undefined);
    cleanups.push(store.subscribe(stays));

    leave();
    fromOtherTab(JSON.stringify(OTHER_TAB));

    expect(stays).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot().shortcut).toBe("Ctrl+Shift+K");
  });

  it("goes away with the subscription", () => {
    const listener = vi.fn();
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");
    const storageCalls = (spy: { mock: { calls: unknown[][] } }) =>
      spy.mock.calls
        .filter(([type]) => type === "storage")
        .map(([, handler]) => handler);

    const unsubscribe = createSettingsStore().subscribe(listener);
    unsubscribe();
    fromOtherTab(JSON.stringify(OTHER_TAB));

    expect(storageCalls(add)).toHaveLength(1);
    expect(storageCalls(remove)).toEqual(storageCalls(add));
    expect(listener).not.toHaveBeenCalled();
  });
});
