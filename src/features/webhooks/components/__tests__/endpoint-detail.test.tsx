import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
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

import type { WebhookEndpointRow } from "../../contracts/webhook.types";
import { EndpointDetail } from "../endpoint-detail";
import {
  byButton,
  byClickOutside,
  byEscape,
  deliveryCommands,
  deliveryPage,
  deliveryRow,
  endpointCommands,
  endpointRow,
  EVENTS,
  buttonsWithSpinner,
  expectBusyWithFocus,
  expectNoNavigation,
  expectUnavailable,
  expectUsable,
  holdAnswer,
  IMPERSONATION_HINT,
  inWebhooksApp,
  loadDelivery,
  loadOlder,
  push,
  refresh,
  renderInWebhooksApp,
  replace,
  resetWebhooksUi,
  ROTATE_BLOCKED_HINT,
  SECRET,
  toastError,
  toastSuccess,
  valueOf,
} from "./webhooks-ui-fixture";

const ID = "0190a000-0000-7000-8000-00000000e001";

const {
  updateWebhookEndpoint,
  setWebhookEndpointEnabled,
  rotateWebhookSecret,
  deleteWebhookEndpoint,
} = endpointCommands;
const { resendWebhookDelivery, sendWebhookTest } = deliveryCommands;

function detail(endpoint: Partial<WebhookEndpointRow>, impersonating: boolean) {
  return (
    <EndpointDetail
      endpoint={endpointRow(endpoint)}
      deliveries={deliveryPage([deliveryRow()])}
      events={EVENTS}
      impersonating={impersonating}
      loadOlder={loadOlder}
      loadDelivery={loadDelivery}
    />
  );
}

function renderDetail(
  endpoint: Partial<WebhookEndpointRow> = {},
  impersonating = false,
) {
  return renderInWebhooksApp(detail(endpoint, impersonating));
}

const button = (name: string) => screen.getByRole("button", { name });

async function openEditDialog(user: UserEvent) {
  await user.click(button("Edit"));
  return within(await screen.findByRole("dialog", { name: "Edit endpoint" }));
}

async function openConfirmation(user: UserEvent, name: string) {
  await user.click(button(name));
  return within(await screen.findByRole("alertdialog"));
}

async function expectConfirmationClosed() {
  await waitFor(() =>
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
  );
}

beforeEach(resetWebhooksUi);

describe("the state of an endpoint", () => {
  it.each([
    ["failures", "Disabled after repeated failures"],
    ["gone", "Disabled: the receiver answered 410 Gone"],
    ["manual", "Disabled"],
    [null, "Disabled"],
  ])(
    "disabled with the reason %s has the badge %s and can be enabled",
    (disabledReason, badge) => {
      renderDetail({ enabled: false, disabledReason });

      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
        "ERP",
      );
      expect(screen.getByText(badge)).toBeVisible();
      expect(button("Enable")).toBeEnabled();
      expect(
        screen.queryByRole("button", { name: "Disable" }),
      ).not.toBeInTheDocument();
    },
  );

  it("enabled has the badge Enabled and can be disabled", () => {
    renderDetail();

    expect(screen.getByText("Enabled")).toBeVisible();
    expect(button("Disable")).toBeEnabled();
    expect(
      screen.queryByRole("button", { name: "Enable" }),
    ).not.toBeInTheDocument();
  });

  it("Enable enables the endpoint and refreshes the page", async () => {
    const user = userEvent.setup();
    renderDetail({ enabled: false, disabledReason: "failures" });

    await user.click(button("Enable"));

    await waitFor(() =>
      expect(toastSuccess).toHaveBeenCalledWith("Endpoint enabled"),
    );
    expect(setWebhookEndpointEnabled).toHaveBeenCalledWith({
      id: ID,
      enabled: true,
    });
    expect(refresh).toHaveBeenCalled();
  });

  it("Disable disables the endpoint and refreshes the page", async () => {
    const user = userEvent.setup();
    renderDetail();

    await user.click(button("Disable"));

    await waitFor(() =>
      expect(toastSuccess).toHaveBeenCalledWith("Endpoint disabled"),
    );
    expect(setWebhookEndpointEnabled).toHaveBeenCalledWith({
      id: ID,
      enabled: false,
    });
    expect(refresh).toHaveBeenCalled();
  });

  it("a refused change shows its message and no success", async () => {
    setWebhookEndpointEnabled.mockResolvedValue({
      success: false,
      code: "webhooks.endpoint-not-found",
      error: "Endpoint not found.",
    });
    const user = userEvent.setup();
    renderDetail();

    await user.click(button("Disable"));

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith("Endpoint not found."),
    );
    expect(toastSuccess).not.toHaveBeenCalled();
  });
});

