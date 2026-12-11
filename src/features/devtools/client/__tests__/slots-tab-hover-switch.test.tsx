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

function slotEntry(slot: string): DevtoolsEntry {
  const seq = nextSeq++;
  return {
    seq,
    at: `2026-12-11T10:00:${String(seq).padStart(2, "0")}.000Z`,
    session: null,
    requestId: null,
    page: "/dashboard",
    kind: "slot",
    module: null,
    durationMs: null,
    data: { slot, contributions: [] },
  };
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
    devtoolsEntryStore.reset(`slots-hover-switch-epoch-${epochCounter}`);
    devtoolsEntryStore.clear();
  });
});

afterEach(() => {
  document
    .querySelectorAll("[data-gato-slot]")
    .forEach((element) => element.remove());
});

describe("SlotsTab hovering from one row to another", () => {
  it("outlines only the second slot when the first row is never left", () => {
    act(() => {
      devtoolsEntryStore.append([
        slotEntry("app.first"),
        slotEntry("app.second"),
      ]);
    });
    const first = mountSlotElement("app.first");
    const second = mountSlotElement("app.second");
    render(
      <TestIntlProvider locale="en" messages={messagesForLocale("en")}>
        <SlotsTab />
      </TestIntlProvider>,
    );

    fireEvent.mouseEnter(screen.getByText("app.first"));
    expect(first.style.outline).toBe("2px dashed #d97706");
    fireEvent.mouseEnter(screen.getByText("app.second"));

    expect(first.style.outline).toBe("");
    expect(second.style.outline).toBe("2px dashed #d97706");
  });
});
