import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSettingsStore } from "../settings-store";

beforeEach(() => {
  window.localStorage.clear();
});

describe("createSettingsStore", () => {
  it("does not call an unsubscribed listener after an update", () => {
    const store = createSettingsStore();
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);

    unsubscribe();
    store.update((current) => ({ ...current, open: true }));

    expect(listener).not.toHaveBeenCalled();
  });

  it("calls a subscribed listener on every update", () => {
    const store = createSettingsStore();
    const listener = vi.fn();
    store.subscribe(listener);

    store.update((current) => ({ ...current, open: true }));
    store.update((current) => ({ ...current, height: 412 }));

    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("keeps calling the other listeners when one unsubscribes", () => {
    const store = createSettingsStore();
    const staying = vi.fn();
    const leaving = vi.fn();
    store.subscribe(staying);
    store.subscribe(leaving)();

    store.update((current) => ({ ...current, open: true }));

    expect(staying).toHaveBeenCalledTimes(1);
    expect(leaving).not.toHaveBeenCalled();
  });

  it("applies and stores an update", () => {
    const store = createSettingsStore();

    store.update((current) => ({ ...current, height: 412, open: true }));

    expect(store.getSnapshot()).toMatchObject({ height: 412, open: true });
    expect(
      JSON.parse(window.localStorage.getItem("gato.devtools.v1") ?? "null"),
    ).toMatchObject({ height: 412, open: true });
  });

  it("reads the stored settings as the first snapshot", () => {
    window.localStorage.setItem(
      "gato.devtools.v1",
      '{"open":true,"height":412,"activeTab":"events"}',
    );

    expect(createSettingsStore().getSnapshot()).toMatchObject({
      open: true,
      height: 412,
      activeTab: "events",
    });
  });

  it("returns the same snapshot until something changes", () => {
    const store = createSettingsStore();

    expect(store.getSnapshot()).toBe(store.getSnapshot());
  });

  it("serves the defaults on the server", () => {
    window.localStorage.setItem("gato.devtools.v1", '{"open":true}');

    expect(createSettingsStore().getServerSnapshot()).toEqual({
      open: false,
      height: null,
      maximized: false,
      activeTab: "commands",
      shortcut: "Alt+Shift+G",
      thisPageOnly: false,
      buttonOffset: 16,
      hideButton: false,
    });
  });

  it("subscribing does not overwrite stored settings with defaults", () => {
    window.localStorage.setItem(
      "gato.devtools.v1",
      '{"open":true,"height":412,"activeTab":"events"}',
    );

    createSettingsStore().subscribe(() => undefined);

    expect(
      JSON.parse(window.localStorage.getItem("gato.devtools.v1") ?? "null"),
    ).toMatchObject({ open: true, height: 412, activeTab: "events" });
  });
});
