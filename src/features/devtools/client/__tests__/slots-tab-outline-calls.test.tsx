import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import { TestIntlProvider } from "@/test/intl";
import { devtoolsEntryStore } from "../entry-store-instance";
import { messagesForLocale } from "../messages";
import { SlotsTab } from "../tabs/slots";

const outlineSpy = vi.hoisted(() => vi.fn());

vi.mock("../outline", async (importOriginal) => {
  const original = await importOriginal<typeof import("../outline")>();
  return {
    outlineSlot: (slotId: string) => {
      outlineSpy(slotId);
      return original.outlineSlot(slotId);
    },
  };
});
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

const rowOf = (title: string) => {
  const row = screen.getByText(title).closest("li");
  if (row === null) {
    throw new Error(`no row for ${title}`);
  }
  return row;
};

const slotEntry = () => entry("slot", { slot: "app.root", contributions: [] });
const overrideEntry = (outcome: "core" | "applied") =>
  entry("override", {
    handle: "users.invite-dialog",
    source: "acme",
    outcome,
  });

beforeEach(() => {
  outlineSpy.mockClear();
  nextSeq = 1;
  epochCounter += 1;
  act(() => {
    devtoolsEntryStore.reset(`outline-calls-epoch-${epochCounter}`);
    devtoolsEntryStore.clear();
  });
});

describe("SlotsTab outline calls", () => {
  it("never asks for an outline when an override row is hovered", () => {
    seed([overrideEntry("applied")]);
    mount();

    fireEvent.mouseEnter(screen.getByText("users.invite-dialog"));
    fireEvent.mouseLeave(screen.getByText("users.invite-dialog"));

    expect(outlineSpy).not.toHaveBeenCalled();
  });

  it("asks for the outline of the slot id when a slot row is hovered", () => {
    seed([slotEntry()]);
    mount();

    fireEvent.mouseEnter(screen.getByText("app.root"));

    expect(outlineSpy).toHaveBeenCalledTimes(1);
    expect(outlineSpy).toHaveBeenCalledWith("app.root");
  });

  it("labels each row with its kind next to it in English", () => {
    seed([slotEntry(), overrideEntry("core")]);

    mount();

    expect(within(rowOf("app.root")).getByText("Slot")).toBeInTheDocument();
    expect(
      within(rowOf("app.root")).queryByText("Override"),
    ).not.toBeInTheDocument();
    expect(
      within(rowOf("users.invite-dialog")).getByText("Override"),
    ).toBeInTheDocument();
    expect(
      within(rowOf("users.invite-dialog")).queryByText("Slot"),
    ).not.toBeInTheDocument();
  });

  it("labels each row with its kind next to it in Polish", () => {
    seed([slotEntry(), overrideEntry("core")]);

    mount("pl");

    expect(within(rowOf("app.root")).getByText("Slot")).toBeInTheDocument();
    expect(
      within(rowOf("users.invite-dialog")).getByText("Nadpisanie"),
    ).toBeInTheDocument();
    expect(
      within(rowOf("users.invite-dialog")).queryByText("Slot"),
    ).not.toBeInTheDocument();
  });

  it("renders no status text for a row with no status", () => {
    seed([slotEntry()]);

    mount();

    expect(rowOf("app.root").textContent).toBe("app.rootSlot");
  });

  it("renders the status next to a row that has one", () => {
    seed([overrideEntry("core")]);

    mount();

    expect(rowOf("users.invite-dialog").textContent).toBe(
      "users.invite-dialogOverridecore",
    );
  });

  it("has no empty element in a row that has no status", () => {
    seed([slotEntry()]);

    mount();

    const emptyElements = Array.from(
      rowOf("app.root").querySelectorAll("*"),
    ).filter((element) => element.textContent === "");
    expect(emptyElements).toHaveLength(0);
    expect(rowOf("app.root").querySelectorAll("span")).toHaveLength(2);
  });

  it("has one more element in a row that has a status", () => {
    seed([overrideEntry("core")]);

    mount();

    expect(rowOf("users.invite-dialog").querySelectorAll("span")).toHaveLength(
      3,
    );
  });

  it("leaving a row twice after one hover does not throw", () => {
    seed([slotEntry()]);
    mount();

    fireEvent.mouseEnter(screen.getByText("app.root"));
    fireEvent.mouseLeave(screen.getByText("app.root"));

    expect(() =>
      fireEvent.mouseLeave(screen.getByText("app.root")),
    ).not.toThrow();
  });
});
