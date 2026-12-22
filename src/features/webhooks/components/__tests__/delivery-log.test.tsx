import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";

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

import type {
  WebhookDeliveryDetails,
  WebhookDeliveryPage,
  WebhookEndpointRow,
} from "../../contracts/webhook.types";
import { EndpointDetail } from "../endpoint-detail";
import {
  attemptRow,
  buttonsWithSpinner,
  DELIVERY_ID,
  deliveryCommands,
  deliveryPage,
  deliveryRow,
  endpointRow,
  EVENTS,
  expectBusyWithFocus,
  expectUnavailable,
  expectUsable,
  holdAnswer,
  inWebhooksApp,
  loadDelivery,
  loadOlder,
  OTHER_DELIVERY_ID,
  refresh,
  renderInWebhooksApp,
  resetWebhooksUi,
  rowOf,
  toastError,
  toastSuccess,
  valueOf,
} from "./webhooks-ui-fixture";

const { resendWebhookDelivery } = deliveryCommands;

function detail(
  deliveries: WebhookDeliveryPage,
  endpoint: Partial<WebhookEndpointRow> = {},
) {
  return (
    <EndpointDetail
      endpoint={endpointRow(endpoint)}
      deliveries={deliveries}
      events={EVENTS}
      impersonating={false}
      loadOlder={loadOlder}
      loadDelivery={loadDelivery}
    />
  );
}

function renderLog(deliveries: WebhookDeliveryPage, serviceMode = false) {
  return renderInWebhooksApp(detail(deliveries), { serviceMode });
}

async function openDelivery(
  user: UserEvent,
  delivery: Partial<WebhookDeliveryDetails>,
): Promise<HTMLElement> {
  loadDelivery.mockResolvedValue({
    ...deliveryRow(),
    attemptLog: [],
    ...delivery,
  });
  renderLog(deliveryPage([deliveryRow()]));
  await user.click(screen.getByRole("button", { name: "Details" }));
  return screen.findByRole("dialog", { name: "Delivery details" });
}

beforeEach(resetWebhooksUi);

describe("the delivery log", () => {
  it("without deliveries says so", () => {
    renderLog(deliveryPage());

    expect(screen.getByText("Delivery log")).toBeVisible();
    expect(screen.getByText("No deliveries yet.")).toBeVisible();
  });

  it("shows a failed delivery with its attempts and the last status code", () => {
    renderLog(deliveryPage([deliveryRow()]));
    const row = within(rowOf("uploads.deleted"));

    expect(row.getByText("Failed")).toBeVisible();
    expect(row.getByRole("cell", { name: "10" })).toBeVisible();
    expect(row.getByRole("cell", { name: "503" })).toBeVisible();
  });

  it("shows a dash when the server never answered", () => {
    renderLog(
      deliveryPage([deliveryRow({ lastStatusCode: null, lastError: null })]),
    );

    expect(
      within(rowOf("uploads.deleted")).getByRole("cell", { name: "–" }),
    ).toBeVisible();
  });

  it.each([
    ["pending", "Pending"],
    ["succeeded", "Delivered"],
    ["failed", "Failed"],
    ["canceled", "Canceled"],
  ])("shows the status %s as %s", (status, label) => {
    renderLog(deliveryPage([deliveryRow({ status })]));

    expect(within(rowOf("uploads.deleted")).getByText(label)).toBeVisible();
  });

  it("shows the state that a refresh brings", () => {
    const { rerender } = renderLog(
      deliveryPage([deliveryRow({ status: "pending" })]),
    );

    rerender(
      inWebhooksApp(
        detail(deliveryPage([deliveryRow({ status: "succeeded" })])),
      ),
    );

    expect(
      within(rowOf("uploads.deleted")).getByText("Delivered"),
    ).toBeVisible();
    expect(screen.queryByText("Pending")).not.toBeInTheDocument();
  });
});

describe("resending a delivery", () => {
  it("resends the delivery of the row and refreshes the log", async () => {
    const user = userEvent.setup();
    renderLog(
      deliveryPage([
        deliveryRow({ id: OTHER_DELIVERY_ID, type: "users.invited" }),
        deliveryRow(),
      ]),
    );

    await user.click(
      within(rowOf("uploads.deleted")).getByRole("button", { name: "Resend" }),
    );

    await waitFor(() =>
      expect(toastSuccess).toHaveBeenCalledWith(
        "The event will be sent again shortly",
      ),
    );
    expect(resendWebhookDelivery.mock.calls).toStrictEqual([
      [{ deliveryId: "0190a000-0000-7000-8000-00000000d001" }],
    ]);
    expect(refresh).toHaveBeenCalled();
  });

  it("refused shows the message and no success", async () => {
    resendWebhookDelivery.mockResolvedValue({
      success: false,
      code: "webhooks.endpoint-disabled",
      error: "The endpoint is disabled. Enable the endpoint first.",
    });
    const user = userEvent.setup();
    renderLog(deliveryPage([deliveryRow()]));

    await user.click(screen.getByRole("button", { name: "Resend" }));

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        "The endpoint is disabled. Enable the endpoint first.",
      ),
    );
    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it("does not resend twice on a second click", async () => {
    let answer: (result: unknown) => void = () => undefined;
    resendWebhookDelivery.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const user = userEvent.setup();
    renderLog(deliveryPage([deliveryRow()]));

    await user.click(screen.getByRole("button", { name: "Resend" }));
    await user.click(screen.getByRole("button", { name: "Resend" }));
    answer({ success: true, data: { deliveryId: "again" } });
    await waitFor(() => expect(toastSuccess).toHaveBeenCalled());

    expect(resendWebhookDelivery).toHaveBeenCalledTimes(1);
  });
});

