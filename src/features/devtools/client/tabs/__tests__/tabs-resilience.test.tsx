import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  commandData,
  entry,
  installTabEnvironment,
  mountTab,
} from "./tabs-core-kit";

vi.mock("next/navigation", () => ({ usePathname: () => "/pl/dashboard" }));

installTabEnvironment();

const row = (name: RegExp) => screen.getByRole("button", { name });
const listedRows = () =>
  screen
    .getAllByRole("button")
    .filter(
      (button) =>
        button.hasAttribute("aria-pressed") &&
        !button.hasAttribute("aria-label"),
    );

const eventData = (overrides: Record<string, unknown> = {}) => ({
  id: "0190a000-0000-7000-8000-000000000001",
  name: "users.invited",
  organizationId: "org-1",
  actorUserId: "user-1",
  serviceMode: false,
  payload: {},
  depth: 0,
  rejected: null,
  subscribers: [],
  ...overrides,
});

const tabStatuses = () =>
  screen
    .queryAllByRole("status")
    .filter((node) => node.closest("header") === null);

const findTabStatus = () =>
  waitFor(() => {
    const [first] = tabStatuses();
    if (first === undefined) {
      throw new Error("tab status missing");
    }
    return first;
  });

describe("malformed entries in the tabs", () => {
  it.each([null, "text", 42, []])(
    "skips a command entry with data %j and keeps the tab usable",
    (data) => {
      mountTab("commands", [
        entry("command", data),
        entry("command", commandData()),
      ]);

      expect(listedRows()).toHaveLength(1);
      fireEvent.click(row(/users\.invite/));
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.getByLabelText("Details").textContent).toContain(
        "users.invite",
      );
    },
  );

  it("lists a command without steps as 0 steps", () => {
    mountTab("commands", [
      entry("command", { key: "a.b", success: true, code: null }),
    ]);

    expect(within(row(/a\.b/)).getByText("0 steps")).toBeTruthy();
    fireEvent.click(row(/a\.b/));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each([null, "text", 42])("skips an event entry with data %j", (data) => {
    mountTab("events", [entry("event", data), entry("event", eventData())]);

    expect(listedRows()).toHaveLength(1);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("lists an event whose subscribers are not an array as 0 subscribers", () => {
    mountTab("events", [entry("event", eventData({ subscribers: "nope" }))]);

    expect(
      within(row(/users\.invited/)).getByText("0 subscribers, 0 failed"),
    ).toBeTruthy();
    fireEvent.click(row(/users\.invited/));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each([null, "text", 42])(
    "skips a permission entry with data %j",
    (data) => {
      mountTab("permissions", [
        entry("permission", data),
        entry("permission", {
          source: "can",
          key: "uploads.delete-others",
          userRole: "user",
          orgRole: "member",
          allowed: true,
          reason: "global-admin",
        }),
      ]);

      expect(listedRows()).toHaveLength(1);
      expect(screen.queryByRole("alert")).toBeNull();
    },
  );

  it("does not count malformed commands as failed", () => {
    mountTab("commands", [entry("command", null), entry("command", "x")]);

    expect(screen.getByRole("tab", { name: /Commands/ }).textContent).toBe(
      "Commands",
    );
  });
});

describe("copy as JSON feedback", () => {
  const copyButton = () => screen.getByRole("button", { name: "Copy as JSON" });

  const open = (locale = "en") => {
    mountTab("commands", [entry("command", commandData())], { locale });
    fireEvent.click(row(/users\.invite/));
  };

  it("shows no status before anything was copied", () => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn(async () => undefined) },
    });
    open();

    expect(tabStatuses()).toEqual([]);
    expect(screen.queryByText("Copied")).toBeNull();
    expect(screen.queryByText("Copy failed")).toBeNull();
  });

  it("shows no status before anything was copied in Polish", () => {
    open("pl");

    expect(tabStatuses()).toEqual([]);
    expect(screen.queryByText("Skopiowano")).toBeNull();
    expect(screen.queryByText("Nie udało się skopiować")).toBeNull();
  });

  it("shows the visible failure text after a rejected write", async () => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: vi.fn(async () => {
          throw new Error("denied");
        }),
      },
    });
    open();

    fireEvent.click(copyButton());

    expect(await screen.findByText("Copy failed")).toBeTruthy();
    expect(screen.queryByText("Copied")).toBeNull();
  });

  it("shows the Polish failure text after a rejected write", async () => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: vi.fn(async () => {
          throw new Error("denied");
        }),
      },
    });
    open("pl");

    fireEvent.click(screen.getByRole("button", { name: "Kopiuj jako JSON" }));

    expect(await screen.findByText("Nie udało się skopiować")).toBeTruthy();
    expect(screen.queryByText("Skopiowano")).toBeNull();
  });

  it("confirms a successful copy", async () => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn(async () => undefined) },
    });
    open();

    fireEvent.click(copyButton());

    expect((await findTabStatus()).textContent).toBe("Copied");
  });

  it("confirms a successful copy in Polish", async () => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn(async () => undefined) },
    });
    open("pl");

    fireEvent.click(screen.getByRole("button", { name: "Kopiuj jako JSON" }));

    expect((await findTabStatus()).textContent).toBe("Skopiowano");
  });

  it("reports a failed copy when writeText rejects", async () => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: vi.fn(async () => {
          throw new Error("denied");
        }),
      },
    });
    open();

    fireEvent.click(copyButton());

    expect((await findTabStatus()).textContent).toBe("Copy failed");
  });

  it("reports a failed copy when the clipboard is unavailable", async () => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: undefined,
    });
    open();

    expect(() => fireEvent.click(copyButton())).not.toThrow();

    expect((await findTabStatus()).textContent).toBe("Copy failed");
  });

  it("reports a failed copy in Polish", async () => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: undefined,
    });
    open("pl");

    fireEvent.click(screen.getByRole("button", { name: "Kopiuj jako JSON" }));

    expect((await findTabStatus()).textContent).toBe("Nie udało się skopiować");
  });
});

