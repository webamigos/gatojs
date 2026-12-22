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

import { prisma } from "@/shared/lib/prisma";
import { memoryHarness } from "@/features/webhooks/__tests__/memory-prisma-fixture";
import {
  currentSession,
  seedWorld,
  signInAs,
  type World,
} from "@/features/webhooks/__tests__/webhooks-world-fixture";
import { seedPageEndpoint } from "@/features/webhooks/components/__tests__/webhooks-pages-fixture";
import {
  renderInWebhooksApp,
  resetWebhooksUi,
  ROTATE_BLOCKED_HINT,
} from "@/features/webhooks/components/__tests__/webhooks-ui-fixture";
import WebhookEndpointPage from "../page";

const ENDPOINT_A = "0190a000-0000-7000-8000-00000000e001";
const ENDPOINT_B = "0190a000-0000-7000-8000-00000000e002";
const OTHER_ENDPOINT_A = "0190a000-0000-7000-8000-00000000e003";
const DELIVERY = "0190a000-0000-7000-8000-00000000d001";

let world: World;

const page = (id: string) =>
  WebhookEndpointPage({ params: Promise.resolve({ locale: "en", id }) });

async function openPage(id = ENDPOINT_A) {
  renderInWebhooksApp(await page(id));
}

async function seedDelivery(fields: {
  id?: string;
  endpointId?: string;
  lastStatusCode: number;
  createdAt?: Date;
}) {
  await prisma.webhookDelivery.create({
    data: {
      organizationId: world.orgA.id,
      endpointId: ENDPOINT_A,
      status: "failed",
      attempts: 1,
      createdAt: new Date("2026-12-19T10:00:00.000Z"),
      ...fields,
    },
  });
}

beforeEach(async () => {
  resetWebhooksUi();
  await memoryHarness.reset();
  currentSession.value = null;
  world = await seedWorld();
  await seedPageEndpoint(world.orgA.id, ENDPOINT_A, "ERP of A");
  await seedPageEndpoint(world.orgA.id, OTHER_ENDPOINT_A, "Second of A");
  await seedPageEndpoint(world.orgB.id, ENDPOINT_B, "CRM of B");
});

