import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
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

import { EndpointDetail } from "../endpoint-detail";
import { WebhookEndpointsTable } from "../webhook-endpoints-table";
import {
  deliveryCommands,
  deliveryPage,
  deliveryRow,
  endpointCommands,
  endpointRow,
  EVENTS,
  expectServiceModeDialogClosed,
  findServiceModeDialog,
  loadDelivery,
  loadOlder,
  navigate,
  refresh,
  renderInWebhooksApp,
  resetWebhooksUi,
  SECRET,
  toastError,
  toastSuccess,
} from "./webhooks-ui-fixture";

const ID = "0190a000-0000-7000-8000-00000000e001";

const press = (name: string) => (user: UserEvent) =>
  user.click(screen.getByRole("button", { name }));

function confirm(name: string) {
  return async (user: UserEvent) => {
    await press(name)(user);
    const confirmation = within(await screen.findByRole("alertdialog"));
    await user.click(confirmation.getByRole("button", { name }));
  };
}

async function addEndpoint(user: UserEvent) {
  await press("Add endpoint")(user);
  const dialog = within(await screen.findByRole("dialog"));
  await user.type(dialog.getByLabelText("URL"), "https://hooks.example.com/in");
  await user.type(dialog.getByLabelText("Description"), "ERP");
  await user.click(dialog.getByRole("checkbox", { name: /^uploads\.deleted/ }));
  await user.click(dialog.getByRole("button", { name: "Add" }));
}

async function editDescription(user: UserEvent) {
  await press("Edit")(user);
  const dialog = within(await screen.findByRole("dialog"));
  await user.type(dialog.getByLabelText("Description"), " 2");
  await user.click(dialog.getByRole("button", { name: "Save" }));
}

async function resendFromDetails(user: UserEvent) {
  loadDelivery.mockResolvedValue({ ...deliveryRow(), attemptLog: [] });
  await press("Details")(user);
  const drawer = within(await screen.findByRole("dialog"));
  await user.click(drawer.getByRole("button", { name: "Resend" }));
}

function renderList() {
  renderInWebhooksApp(
    <WebhookEndpointsTable
      endpoints={[]}
      events={EVENTS}
      impersonating={false}
    />,
    { serviceMode: true },
  );
}

function renderDetail(enabled: boolean) {
  renderInWebhooksApp(
    <EndpointDetail
      endpoint={endpointRow({
        enabled,
        disabledReason: enabled ? null : "manual",
      })}
      deliveries={deliveryPage([deliveryRow()])}
      events={EVENTS}
      impersonating={false}
      loadOlder={loadOlder}
      loadDelivery={loadDelivery}
    />,
    { serviceMode: true },
  );
}

const WRITES = [
  {
    write: "adding an endpoint",
    open: renderList,
    act: addEndpoint,
    command: endpointCommands.createWebhookEndpoint,
    input: {
      url: "https://hooks.example.com/in",
      description: "ERP",
      events: ["uploads.deleted"],
    },
  },
  {
    write: "editing an endpoint",
    open: () => renderDetail(true),
    act: editDescription,
    command: endpointCommands.updateWebhookEndpoint,
    input: { id: ID, description: "ERP 2" },
  },
  {
    write: "disabling an endpoint",
    open: () => renderDetail(true),
    act: press("Disable"),
    command: endpointCommands.setWebhookEndpointEnabled,
    input: { id: ID, enabled: false },
  },
  {
    write: "enabling an endpoint",
    open: () => renderDetail(false),
    act: press("Enable"),
    command: endpointCommands.setWebhookEndpointEnabled,
    input: { id: ID, enabled: true },
  },
  {
    write: "rotating the secret",
    open: () => renderDetail(true),
    act: confirm("Rotate secret"),
    command: endpointCommands.rotateWebhookSecret,
    input: { id: ID },
  },
  {
    write: "deleting an endpoint",
    open: () => renderDetail(true),
    act: confirm("Delete endpoint"),
    command: endpointCommands.deleteWebhookEndpoint,
    input: { id: ID },
  },
  {
    write: "sending a test message",
    open: () => renderDetail(true),
    act: press("Send test message"),
    command: deliveryCommands.sendWebhookTest,
    input: { id: ID },
  },
  {
    write: "resending a delivery",
    open: () => renderDetail(true),
    act: press("Resend"),
    command: deliveryCommands.resendWebhookDelivery,
    input: { deliveryId: "0190a000-0000-7000-8000-00000000d001" },
  },
  {
    write: "resending a delivery from its details",
    open: () => renderDetail(true),
    act: resendFromDetails,
    command: deliveryCommands.resendWebhookDelivery,
    input: { deliveryId: "0190a000-0000-7000-8000-00000000d001" },
  },
];

