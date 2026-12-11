import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  commandData,
  entry,
  installTabEnvironment,
  mountTab,
} from "./tabs-core-kit";

const control = vi.hoisted(() => ({ fail: true }));

vi.mock("next/navigation", () => ({ usePathname: () => "/pl/dashboard" }));
vi.mock("../../../contracts/views/commands", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("../../../contracts/views/commands")>();
  return {
    ...original,
    commandRow: (...args: Parameters<typeof original.commandRow>) => {
      if (control.fail) {
        throw new Error("boom in commands");
      }
      return original.commandRow(...args);
    },
  };
});

installTabEnvironment();

describe("tab error boundary retry", () => {
  it("offers Try again and re-renders the tab", () => {
    control.fail = true;
    mountTab("commands", [entry("command", commandData())]);
    expect(screen.getByText("This tab failed to render")).toBeTruthy();

    control.fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(screen.queryByText("This tab failed to render")).toBeNull();
    expect(screen.getByRole("button", { name: /users\.invite/ })).toBeTruthy();
  });

  it("stays in the failure state while the tab still throws", () => {
    control.fail = true;
    mountTab("commands", [entry("command", commandData())]);

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(screen.getByText("This tab failed to render")).toBeTruthy();
    expect(screen.getByText(/boom in commands/)).toBeTruthy();
  });

  it("shows the Polish message and retry button", () => {
    control.fail = true;
    mountTab("commands", [entry("command", commandData())], { locale: "pl" });

    expect(
      screen.getByText("Ta karta nie mogła się wyrenderować"),
    ).toBeTruthy();
    control.fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Spróbuj ponownie" }));

    expect(screen.getByRole("button", { name: /users\.invite/ })).toBeTruthy();
  });
});
