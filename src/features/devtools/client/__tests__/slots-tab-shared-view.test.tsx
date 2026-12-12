import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import { DevConsole } from "../dev-console";
import { devtoolsEntryStore } from "../entry-store-instance";
import { installConsoleEnvironment, seedSettings } from "./console-test-kit";

vi.mock("next/navigation", () => ({ usePathname: () => "/en/dashboard" }));

installConsoleEnvironment();

let nextSeq = 1;
let epochCounter = 0;

function slotEntry(slot: string, page: string): DevtoolsEntry {
  const seq = nextSeq++;
  return {
    seq,
    at: `2026-12-11T10:00:${String(seq).padStart(2, "0")}.000Z`,
    session: "s1",
    requestId: null,
    page,
    kind: "slot",
    module: null,
    durationMs: null,
    data: { slot, contributions: [] },
  };
}

const append = (...entries: DevtoolsEntry[]) =>
  act(() => devtoolsEntryStore.append(entries));

beforeEach(() => {
  nextSeq = 1;
  epochCounter += 1;
  devtoolsEntryStore.reset(`shared-view-epoch-${epochCounter}`);
  devtoolsEntryStore.clear();
  const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetchMock);
  Object.defineProperty(window, "fetch", {
    configurable: true,
    writable: true,
    value: fetchMock,
  });
  seedSettings({ open: true, height: 300, activeTab: "slots" });
});

describe("Slots tab inside the console", () => {
  it("has exactly one this page only control, the header one", () => {
    render(<DevConsole targetEnv="local" locale="en" />);

    expect(screen.getAllByLabelText("This page only")).toHaveLength(1);
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "This page only" }),
    ).toBeInTheDocument();
  });

  it("filters slot entries with the header this page only toggle", () => {
    render(<DevConsole targetEnv="local" locale="en" />);
    append(
      slotEntry("here.slot", "/en/dashboard"),
      slotEntry("there.slot", "/en/account"),
    );
    expect(screen.getByText("here.slot")).toBeInTheDocument();
    expect(screen.getByText("there.slot")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "This page only" }));

    expect(screen.getByText("here.slot")).toBeInTheDocument();
    expect(screen.queryByText("there.slot")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "This page only" }));

    expect(screen.getByText("there.slot")).toBeInTheDocument();
  });

  it("freezes slot entries while the header pause is on", () => {
    render(<DevConsole targetEnv="local" locale="en" />);
    append(slotEntry("first.slot", "/en/dashboard"));

    fireEvent.click(screen.getByRole("button", { name: "Pause view" }));
    append(slotEntry("late.slot", "/en/dashboard"));

    expect(screen.getByText("first.slot")).toBeInTheDocument();
    expect(screen.queryByText("late.slot")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Resume view" }));

    expect(screen.getByText("late.slot")).toBeInTheDocument();
  });
});
