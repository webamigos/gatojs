import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import { TestIntlProvider } from "@/test/intl";
import { ConsoleViewContext } from "../console-view-context";
import { devtoolsEntryStore } from "../entry-store-instance";
import { messagesForLocale } from "../messages";
import { SlotsTab } from "../tabs/slots";

vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard" }));

let seq = 0;
let epoch = 0;

function entry(kind: string, data: unknown): DevtoolsEntry {
  seq += 1;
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

function seed(...entries: DevtoolsEntry[]) {
  act(() => {
    devtoolsEntryStore.append(entries);
  });
}

function mount(locale: "en" | "pl" = "en") {
  return render(
    <TestIntlProvider locale={locale} messages={messagesForLocale(locale)}>
      <ConsoleViewContext.Provider
        value={{ frozen: null, thisPageOnly: false }}
      >
        <SlotsTab />
      </ConsoleViewContext.Provider>
    </TestIntlProvider>,
  );
}

beforeEach(() => {
  seq = 0;
  epoch += 1;
  act(() => {
    devtoolsEntryStore.reset(`slots-truncated-${epoch}`);
    devtoolsEntryStore.clear();
  });
});

describe("SlotsTab with truncated entries", () => {
  it("skips a slot entry whose data was truncated to a string", () => {
    seed(entry("slot", "[TRUNCATED]"));

    expect(() => mount()).not.toThrow();

    expect(
      screen.getByText("No slots or overrides recorded yet."),
    ).toBeInTheDocument();
  });

  it("skips a truncated override entry", () => {
    seed(entry("override", "[TRUNCATED]"));

    expect(() => mount()).not.toThrow();

    expect(
      screen.getByText("No slots or overrides recorded yet."),
    ).toBeInTheDocument();
  });

  it("still shows the valid entries next to a truncated one", () => {
    seed(
      entry("slot", "[TRUNCATED]"),
      entry("slot", {
        slot: "app.root",
        contributions: [{ id: "legal.banner", rendered: true, reason: null }],
      }),
      entry("override", "[TRUNCATED]"),
    );

    mount();

    expect(screen.getByText("app.root")).toBeInTheDocument();
    expect(screen.getByText("legal.banner")).toBeInTheDocument();
    expect(
      screen.queryByText("No slots or overrides recorded yet."),
    ).not.toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });

  it("skips a truncated entry in Polish too", () => {
    seed(entry("slot", "[TRUNCATED]"));

    expect(() => mount("pl")).not.toThrow();

    expect(
      screen.getByText("Nie zarejestrowano jeszcze slotów ani nadpisań."),
    ).toBeInTheDocument();
  });
});
