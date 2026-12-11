import { fireEvent, render, screen, within } from "@testing-library/react";
import { Suspense } from "react";
import { describe, expect, it, vi } from "vitest";
import { TestIntlProvider } from "@/test/intl";
import {
  commandData,
  entry,
  installTabEnvironment,
  mountTab,
} from "./tabs-core-kit";
import en from "../../messages/en.json";
import pl from "../../messages/pl.json";
import { DevtoolsTab } from "../module-tabs";

vi.mock("next/navigation", () => ({ usePathname: () => "/pl/dashboard" }));
vi.mock("@/devtools.generated", async () => {
  const { createElement } = await import("react");
  const kindsOf = (props: { entries: { kind: string }[] }) =>
    createElement(
      "ul",
      { "data-testid": "received-kinds" },
      props.entries.map((item, index) =>
        createElement("li", { key: index }, item.kind),
      ),
    );
  const loaded = (component: unknown) => () =>
    Promise.resolve({ default: component });
  const throwing = () => {
    throw new Error("boom in jobs tab");
  };
  const group = (label: string) => () =>
    createElement("p", null, `${label} content`);
  return {
    moduleDevtoolsTabs: [
      {
        module: "jobs",
        value: [
          {
            id: "jobs.late",
            priority: 90,
            label: "Late",
            kinds: ["jobs.late"],
            component: loaded(group("Late")),
          },
          {
            id: "jobs.queues",
            priority: 50,
            label: "Queues",
            kinds: ["jobs.enqueue"],
            component: loaded(kindsOf),
          },
          {
            id: "jobs.broken",
            priority: 70,
            label: "Broken",
            kinds: ["jobs.broken"],
            component: loaded(throwing),
          },
          {
            id: "jobs.chunk",
            priority: 80,
            label: "Chunk",
            kinds: ["jobs.chunk"],
            component: () => Promise.reject(new Error("chunk failed to load")),
          },
        ],
      },
    ],
  };
});

installTabEnvironment();

const tabNames = () =>
  screen.getAllByRole("tab").map((node) => node.textContent ?? "");

describe("module tabs in the panel", () => {
  it("appends module tabs after the nine core tabs, ordered by priority", () => {
    mountTab("commands", []);

    const names = tabNames();
    const slots = names.findIndex((name) => name.includes("Slots"));

    expect(slots).toBeGreaterThan(-1);
    expect(
      names
        .slice(slots + 1)
        .filter((name) => /Queues|Broken|Chunk|Late/.test(name))
        .map((name) => name.trim()),
    ).toEqual(["Queues", "Broken", "Chunk", "Late"]);
  });

  it("keeps the English label of a module tab in the Polish console", () => {
    mountTab("commands", [], { locale: "pl" });

    expect(screen.getByRole("tab", { name: "Queues" })).toBeTruthy();
  });

  it("renders a module tab lazily when it is selected", async () => {
    mountTab("commands", []);

    fireEvent.click(screen.getByRole("tab", { name: "Late" }));

    expect(await screen.findByText("Late content")).toBeTruthy();
  });

  it("passes a tab only the entries of its own kinds", async () => {
    mountTab("commands", [
      entry("command", commandData()),
      entry("jobs.enqueue", { job: "a" }),
      entry("jobs.late", { job: "b" }),
      entry("log", { message: "m" }),
      entry("jobs.enqueue", { job: "c" }),
    ]);

    fireEvent.click(screen.getByRole("tab", { name: "Queues" }));

    const list = await screen.findByTestId("received-kinds");
    expect(
      within(list)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(["jobs.enqueue", "jobs.enqueue"]);
  });

  it("shows the error text of a tab that throws in place, keeping the panel and other tabs working", async () => {
    mountTab("commands", []);

    fireEvent.click(screen.getByRole("tab", { name: "Broken" }));

    expect(await screen.findByText(/boom in jobs tab/)).toBeTruthy();
    expect(screen.getByText("This tab failed to render")).toBeTruthy();
    expect(screen.getByRole("tablist")).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: "Late" }));

    expect(await screen.findByText("Late content")).toBeTruthy();
    expect(screen.queryByText(/boom in jobs tab/)).toBeNull();

    fireEvent.click(screen.getByRole("tab", { name: /Events/ }));

    expect(screen.getByText("No events recorded")).toBeTruthy();
  });

  it("shows the error text of a tab whose code fails to load", async () => {
    mountTab("commands", []);

    fireEvent.click(screen.getByRole("tab", { name: "Chunk" }));

    expect(await screen.findByText(/chunk failed to load/)).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Late" })).toBeTruthy();
  });

  it("shows the boundary message of a failing module tab in Polish", async () => {
    mountTab("commands", [], { locale: "pl" });

    fireEvent.click(screen.getByRole("tab", { name: "Broken" }));

    expect(
      await screen.findByText("Ta karta nie mogła się wyrenderować"),
    ).toBeTruthy();
  });
});

describe("DevtoolsTab", () => {
  const registered = {
    module: "jobs",
    id: "jobs.queues",
    priority: 50,
    label: "Queues",
    kinds: ["jobs.enqueue"],
    component: () =>
      Promise.resolve({
        default: (props: {
          entries: { kind: string }[];
          snapshot: unknown;
        }) => (
          <p>
            {props.entries.map((item) => item.kind).join(",")}|
            {props.snapshot === null ? "no-snapshot" : "snapshot"}
          </p>
        ),
      }),
  };

  it("carries the dev console client marker", () => {
    expect(DevtoolsTab.displayName).toBe("__GATO_DEVTOOLS_CLIENT__");
  });

  it("renders the tab with its own entries and the snapshot it was given", async () => {
    render(
      <TestIntlProvider locale="en" messages={en}>
        <Suspense fallback={null}>
          <DevtoolsTab
            tab={registered}
            entries={[
              entry("command", commandData()),
              entry("jobs.enqueue", {}),
            ]}
            snapshot={null}
          />
        </Suspense>
      </TestIntlProvider>,
    );

    expect(await screen.findByText("jobs.enqueue|no-snapshot")).toBeTruthy();
  });

  it("shows the error of a throwing tab in Polish inside its own boundary", async () => {
    const failing = {
      ...registered,
      component: () =>
        Promise.resolve({
          default: () => {
            throw new Error("tab exploded");
          },
        }),
    };
    render(
      <TestIntlProvider locale="pl" messages={pl}>
        <p>sibling</p>
        <Suspense fallback={null}>
          <DevtoolsTab tab={failing} entries={[]} snapshot={null} />
        </Suspense>
      </TestIntlProvider>,
    );

    expect(await screen.findByText(/tab exploded/)).toBeTruthy();
    expect(screen.getByText("sibling")).toBeTruthy();
  });
});