describe("selection and details region", () => {
  it("clears the details when the filter hides the selected entry", () => {
    mountTab("commands", [
      entry("command", commandData()),
      entry("command", commandData({ key: "files.delete" })),
    ]);
    fireEvent.click(row(/users\.invite/));
    expect(screen.getByLabelText("Details").textContent).toContain(
      "hook:audit.after",
    );

    fireEvent.change(screen.getByLabelText("Filter entries"), {
      target: { value: "files" },
    });

    const panel = screen.getByLabelText("Details");
    expect(panel.textContent).not.toContain("hook:audit.after");
    expect(panel.textContent).toContain("Select an entry to see its details");
  });

  it("links the selected row to the details region", () => {
    mountTab("commands", [
      entry("command", commandData()),
      entry("command", commandData({ key: "files.delete" })),
    ]);
    fireEvent.click(row(/users\.invite/));

    const detailsId = screen.getByLabelText("Details").getAttribute("id");
    expect(detailsId).toBeTruthy();
    expect(row(/users\.invite/).getAttribute("aria-controls")).toBe(detailsId);
  });
});

describe("events tab extras", () => {
  it.each([
    ["en", 1, 1, "1 subscriber, 1 failed"],
    ["pl", 22, 3, "22 subskrybentów, 3 błędy"],
    ["pl", 12, 12, "12 subskrybentów, 12 błędów"],
    ["pl", 2, 0, "2 subskrybentów, 0 błędów"],
    ["pl", 1, 0, "1 subskrybent, 0 błędów"],
  ])(
    "formats %s summary for %i subscribers and %i failed",
    (locale, total, failed, expected) => {
      const subscribers = Array.from({ length: total }, (_, index) => ({
        id: `sub.${index}`,
        module: "m",
        durationMs: 1,
        outcome: index < failed ? "error" : "ok",
        ...(index < failed ? { error: { name: "E", message: "x" } } : {}),
      }));
      mountTab("events", [entry("event", eventData({ subscribers }))], {
        locale,
      });

      expect(within(row(/users\.invited/)).getByText(expected)).toBeTruthy();
    },
  );

  it("shows no subscribers heading when there are none", () => {
    mountTab("events", [entry("event", eventData())]);
    fireEvent.click(row(/users\.invited/));

    expect(
      within(screen.getByLabelText("Details")).queryByText("Subscribers"),
    ).toBeNull();
  });

  it("shows no subscribers heading in Polish when there are none", () => {
    mountTab("events", [entry("event", eventData())], { locale: "pl" });
    fireEvent.click(row(/users\.invited/));

    expect(
      within(screen.getByLabelText("Szczegóły")).queryByText("Subskrybenci"),
    ).toBeNull();
  });
});

describe("context booleans", () => {
  const renderLatest = (locale: string, serviceMode: boolean) => {
    mountTab(
      "context",
      [
        entry("context", {
          outcome: "ok",
          userId: "user-1",
          organizationId: "org-1",
          orgRole: "owner",
          userRole: "user",
          serviceMode,
        }),
      ],
      { locale },
    );
  };
  const serviceModeRow = () =>
    screen.getByText("serviceMode").closest("tr") as HTMLElement;

  it.each([
    ["en", true, "yes"],
    ["en", false, "no"],
    ["pl", true, "tak"],
    ["pl", false, "nie"],
  ])("shows %s serviceMode %s as %s", (locale, value, label) => {
    renderLatest(locale, value);

    expect(within(serviceModeRow()).getByText(label)).toBeTruthy();
    expect(serviceModeRow().textContent).not.toMatch(/true|false/);
  });
});
