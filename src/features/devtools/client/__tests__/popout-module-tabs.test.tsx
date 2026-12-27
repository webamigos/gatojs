import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import devtoolsEn from "@/features/devtools/i18n/en.json";
import devtoolsPl from "@/features/devtools/i18n/pl.json";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import { removeDevtoolsSink } from "@/shared/lib/devtools/probe";
import { DevConsole, DevConsolePopout } from "..";
import { devtoolsEntryStore } from "../entry-store-instance";
import {
  installConsoleEnvironment,
  seedSettings,
  storedSettings,
} from "./console-test-kit";

const route = vi.hoisted(() => ({ pathname: "/gato-devtools" }));

vi.mock("next/navigation", () => ({ usePathname: () => route.pathname }));
vi.mock("@/devtools.generated", async () => {
  const { createElement } = await import("react");
  const { devtoolsTabs } = await import("@/features/devtools/devtools");
  const text = (value: string) => () =>
    Promise.resolve({ default: () => createElement("p", null, value) });
  return {
    moduleDevtoolsTabs: [
      {
        module: "crm",
        value: [
          {
            id: "crm.deals",
            priority: 90,
            label: "Deals",
            kinds: ["crm.deal"],
            component: text("deals body"),
          },
          {
            id: "crm.broken",
            priority: 95,
            label: "Broken",
            labelKey: "crm.no-such-text",
            kinds: ["crm.broken"],
            component: () =>
              Promise.resolve({
                default: () => {
                  throw new Error("boom in the crm tab");
                },
              }),
          },
          {
            id: "crm.first",
            priority: 10,
            label: "First",
            labelKey: "crm.first",
            kinds: ["crm.first"],
            component: text("first body"),
          },
        ],
      },
      { module: "devtools", value: devtoolsTabs },
    ],
  };
});

class SilentEventSource {
  constructor(public url: string) {}
  addEventListener() {}
  close() {}
}

const APP_MESSAGES = {
  en: { devtools: devtoolsEn, crm: { first: "Leads" } },
  pl: { devtools: devtoolsPl, crm: { first: "Szanse" } },
};

const ENGLISH_TABS = [
  "Commands",
  "Events",
  "Context",
  "Permissions",
  "Database",
  "Requests",
  "Logs",
  "Modules",
  "Slots",
  "Leads",
  "Mail",
  "Services",
  "Deals",
  "Broken",
  "Settings",
];

installConsoleEnvironment();

const mail = (seq: number, subject: string): DevtoolsEntry => ({
  seq,
  at: "2026-12-27T10:00:00.000Z",
  session: "s1",
  requestId: "r1",
  page: "/pl/users",
  kind: "devtools.mail",
  module: "devtools",
  durationMs: null,
  data: {
    templateId: null,
    to: "an*@example.com",
    subject,
    locale: "en",
    delivery: "console",
    transport: null,
    organizationId: null,
    sensitive: false,
    html: null,
    attachments: [],
    error: null,
  },
});

const append = (...entries: DevtoolsEntry[]) =>
  act(() => devtoolsEntryStore.append(entries));

const mountPopout = (locale: "en" | "pl" = "en") =>
  render(
    <DevConsolePopout
      targetEnv="local"
      locale={locale}
      appMessages={APP_MESSAGES[locale]}
    />,
  );

const mountDocked = (locale: "en" | "pl" = "en") => {
  route.pathname = "/dashboard";
  seedSettings({ open: true });
  return render(
    <DevConsole
      targetEnv="local"
      locale={locale}
      appMessages={APP_MESSAGES[locale]}
    />,
  );
};

const tabNames = () => screen.getAllByRole("tab").map((tab) => tab.textContent);

const tab = (name: string) => screen.getByRole("tab", { name });

beforeEach(() => {
  route.pathname = "/gato-devtools";
  vi.stubGlobal("EventSource", SilentEventSource);
  vi.stubGlobal("BroadcastChannel", undefined);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(null, { status: 503 })),
  );
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  devtoolsEntryStore.reset("e1");
  devtoolsEntryStore.clear();
});

afterEach(() => {
  cleanup();
  removeDevtoolsSink();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the tabs of the console", () => {
  it("are in the pop-out the core ones, those of the modules by priority, and the settings", () => {
    mountPopout();

    expect(tabNames()).toEqual(ENGLISH_TABS);
  });

  it("are the same in the docked panel", () => {
    mountDocked();

    expect(tabNames()).toEqual(ENGLISH_TABS);
  });

  it.each([
    ["the pop-out", mountPopout],
    ["the docked panel", mountDocked],
  ])(
    "have Polish names in %s, or their label without a text",
    (_name, mount) => {
      mount("pl");

      expect(tabNames().slice(9, 14)).toEqual([
        "Szanse",
        "Poczta",
        "Usługi",
        "Deals",
        "Broken",
      ]);
    },
  );
});

describe("a module tab in the pop-out", () => {
  it("shows its entries live and is remembered", async () => {
    mountPopout();
    append(mail(1, "Before the click"));

    fireEvent.click(tab("Mail"));

    expect(await screen.findByText("Before the click")).toBeInTheDocument();
    expect(tab("Mail")).toHaveAttribute("aria-selected", "true");
    expect(storedSettings()).toMatchObject({ activeTab: "devtools.mail" });

    append(mail(2, "After the click"));

    expect(screen.getByText("After the click")).toBeInTheDocument();
  });

  it("opens when it is the stored tab", async () => {
    seedSettings({ activeTab: "crm.deals" });

    mountPopout();

    expect(await screen.findByText("deals body")).toBeInTheDocument();
    expect(tab("Deals")).toHaveAttribute("aria-selected", "true");
  });

  it("stands still while the view is paused and catches up after", async () => {
    seedSettings({ activeTab: "devtools.mail" });
    mountPopout();
    append(mail(1, "First mail"));
    await screen.findByText("First mail");

    fireEvent.click(screen.getByRole("button", { name: "Pause view" }));
    append(mail(2, "Second mail"));

    expect(screen.getByText("First mail")).toBeInTheDocument();
    expect(screen.queryByText("Second mail")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Resume view" }));

    expect(screen.getByText("Second mail")).toBeInTheDocument();
  });

  it("shows the entries of every page, also with This page only on", async () => {
    seedSettings({ activeTab: "devtools.mail", thisPageOnly: true });
    mountPopout();
    append(mail(1, "From another page"));

    expect(await screen.findByText("From another page")).toBeInTheDocument();
  });

  it("that fails says so in its place, and the next tab works", async () => {
    mountPopout();

    fireEvent.click(tab("Broken"));

    expect(await screen.findByText(/boom in the crm tab/)).toBeInTheDocument();
    expect(screen.getByText("This tab failed to render")).toBeInTheDocument();

    fireEvent.click(tab("Deals"));

    expect(await screen.findByText("deals body")).toBeInTheDocument();
    expect(screen.queryByText(/boom in the crm tab/)).toBeNull();
  });
});
