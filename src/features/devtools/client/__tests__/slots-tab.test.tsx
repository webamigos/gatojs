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
  it("shows slot and override entries of this page by default", () => {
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

    mount();

    expect(screen.getByText("app.root")).toBeInTheDocument();
    expect(screen.getByText("users.invite-dialog")).toBeInTheDocument();
    expect(screen.queryByText("other.slot")).not.toBeInTheDocument();
    expect(screen.queryByText("uploads.delete")).not.toBeInTheDocument();
  });

  it("shows entries of every page once this page only is switched off", () => {
    seed([
      entry("slot", slotData("app.root", "a.b", null)),
      entry("slot", slotData("other.slot", "x.y", null), "/elsewhere"),
    ]);
    mount();

    fireEvent.click(screen.getByLabelText("This page only"));

    expect(screen.getByText("app.root")).toBeInTheDocument();
    expect(screen.getByText("other.slot")).toBeInTheDocument();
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
