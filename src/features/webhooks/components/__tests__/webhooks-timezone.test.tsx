import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.hoisted(() => {
  process.env.TZ = "Asia/Tokyo";
});

vi.mock(
  "@/i18n/routing",
  async () => (await import("./webhooks-ui-fixture")).routing,
);
vi.mock("sonner", async () => (await import("./webhooks-ui-fixture")).sonner);
vi.mock(
  "../../services/commands/endpoint-commands",
  async () => (await import("./webhooks-ui-fixture")).endpointCommands,
);
vi.mock(
  "../../services/commands/delivery-commands",
  async () => (await import("./webhooks-ui-fixture")).deliveryCommands,
);

import { EndpointDetail } from "../endpoint-detail";
import { WebhookEndpointsTable } from "../webhook-endpoints-table";
import {
  attemptRow,
  deliveryPage,
  deliveryRow,
  endpointRow,
  EVENTS,
  loadDelivery,
  loadOlder,
  renderInWebhooksApp,
  resetWebhooksUi,
  rowOf,
  valueOf,
} from "./webhooks-ui-fixture";

const EARLY_MORNING_UTC = new Date("2026-12-19T02:30:00.000Z");
const EVENING_BEFORE = /^12\/18\/26, 9:30(:00)? PM$/;
const NEW_YORK = { timezone: "America/New_York" };

beforeEach(resetWebhooksUi);

describe("webhook times in the timezone of the organization", () => {
  it("the list shows the last delivered event", () => {
    renderInWebhooksApp(
      <WebhookEndpointsTable
        endpoints={[endpointRow({ lastSuccessAt: EARLY_MORNING_UTC })]}
        events={EVENTS}
        impersonating={false}
      />,
      NEW_YORK,
    );

    expect(within(rowOf("ERP")).getByText(EVENING_BEFORE)).toBeVisible();
  });

  it("the endpoint page shows the last delivered event", () => {
    renderInWebhooksApp(
      <EndpointDetail
        endpoint={endpointRow({ lastSuccessAt: EARLY_MORNING_UTC })}
        deliveries={deliveryPage()}
        events={EVENTS}
        impersonating={false}
        loadOlder={loadOlder}
        loadDelivery={loadDelivery}
      />,
      NEW_YORK,
    );

    expect(valueOf(document.body, "Last delivered")).toMatch(EVENING_BEFORE);
  });

  it("the log and the details show the delivery and its attempts", async () => {
    const delivery = deliveryRow({ createdAt: EARLY_MORNING_UTC });
    loadDelivery.mockResolvedValue({
      ...delivery,
      attemptLog: [
        attemptRow({ startedAt: new Date("2026-12-19T04:45:00.000Z") }),
      ],
    });
    const user = userEvent.setup();
    renderInWebhooksApp(
      <EndpointDetail
        endpoint={endpointRow()}
        deliveries={deliveryPage([delivery])}
        events={EVENTS}
        impersonating={false}
        loadOlder={loadOlder}
        loadDelivery={loadDelivery}
      />,
      NEW_YORK,
    );

    expect(
      within(rowOf("uploads.deleted")).getByText(EVENING_BEFORE),
    ).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Details" }));
    const dialog = within(await screen.findByRole("dialog"));
    expect(
      await dialog.findByText(/^12\/18\/26, 11:45(:00)? PM$/),
    ).toBeVisible();
  });
});