beforeEach(resetWebhooksUi);

describe("webhook changes in service mode", () => {
  it.each(WRITES)(
    "$write waits for the confirmation and passes it on",
    async ({ open, act, command, input }) => {
      const user = userEvent.setup();
      open();
      await act(user);
      const confirmation = await findServiceModeDialog();
      expect(command).not.toHaveBeenCalled();

      await user.click(confirmation.getByRole("button", { name: "Change" }));

      await waitFor(() => expect(command).toHaveBeenCalled());
      expect(command.mock.calls).toStrictEqual([
        [
          input,
          {
            serviceModeConfirmed: true,
            organizationId: "0190a000-0000-7000-8000-00000000a001",
          },
        ],
      ]);
    },
  );

  it.each(WRITES)(
    "$write does nothing after Cancel",
    async ({ open, act, command }) => {
      const user = userEvent.setup();
      open();
      await act(user);
      const confirmation = await findServiceModeDialog();

      await user.click(confirmation.getByRole("button", { name: "Cancel" }));

      await expectServiceModeDialogClosed();
      expect(command).not.toHaveBeenCalled();
      expect(toastSuccess).not.toHaveBeenCalled();
      expect(toastError).not.toHaveBeenCalled();
      expect(refresh).not.toHaveBeenCalled();
      expect(navigate).not.toHaveBeenCalled();
      expect(document.body).not.toHaveTextContent(SECRET);
    },
  );

  it("Cancel leaves the form of a new endpoint open and filled", async () => {
    const user = userEvent.setup();
    renderList();
    await addEndpoint(user);
    const confirmation = await findServiceModeDialog();
    await user.click(confirmation.getByRole("button", { name: "Cancel" }));
    await expectServiceModeDialogClosed();

    const dialog = within(
      await screen.findByRole("dialog", { name: "Add endpoint" }),
    );
    expect(dialog.getByLabelText("URL")).toHaveValue(
      "https://hooks.example.com/in",
    );
    expect(dialog.getByLabelText("Description")).toHaveValue("ERP");
    expect(
      dialog.getByRole("checkbox", { name: /^uploads\.deleted/ }),
    ).toBeChecked();
    await waitFor(() =>
      expect(dialog.getByRole("button", { name: "Add" })).toBeEnabled(),
    );
  });

  it("Cancel leaves the edit form open with the change", async () => {
    const user = userEvent.setup();
    renderDetail(true);
    await editDescription(user);
    const confirmation = await findServiceModeDialog();
    await user.click(confirmation.getByRole("button", { name: "Cancel" }));
    await expectServiceModeDialogClosed();

    const dialog = within(
      await screen.findByRole("dialog", { name: "Edit endpoint" }),
    );
    expect(dialog.getByLabelText("Description")).toHaveValue("ERP 2");
  });

  it.each([
    {
      name: "Rotate secret",
      question: "The previous secret keeps working for 24 hours.",
      command: endpointCommands.rotateWebhookSecret,
    },
    {
      name: "Delete endpoint",
      question: "Delete the endpoint and its delivery log?",
      command: endpointCommands.deleteWebhookEndpoint,
    },
  ])(
    "Cancel leaves the confirmation of $name open",
    async ({ name, question, command }) => {
      const user = userEvent.setup();
      renderDetail(true);
      await confirm(name)(user);
      const serviceMode = await findServiceModeDialog();
      await user.click(serviceMode.getByRole("button", { name: "Cancel" }));
      await expectServiceModeDialogClosed();

      const confirmation = within(await screen.findByRole("alertdialog"));
      expect(confirmation.getByText(question)).toBeVisible();
      await waitFor(() =>
        expect(confirmation.getByRole("button", { name })).toBeEnabled(),
      );
      expect(command).not.toHaveBeenCalled();
      expect(toastSuccess).not.toHaveBeenCalled();
      expect(toastError).not.toHaveBeenCalled();
    },
  );
});
