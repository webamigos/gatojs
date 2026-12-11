import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  commandData,
  entry,
  installTabEnvironment,
  mountTab,
} from "./tabs-core-kit";

vi.mock("next/navigation", () => ({ usePathname: () => "/pl/dashboard" }));
vi.mock("../../../contracts/views/commands", () => ({
  commandRow: () => {
    throw new Error("boom in commands");
  },
  commandSteps: () => [],
}));

installTabEnvironment();

describe("tab error boundary", () => {
  it("shows the error of a throwing tab while other tabs still render", () => {
    mountTab("commands", [entry("command", commandData())]);

    expect(screen.getByText("This tab failed to render")).toBeTruthy();
    expect(screen.getByText(/boom in commands/)).toBeTruthy();
    expect(screen.getByRole("tab", { name: /Events/ })).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: /Events/ }));

    expect(screen.queryByText("This tab failed to render")).toBeNull();
    expect(screen.getByText("No events recorded")).toBeTruthy();
  });

  it("shows the boundary message in Polish", () => {
    mountTab("commands", [entry("command", commandData())], { locale: "pl" });

    expect(
      screen.getByText("Ta karta nie mogła się wyrenderować"),
    ).toBeTruthy();
  });
});
