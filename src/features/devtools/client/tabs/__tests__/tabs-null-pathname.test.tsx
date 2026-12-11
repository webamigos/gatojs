import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  commandData,
  entry,
  installTabEnvironment,
  mountTab,
} from "./tabs-core-kit";

vi.mock("next/navigation", () => ({ usePathname: () => null }));

installTabEnvironment();

const failed = (key: string, page: string) =>
  entry(
    "command",
    commandData({ key, success: false, code: "a.b", error: "e" }),
    { page },
  );

describe("tab error badge without a known pathname", () => {
  it("treats the page as the root when this page only is on", () => {
    mountTab("commands", [failed("a.root", "/"), failed("b.files", "/files")], {
      settings: { thisPageOnly: true },
    });

    expect(screen.getByRole("tab", { name: /Commands/ }).textContent).toBe(
      "Commands1",
    );
  });
});