describe("editing an endpoint", () => {
  it("starts with the saved values and nothing to save", async () => {
    const user = userEvent.setup();
    renderDetail();
    const dialog = await openEditDialog(user);

    expect(dialog.getByLabelText("URL")).toHaveValue(
      "https://hooks.example.com/in",
    );
    expect(dialog.getByLabelText("Description")).toHaveValue("ERP");
    expect(
      dialog.getByRole("checkbox", { name: /^uploads\.deleted/ }),
    ).toBeChecked();
    expect(
      dialog.getByRole("checkbox", { name: /^users\.invited/ }),
    ).toBeChecked();
    expect(
      dialog.getByRole("checkbox", { name: /^users\.invitation-canceled/ }),
    ).not.toBeChecked();
    expect(dialog.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("sends only a changed description", async () => {
    const user = userEvent.setup();
    renderDetail();
    const dialog = await openEditDialog(user);

    await user.type(dialog.getByLabelText("Description"), " 2");
    await user.click(dialog.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(updateWebhookEndpoint).toHaveBeenCalled());
    expect(updateWebhookEndpoint.mock.calls).toStrictEqual([
      [{ id: ID, description: "ERP 2" }],
    ]);
    await waitFor(() =>
      expect(toastSuccess).toHaveBeenCalledWith("Endpoint saved"),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(refresh).toHaveBeenCalled();
  });

  it("sends only a changed address", async () => {
    const user = userEvent.setup();
    renderDetail();
    const dialog = await openEditDialog(user);

    await user.type(dialog.getByLabelText("URL"), "-2");
    await user.click(dialog.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(updateWebhookEndpoint).toHaveBeenCalled());
    expect(updateWebhookEndpoint.mock.calls).toStrictEqual([
      [{ id: ID, url: "https://hooks.example.com/in-2" }],
    ]);
  });

  it("sends only changed events", async () => {
    const user = userEvent.setup();
    renderDetail();
    const dialog = await openEditDialog(user);

    await user.click(
      dialog.getByRole("checkbox", { name: /^uploads\.deleted/ }),
    );
    await user.click(dialog.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(updateWebhookEndpoint).toHaveBeenCalled());
    expect(updateWebhookEndpoint.mock.calls).toStrictEqual([
      [{ id: ID, events: ["users.invited"] }],
    ]);
  });

  it("has nothing to save after a change is taken back", async () => {
    const user = userEvent.setup();
    renderDetail();
    const dialog = await openEditDialog(user);
    const save = dialog.getByRole("button", { name: "Save" });
    const event = dialog.getByRole("checkbox", { name: /^uploads\.deleted/ });

    await user.type(dialog.getByLabelText("Description"), "x");
    expect(save).toBeEnabled();
    await user.type(dialog.getByLabelText("Description"), "{Backspace}");
    expect(save).toBeDisabled();
    await user.click(event);
    expect(save).toBeEnabled();
    await user.click(event);
    expect(save).toBeDisabled();
  });

  it("cannot be saved with an empty field", async () => {
    const user = userEvent.setup();
    renderDetail();
    const dialog = await openEditDialog(user);
    const save = dialog.getByRole("button", { name: "Save" });

    await user.clear(dialog.getByLabelText("Description"));
    expect(save).toBeDisabled();
    await user.type(dialog.getByLabelText("Description"), "ERP 2");
    expect(save).toBeEnabled();
    await user.clear(dialog.getByLabelText("URL"));
    expect(save).toBeDisabled();
  });

  it("cannot be saved without an event", async () => {
    const user = userEvent.setup();
    renderDetail();
    const dialog = await openEditDialog(user);

    await user.click(
      dialog.getByRole("checkbox", { name: /^uploads\.deleted/ }),
    );
    await user.click(dialog.getByRole("checkbox", { name: /^users\.invited/ }));

    expect(dialog.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("shows a refused address at its field and keeps the form", async () => {
    updateWebhookEndpoint.mockResolvedValue({
      success: false,
      code: "webhooks.invalid-url",
      error: "Enter an https:// address of a public server.",
    });
    const user = userEvent.setup();
    renderDetail();
    const dialog = await openEditDialog(user);
    await user.type(dialog.getByLabelText("URL"), "-2");

    await user.click(dialog.getByRole("button", { name: "Save" }));

    expect(
      await dialog.findByText("Enter an https:// address of a public server."),
    ).toBeVisible();
    expect(dialog.getByLabelText("URL")).toBeInvalid();
    expect(dialog.getByLabelText("URL")).toHaveValue(
      "https://hooks.example.com/in-2",
    );
    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it("moves the focus to a refused address", async () => {
    updateWebhookEndpoint.mockResolvedValue({
      success: false,
      code: "webhooks.invalid-url",
      error: "Enter an https:// address of a public server.",
    });
    const user = userEvent.setup();
    renderDetail();
    const dialog = await openEditDialog(user);
    await user.type(dialog.getByLabelText("URL"), "-2");

    await user.click(dialog.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(dialog.getByLabelText("URL")).toHaveFocus());
  });

  it("starts with the new values after the page is refreshed", async () => {
    const user = userEvent.setup();
    const { rerender } = renderDetail();
    rerender(inWebhooksApp(detail({ description: "ERP 2" }, false)));

    const dialog = await openEditDialog(user);

    expect(dialog.getByLabelText("Description")).toHaveValue("ERP 2");
    expect(dialog.getByRole("button", { name: "Save" })).toBeDisabled();
  });
});

describe("editing an endpoint while a refresh changes it", () => {
  it("sends only the typed description after the address changed", async () => {
    const user = userEvent.setup();
    const { rerender } = renderDetail();
    const dialog = await openEditDialog(user);

    rerender(
      inWebhooksApp(detail({ url: "https://new.example.com/in" }, false)),
    );
    await user.type(dialog.getByLabelText("Description"), " 2");
    await user.click(dialog.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(updateWebhookEndpoint).toHaveBeenCalled());
    expect(updateWebhookEndpoint.mock.calls).toStrictEqual([
      [{ id: ID, description: "ERP 2" }],
    ]);
  });

  it("sends only the typed address after the description and the events changed", async () => {
    const user = userEvent.setup();
    const { rerender } = renderDetail();
    const dialog = await openEditDialog(user);

    rerender(
      inWebhooksApp(
        detail({ description: "CRM", events: ["users.invited"] }, false),
      ),
    );
    await user.type(dialog.getByLabelText("URL"), "-2");
    await user.click(dialog.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(updateWebhookEndpoint).toHaveBeenCalled());
    expect(updateWebhookEndpoint.mock.calls).toStrictEqual([
      [{ id: ID, url: "https://hooks.example.com/in-2" }],
    ]);
  });

  it("has nothing to save when nothing was typed", async () => {
    const user = userEvent.setup();
    const { rerender } = renderDetail();
    const dialog = await openEditDialog(user);

    rerender(
      inWebhooksApp(detail({ url: "https://new.example.com/in" }, false)),
    );

    expect(dialog.getByRole("button", { name: "Save" })).toBeDisabled();
  });
});

describe("closing a dialog of the endpoint page", () => {
  const FORM_WAYS = [
    ["the Escape key", byEscape],
    ["a click outside", byClickOutside],
    ["the close button", byButton("Close")],
  ] as const;

  it.each(FORM_WAYS)(
    "works for the edit form with %s before it is sent",
    async (_, close) => {
      const user = userEvent.setup();
      renderDetail();
      await openEditDialog(user);

      await close(user);

      await waitFor(() =>
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
      );
    },
  );

  it.each(FORM_WAYS)(
    "does not work for the edit form with %s until the answer, and a late refusal is shown in it",
    async (_, close) => {
      const answer = holdAnswer(updateWebhookEndpoint);
      const user = userEvent.setup();
      renderDetail();
      const form = await openEditDialog(user);
      await user.type(form.getByLabelText("URL"), "-2");
      await user.click(form.getByRole("button", { name: "Save" }));

      await close(user);
      answer.resolve({
        success: false,
        code: "webhooks.invalid-url",
        error: "Enter an https:// address of a public server.",
      });

      const refused = await screen.findByText(
        "Enter an https:// address of a public server.",
      );
      const dialog = screen.getByRole("dialog", { name: "Edit endpoint" });
      expect(dialog).toContainElement(refused);
      expect(within(dialog).getByLabelText("URL")).toHaveValue(
        "https://hooks.example.com/in-2",
      );

      await close(user);

      await waitFor(() =>
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
      );
    },
  );

  const CONFIRMATIONS = [
    { name: "Rotate secret", command: rotateWebhookSecret },
    { name: "Delete endpoint", command: deleteWebhookEndpoint },
  ];
  const HELD_CONFIRMATIONS = CONFIRMATIONS.flatMap((confirmation) => [
    { ...confirmation, way: "the Escape key", close: byEscape },
    { ...confirmation, way: "a click outside", close: byClickOutside },
    { ...confirmation, way: "the Cancel button", close: byButton("Cancel") },
  ]);

  it.each(HELD_CONFIRMATIONS)(
    "does not work for the confirmation of $name with $way until the answer",
    async ({ name, command, close }) => {
      const answer = holdAnswer(command);
      const user = userEvent.setup();
      renderDetail();
      const confirmation = await openConfirmation(user, name);
      await user.click(confirmation.getByRole("button", { name }));

      await close(user);
      answer.resolve({
        success: false,
        code: "webhooks.failed",
        error: "The webhook change could not be saved.",
      });

      const dialog = within(screen.getByRole("alertdialog"));
      expect(await dialog.findByRole("alert")).toHaveTextContent(
        "The webhook change could not be saved.",
      );
      await waitFor(() =>
        expect(dialog.getByRole("button", { name })).toBeEnabled(),
      );

      await byEscape(user);

      await expectConfirmationClosed();
    },
  );

  it.each(CONFIRMATIONS)(
    "$name opened again shows no message of an earlier refusal",
    async ({ name, command }) => {
      command.mockResolvedValue({
        success: false,
        code: "webhooks.failed",
        error: "The webhook change could not be saved.",
      });
      const user = userEvent.setup();
      renderDetail();
      const refused = await openConfirmation(user, name);
      await user.click(refused.getByRole("button", { name }));
      await refused.findByRole("alert");
      await user.click(refused.getByRole("button", { name: "Cancel" }));
      await expectConfirmationClosed();

      const again = await openConfirmation(user, name);

      expect(again.getByRole("button", { name })).toBeEnabled();
      expect(again.queryByRole("alert")).not.toBeInTheDocument();
      expect(
        again.queryByText("The webhook change could not be saved."),
      ).not.toBeInTheDocument();
    },
  );

  it.each(CONFIRMATIONS)(
    "$name confirmed twice gives one call",
    async ({ name, command }) => {
      const answer = holdAnswer(command);
      const user = userEvent.setup();
      renderDetail();
      const confirmation = await openConfirmation(user, name);

      await user.click(confirmation.getByRole("button", { name }));
      await user.click(confirmation.getByRole("button", { name }));
      answer.resolve({ success: true, data: { secret: SECRET } });
      await expectConfirmationClosed();

      expect(command.mock.calls).toStrictEqual([[{ id: ID }]]);
    },
  );
});

describe("a write of the endpoint page that fails", () => {
  const DIRECT_WRITES = [
    {
      name: "Send test message",
      endpoint: {},
      command: sendWebhookTest,
      act: byButton("Send test message"),
    },
    {
      name: "Resend",
      endpoint: {},
      command: resendWebhookDelivery,
      act: byButton("Resend"),
    },
    {
      name: "Disable",
      endpoint: {},
      command: setWebhookEndpointEnabled,
      act: byButton("Disable"),
    },
    {
      name: "Enable",
      endpoint: { enabled: false, disabledReason: "manual" },
      command: setWebhookEndpointEnabled,
      act: byButton("Enable"),
    },
    {
      name: "Save",
      endpoint: {},
      command: updateWebhookEndpoint,
      act: async (user: UserEvent) => {
        const dialog = await openEditDialog(user);
        await user.type(dialog.getByLabelText("Description"), " 2");
        await user.click(dialog.getByRole("button", { name: "Save" }));
      },
    },
  ];
  const CONFIRMED_WRITES = [
    {
      name: "Rotate secret",
      endpoint: {},
      command: rotateWebhookSecret,
      act: async (user: UserEvent) => {
        const dialog = await openConfirmation(user, "Rotate secret");
        await user.click(dialog.getByRole("button", { name: "Rotate secret" }));
      },
    },
    {
      name: "Delete endpoint",
      endpoint: {},
      command: deleteWebhookEndpoint,
      act: async (user: UserEvent) => {
        const dialog = await openConfirmation(user, "Delete endpoint");
        await user.click(
          dialog.getByRole("button", { name: "Delete endpoint" }),
        );
      },
    },
  ];

  it.each([...DIRECT_WRITES, ...CONFIRMED_WRITES])(
    "$name without a connection shows an error and can be used again",
    async ({ name, endpoint, command, act }) => {
      command.mockRejectedValue(new Error("offline"));
      const user = userEvent.setup();
      renderDetail(endpoint);

      await act(user);

      await waitFor(() =>
        expect(toastError.mock.calls).toEqual([
          ["Connection error. Please try again."],
        ]),
      );
      await waitFor(() => expectUsable(button(name)));
      expect(toastSuccess).not.toHaveBeenCalled();
      expectNoNavigation();
    },
  );

  it.each(CONFIRMED_WRITES)(
    "$name refused keeps the message in the dialog and refreshes the page data",
    async ({ endpoint, command, act }) => {
      command.mockResolvedValue({
        success: false,
        code: "webhooks.endpoint-not-found",
        error: "Endpoint not found.",
      });
      const user = userEvent.setup();
      renderDetail(endpoint);

      await act(user);

      const dialog = within(screen.getByRole("alertdialog"));
      expect(await dialog.findByRole("alert")).toHaveTextContent(
        "Endpoint not found.",
      );
      await waitFor(() => expect(refresh).toHaveBeenCalled());
      expect(toastError).not.toHaveBeenCalled();
      expect(toastSuccess).not.toHaveBeenCalled();
      expectNoNavigation();
    },
  );

  it.each(DIRECT_WRITES)(
    "$name refused refreshes the page data",
    async ({ endpoint, command, act }) => {
      command.mockResolvedValue({
        success: false,
        code: "webhooks.endpoint-disabled",
        error: "The endpoint is disabled. Enable the endpoint first.",
      });
      const user = userEvent.setup();
      renderDetail(endpoint);

      await act(user);

      await waitFor(() =>
        expect(toastError).toHaveBeenCalledWith(
          "The endpoint is disabled. Enable the endpoint first.",
        ),
      );
      await waitFor(() => expect(refresh).toHaveBeenCalled());
      expect(toastSuccess).not.toHaveBeenCalled();
      expectNoNavigation();
    },
  );
});

describe("editing an endpoint with an event that no longer exists", () => {
  const CATALOG = [
    {
      name: "api-keys.created",
      module: "api-keys",
      description: "An API key was created in the organization",
    },
    ...EVENTS,
  ];

  async function openForm(user: UserEvent) {
    renderInWebhooksApp(
      <EndpointDetail
        endpoint={endpointRow({ events: ["uploads.deleted", "old.event"] })}
        deliveries={deliveryPage()}
        events={CATALOG}
        impersonating={false}
        loadOlder={loadOlder}
        loadDelivery={loadDelivery}
      />,
    );
    return openEditDialog(user);
  }

  it("shows the event in its own group, checked and locked", async () => {
    const dialog = await openForm(userEvent.setup());
    const group = within(
      dialog.getByRole("group", { name: "No longer available" }),
    );

    expect(group.getAllByRole("checkbox")).toHaveLength(1);
    const removed = group.getByRole("checkbox", { name: /^old\.event/ });
    expect(removed).toBeChecked();
    expect(removed).toHaveAttribute("aria-disabled", "true");
    expect(
      group.getByText("These events no longer exist and are not sent."),
    ).toBeVisible();
    expect(dialog.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("sends no events when only the description changed", async () => {
    const user = userEvent.setup();
    const dialog = await openForm(user);

    await user.type(dialog.getByLabelText("Description"), " 2");
    await user.click(dialog.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(updateWebhookEndpoint).toHaveBeenCalled());
    expect(updateWebhookEndpoint.mock.calls).toStrictEqual([
      [{ id: ID, description: "ERP 2" }],
    ]);
  });

  it("leaves the event out when the events changed", async () => {
    const user = userEvent.setup();
    const dialog = await openForm(user);

    await user.click(
      dialog.getByRole("checkbox", { name: /^api-keys\.created/ }),
    );
    await user.click(dialog.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(updateWebhookEndpoint).toHaveBeenCalled());
    expect(updateWebhookEndpoint.mock.calls).toStrictEqual([
      [{ id: ID, events: expect.any(Array) }],
    ]);
    const [{ events }] = updateWebhookEndpoint.mock.calls[0] as [
      { events: string[] },
    ];
    expect(events.toSorted()).toEqual(["api-keys.created", "uploads.deleted"]);
  });

  it("cannot be saved with the event as the only one left", async () => {
    const user = userEvent.setup();
    const dialog = await openForm(user);

    await user.click(
      dialog.getByRole("checkbox", { name: /^uploads\.deleted/ }),
    );

    expect(dialog.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("has no such group when every event exists", async () => {
    const user = userEvent.setup();
    renderDetail();
    const dialog = await openEditDialog(user);

    expect(
      dialog.queryByRole("group", { name: "No longer available" }),
    ).not.toBeInTheDocument();
    expect(
      dialog.queryByText("These events no longer exist and are not sent."),
    ).not.toBeInTheDocument();
  });
});

describe("rotating the secret", () => {
  it("asks first and calls nothing before the answer", async () => {
    const user = userEvent.setup();
    renderDetail();
    const confirmation = await openConfirmation(user, "Rotate secret");

    expect(
      confirmation.getByText("The previous secret keeps working for 24 hours."),
    ).toBeVisible();
    expect(rotateWebhookSecret).not.toHaveBeenCalled();
  });

  it("canceled calls nothing", async () => {
    const user = userEvent.setup();
    renderDetail();
    const confirmation = await openConfirmation(user, "Rotate secret");

    await user.click(confirmation.getByRole("button", { name: "Cancel" }));

    await expectConfirmationClosed();
    expect(rotateWebhookSecret).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("confirmed shows the new secret once", async () => {
    const user = userEvent.setup();
    renderDetail();
    const confirmation = await openConfirmation(user, "Rotate secret");

    await user.click(
      confirmation.getByRole("button", { name: "Rotate secret" }),
    );

    const dialog = within(
      await screen.findByRole("dialog", { name: "Signing secret" }),
    );
    expect(rotateWebhookSecret.mock.calls).toStrictEqual([[{ id: ID }]]);
    expect(
      dialog.getByText("whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw"),
    ).toBeVisible();
    expect(
      dialog.getByText("Copy the secret now. It will not be shown again."),
    ).toBeVisible();

    await user.click(dialog.getByRole("button", { name: "Done" }));

    await waitFor(() =>
      expect(document.documentElement.innerHTML).not.toContain(SECRET),
    );
  });

  it("refused shows the message and no secret dialog", async () => {
    rotateWebhookSecret.mockResolvedValue({
      success: false,
      code: "webhooks.rotation-pending",
      error:
        "The previous secret is still valid. Try again after it expires, or delete the endpoint and add it again.",
    });
    const user = userEvent.setup();
    renderDetail();
    const confirmation = await openConfirmation(user, "Rotate secret");

    await user.click(
      confirmation.getByRole("button", { name: "Rotate secret" }),
    );

    expect(await confirmation.findByRole("alert")).toHaveTextContent(
      "The previous secret is still valid. Try again after it expires, or delete the endpoint and add it again.",
    );
    expect(toastError).not.toHaveBeenCalled();
    expect(
      screen.queryByRole("dialog", { name: "Signing secret" }),
    ).not.toBeInTheDocument();
  });
});

describe("deleting an endpoint", () => {
  it("canceled calls nothing", async () => {
    const user = userEvent.setup();
    renderDetail();
    const confirmation = await openConfirmation(user, "Delete endpoint");

    expect(
      confirmation.getByText("Delete the endpoint and its delivery log?"),
    ).toBeVisible();
    await user.click(confirmation.getByRole("button", { name: "Cancel" }));

    await expectConfirmationClosed();
    expect(deleteWebhookEndpoint).not.toHaveBeenCalled();
    expectNoNavigation();
  });

  it("confirmed deletes it and opens the list", async () => {
    const user = userEvent.setup();
    renderDetail();
    const confirmation = await openConfirmation(user, "Delete endpoint");
    expect(deleteWebhookEndpoint).not.toHaveBeenCalled();

    await user.click(
      confirmation.getByRole("button", { name: "Delete endpoint" }),
    );

    await waitFor(() => expect(replace.mock.calls).toEqual([["/webhooks"]]));
    expect(push).not.toHaveBeenCalled();
    expect(deleteWebhookEndpoint.mock.calls).toStrictEqual([[{ id: ID }]]);
    expect(toastSuccess).toHaveBeenCalledWith("Endpoint deleted");
  });

  it("refused shows the message and stays on the page", async () => {
    deleteWebhookEndpoint.mockResolvedValue({
      success: false,
      code: "webhooks.failed",
      error: "The webhook change could not be saved.",
    });
    const user = userEvent.setup();
    renderDetail();
    const confirmation = await openConfirmation(user, "Delete endpoint");

    await user.click(
      confirmation.getByRole("button", { name: "Delete endpoint" }),
    );

    expect(await confirmation.findByRole("alert")).toHaveTextContent(
      "The webhook change could not be saved.",
    );
    expect(toastError).not.toHaveBeenCalled();
    expectNoNavigation();
    expect(toastSuccess).not.toHaveBeenCalled();
  });
});

describe("sending a test message", () => {
  it("queues it and refreshes the log", async () => {
    const user = userEvent.setup();
    renderDetail();

    await user.click(button("Send test message"));

    await waitFor(() =>
      expect(toastSuccess).toHaveBeenCalledWith(
        "The test message will be sent shortly",
      ),
    );
    expect(sendWebhookTest.mock.calls).toStrictEqual([[{ id: ID }]]);
    expect(refresh).toHaveBeenCalled();
  });

  it("is off for a disabled endpoint", () => {
    renderDetail({ enabled: false, disabledReason: "manual" });

    expectUnavailable(button("Send test message"));
  });

  it("over the limit shows the message of the limit", async () => {
    sendWebhookTest.mockResolvedValue({
      success: false,
      code: "webhooks.too-many-manual-deliveries",
      error:
        "An organization can send at most 10 test messages and resends in 60 seconds. Try again in a minute.",
    });
    const user = userEvent.setup();
    renderDetail();

    await user.click(button("Send test message"));

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        "An organization can send at most 10 test messages and resends in 60 seconds. Try again in a minute.",
      ),
    );
    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it("does not send a second one on a second click", async () => {
    let answer: (result: unknown) => void = () => undefined;
    sendWebhookTest.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const user = userEvent.setup();
    renderDetail();

    await user.click(button("Send test message"));
    await user.click(button("Send test message"));
    answer({ success: true, data: { deliveryId: "test" } });
    await waitFor(() => expect(toastSuccess).toHaveBeenCalled());

    expect(sendWebhookTest).toHaveBeenCalledTimes(1);
    expectUsable(button("Send test message"));
  });

  it("keeps the focus on the button while it runs and after it", async () => {
    const answer = holdAnswer(sendWebhookTest);
    const user = userEvent.setup();
    renderDetail();

    await user.click(button("Send test message"));
    expectBusyWithFocus(button("Send test message"));
    await user.keyboard("{Enter}");
    answer.resolve({ success: true, data: { deliveryId: "test" } });

    await waitFor(() => expectUsable(button("Send test message")));
    expect(button("Send test message")).toHaveFocus();
    expect(sendWebhookTest).toHaveBeenCalledTimes(1);
  });
});

describe("the endpoint page while impersonating", () => {
  it("does not let the secret be rotated and says why", () => {
    renderDetail({}, true);

    expect(button("Rotate secret")).toBeDisabled();
    expect(screen.getByText(ROTATE_BLOCKED_HINT)).toBeVisible();
    expect(screen.queryByText(IMPERSONATION_HINT)).not.toBeInTheDocument();
  });

  it("keeps the address read-only and lets the description be saved", async () => {
    const user = userEvent.setup();
    renderDetail({}, true);
    const dialog = await openEditDialog(user);

    expect(dialog.getByLabelText("URL")).toHaveAttribute("readonly");
    expect(dialog.getByText(IMPERSONATION_HINT)).toBeVisible();
    await user.type(dialog.getByLabelText("URL"), "-2");
    await user.type(dialog.getByLabelText("Description"), " 2");
    await user.click(dialog.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(updateWebhookEndpoint).toHaveBeenCalled());
    expect(updateWebhookEndpoint.mock.calls).toStrictEqual([
      [{ id: ID, description: "ERP 2" }],
    ]);
  });

  it("still sends a test message and resends a delivery", async () => {
    const user = userEvent.setup();
    renderDetail({}, true);

    await user.click(button("Send test message"));
    await waitFor(() => expect(sendWebhookTest).toHaveBeenCalledTimes(1));
    await waitFor(() => expectUsable(button("Resend")));
    await user.click(button("Resend"));

    await waitFor(() => expect(resendWebhookDelivery).toHaveBeenCalledTimes(1));
  });

  it("has no hint and an editable address in a normal session", async () => {
    const user = userEvent.setup();
    renderDetail();

    expect(button("Rotate secret")).toBeEnabled();
    expect(screen.queryByText(ROTATE_BLOCKED_HINT)).not.toBeInTheDocument();
    expect(screen.queryByText(IMPERSONATION_HINT)).not.toBeInTheDocument();
    const dialog = await openEditDialog(user);
    expect(dialog.getByLabelText("URL")).not.toHaveAttribute("readonly");
  });
});

describe("the summary of an endpoint", () => {
  it("shows the whole address, the number of events and Never", () => {
    renderDetail();

    expect(valueOf(document.body, "URL")).toBe("https://hooks.example.com/in");
    expect(valueOf(document.body, "Events")).toBe("2");
    expect(valueOf(document.body, "Last delivered")).toBe("Never");
  });

  it("has a link back to the list", () => {
    renderDetail();

    expect(screen.getByRole("link", { name: "Webhooks" })).toHaveAttribute(
      "href",
      "/webhooks",
    );
  });
});

describe("the fields of the edit form", () => {
  it("replacing one of two events sends the new list", async () => {
    const user = userEvent.setup();
    renderDetail({ events: ["uploads.deleted", "users.invited"] });
    const dialog = await openEditDialog(user);

    await user.click(
      dialog.getByRole("checkbox", { name: /^uploads\.deleted/ }),
    );
    await user.click(
      dialog.getByRole("checkbox", { name: /^users\.invitation-canceled/ }),
    );
    expect(dialog.getByRole("button", { name: "Save" })).toBeEnabled();
    await user.click(dialog.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(updateWebhookEndpoint.mock.calls).toStrictEqual([
        [{ id: ID, events: ["users.invited", "users.invitation-canceled"] }],
      ]),
    );
  });

  it("have nothing to save after spaces are typed behind the address", async () => {
    const user = userEvent.setup();
    renderDetail();
    const dialog = await openEditDialog(user);

    await user.type(dialog.getByLabelText("URL"), "  ");

    expect(dialog.getByLabelText("URL")).toHaveValue(
      "https://hooks.example.com/in  ",
    );
    expect(dialog.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("explain a read-only address to a screen reader while impersonating", async () => {
    const user = userEvent.setup();
    renderDetail({}, true);
    const dialog = await openEditDialog(user);

    expect(dialog.getByLabelText("URL")).toHaveAccessibleDescription(
      "Not available while you act as another user",
    );
  });
});

describe("a confirmation of the endpoint page", () => {
  it("shows no message of a refusal that a later success followed", async () => {
    rotateWebhookSecret.mockResolvedValueOnce({
      success: false,
      code: "webhooks.failed",
      error: "The webhook change could not be saved.",
    });
    const user = userEvent.setup();
    renderDetail();
    const refused = await openConfirmation(user, "Rotate secret");
    await user.click(refused.getByRole("button", { name: "Rotate secret" }));
    await refused.findByRole("alert");
    await waitFor(() =>
      expectUsable(refused.getByRole("button", { name: "Rotate secret" })),
    );
    await user.click(refused.getByRole("button", { name: "Rotate secret" }));
    await user.click(await screen.findByRole("button", { name: "Done" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );

    const again = await openConfirmation(user, "Rotate secret");

    expect(again.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("cannot be canceled while its command runs", async () => {
    const answer = holdAnswer(rotateWebhookSecret);
    const user = userEvent.setup();
    renderDetail();
    const confirmation = await openConfirmation(user, "Rotate secret");

    await user.click(
      confirmation.getByRole("button", { name: "Rotate secret" }),
    );

    expect(confirmation.getByRole("button", { name: "Cancel" })).toBeDisabled();
    answer.resolve({ success: true, data: { secret: SECRET } });
    await expectConfirmationClosed();
  });
});

describe("the new secret after a rotation", () => {
  async function rotate(user: UserEvent) {
    // WHY: Safari gives no focus to a clicked button, and fireEvent.click does the same.
    fireEvent.click(button("Rotate secret"));
    const confirmation = within(await screen.findByRole("alertdialog"));
    await user.click(
      confirmation.getByRole("button", { name: "Rotate secret" }),
    );
    await screen.findByRole("dialog", { name: "Signing secret" });
    await expectConfirmationClosed();
  }

  it("stays on the screen after a click outside", async () => {
    const user = userEvent.setup();
    renderDetail();
    await rotate(user);

    await byClickOutside(user);
    await user.click(button("Copy secret"));

    await waitFor(() =>
      expect(toastSuccess).toHaveBeenCalledWith("Secret copied"),
    );
    expect(screen.getByText(SECRET)).toBeVisible();
  });

  it("returns the focus to Rotate secret, also when the click gave it none", async () => {
    const user = userEvent.setup();
    renderDetail();
    await rotate(user);

    await user.click(button("Done"));

    await waitFor(() => expect(button("Rotate secret")).toHaveFocus());
  });
});

describe("enabling and disabling an endpoint", () => {
  it("does not send a second change on a second click", async () => {
    const answer = holdAnswer(setWebhookEndpointEnabled);
    const user = userEvent.setup();
    renderDetail();

    await user.click(button("Disable"));
    await user.click(button("Disable"));
    answer.resolve({ success: true });
    await waitFor(() => expect(toastSuccess).toHaveBeenCalled());

    expect(setWebhookEndpointEnabled.mock.calls).toStrictEqual([
      [{ id: ID, enabled: false }],
    ]);
  });

  it("refused without a message shows a general one", async () => {
    setWebhookEndpointEnabled.mockResolvedValue({ success: false });
    const user = userEvent.setup();
    renderDetail();

    await user.click(button("Disable"));

    await waitFor(() =>
      expect(toastError.mock.calls).toEqual([
        ["Something went wrong. Please try again."],
      ]),
    );
  });
});

describe("the spinner of the endpoint page", () => {
  it.each([
    {
      name: "Send test message",
      other: "Disable",
      endpoint: {},
      command: sendWebhookTest,
    },
    {
      name: "Disable",
      other: "Send test message",
      endpoint: {},
      command: setWebhookEndpointEnabled,
    },
    {
      name: "Enable",
      other: "Send test message",
      endpoint: { enabled: false, disabledReason: "manual" },
      command: setWebhookEndpointEnabled,
    },
  ])(
    "is only on $name while it runs, and $other is off",
    async ({ name, other, endpoint, command }) => {
      const answer = holdAnswer(command);
      const user = userEvent.setup();
      renderDetail(endpoint);
      expect(buttonsWithSpinner()).toEqual([]);

      await user.click(button(name));

      expect(buttonsWithSpinner()).toEqual([name]);
      expectUnavailable(button(name));
      expectUnavailable(button(other));
      answer.resolve({ success: true, data: { deliveryId: "test" } });
      await waitFor(() => expect(buttonsWithSpinner()).toEqual([]));
    },
  );
});

describe("the endpoint page in Polish while impersonating", () => {
  it("says that a new secret cannot be generated", () => {
    renderInWebhooksApp(detail({}, true), { locale: "pl" });

    expect(button("Wygeneruj nowy sekret")).toBeDisabled();
    expect(
      screen.getByText(
        "Nie możesz wygenerować nowego sekretu, gdy działasz jako inny użytkownik.",
      ),
    ).toBeVisible();
  });
});