describe("resending from the details of a delivery", () => {
  it("resends the delivery that the drawer shows", async () => {
    const first = deliveryRow({ id: OTHER_DELIVERY_ID, type: "users.invited" });
    loadDelivery
      .mockResolvedValueOnce({ ...first, attemptLog: [] })
      .mockResolvedValueOnce({
        ...deliveryRow(),
        attemptLog: [attemptRow({ responseSnippet: "answer of the second" })],
      });
    const user = userEvent.setup();
    renderLog(deliveryPage([first, deliveryRow()]));
    await user.click(
      within(rowOf("users.invited")).getByRole("button", { name: "Details" }),
    );
    await screen.findByRole("dialog", { name: "Delivery details" });
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    await user.click(
      within(rowOf("uploads.deleted")).getByRole("button", { name: "Details" }),
    );
    const drawer = within(
      await screen.findByRole("dialog", { name: "Delivery details" }),
    );
    await drawer.findByText("answer of the second");

    await user.click(drawer.getByRole("button", { name: "Resend" }));

    await waitFor(() =>
      expect(toastSuccess).toHaveBeenCalledWith(
        "The event will be sent again shortly",
      ),
    );
    expect(resendWebhookDelivery.mock.calls).toStrictEqual([
      [{ deliveryId: "0190a000-0000-7000-8000-00000000d001" }],
    ]);
  });
});

describe("the event name in the log", () => {
  it.each([
    ["uploads.deleted", "0190a000-0000-7000-8000-00000000d001"],
    ["webhooks.test", "0190a000-0000-7000-8000-00000000d002"],
  ])("%s opens the details of its delivery", async (type, id) => {
    loadDelivery.mockResolvedValue({
      ...deliveryRow({ type }),
      attemptLog: [attemptRow({ responseSnippet: "answer of the server" })],
    });
    const user = userEvent.setup();
    renderLog(
      deliveryPage([
        deliveryRow(),
        deliveryRow({ id: OTHER_DELIVERY_ID, type: "webhooks.test" }),
      ]),
    );
    expect(
      within(rowOf(type)).getByRole("button", { name: "Details" }),
    ).toBeEnabled();

    await user.click(within(rowOf(type)).getByRole("button", { name: type }));

    const drawer = await screen.findByRole("dialog", {
      name: "Delivery details",
    });
    expect(
      await within(drawer).findByText("answer of the server"),
    ).toBeVisible();
    expect(loadDelivery.mock.calls).toEqual([[id]]);
  });
});

