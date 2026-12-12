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

const PREVIEW =
  '{"slot":"users.table.actions","contributions":[{"id":"legal.banner"';

const truncated = {
  truncated: true,
  bytes: 40_000,
  preview: PREVIEW,
};

describe("SlotsTab with truncated entries", () => {
  it("shows a truncated slot entry as one row with the truncated text and its preview", () => {
    seed(entry("slot", truncated));

    expect(() => mount()).not.toThrow();

    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByText("truncated")).toBeInTheDocument();
    expect(screen.getByText(PREVIEW)).toBeInTheDocument();
    expect(
      screen.queryByText("No slots or overrides recorded yet."),
    ).not.toBeInTheDocument();
  });

  it("shows a truncated override entry as one row too", () => {
    seed(entry("override", truncated));

    expect(() => mount()).not.toThrow();

    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByText("truncated")).toBeInTheDocument();
    expect(screen.getByText(PREVIEW)).toBeInTheDocument();
  });

  it("shows the valid entries next to the truncated ones", () => {
    seed(
      entry("slot", truncated),
      entry("slot", {
        slot: "app.root",
        contributions: [{ id: "legal.banner", rendered: true, reason: null }],
      }),
    );

    mount();

    expect(screen.getByText("app.root")).toBeInTheDocument();
    expect(screen.getByText("legal.banner")).toBeInTheDocument();
    expect(screen.getByText("truncated")).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
  });

  it("shows the truncated text in Polish", () => {
    seed(entry("slot", truncated));

    expect(() => mount("pl")).not.toThrow();

    expect(screen.getByText("ucięty")).toBeInTheDocument();
    expect(screen.getByText(PREVIEW)).toBeInTheDocument();
    expect(
      screen.queryByText("Nie zarejestrowano jeszcze slotów ani nadpisań."),
    ).not.toBeInTheDocument();
  });
});

describe("SlotsTab dedupes repeated renders", () => {
  it("shows one row for a slot rendered three times in one request", () => {
    const render3 = () =>
      entry("slot", {
        slot: "users.table.actions",
        contributions: [{ id: "legal.banner", rendered: true, reason: null }],
      });
    seed(
      { ...render3(), requestId: "r1" },
      { ...render3(), requestId: "r1" },
      { ...render3(), requestId: "r1" },
    );

    mount();

    expect(screen.getAllByText("users.table.actions")).toHaveLength(1);
  });
});
