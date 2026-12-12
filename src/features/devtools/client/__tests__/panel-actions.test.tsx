import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import { DevConsole } from "../dev-console";
import { devtoolsEntryStore } from "../entry-store-instance";
import { useEntries } from "../use-entries";
import { installConsoleEnvironment, seedSettings } from "./console-test-kit";

const navigation = vi.hoisted(() => {
  let path = "/";
  const listeners = new Set<() => void>();
  return {
    get: () => path,
    set: (next: string) => {
      path = next;
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
});

vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    usePathname: () =>
      useSyncExternalStore(
        navigation.subscribe,
        navigation.get,
        navigation.get,
      ),
  };
});

vi.mock("../tabs", () => {
  function ProbeTab() {
    const entries = useEntries();
    return (
      <ul data-testid="probe-entries">
        {entries.map((item) => (
          <li key={item.seq}>{`${item.seq}:${item.page}`}</li>
        ))}
      </ul>
    );
  }
  return { CORE_TABS: [{ id: "commands", component: ProbeTab }] };
});

installConsoleEnvironment();

const entry = (seq: number, page: string | null): DevtoolsEntry => ({
  seq,
  at: "2026-12-11T10:00:00.000Z",
  session: "s1",
  requestId: null,
  page,
  kind: "command",
  module: null,
  durationMs: null,
  data: {},
});

const shown = () =>
  Array.from(screen.getByTestId("probe-entries").querySelectorAll("li")).map(
    (item) => item.textContent,
  );

const append = (...entries: DevtoolsEntry[]) =>
  act(() => devtoolsEntryStore.append(entries));

const fetchMock = vi.fn();

const mountOpen = (locale = "en") => {
  seedSettings({ open: true });
  return render(<DevConsole targetEnv="local" locale={locale} />);
};

beforeEach(() => {
  devtoolsEntryStore.reset("t1");
  devtoolsEntryStore.clear();
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetchMock);
  Object.defineProperty(window, "fetch", {
    configurable: true,
    writable: true,
    value: fetchMock,
  });
  navigation.set("/pl/users");
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("panel header: clear", () => {
  it("sends DELETE to the entries route and empties the store", async () => {
    mountOpen();
    append(entry(1, "/pl/users"), entry(2, "/pl/users"));
    expect(shown()).toEqual(["1:/pl/users", "2:/pl/users"]);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Clear entries" }));
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/gato/devtools/entries",
      expect.objectContaining({ method: "DELETE" }),
    );
    expect(shown()).toEqual([]);
    expect(devtoolsEntryStore.snapshot().entries).toEqual([]);
  });

  it("keeps the server cursor after clearing", async () => {
    mountOpen();
    append(entry(1, "/pl/users"), entry(2, "/pl/users"));

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Clear entries" }));
    });

    expect(devtoolsEntryStore.snapshot().lastSeq).toBe(2);
  });

  it("survives a failing DELETE without breaking the panel", async () => {
    fetchMock.mockRejectedValue(new TypeError("network down"));
    mountOpen();
    append(entry(1, "/pl/users"));

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Clear entries" }));
    });

    expect(screen.getByRole("region")).toBeTruthy();
  });

  it("is named in Polish", () => {
    mountOpen("pl");

    expect(screen.getByRole("button", { name: "Wyczyść wpisy" })).toBeTruthy();
  });
});

