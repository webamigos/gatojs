import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("@/shared/lib/prisma", async () => {
  const { memoryPrisma } =
    await import("@/features/webhooks/__tests__/memory-prisma-fixture");
  return { prisma: memoryPrisma };
});
vi.mock("@/server-registry.generated", async () => {
  const { deliveryRegistry, setUnitEnv } =
    await import("@/features/webhooks/__tests__/delivery-registry-fixture");
  setUnitEnv();
  return deliveryRegistry();
});
vi.mock("@/shared/lib/auth", async () => {
  const { currentSession } =
    await import("@/features/webhooks/__tests__/webhooks-world-fixture");
  return { auth: { api: { getSession: async () => currentSession.value } } };
});
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock(
  "next/navigation",
  async () =>
    (
      await import("@/features/webhooks/components/__tests__/webhooks-pages-fixture")
    ).navigation,
);
vi.mock(
  "next-intl/server",
  async () =>
    (
      await import("@/features/webhooks/components/__tests__/webhooks-pages-fixture")
    ).intlServer,
);
vi.mock(
  "@/i18n/routing",
  async () =>
    (
      await import("@/features/webhooks/components/__tests__/webhooks-pages-fixture")
    ).pageRouting,
);
vi.mock(
  "sonner",
  async () =>
    (
      await import("@/features/webhooks/components/__tests__/webhooks-ui-fixture")
    ).sonner,
);
vi.mock(
  "@/features/webhooks/services/commands/endpoint-commands",
  async () =>
    (
      await import("@/features/webhooks/components/__tests__/webhooks-ui-fixture")
    ).endpointCommands,
);
vi.mock(
  "@/features/webhooks/services/commands/delivery-commands",
  async () =>
    (
      await import("@/features/webhooks/components/__tests__/webhooks-ui-fixture")
    ).deliveryCommands,
);

import { resetMemoryPrisma } from "@/features/webhooks/__tests__/memory-prisma-fixture";
import {
  currentSession,
  seedWorld,
  signInAs,
  type World,
} from "@/features/webhooks/__tests__/webhooks-world-fixture";
import { seedPageEndpoint } from "@/features/webhooks/components/__tests__/webhooks-pages-fixture";
import {
  IMPERSONATION_HINT,
  renderInWebhooksApp,
  resetWebhooksUi,
} from "@/features/webhooks/components/__tests__/webhooks-ui-fixture";
import WebhooksPage from "../page";

const ENDPOINT_A = "0190a000-0000-7000-8000-00000000e001";
const ENDPOINT_B = "0190a000-0000-7000-8000-00000000e002";

let world: World;

const page = () => WebhooksPage({ params: Promise.resolve({ locale: "en" }) });

async function openPage() {
  renderInWebhooksApp(await page());
}

beforeEach(async () => {
  resetWebhooksUi();
  resetMemoryPrisma();
  currentSession.value = null;
  world = await seedWorld();
});

describe("/webhooks", () => {
  it.each(["alice", "adam"] as const)(
    "shows an empty list to %s, who may manage webhooks",
    async (name) => {
      await signInAs(world[name], world.orgA);

      await openPage();

      expect(screen.getByText("No endpoints yet.")).toBeVisible();
      expect(
        screen.getByRole("button", { name: "Add endpoint" }),
      ).toBeEnabled();
    },
  );

  it("does not exist for a member", async () => {
    await signInAs(world.carol, world.orgA);

    await expect(page()).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("sends a visitor without a session to the sign-in page", async () => {
    await expect(page()).rejects.toThrow("NEXT_REDIRECT /sign-in");
  });

  it("sends a user of another organization away", async () => {
    await signInAs(world.bob, world.orgA);

    await expect(page()).rejects.toThrow("NEXT_REDIRECT /no-organization");
  });

  it("lists only the endpoints of the active organization", async () => {
    await seedPageEndpoint(world.orgA.id, ENDPOINT_A, "ERP of A");
    await seedPageEndpoint(world.orgB.id, ENDPOINT_B, "CRM of B");
    await signInAs(world.alice, world.orgA);

    await openPage();

    expect(screen.getByRole("link", { name: "ERP of A" })).toHaveAttribute(
      "href",
      "/webhooks/0190a000-0000-7000-8000-00000000e001",
    );
    expect(screen.queryByText("CRM of B")).not.toBeInTheDocument();
  });

  it("offers the events of the catalog that can be sent, with descriptions", async () => {
    const user = userEvent.setup();
    await signInAs(world.alice, world.orgA);
    await openPage();

    await user.click(screen.getByRole("button", { name: "Add endpoint" }));
    const dialog = within(await screen.findByRole("dialog"));
    const users = within(dialog.getByRole("group", { name: "users" }));

    expect(
      users.getByRole("checkbox", { name: /^users\.invited/ }),
    ).toBeVisible();
    expect(
      users.getByText("A user was invited to the organization by email"),
    ).toBeVisible();
    expect(
      dialog.getByRole("checkbox", { name: /^organizations\.member-added/ }),
    ).toBeVisible();
    expect(
      dialog.queryByRole("checkbox", { name: /^users\.banned/ }),
    ).not.toBeInTheDocument();
    expect(
      dialog.queryByRole("checkbox", { name: /^auth\.signed-up/ }),
    ).not.toBeInTheDocument();
  });

  it("knows that the session is impersonated", async () => {
    await signInAs(world.alice, world.orgA, {
      impersonatedBy: world.superadmin.id,
    });

    await openPage();

    expect(screen.getByRole("button", { name: "Add endpoint" })).toBeDisabled();
    expect(screen.getByText(IMPERSONATION_HINT)).toBeVisible();
  });
});
