import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  entry,
  installTabEnvironment,
  mountTab,
} from "../tabs/__tests__/tabs-core-kit";

vi.mock("next/navigation", () => ({ usePathname: () => "/pl/dashboard" }));

installTabEnvironment();

const request = (status: number) =>
  entry("request", {
    method: "GET",
    path: "/api/items",
    route: null,
    status,
    type: "other",
    actionId: null,
  });

describe("the Requests tab in the strip", () => {
  it("names the count of failed answers", () => {
    mountTab("commands", [request(500), request(404), request(200)]);

    expect(
      screen.getByRole("tab", { name: "Requests, 1 error" }),
    ).toBeInTheDocument();
  });

  it("has no count for a 404", () => {
    mountTab("commands", [request(404)]);

    expect(screen.getByRole("tab", { name: "Requests" })).toBeInTheDocument();
  });
});