describe("panel header: pause", () => {
  it("stops showing new entries while paused and resumes after", () => {
    mountOpen();
    append(entry(1, "/pl/users"));

    fireEvent.click(screen.getByRole("button", { name: "Pause view" }));
    append(entry(2, "/pl/users"));
    expect(shown()).toEqual(["1:/pl/users"]);
    expect(screen.queryByRole("button", { name: "Pause view" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Resume view" }));
    append(entry(3, "/pl/users"));
    expect(shown()).toContain("3:/pl/users");
    expect(screen.getByRole("button", { name: "Pause view" })).toBeTruthy();
  });

  it("shows entries normally when never paused", () => {
    mountOpen();

    append(entry(1, "/pl/users"), entry(2, "/pl/users"));

    expect(shown()).toEqual(["1:/pl/users", "2:/pl/users"]);
  });

  it("is named in Polish and swaps its name while paused", () => {
    mountOpen("pl");

    fireEvent.click(screen.getByRole("button", { name: "Wstrzymaj widok" }));

    expect(screen.getByRole("button", { name: "Wznów widok" })).toBeTruthy();
  });
});

describe("panel header: this page only", () => {
  it("shows every page by default", () => {
    mountOpen();

    append(entry(1, "/pl/users"), entry(2, "/en/accounts"));

    expect(shown()).toEqual(["1:/pl/users", "2:/en/accounts"]);
    expect(
      screen
        .getByRole("button", { name: "This page only" })
        .getAttribute("aria-pressed"),
    ).toBe("false");
  });

  it("keeps only entries of the current page, ignoring the locale prefix", () => {
    mountOpen();
    append(
      entry(1, "/pl/users"),
      entry(2, "/en/accounts"),
      entry(3, "/users"),
      entry(4, "/pl/accounts"),
    );

    fireEvent.click(screen.getByRole("button", { name: "This page only" }));

    expect(shown()).toEqual(["1:/pl/users", "3:/users"]);
    expect(
      screen
        .getByRole("button", { name: "This page only" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("filters entries that arrive after it was turned on", () => {
    mountOpen();
    fireEvent.click(screen.getByRole("button", { name: "This page only" }));

    append(entry(1, "/pl/users"), entry(2, "/en/accounts"));

    expect(shown()).toEqual(["1:/pl/users"]);
  });

  it("shows everything again when turned off", () => {
    mountOpen();
    append(entry(1, "/pl/users"), entry(2, "/en/accounts"));
    fireEvent.click(screen.getByRole("button", { name: "This page only" }));

    fireEvent.click(screen.getByRole("button", { name: "This page only" }));

    expect(shown()).toEqual(["1:/pl/users", "2:/en/accounts"]);
  });

  it("starts on when the stored setting says so", () => {
    seedSettings({ open: true, thisPageOnly: true });
    render(<DevConsole targetEnv="local" locale="en" />);

    append(entry(1, "/pl/users"), entry(2, "/en/accounts"));

    expect(shown()).toEqual(["1:/pl/users"]);
  });

  it("is named in Polish", () => {
    mountOpen("pl");

    expect(
      screen.getByRole("button", { name: "Tylko ta strona" }),
    ).toBeTruthy();
  });
});

describe("panel header: this page only follows navigation", () => {
  it("re-filters when the client navigates to another page", () => {
    mountOpen();
    append(
      entry(1, "/pl/users"),
      entry(2, "/en/accounts"),
      entry(3, "/pl/accounts"),
    );
    fireEvent.click(screen.getByRole("button", { name: "This page only" }));
    expect(shown()).toEqual(["1:/pl/users"]);

    act(() => navigation.set("/en/accounts"));

    expect(shown()).toEqual(["2:/en/accounts", "3:/pl/accounts"]);
  });

  it("shows entries of the page navigated back to", () => {
    mountOpen();
    append(entry(1, "/pl/users"), entry(2, "/en/accounts"));
    fireEvent.click(screen.getByRole("button", { name: "This page only" }));
    act(() => navigation.set("/pl/accounts"));

    act(() => navigation.set("/users"));

    expect(shown()).toEqual(["1:/pl/users"]);
  });

  it("does not change what is shown on navigation while the filter is off", () => {
    mountOpen();
    append(entry(1, "/pl/users"), entry(2, "/en/accounts"));

    act(() => navigation.set("/pl/accounts"));

    expect(shown()).toEqual(["1:/pl/users", "2:/en/accounts"]);
  });
});

describe("panel header: view edge cases", () => {
  it("shows every entry, including ones without a page, with no filter and no pause", () => {
    mountOpen();

    append(entry(1, "/pl/users"), entry(2, null), entry(3, "/en/accounts"));

    expect(shown()).toEqual(["1:/pl/users", "2:null", "3:/en/accounts"]);
  });

  it("empties the frozen view when clearing while paused", async () => {
    mountOpen();
    append(entry(1, "/pl/users"), entry(2, "/pl/users"));
    fireEvent.click(screen.getByRole("button", { name: "Pause view" }));
    append(entry(3, "/pl/users"));
    expect(shown()).toEqual(["1:/pl/users", "2:/pl/users"]);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Clear entries" }));
    });

    expect(shown()).toEqual([]);
    expect(devtoolsEntryStore.snapshot().entries).toEqual([]);
  });

  it("shows only entries recorded after the clear once resumed", async () => {
    mountOpen();
    append(entry(1, "/pl/users"));
    fireEvent.click(screen.getByRole("button", { name: "Pause view" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Clear entries" }));
    });

    fireEvent.click(screen.getByRole("button", { name: "Resume view" }));
    append(entry(2, "/pl/users"));

    expect(shown()).toEqual(["2:/pl/users"]);
  });
});

describe("panel header: pause then clear", () => {
  it("shows an empty list, not the old entries, and hides new ones until resume", async () => {
    mountOpen();
    append(entry(1, "/pl/users"), entry(2, "/pl/users"));
    fireEvent.click(screen.getByRole("button", { name: "Pause view" }));

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Clear entries" }));
    });
    expect(shown()).toEqual([]);

    append(entry(3, "/pl/users"));
    expect(shown()).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: "Resume view" }));
    expect(shown()).toEqual(["3:/pl/users"]);
  });
});

describe("panel header: action titles", () => {
  const titleOf = (name: string) =>
    screen.getByRole("button", { name }).getAttribute("title");

  it("titles the actions in English", () => {
    mountOpen("en");

    expect(titleOf("Pause view")).toBe("Pause view");
    expect(titleOf("Clear entries")).toBe("Clear entries");
    expect(titleOf("This page only")).toBe("This page only");

    fireEvent.click(screen.getByRole("button", { name: "Pause view" }));
    expect(titleOf("Resume view")).toBe("Resume view");
  });

  it("titles the actions in Polish", () => {
    mountOpen("pl");

    expect(titleOf("Wstrzymaj widok")).toBe("Wstrzymaj widok");
    expect(titleOf("Wyczyść wpisy")).toBe("Wyczyść wpisy");
    expect(titleOf("Tylko ta strona")).toBe("Tylko ta strona");

    fireEvent.click(screen.getByRole("button", { name: "Wstrzymaj widok" }));
    expect(titleOf("Wznów widok")).toBe("Wznów widok");
  });
});

describe("panel header: clear without pause", () => {
  it("keeps the view live so entries after the clear show at once", async () => {
    mountOpen();
    append(entry(1, "/pl/users"), entry(2, "/pl/users"));

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Clear entries" }));
    });
    expect(shown()).toEqual([]);

    append(entry(3, "/pl/users"));
    expect(shown()).toEqual(["3:/pl/users"]);
    expect(screen.getByRole("button", { name: "Pause view" })).toBeTruthy();
  });
});
