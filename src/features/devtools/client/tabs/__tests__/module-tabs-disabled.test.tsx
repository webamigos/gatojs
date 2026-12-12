import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { installTabEnvironment, mountTab } from "./tabs-core-kit";

vi.mock("next/navigation", () => ({ usePathname: () => "/pl/dashboard" }));
vi.mock("@/devtools.generated", async () => {
  const { enabledModuleEntries } =
    await import("@/shared/lib/modules/gato-config");
  const loaded = () => Promise.resolve({ default: () => null });
  return {
    moduleDevtoolsTabs: enabledModuleEntries(
      [
        {
          module: "jobs",
          value: [
            {
              id: "jobs.queues",
              priority: 50,
              label: "Queues",
              kinds: ["jobs.enqueue"],
              component: loaded,
            },
          ],
        },
        {
          module: "mail",
          value: [
            {
              id: "mail.outbox",
              priority: 60,
              label: "Outbox",
              kinds: ["mail.send"],
              component: loaded,
            },
          ],
        },
      ],
      { modules: { mail: { enabled: false } } },
    ),
  };
});

installTabEnvironment();

describe("module tabs of disabled modules", () => {
  it("shows the tabs of enabled modules and none of a disabled module", () => {
    mountTab("commands", []);

    expect(screen.getByRole("tab", { name: "Queues" })).toBeTruthy();
    expect(screen.queryByRole("tab", { name: "Outbox" })).toBeNull();
  });
});
