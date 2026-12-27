import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { eventSubscribers } from "../../../contracts/views/events";
import { entry, installTabEnvironment, mountTab } from "./tabs-core-kit";

vi.mock("next/navigation", () => ({ usePathname: () => "/pl/dashboard" }));

installTabEnvironment();

const invited = () =>
  entry("event", {
    id: "0190a000-0000-7000-8000-000000000001",
    name: "users.invited",
    organizationId: "org-1",
    actorUserId: "user-1",
    serviceMode: false,
    impersonatedBy: null,
    payload: {},
    depth: 0,
    rejected: null,
    subscribers: [
      {
        id: "webhooks.send",
        module: "webhooks",
        durationMs: 2,
        outcome: "queued",
        job: "webhooks.fan-out",
      },
      { id: "audit.log", module: "audit-logs", durationMs: 1, outcome: "ok" },
    ],
  });

describe("a queued subscriber", () => {
  it("has the name of its job, and another one has none", () => {
    expect(eventSubscribers(invited()).map(({ job }) => job)).toEqual([
      "webhooks.fan-out",
      null,
    ]);
  });

  it("has no job when the entry holds something else than a name", () => {
    const event = invited();
    const data = event.data as { subscribers: Record<string, unknown>[] };
    data.subscribers[0].job = { name: "x" };

    expect(eventSubscribers(event)[0]?.job).toBeNull();
  });

  it("shows the job in the details of the event", () => {
    mountTab("events", [invited()]);

    fireEvent.click(screen.getByRole("button", { name: /users\.invited/ }));

    const items = screen.getAllByRole("listitem");
    const queued = items.find((item) =>
      item.textContent?.includes("webhooks.send"),
    ) as HTMLElement;
    expect(within(queued).getByText("webhooks.fan-out")).toBeInTheDocument();
    expect(within(queued).getByText("queued")).toBeInTheDocument();
  });
});
