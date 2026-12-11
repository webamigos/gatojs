import { act, render, screen, within } from "@testing-library/react";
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

const slotEntry = (slot: string) => entry("slot", { slot, contributions: [] });
const overrideEntry = () =>
  entry("override", {
    handle: "users.invite-dialog",
    source: null,
    outcome: "core",
  });

function mount() {
  return render(
    <TestIntlProvider locale="en" messages={messagesForLocale("en")}>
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

const rowButton = (title: string) => {
  const row = screen.getByText(title).closest("li");
  if (row === null) {
    throw new Error(`no row for ${title}`);
  }
  return within(row).getByRole("button");
};

beforeEach(() => {
  nextSeq = 1;
  epochCounter += 1;
  act(() => {
    devtoolsEntryStore.reset(`slots-keyboard-epoch-${epochCounter}`);
    devtoolsEntryStore.clear();
  });
});

afterEach(() => {
  document.body.querySelectorAll("[data-gato-slot]").forEach((element) => {
    element.remove();
  });
});

describe("SlotsTab keyboard access", () => {
  it("makes every row a single focusable button", () => {
    seed([slotEntry("app.root"), overrideEntry()]);

    mount();

    expect(screen.getAllByRole("button")).toHaveLength(2);
    const button = rowButton("app.root");
    act(() => button.focus());
    expect(document.activeElement).toBe(button);
    expect(button.tabIndex).toBeGreaterThanOrEqual(0);
  });

  it("outlines the slot area on focus and clears it on blur", () => {
    const element = mountSlotElement("app.root");
    seed([slotEntry("app.root")]);
    mount();
    const button = rowButton("app.root");

    act(() => button.focus());
    expect(element.style.outline).toContain("dashed");

    act(() => button.blur());
    expect(element.style.outline).toBe("");
  });

  it("moves the outline when focus moves to another row", () => {
    const first = mountSlotElement("app.root");
    const second = mountSlotElement("app.header");
    seed([slotEntry("app.root"), slotEntry("app.header")]);
    mount();

    act(() => rowButton("app.root").focus());
    act(() => rowButton("app.header").focus());

    expect(first.style.outline).toBe("");
    expect(second.style.outline).toContain("dashed");
  });

  it("outlines nothing when an override row is focused", () => {
    const element = mountSlotElement("users.invite-dialog");
    seed([overrideEntry()]);
    mount();

    act(() => rowButton("users.invite-dialog").focus());

    expect(element.style.outline).toBe("");
  });

  it("clears the outline when the tab unmounts while a row is focused", () => {
    const element = mountSlotElement("app.root");
    seed([slotEntry("app.root")]);
    const { unmount } = mount();
    act(() => rowButton("app.root").focus());
    expect(element.style.outline).toContain("dashed");

    unmount();

    expect(element.style.outline).toBe("");
  });
});
