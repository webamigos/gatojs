import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import { TestIntlProvider } from "@/test/intl";
import { ConsoleViewContext } from "../console-view-context";
import type { ConsoleView } from "../../contracts/console-view";
import { devtoolsEntryStore } from "../entry-store-instance";
import { messagesForLocale } from "../messages";
import { SlotsTab } from "../tabs/slots";

vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard" }));

let nextSeq = 1;
let epochCounter = 0;

function entry(
  kind: string,
  data: unknown,
  page: string | null = "/dashboard",
): DevtoolsEntry {
  const seq = nextSeq++;
  return {
    seq,
    at: `2026-12-11T10:00:${String(seq).padStart(2, "0")}.000Z`,
    session: null,
    requestId: null,
    page,
    kind,
    module: null,
    durationMs: null,
    data,
  };
}

const slotData = (slot: string, id: string, reason: string | null) => ({
  slot,
  contributions: [{ id, rendered: reason === null, reason }],
});

function mount(
  locale: "en" | "pl" = "en",
  view: ConsoleView = { frozen: null, thisPageOnly: false },
) {
  return render(
    <TestIntlProvider locale={locale} messages={messagesForLocale(locale)}>
      <ConsoleViewContext.Provider value={view}>
        <SlotsTab />
      </ConsoleViewContext.Provider>
    </TestIntlProvider>,
  );
}

function seed(entries: DevtoolsEntry[]) {
  act(() => {
    devtoolsEntryStore.append(entries);
  });
}

function mountSlotElement(id: string): HTMLElement {
  const element = document.createElement("div");
  element.setAttribute("data-gato-slot", id);
  document.body.append(element);
  return element;
}

beforeEach(() => {
  nextSeq = 1;
  epochCounter += 1;
  act(() => {
    devtoolsEntryStore.reset(`slots-tab-epoch-${epochCounter}`);
    devtoolsEntryStore.clear();
  });
});

afterEach(() => {
  document
    .querySelectorAll("[data-gato-slot]")
    .forEach((element) => element.remove());
});

describe("SlotsTab", () => {
  it("shows slot and override entries of this page when the view is page-only", () => {
    seed([
      entry("slot", slotData("app.root", "admin.panel", "not-visible")),
      entry("override", {
        handle: "users.invite-dialog",
        source: "acme",
        outcome: "applied",
      }),
      entry("slot", slotData("other.slot", "x.y", null), "/elsewhere"),
      entry("command", { key: "uploads.delete" }),
    ]);

    mount("en", { frozen: null, thisPageOnly: true });

    expect(screen.getByText("app.root")).toBeInTheDocument();
    expect(screen.getByText("users.invite-dialog")).toBeInTheDocument();
    expect(screen.queryByText("other.slot")).not.toBeInTheDocument();
    expect(screen.queryByText("uploads.delete")).not.toBeInTheDocument();
  });

  it("shows entries of every page when the view is not page-only", () => {
    seed([
      entry("slot", slotData("app.root", "a.b", null)),
      entry("slot", slotData("other.slot", "x.y", null), "/elsewhere"),
    ]);

    mount();

    expect(screen.getByText("app.root")).toBeInTheDocument();
    expect(screen.getByText("other.slot")).toBeInTheDocument();
  });

  it("has no switch of its own", () => {
    mount("en", { frozen: null, thisPageOnly: true });

    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("This page only")).not.toBeInTheDocument();
    expect(screen.queryByText("This page only")).not.toBeInTheDocument();
  });

  it("shows the frozen entries while the view is paused", () => {
    const first = entry("slot", slotData("app.root", "a.b", null));
    seed([first]);
    mount("en", { frozen: [first], thisPageOnly: false });

    seed([entry("slot", slotData("late.slot", "x.y", null))]);

    expect(screen.getByText("app.root")).toBeInTheDocument();
    expect(screen.queryByText("late.slot")).not.toBeInTheDocument();
  });

  it("shows hidden reasons, the fallback and the applied source", () => {
    seed([
      entry("slot", slotData("app.root", "admin.panel", "not-visible")),
      entry("override", {
        handle: "users.invite-dialog",
        source: "acme",
        outcome: "fallback",
      }),
      entry("override", {
        handle: "users.edit-dialog",
        source: "acme",
        outcome: "applied",
      }),
    ]);

    mount();

    expect(screen.getByText("hidden: not-visible")).toBeInTheDocument();
    expect(screen.getByText("fell back to core")).toBeInTheDocument();
    expect(screen.getByText("applied: acme")).toBeInTheDocument();
  });

  it("renders in Polish", () => {
    seed([
      entry("override", {
        handle: "users.invite-dialog",
        source: "acme",
        outcome: "fallback",
      }),
    ]);

    mount("pl");

    expect(screen.getByLabelText("Tylko ta strona")).toBeInTheDocument();
    expect(screen.getByText("wrócono do rdzenia")).toBeInTheDocument();
  });

  it("shows a new entry as it arrives", () => {
    mount();
    expect(screen.queryByText("app.root")).not.toBeInTheDocument();

    seed([entry("slot", slotData("app.root", "a.b", null))]);

    expect(screen.getByText("app.root")).toBeInTheDocument();
  });

  it("outlines the slot area while a row is hovered and clears it after", () => {
    const element = mountSlotElement("app.root");
    seed([entry("slot", slotData("app.root", "a.b", null))]);
    mount();

    fireEvent.mouseEnter(screen.getByText("app.root"));
    expect(element.style.outline).toContain("dashed");

    fireEvent.mouseLeave(screen.getByText("app.root"));
    expect(element.style.outline).toBe("");
  });

  it("does not fail when the hovered slot has no element in the page", () => {
    seed([entry("slot", slotData("app.root", "a.b", null))]);
    mount();

    expect(() => {
      fireEvent.mouseEnter(screen.getByText("app.root"));
      fireEvent.mouseLeave(screen.getByText("app.root"));
    }).not.toThrow();
    expect(screen.getByText("app.root")).toBeInTheDocument();
  });

  it("does not outline anything for an override row", () => {
    const element = mountSlotElement("users.invite-dialog");
    seed([
      entry("override", {
        handle: "users.invite-dialog",
        source: null,
        outcome: "core",
      }),
    ]);
    mount();

    fireEvent.mouseEnter(screen.getByText("users.invite-dialog"));

    expect(element.style.outline).toBe("");
  });
});