describe("/webhooks/<id>", () => {
  it("shows an endpoint of the active organization", async () => {
    await signInAs(world.alice, world.orgA);

    await openPage();

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "ERP of A",
    );
    expect(screen.getByText("No deliveries yet.")).toBeVisible();
  });

  it.each([
    ["an endpoint of another organization", ENDPOINT_B],
    ["an unknown id", "0190a000-0000-7000-8000-00000000efff"],
    ["a value that is not a UUID", "not-a-uuid"],
  ])("does not exist for %s", async (_name, id) => {
    await signInAs(world.alice, world.orgA);

    await expect(page(id)).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("does not exist for a member", async () => {
    await signInAs(world.carol, world.orgA);

    await expect(page(ENDPOINT_A)).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("sends a visitor without a session to the sign-in page", async () => {
    await expect(page(ENDPOINT_A)).rejects.toThrow("NEXT_REDIRECT /sign-in");
  });

  it("shows only the deliveries of this endpoint", async () => {
    await seedDelivery({ lastStatusCode: 418 });
    await seedDelivery({ endpointId: OTHER_ENDPOINT_A, lastStatusCode: 451 });
    await signInAs(world.alice, world.orgA);

    await openPage();

    expect(screen.getByRole("cell", { name: "418" })).toBeVisible();
    expect(screen.queryByText("451")).not.toBeInTheDocument();
  });

  it("loads the page after the newest 50 deliveries", async () => {
    await seedDelivery({
      lastStatusCode: 418,
      createdAt: new Date("2026-12-01T10:00:00.000Z"),
    });
    for (let index = 0; index < 50; index += 1) {
      await seedDelivery({ lastStatusCode: 503 });
    }
    const user = userEvent.setup();
    await signInAs(world.alice, world.orgA);
    await openPage();
    expect(screen.getAllByRole("cell", { name: "503" })).toHaveLength(50);
    expect(screen.queryByText("418")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Load older" }));

    expect(await screen.findByRole("cell", { name: "418" })).toBeVisible();
    expect(screen.getAllByRole("cell", { name: "503" })).toHaveLength(50);
    expect(
      screen.queryByRole("button", { name: "Load older" }),
    ).not.toBeInTheDocument();
  });

  it("reads the attempts of a delivery when its details are opened", async () => {
    await seedDelivery({ id: DELIVERY, lastStatusCode: 503 });
    await prisma.webhookAttempt.create({
      data: {
        organizationId: world.orgA.id,
        deliveryId: DELIVERY,
        number: 1,
        startedAt: new Date("2026-12-19T10:00:05.000Z"),
        durationMs: 123,
        statusCode: 503,
        error: "http-status",
        responseSnippet: "down for maintenance",
      },
    });
    const user = userEvent.setup();
    await signInAs(world.alice, world.orgA);
    await openPage();

    await user.click(screen.getByRole("button", { name: "Details" }));

    const dialog = within(await screen.findByRole("dialog"));
    expect(await dialog.findByText("down for maintenance")).toBeVisible();
    expect(dialog.getByText("123 ms")).toBeVisible();
  });

  it("shows the newest attempt of a delivery first", async () => {
    await seedDelivery({ id: DELIVERY, lastStatusCode: 503 });
    const attempt = {
      organizationId: world.orgA.id,
      deliveryId: DELIVERY,
      durationMs: 123,
      statusCode: 503,
      error: "http-status",
    };
    await prisma.webhookAttempt.createMany({
      data: [
        {
          ...attempt,
          number: 1,
          startedAt: new Date("2026-12-19T10:00:05.000Z"),
        },
        {
          ...attempt,
          number: 2,
          startedAt: new Date("2026-12-19T10:05:05.000Z"),
        },
      ],
    });
    const user = userEvent.setup();
    await signInAs(world.alice, world.orgA);
    await openPage();

    await user.click(screen.getByRole("button", { name: "Details" }));

    const dialog = within(await screen.findByRole("dialog"));
    const attempts = await dialog.findAllByText(/^Attempt \d+$/);
    expect(attempts.map((heading) => heading.textContent)).toEqual([
      "Attempt 2",
      "Attempt 1",
    ]);
  });

  it("offers the events of the catalog in the edit form", async () => {
    const user = userEvent.setup();
    await signInAs(world.alice, world.orgA);
    await openPage();

    await user.click(screen.getByRole("button", { name: "Edit" }));

    const dialog = within(await screen.findByRole("dialog"));
    expect(
      dialog.getByRole("checkbox", { name: /^organizations\.member-added/ }),
    ).toBeChecked();
    expect(
      dialog.getByRole("checkbox", { name: /^users\.invited/ }),
    ).not.toBeChecked();
  });

  it("knows that the session is impersonated", async () => {
    await signInAs(world.alice, world.orgA, {
      impersonatedBy: world.superadmin.id,
    });

    await openPage();

    expect(
      screen.getByRole("button", { name: "Rotate secret" }),
    ).toBeDisabled();
    expect(screen.getByText(ROTATE_BLOCKED_HINT)).toBeVisible();
  });
});

describe("the reads of /webhooks/<id> called as endpoints", () => {
  const NEWER = "0190a000-0000-7000-8000-00000000d001";
  const OLDER = "0190a000-0000-7000-8000-00000000d002";
  const OF_OTHER_ENDPOINT = "0190a000-0000-7000-8000-00000000d003";

  async function readsOfEndpointA(): Promise<{
    loadOlder: (cursor: unknown) => Promise<unknown>;
    loadDelivery: (deliveryId: unknown) => Promise<unknown>;
  }> {
    await signInAs(world.alice, world.orgA);
    const { props } = await page(ENDPOINT_A);
    return { loadOlder: props.loadOlder, loadDelivery: props.loadDelivery };
  }

  beforeEach(async () => {
    await seedDelivery({
      id: OF_OTHER_ENDPOINT,
      endpointId: OTHER_ENDPOINT_A,
      lastStatusCode: 451,
      createdAt: new Date("2026-12-19T12:00:00.000Z"),
    });
    await seedDelivery({
      id: NEWER,
      lastStatusCode: 503,
      createdAt: new Date("2026-12-19T11:00:00.000Z"),
    });
    await seedDelivery({
      id: OLDER,
      lastStatusCode: 418,
      createdAt: new Date("2026-12-19T10:00:00.000Z"),
    });
  });

  it("answer the owner of the organization", async () => {
    const { loadOlder, loadDelivery } = await readsOfEndpointA();

    await expect(loadOlder(NEWER)).resolves.toMatchObject({
      items: [{ id: OLDER, lastStatusCode: 418 }],
      nextCursor: null,
    });
    await expect(loadDelivery(NEWER)).resolves.toMatchObject({
      id: NEWER,
      lastStatusCode: 503,
    });
  });

  it("do not exist for a member", async () => {
    const { loadOlder, loadDelivery } = await readsOfEndpointA();
    await signInAs(world.carol, world.orgA);

    await expect(loadOlder(NEWER)).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(loadDelivery(NEWER)).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("send a visitor without a session to the sign-in page", async () => {
    const { loadOlder, loadDelivery } = await readsOfEndpointA();
    currentSession.value = null;

    await expect(loadOlder(NEWER)).rejects.toThrow("NEXT_REDIRECT /sign-in");
    await expect(loadDelivery(NEWER)).rejects.toThrow("NEXT_REDIRECT /sign-in");
  });

  it("give the owner of another organization nothing", async () => {
    const { loadOlder, loadDelivery } = await readsOfEndpointA();
    await signInAs(world.bob, world.orgB);

    await expect(loadOlder(NEWER)).resolves.toStrictEqual({
      items: [],
      nextCursor: null,
    });
    await expect(loadDelivery(NEWER)).resolves.toBeNull();
  });

  it("give no older rows for a cursor of another endpoint", async () => {
    const { loadOlder } = await readsOfEndpointA();

    await expect(loadOlder(OF_OTHER_ENDPOINT)).resolves.toStrictEqual({
      items: [],
      nextCursor: null,
    });
  });

  it.each([
    ["a value that is not a UUID", "x"],
    ["a filter", { not: "" }],
    ["a list", ["0190a000-0000-7000-8000-00000000d001"]],
    ["null", null],
    ["nothing", undefined],
  ])("give nothing for %s", async (_name, input) => {
    const { loadOlder, loadDelivery } = await readsOfEndpointA();

    await expect(loadOlder(input)).resolves.toStrictEqual({
      items: [],
      nextCursor: null,
    });
    await expect(loadDelivery(input)).resolves.toBeNull();
  });
});