describe("the focus in the delivery log", () => {
  const NEW_ROW = deliveryRow({
    id: "0190a000-0000-7000-8000-00000000d009",
    type: "users.invited",
    status: "pending",
  });
  const inRow = (type: string, name: string) =>
    within(rowOf(type)).getByRole("button", { name });

  async function openDrawer(user: UserEvent, opener: string) {
    loadDelivery.mockResolvedValue({ ...deliveryRow(), attemptLog: [] });
    await user.click(inRow("uploads.deleted", opener));
    const drawer = within(
      await screen.findByRole("dialog", { name: "Delivery details" }),
    );
    await drawer.findByText("The server answered with an error status.");
    return drawer;
  }

  async function closeDrawer(user: UserEvent) {
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  }

  it("stays on Resend while it runs and after it", async () => {
    const answer = holdAnswer(resendWebhookDelivery);
    const user = userEvent.setup();
    renderLog(deliveryPage([deliveryRow()]));

    await user.click(inRow("uploads.deleted", "Resend"));
    expectBusyWithFocus(inRow("uploads.deleted", "Resend"));
    await user.keyboard("{Enter}");
    answer.resolve({ success: true, data: { deliveryId: "again" } });

    await waitFor(() => expectUsable(inRow("uploads.deleted", "Resend")));
    expect(inRow("uploads.deleted", "Resend")).toHaveFocus();
    expect(resendWebhookDelivery).toHaveBeenCalledTimes(1);
  });

  it("stays on Resend of the same delivery when the refresh adds the new one above", async () => {
    const user = userEvent.setup();
    const { rerender } = renderLog(deliveryPage([deliveryRow()]));
    await user.click(inRow("uploads.deleted", "Resend"));
    await waitFor(() => expect(refresh).toHaveBeenCalled());

    rerender(inWebhooksApp(detail(deliveryPage([NEW_ROW, deliveryRow()]))));

    await waitFor(() => expectUsable(inRow("uploads.deleted", "Resend")));
    expect(inRow("uploads.deleted", "Resend")).toHaveFocus();
  });

  it("starts on Close in the drawer and stays there when the attempts arrive", async () => {
    const answer = holdAnswer(loadDelivery);
    const user = userEvent.setup();
    renderLog(deliveryPage([deliveryRow()]));
    await user.click(inRow("uploads.deleted", "Details"));
    const drawer = within(
      await screen.findByRole("dialog", { name: "Delivery details" }),
    );
    const close = drawer.getByRole("button", { name: "Close" });
    await waitFor(() => expect(close).toHaveFocus());

    answer.resolve({ ...deliveryRow(), attemptLog: [attemptRow()] });
    await drawer.findByText("123 ms");

    expect(close).toHaveFocus();
  });

  it.each(["Details", "uploads.deleted"])(
    "stays on Resend in the drawer, and Escape returns it to %s",
    async (opener) => {
      const answer = holdAnswer(resendWebhookDelivery);
      const user = userEvent.setup();
      renderLog(deliveryPage([deliveryRow()]));
      const drawer = await openDrawer(user, opener);
      const resend = drawer.getByRole("button", { name: "Resend" });

      await user.click(resend);
      expectBusyWithFocus(resend);
      await user.keyboard("{Enter}");
      answer.resolve({ success: true, data: { deliveryId: "again" } });
      await waitFor(() => expectUsable(resend));
      expect(resend).toHaveFocus();
      expect(resendWebhookDelivery).toHaveBeenCalledTimes(1);
      await closeDrawer(user);

      await waitFor(() =>
        expect(inRow("uploads.deleted", opener)).toHaveFocus(),
      );
    },
  );

  it("returns from the drawer to the same delivery when a refresh adds one above", async () => {
    const user = userEvent.setup();
    const { rerender } = renderLog(deliveryPage([deliveryRow()]));
    const drawer = await openDrawer(user, "Details");
    await user.click(drawer.getByRole("button", { name: "Resend" }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());

    rerender(inWebhooksApp(detail(deliveryPage([NEW_ROW, deliveryRow()]))));
    await closeDrawer(user);

    await waitFor(() =>
      expect(inRow("uploads.deleted", "Details")).toHaveFocus(),
    );
  });
});

describe("the log of a disabled endpoint", () => {
  const DISABLED = { enabled: false, disabledReason: "failures" };

  it("does not resend from a row but still opens the details", async () => {
    const user = userEvent.setup();
    renderInWebhooksApp(detail(deliveryPage([deliveryRow()]), DISABLED));
    const resend = screen.getByRole("button", { name: "Resend" });

    expectUnavailable(resend);
    await user.click(resend);

    expect(resendWebhookDelivery).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Details" })).toBeEnabled();
  });

  it("does not resend from the drawer", async () => {
    loadDelivery.mockResolvedValue({
      ...deliveryRow(),
      attemptLog: [attemptRow()],
    });
    const user = userEvent.setup();
    renderInWebhooksApp(detail(deliveryPage([deliveryRow()]), DISABLED));
    await user.click(screen.getByRole("button", { name: "Details" }));
    const drawer = within(await screen.findByRole("dialog"));
    await drawer.findByText("123 ms");
    const resend = drawer.getByRole("button", { name: "Resend" });

    expectUnavailable(resend);
    await user.click(resend);

    expect(resendWebhookDelivery).not.toHaveBeenCalled();
  });

  it("stops the resend in an open drawer when a refresh brings the new state", async () => {
    loadDelivery.mockResolvedValue({ ...deliveryRow(), attemptLog: [] });
    const user = userEvent.setup();
    const { rerender } = renderLog(deliveryPage([deliveryRow()]));
    await user.click(screen.getByRole("button", { name: "Details" }));
    const drawer = within(await screen.findByRole("dialog"));
    expectUsable(drawer.getByRole("button", { name: "Resend" }));

    rerender(inWebhooksApp(detail(deliveryPage([deliveryRow()]), DISABLED)));

    expectUnavailable(drawer.getByRole("button", { name: "Resend" }));
  });
});

describe("a test message in the log", () => {
  const TEST = deliveryRow({ id: OTHER_DELIVERY_ID, type: "webhooks.test" });

  it("has no Resend button, unlike an event next to it", () => {
    renderLog(deliveryPage([TEST, deliveryRow()]));

    expect(
      within(rowOf("webhooks.test")).queryByRole("button", { name: "Resend" }),
    ).not.toBeInTheDocument();
    expect(
      within(rowOf("webhooks.test")).getByRole("button", { name: "Details" }),
    ).toBeEnabled();
    expectUsable(
      within(rowOf("uploads.deleted")).getByRole("button", { name: "Resend" }),
    );
  });

  it("has no Resend button in its details", async () => {
    loadDelivery.mockResolvedValue({ ...TEST, attemptLog: [attemptRow()] });
    const user = userEvent.setup();
    renderLog(deliveryPage([TEST]));

    await user.click(screen.getByRole("button", { name: "Details" }));
    const dialog = within(await screen.findByRole("dialog"));

    expect(await dialog.findByText("123 ms")).toBeVisible();
    expect(
      dialog.queryByRole("button", { name: "Resend" }),
    ).not.toBeInTheDocument();
  });
});

describe("older deliveries", () => {
  const FIRST = deliveryRow({ id: "d-1", type: "users.invited" });
  const SECOND = deliveryRow({ id: "d-2", type: "uploads.deleted" });
  const THIRD = deliveryRow({ id: "d-3", type: "api-keys.created" });

  function shownTypes(): string[] {
    return screen
      .getAllByText(/^(users\.invited|uploads\.deleted|api-keys\.created)$/)
      .map((cell) => cell.textContent ?? "");
  }

  it("have no button when there are none", () => {
    renderLog(deliveryPage([FIRST], null));

    expect(
      screen.queryByRole("button", { name: "Load older" }),
    ).not.toBeInTheDocument();
  });

  it("follow the current rows page by page until the last one", async () => {
    loadOlder
      .mockResolvedValueOnce(deliveryPage([SECOND], "cursor-2"))
      .mockResolvedValueOnce(deliveryPage([THIRD], null));
    const user = userEvent.setup();
    renderLog(deliveryPage([FIRST], "cursor-1"));

    await user.click(screen.getByRole("button", { name: "Load older" }));
    await screen.findByText("uploads.deleted");
    expect(shownTypes()).toEqual(["users.invited", "uploads.deleted"]);

    await user.click(screen.getByRole("button", { name: "Load older" }));
    await screen.findByText("api-keys.created");

    expect(shownTypes()).toEqual([
      "users.invited",
      "uploads.deleted",
      "api-keys.created",
    ]);
    expect(loadOlder.mock.calls).toEqual([["cursor-1"], ["cursor-2"]]);
    expect(
      screen.queryByRole("button", { name: "Load older" }),
    ).not.toBeInTheDocument();
  });

  it("are not added twice on a second click", async () => {
    let answer: (page: WebhookDeliveryPage) => void = () => undefined;
    loadOlder.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const user = userEvent.setup();
    renderLog(deliveryPage([FIRST], "cursor-1"));

    await user.click(screen.getByRole("button", { name: "Load older" }));
    await user.click(screen.getByRole("button", { name: "Load older" }));
    answer(deliveryPage([SECOND], null));
    await screen.findByText("uploads.deleted");

    expect(loadOlder).toHaveBeenCalledTimes(1);
    expect(shownTypes()).toEqual(["users.invited", "uploads.deleted"]);
  });

  it("that cannot be read leave the rows and the button", async () => {
    loadOlder.mockRejectedValue(new Error("offline"));
    const user = userEvent.setup();
    renderLog(deliveryPage([FIRST], "cursor-1"));

    await user.click(screen.getByRole("button", { name: "Load older" }));

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        "Connection error. Please try again.",
      ),
    );
    expect(shownTypes()).toEqual(["users.invited"]);
    expectUsable(screen.getByRole("button", { name: "Load older" }));
  });

  it("do not hide a new delivery that a refresh brings", async () => {
    loadOlder.mockResolvedValue(deliveryPage([SECOND], null));
    const user = userEvent.setup();
    const { rerender } = renderLog(deliveryPage([FIRST], "cursor-1"));
    await user.click(screen.getByRole("button", { name: "Load older" }));
    await screen.findByText("uploads.deleted");

    rerender(inWebhooksApp(detail(deliveryPage([THIRD, FIRST], "cursor-1"))));

    expect(shownTypes().slice(0, 2)).toEqual([
      "api-keys.created",
      "users.invited",
    ]);
  });

  it("are dropped when a refresh brings a page without a shared row", async () => {
    loadOlder.mockResolvedValueOnce(deliveryPage([SECOND], null));
    const user = userEvent.setup();
    const { rerender } = renderLog(deliveryPage([FIRST], "cursor-1"));
    await user.click(screen.getByRole("button", { name: "Load older" }));
    await screen.findByText("uploads.deleted");

    rerender(inWebhooksApp(detail(deliveryPage([THIRD], "cursor-3"))));

    expect(shownTypes()).toEqual(["api-keys.created"]);
    loadOlder.mockResolvedValueOnce(deliveryPage([FIRST], null));
    await user.click(screen.getByRole("button", { name: "Load older" }));
    await screen.findByText("users.invited");
    expect(loadOlder.mock.calls).toEqual([["cursor-1"], ["cursor-3"]]);
    expect(shownTypes()).toEqual(["api-keys.created", "users.invited"]);
  });

  it("keep the focus on the button while there are more of them", async () => {
    const answer = holdAnswer(loadOlder);
    const user = userEvent.setup();
    renderLog(deliveryPage([FIRST], "cursor-1"));
    const button = screen.getByRole("button", { name: "Load older" });

    await user.click(button);
    expectBusyWithFocus(button);
    await user.keyboard("{Enter}");
    answer.resolve(deliveryPage([SECOND], "cursor-2"));
    await screen.findByText("uploads.deleted");

    const next = screen.getByRole("button", { name: "Load older" });
    await waitFor(() => expectUsable(next));
    expect(next).toHaveFocus();
    expect(loadOlder).toHaveBeenCalledTimes(1);
  });

  it("get the focus on their first event name after the last page", async () => {
    loadOlder.mockResolvedValue(deliveryPage([SECOND, THIRD], null));
    const user = userEvent.setup();
    renderLog(deliveryPage([FIRST], "cursor-1"));

    await user.click(screen.getByRole("button", { name: "Load older" }));

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "uploads.deleted" }),
      ).toHaveFocus(),
    );
  });

  it("are read in service mode without a confirmation", async () => {
    loadOlder.mockResolvedValue(deliveryPage([SECOND], null));
    const user = userEvent.setup();
    renderLog(deliveryPage([FIRST], "cursor-1"), true);

    await user.click(screen.getByRole("button", { name: "Load older" }));

    expect(await screen.findByText("uploads.deleted")).toBeVisible();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });
});

