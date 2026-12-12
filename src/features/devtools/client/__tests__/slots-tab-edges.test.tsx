import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import { TestIntlProvider } from "@/test/intl";
import { devtoolsEntryStore } from "../entry-store-instance";
import { messagesForLocale } from "../messages";
import { SlotsTab } from "../tabs/slots";

vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard" }));

let nextSeq = 1;
let epochCounter = 0;

function entry(kind: string, data: unknown): DevtoolsEntry {
  const seq = nextSeq++;
  return {
    seq,
    at: `2026-12-11T10:00:${String(seq).padStart(2, "0")}.000Z`,
    session: null,
    requestId: null,
    page: "/dashboard",
    kind,
    module: null,
    durationMs: null,
    data,
  };
}

function mount(locale: "en" | "pl" = "en") {
  return render(
    <TestIntlProvider locale={locale} messages={messagesForLocale(locale)}>
      <SlotsTab />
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

const emptySlot = () => entry("slot", { slot: "app.root", contributions: [] });

beforeEach(() => {
  nextSeq = 1;
  epochCounter += 1;
  act(() => {
    devtoolsEntryStore.reset(`slots-edges-epoch-${epochCounter}`);
    devtoolsEntryStore.clear();
  });
});

afterEach(() => {
  document.body.querySelectorAll("[data-gato-slot]").forEach((element) => {
    element.remove();
  });
});

describe("SlotsTab edges", () => {
  it("shows the empty state when nothing was recorded", () => {
    mount();

    expect(
      screen.getByText("No slots or overrides recorded yet."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("listitem")).not.toBeInTheDocument();
  });

  it("shows the empty state in Polish", () => {
    mount("pl");

    expect(
      screen.getByText("Nie zarejestrowano jeszcze slotów ani nadpisań."),
    ).toBeInTheDocument();
  });

  it("hides the empty state once a row exists", () => {
    seed([emptySlot()]);

    mount();

    expect(
      screen.queryByText("No slots or overrides recorded yet."),
    ).not.toBeInTheDocument();
  });

  it("leaving a row that was never entered does not throw", () => {
    seed([emptySlot()]);
    mount();

    expect(() =>
      fireEvent.mouseLeave(screen.getByText("app.root")),
    ).not.toThrow();
  });

  it("removes the outline when the tab unmounts while a row is hovered", () => {
    const element = mountSlotElement("app.root");
    seed([emptySlot()]);
    const { unmount } = mount();
    fireEvent.mouseEnter(screen.getByText("app.root"));
    expect(element.style.outline).toContain("dashed");

    unmount();

    expect(element.style.outline).toBe("");
  });

  it("moves the outline from one row to the next", () => {
    const first = mountSlotElement("app.root");
    const second = mountSlotElement("app.header");
    seed([
      emptySlot(),
      entry("slot", { slot: "app.header", contributions: [] }),
    ]);
    mount();

    fireEvent.mouseEnter(screen.getByText("app.root"));
    fireEvent.mouseLeave(screen.getByText("app.root"));
    fireEvent.mouseEnter(screen.getByText("app.header"));

    expect(first.style.outline).toBe("");
    expect(second.style.outline).toContain("dashed");
  });

  it("does not outline anything for an override whose handle matches a wrapper", () => {
    const element = mountSlotElement("users.invite-dialog");
    seed([
      entry("override", {
        handle: "users.invite-dialog",
        source: "acme",
        outcome: "applied",
      }),
    ]);
    mount();

    fireEvent.mouseEnter(screen.getByText("users.invite-dialog"));
    fireEvent.mouseLeave(screen.getByText("users.invite-dialog"));

    expect(element.style.outline).toBe("");
  });

  it("renders no nested list for a slot without contributions", () => {
    seed([
      emptySlot(),
      entry("override", {
        handle: "users.invite-dialog",
        source: null,
        outcome: "core",
      }),
    ]);

    mount();

    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getAllByRole("list")).toHaveLength(1);
  });

  it("renders a nested list for a slot with contributions", () => {
    seed([
      entry("slot", {
        slot: "app.root",
        contributions: [{ id: "a.b", rendered: true, reason: null }],
      }),
    ]);

    mount();

    expect(screen.getAllByRole("list")).toHaveLength(2);
    expect(screen.getByText("a.b")).toBeInTheDocument();
    expect(screen.getByText("rendered")).toBeInTheDocument();
  });

  it("labels slot and override rows in English", () => {
    seed([
      emptySlot(),
      entry("override", {
        handle: "users.invite-dialog",
        source: null,
        outcome: "core",
      }),
    ]);

    mount();

    expect(screen.getByText("Slot")).toBeInTheDocument();
    expect(screen.getByText("Override")).toBeInTheDocument();
  });

  it("labels slot and override rows in Polish", () => {
    seed([
      emptySlot(),
      entry("override", {
        handle: "users.invite-dialog",
        source: null,
        outcome: "core",
      }),
    ]);

    mount("pl");

    expect(screen.getByText("Slot")).toBeInTheDocument();
    expect(screen.getByText("Nadpisanie")).toBeInTheDocument();
  });
});