describe("the details of a delivery", () => {
  it("shows every attempt", async () => {
    const user = userEvent.setup();
    const dialog = await openDelivery(user, {
      attemptLog: [
        attemptRow({
          number: 7,
          startedAt: new Date("2026-12-19T10:00:05.000Z"),
          durationMs: 123,
          statusCode: 500,
          error: "http-status",
        }),
        attemptRow({
          number: 8,
          startedAt: new Date("2026-12-19T11:30:00.000Z"),
          durationMs: 15000,
          statusCode: null,
          error: "timeout",
        }),
      ],
    });
    const attempts = within(dialog);

    expect(loadDelivery.mock.calls).toEqual([[DELIVERY_ID]]);
    expect(attempts.getAllByText(/^(Attempt |#)?7$/).length).toBeGreaterThan(0);
    expect(attempts.getAllByText(/^(Attempt |#)?8$/).length).toBeGreaterThan(0);
    expect(attempts.getByText(/^12\/19\/26, 10:00(:05)? AM$/)).toBeVisible();
    expect(attempts.getByText(/^12\/19\/26, 11:30(:00)? AM$/)).toBeVisible();
    expect(attempts.getByText("500")).toBeVisible();
    expect(attempts.getByText("123 ms")).toBeVisible();
    expect(attempts.getByText("15000 ms")).toBeVisible();
    expect(
      attempts.getAllByText("The server answered with an error status.").length,
    ).toBeGreaterThan(0);
    expect(
      attempts.getByText("The server did not answer in time."),
    ).toBeVisible();
  });

  it("lists the newest attempt first", async () => {
    const user = userEvent.setup();
    const dialog = await openDelivery(user, {
      attemptLog: [
        attemptRow({
          number: 1,
          startedAt: new Date("2026-12-19T10:00:05.000Z"),
        }),
        attemptRow({
          number: 2,
          startedAt: new Date("2026-12-19T10:05:05.000Z"),
        }),
      ],
    });

    expect(
      within(dialog)
        .getAllByText(/^Attempt \d+$/)
        .map((heading) => heading.textContent),
    ).toEqual(["Attempt 2", "Attempt 1"]);
  });

  it.each([
    ["http-status", "The server answered with an error status."],
    ["redirect", "The server answered with a redirect."],
    ["timeout", "The server did not answer in time."],
    ["connect", "The connection failed."],
    ["tls", "The secure connection (TLS) failed."],
    ["response-too-large", "The answer was too large."],
    ["unreachable-address", "The address could not be reached."],
    ["secret-unreadable", "The signing secret could not be read."],
    ["payload-too-large", "The event was too large to send."],
    ["a-code-of-a-later-version", "Unknown error."],
  ])("explains the error %s as %s", async (error, text) => {
    const user = userEvent.setup();
    const dialog = await openDelivery(user, {
      lastError: error,
      attemptLog: [attemptRow({ error })],
    });

    expect(within(dialog).getAllByText(text).length).toBeGreaterThan(0);
    expect(within(dialog).queryByText(error)).not.toBeInTheDocument();
  });

  it("shows no duration for an address that could not be reached", async () => {
    const user = userEvent.setup();
    const dialog = await openDelivery(user, {
      lastStatusCode: null,
      lastError: "unreachable-address",
      attemptLog: [
        attemptRow({
          error: "unreachable-address",
          durationMs: null,
          statusCode: null,
        }),
      ],
    });

    expect(
      within(dialog).getAllByText("The address could not be reached.").length,
    ).toBeGreaterThan(0);
    expect(within(dialog).getAllByText("–").length).toBeGreaterThan(0);
    expect(dialog).not.toHaveTextContent(/null|\d\s*ms/);
  });

  it("shows a dash for an unknown duration next to a known status code", async () => {
    const user = userEvent.setup();
    const dialog = await openDelivery(user, {
      attemptLog: [attemptRow({ durationMs: null, statusCode: 503 })],
    });

    expect(within(dialog).getByText("–")).toBeVisible();
  });

  it("shows a duration of zero as 0 ms", async () => {
    const user = userEvent.setup();
    const dialog = await openDelivery(user, {
      attemptLog: [attemptRow({ durationMs: 0 })],
    });

    expect(within(dialog).getByText("0 ms")).toBeVisible();
  });

  it("shows no error text for a delivered attempt", async () => {
    const user = userEvent.setup();
    const dialog = await openDelivery(user, {
      status: "succeeded",
      lastStatusCode: 200,
      lastError: null,
      attemptLog: [attemptRow({ statusCode: 200, error: null })],
    });

    expect(within(dialog).getAllByText("200").length).toBeGreaterThan(0);
    expect(dialog).not.toHaveTextContent("Unknown error.");
  });

  it("shows markup from the server as plain text", async () => {
    const user = userEvent.setup();
    const dialog = await openDelivery(user, {
      attemptLog: [
        attemptRow({ responseSnippet: "<img src=x onerror=alert(1)>" }),
      ],
    });

    const snippet = within(dialog).getByText("<img src=x onerror=alert(1)>");
    expect(snippet).toBeVisible();
    expect(snippet.closest("pre")).not.toBeNull();
    expect(document.querySelector("img")).toBeNull();
  });

  it("does not turn an address from the server into a link", async () => {
    const user = userEvent.setup();
    const dialog = await openDelivery(user, {
      attemptLog: [
        attemptRow({ responseSnippet: "https://evil.example/sign-in" }),
      ],
    });

    expect(
      within(dialog).getByText("https://evil.example/sign-in"),
    ).toBeVisible();
    expect(within(dialog).queryByRole("link")).not.toBeInTheDocument();
  });

  it("of a waiting delivery say that there was no attempt", async () => {
    const user = userEvent.setup();
    const dialog = await openDelivery(user, {
      status: "pending",
      attempts: 0,
      lastStatusCode: null,
      lastError: null,
      attemptLog: [],
    });

    expect(within(dialog).getByText("No attempts yet.")).toBeVisible();
  });

  it("of a delivery that failed without an attempt explain why", async () => {
    const user = userEvent.setup();
    const dialog = await openDelivery(user, {
      attempts: 0,
      lastStatusCode: null,
      lastError: "payload-too-large",
      attemptLog: [],
    });

    expect(
      within(dialog).getByText("The event was too large to send."),
    ).toBeVisible();
    expect(
      within(dialog).queryByText("No attempts yet."),
    ).not.toBeInTheDocument();
  });

  it("of a delivery removed in the meantime say that it was not found", async () => {
    loadDelivery.mockResolvedValue(null);
    const user = userEvent.setup();
    renderLog(deliveryPage([deliveryRow()]));

    await user.click(screen.getByRole("button", { name: "Details" }));

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith("Delivery not found."),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  });

  it("that cannot be read show a connection error", async () => {
    loadDelivery.mockRejectedValue(new Error("offline"));
    const user = userEvent.setup();
    renderLog(deliveryPage([deliveryRow()]));

    await user.click(screen.getByRole("button", { name: "Details" }));

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        "Connection error. Please try again.",
      ),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  });

  it("belong to the last opened delivery when an earlier answer is late", async () => {
    let answerLate: (delivery: WebhookDeliveryDetails) => void = () =>
      undefined;
    loadDelivery
      .mockReturnValueOnce(
        new Promise((resolve) => {
          answerLate = resolve;
        }),
      )
      .mockResolvedValueOnce({
        ...deliveryRow({ id: OTHER_DELIVERY_ID, type: "users.invited" }),
        attemptLog: [attemptRow({ responseSnippet: "answer of the second" })],
      });
    const user = userEvent.setup();
    renderLog(
      deliveryPage([
        deliveryRow(),
        deliveryRow({ id: OTHER_DELIVERY_ID, type: "users.invited" }),
      ]),
    );

    await user.click(
      within(rowOf("uploads.deleted")).getByRole("button", { name: "Details" }),
    );
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    await user.click(
      within(rowOf("users.invited")).getByRole("button", { name: "Details" }),
    );
    await screen.findByText("answer of the second");
    answerLate({
      ...deliveryRow(),
      attemptLog: [attemptRow({ responseSnippet: "answer of the first" })],
    });
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(screen.getByText("answer of the second")).toBeVisible();
    expect(screen.queryByText("answer of the first")).not.toBeInTheDocument();
  });

  it("stay open and silent when the request of a closed drawer fails late", async () => {
    const late = Promise.withResolvers<WebhookDeliveryDetails | null>();
    loadDelivery.mockReturnValueOnce(late.promise).mockResolvedValueOnce({
      ...deliveryRow({ id: OTHER_DELIVERY_ID, type: "users.invited" }),
      attemptLog: [attemptRow({ responseSnippet: "answer of the second" })],
    });
    const user = userEvent.setup();
    renderLog(
      deliveryPage([
        deliveryRow(),
        deliveryRow({ id: OTHER_DELIVERY_ID, type: "users.invited" }),
      ]),
    );
    await user.click(
      within(rowOf("uploads.deleted")).getByRole("button", { name: "Details" }),
    );
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    await user.click(
      within(rowOf("users.invited")).getByRole("button", { name: "Details" }),
    );
    await screen.findByText("answer of the second");

    await act(async () => late.reject(new Error("offline")));

    expect(toastError).not.toHaveBeenCalled();
    expect(
      screen.getByRole("dialog", { name: "Delivery details" }),
    ).toHaveTextContent("answer of the second");
  });
});

describe("the table of deliveries", () => {
  it("has a title, named columns and no sorting of the loaded part", () => {
    renderLog(deliveryPage([deliveryRow()]));
    const headers = screen.getAllByRole("columnheader");

    expect(screen.getByRole("region", { name: "Delivery log" })).toBeVisible();
    expect(headers.map((header) => header.textContent)).toEqual([
      "Event",
      "Status",
      "Attempts",
      "Status code",
      "Time",
      "",
    ]);
    expect(
      headers.flatMap((header) => within(header).queryAllByRole("button")),
    ).toEqual([]);
  });

  it("shows a status of a later version as Pending", () => {
    renderLog(deliveryPage([deliveryRow({ status: "paused" })]));

    expect(within(rowOf("uploads.deleted")).getByText("Pending")).toBeVisible();
  });

  it("writes the times of the log and of the attempts in Polish", async () => {
    loadDelivery.mockResolvedValue({
      ...deliveryRow(),
      attemptLog: [attemptRow()],
    });
    const user = userEvent.setup();
    renderInWebhooksApp(detail(deliveryPage([deliveryRow()])), {
      locale: "pl",
    });
    expect(
      within(rowOf("uploads.deleted")).getByText("19.12.2026, 10:00"),
    ).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Szczegóły" }));

    const drawer = within(
      await screen.findByRole("dialog", { name: "Szczegóły dostawy" }),
    );
    expect(
      await drawer.findByText(/^19\.12\.2026, 10:00(:05)?$/),
    ).toBeVisible();
  });
});

describe("the drawer of the next delivery", () => {
  const FIRST = deliveryRow();
  const SECOND = deliveryRow({
    id: OTHER_DELIVERY_ID,
    type: "users.invited",
    status: "pending",
  });
  const FIRST_DETAILS = {
    ...FIRST,
    attemptLog: [attemptRow({ responseSnippet: "answer of the first" })],
  };

  async function openDrawerOf(user: UserEvent, type: string) {
    await user.click(
      within(rowOf(type)).getByRole("button", { name: "Details" }),
    );
    return screen.findByRole("dialog", { name: "Delivery details" });
  }

  async function closeDrawer(user: UserEvent) {
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  }

  async function expectSecondWhileLoading(
    user: UserEvent,
    drawer: HTMLElement,
  ) {
    expect(within(drawer).getByText("users.invited")).toBeVisible();
    expect(within(drawer).getByText("Pending")).toBeVisible();
    expect(within(drawer).getByRole("status")).toHaveTextContent("Loading...");
    expect(drawer).not.toHaveTextContent("answer of the first");
    expect(drawer).not.toHaveTextContent("uploads.deleted");

    await user.click(within(drawer).getByRole("button", { name: "Resend" }));

    await waitFor(() =>
      expect(resendWebhookDelivery.mock.calls).toStrictEqual([
        [{ deliveryId: "0190a000-0000-7000-8000-00000000d002" }],
      ]),
    );
  }

  it("shows and resends nothing of the delivery that was read before", async () => {
    loadDelivery
      .mockResolvedValueOnce(FIRST_DETAILS)
      .mockReturnValueOnce(new Promise(() => undefined));
    const user = userEvent.setup();
    renderLog(deliveryPage([FIRST, SECOND]));
    const first = await openDrawerOf(user, "uploads.deleted");
    await within(first).findByText("answer of the first");
    await closeDrawer(user);

    const second = await openDrawerOf(user, "users.invited");

    await expectSecondWhileLoading(user, second);
  });

  it("shows and resends nothing of the delivery that is still loading", async () => {
    const late = Promise.withResolvers<WebhookDeliveryDetails | null>();
    loadDelivery
      .mockReturnValueOnce(late.promise)
      .mockReturnValueOnce(new Promise(() => undefined));
    const user = userEvent.setup();
    renderLog(deliveryPage([FIRST, SECOND]));
    await openDrawerOf(user, "uploads.deleted");
    await closeDrawer(user);
    const second = await openDrawerOf(user, "users.invited");

    await act(async () => late.resolve(FIRST_DETAILS));

    await expectSecondWhileLoading(user, second);
  });
});

describe("the state in the drawer", () => {
  it("is the one that was read, not the one of the row", async () => {
    loadDelivery.mockResolvedValue({
      ...deliveryRow({ status: "succeeded" }),
      attemptLog: [attemptRow()],
    });
    const user = userEvent.setup();
    renderLog(deliveryPage([deliveryRow({ status: "pending" })]));

    await user.click(screen.getByRole("button", { name: "Details" }));

    const drawer = within(
      await screen.findByRole("dialog", { name: "Delivery details" }),
    );
    expect(await drawer.findByText("Delivered")).toBeVisible();
    expect(drawer.queryByText("Pending")).not.toBeInTheDocument();
  });
});

describe("an attempt in the drawer", () => {
  it("names each of its values and shows no empty server response", async () => {
    const drawer = await openDelivery(userEvent.setup(), {
      attemptLog: [attemptRow({ statusCode: null, error: "timeout" })],
    });
    await within(drawer).findByText("123 ms");

    expect(valueOf(drawer, "Time")).toMatch(/^12\/19\/26, 10:00(:05)? AM$/);
    expect(valueOf(drawer, "Status code")).toBe("–");
    expect(valueOf(drawer, "Duration")).toBe("123 ms");
    expect(valueOf(drawer, "Error")).toBe("The server did not answer in time.");
    expect(
      within(drawer).queryByText("Server response"),
    ).not.toBeInTheDocument();
  });

  it("has a server response that the keyboard can scroll", async () => {
    const drawer = await openDelivery(userEvent.setup(), {
      attemptLog: [attemptRow({ responseSnippet: "down" })],
    });

    const response = await within(drawer).findByRole("group", {
      name: "Server response",
    });
    expect(response).toHaveTextContent("down");
    expect(response).toHaveAttribute("tabindex", "0");
  });
});

describe("the log after Load older", () => {
  const NEWEST = deliveryRow();
  const OLDER = deliveryRow({ id: OTHER_DELIVERY_ID, type: "users.invited" });
  const button = (name: string) => screen.getByRole("button", { name });

  it("drops the older rows when a refresh brings the complete log", async () => {
    loadOlder.mockResolvedValue(deliveryPage([OLDER], null));
    const user = userEvent.setup();
    const { rerender } = renderLog(deliveryPage([NEWEST], "cursor-1"));
    await user.click(button("Load older"));
    await screen.findByText("users.invited");

    rerender(inWebhooksApp(detail(deliveryPage([NEWEST], null))));

    expect(screen.getByText("uploads.deleted")).toBeVisible();
    expect(screen.queryByText("users.invited")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Load older" }),
    ).not.toBeInTheDocument();
  });

  it("does not take the focus that moved elsewhere before the last page came", async () => {
    const answer = holdAnswer(loadOlder);
    const user = userEvent.setup();
    renderLog(deliveryPage([NEWEST], "cursor-1"));
    await user.click(button("Load older"));
    act(() => button("Edit").focus());

    await act(async () => answer.resolve(deliveryPage([OLDER], null)));

    expect(screen.getByText("users.invited")).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Load older" }),
    ).not.toBeInTheDocument();
    expect(button("Edit")).toHaveFocus();
  });

  it("does not move the focus again when it is refreshed", async () => {
    loadOlder.mockResolvedValue(deliveryPage([OLDER], null));
    const user = userEvent.setup();
    const { rerender } = renderLog(deliveryPage([NEWEST], "cursor-1"));
    await user.click(button("Load older"));
    await waitFor(() => expect(button("users.invited")).toHaveFocus());
    act(() => button("Edit").focus());

    rerender(inWebhooksApp(detail(deliveryPage([NEWEST], "cursor-1"))));

    expect(button("Edit")).toHaveFocus();
  });

  it("puts the focus on the last event name when the last page is empty", async () => {
    loadOlder.mockResolvedValue(deliveryPage([], null));
    const user = userEvent.setup();
    renderLog(
      deliveryPage(
        [deliveryRow({ id: "d-1", type: "users.removed" }), OLDER, NEWEST],
        "cursor-1",
      ),
    );

    await user.click(button("Load older"));

    await waitFor(() => expect(button("uploads.deleted")).toHaveFocus());
  });
});

describe("the spinner of a resend", () => {
  const ROWS = deliveryPage([
    deliveryRow(),
    deliveryRow({ id: OTHER_DELIVERY_ID, type: "users.invited" }),
  ]);

  it("is only in the row that is resent, and the other row is off", async () => {
    const answer = holdAnswer(resendWebhookDelivery);
    const user = userEvent.setup();
    renderLog(ROWS);
    const other = within(rowOf("uploads.deleted")).getByRole("button", {
      name: "Resend",
    });

    await user.click(
      within(rowOf("users.invited")).getByRole("button", { name: "Resend" }),
    );

    expect(buttonsWithSpinner(rowOf("users.invited"))).toEqual(["Resend"]);
    expect(buttonsWithSpinner()).toEqual(["Resend"]);
    expectUnavailable(other);
    answer.resolve({ success: true, data: { deliveryId: "again" } });
    await waitFor(() => expect(buttonsWithSpinner()).toEqual([]));
    expectUsable(other);
  });

  it("is on Resend in the drawer while it runs", async () => {
    const answer = holdAnswer(resendWebhookDelivery);
    const user = userEvent.setup();
    const drawer = await openDelivery(user, { attemptLog: [attemptRow()] });
    await within(drawer).findByText("123 ms");
    expect(buttonsWithSpinner(drawer)).toEqual([]);

    await user.click(within(drawer).getByRole("button", { name: "Resend" }));

    expect(buttonsWithSpinner(drawer)).toEqual(["Resend"]);
    answer.resolve({ success: true, data: { deliveryId: "again" } });
    await waitFor(() => expect(buttonsWithSpinner(drawer)).toEqual([]));
  });
});

describe("the Columns button of the delivery log", () => {
  it("is once on the page, in one row with the heading and apart from the table", () => {
    renderLog(deliveryPage([deliveryRow()]));

    const row = screen.getByRole("heading", {
      name: "Delivery log",
    }).parentElement;
    const columns = screen.getByRole("button", { name: "Columns" });
    expect(row).toContainElement(columns);
    expect(row).not.toContainElement(screen.getByRole("table"));
    expect(
      screen.getByRole("heading", { name: "Delivery log" }),
    ).toAppearBefore(columns);
  });

  it("hides a column of the table", async () => {
    const user = userEvent.setup();
    renderLog(deliveryPage([deliveryRow()]));
    expect(
      screen.getByRole("columnheader", { name: "Attempts" }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Columns" }));
    await user.click(
      await screen.findByRole("switch", { name: /^attempts$/i }),
    );

    expect(
      screen.queryByRole("columnheader", { name: "Attempts" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("columnheader", { name: "Event" }),
    ).toBeInTheDocument();
  });

  it("is absent without deliveries", () => {
    renderLog(deliveryPage());

    expect(
      screen.queryByRole("button", { name: "Columns" }),
    ).not.toBeInTheDocument();
  });
});

describe("the frame of the delivery log", () => {
  it("is a card that holds the table alone", () => {
    renderLog(deliveryPage([deliveryRow()], "cursor-1"));

    const card = screen.getByRole("table").closest('[data-slot="card"]');
    expect(card).toBeInTheDocument();
    expect(card).not.toContainElement(
      screen.getByRole("heading", { name: "Delivery log" }),
    );
    expect(card).not.toContainElement(
      screen.getByRole("button", { name: "Columns" }),
    );
    expect(card).not.toContainElement(
      screen.getByRole("button", { name: "Load older" }),
    );
  });

  it("is absent without deliveries", () => {
    renderLog(deliveryPage());

    expect(
      screen.getByText("No deliveries yet.").closest('[data-slot="card"]'),
    ).toBeNull();
    expect(
      screen
        .getByRole("region", { name: "Delivery log" })
        .querySelector('[data-slot="card"]'),
    ).toBeNull();
  });
});

it("lists the translated column names in the Columns panel", async () => {
  const user = userEvent.setup();
  renderLog(deliveryPage([deliveryRow()]));
  await user.click(screen.getByRole("button", { name: "Columns" }));
  await screen.findAllByRole("switch");
  expect(
    screen
      .getAllByRole("switch")
      .map((item) => item.getAttribute("aria-label")),
  ).toEqual(["Event", "Status", "Attempts", "Status code", "Time"]);
});
