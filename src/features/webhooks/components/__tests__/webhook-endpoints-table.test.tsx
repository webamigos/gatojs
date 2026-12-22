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
import { WebhookEndpointsTable } from "../webhook-endpoints-table";
import {
  ADD_BLOCKED_HINT,
  byButton,
  byClickOutside,
  byEscape,
  endpointCommands,
  endpointRow,
  EVENTS,
  expectBusyWithFocus,
  expectNoNavigation,
  expectUsable,
  holdAnswer,
  IMPERSONATION_HINT,
  inWebhooksApp,
  refresh,
  renderInWebhooksApp,
  resetWebhooksUi,
  rowOf,
  SECRET,
  toastError,
  toastSuccess,
} from "./webhooks-ui-fixture";

const { createWebhookEndpoint } = endpointCommands;

function renderTable(
  endpoints: WebhookEndpointRow[] = [],
  impersonating = false,
) {
  return renderInWebhooksApp(
    <WebhookEndpointsTable
      endpoints={endpoints}
      events={EVENTS}
      impersonating={impersonating}
    />,
  );
}

async function openCreateDialog(user: UserEvent) {
  await user.click(screen.getByRole("button", { name: "Add endpoint" }));
  return within(await screen.findByRole("dialog", { name: "Add endpoint" }));
}

async function fillCreateDialog(user: UserEvent) {
  const dialog = await openCreateDialog(user);
  await user.type(dialog.getByLabelText("URL"), "https://hooks.example.com/in");
  await user.type(dialog.getByLabelText("Description"), "ERP");
  await user.click(dialog.getByRole("checkbox", { name: /^uploads\.deleted/ }));
  return dialog;
}

beforeEach(resetWebhooksUi);

describe("the list of webhook endpoints", () => {
  it("without endpoints says so and offers to add one", () => {
    renderTable();

    expect(
      screen.getByRole("heading", { level: 1, name: "Webhooks" }),
    ).toBeVisible();
    expect(
      screen.getByText("Send organization events to other systems."),
    ).toBeVisible();
    expect(screen.getByText("No endpoints yet.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Add endpoint" })).toBeEnabled();
  });

  it("does not say that there are no endpoints when there is one", () => {
    renderTable([endpointRow()]);

    expect(screen.queryByText("No endpoints yet.")).not.toBeInTheDocument();
  });

  it("shows the host, the number of events and a link to the endpoint page", () => {
    renderTable([endpointRow()]);
    const row = within(rowOf("ERP"));

    expect(row.getByText("hooks.example.com")).toBeVisible();
    expect(row.getByRole("cell", { name: "2" })).toBeVisible();
    expect(row.getByRole("link", { name: "ERP" })).toHaveAttribute(
      "href",
      "/webhooks/0190a000-0000-7000-8000-00000000e001",
    );
  });

  it("has the status right after the description", () => {
    renderTable([endpointRow()]);

    expect(
      screen.getAllByRole("columnheader").map((header) => header.textContent),
    ).toEqual(["Description", "Status", "Host", "Events", "Last delivered"]);
  });

  it("does not show the path of an address, which can hold a token", () => {
    renderTable([
      endpointRow({ url: "https://hooks.example.com/T0/token-value" }),
    ]);

    expect(document.body).not.toHaveTextContent("token-value");
  });

  it("shows Never for an endpoint without a delivered event", () => {
    renderTable([endpointRow({ lastSuccessAt: null })]);

    expect(within(rowOf("ERP")).getByText("Never")).toBeVisible();
  });

  it.each([
    [true, null, "Enabled"],
    [false, "failures", "Disabled after repeated failures"],
    [false, "gone", "Disabled: the receiver answered 410 Gone"],
    [false, "manual", "Disabled"],
    [false, null, "Disabled"],
  ])(
    "an endpoint with enabled %s and the reason %s has the badge %s",
    (enabled, disabledReason, badge) => {
      renderTable([endpointRow({ enabled, disabledReason })]);

      expect(within(rowOf("ERP")).getByText(badge)).toBeVisible();
    },
  );
});

describe("the dialog that adds an endpoint", () => {
  it("groups the events by module and describes each of them", async () => {
    const user = userEvent.setup();
    renderTable();
    const dialog = await openCreateDialog(user);

    const uploads = within(dialog.getByRole("group", { name: "uploads" }));
    const users = within(dialog.getByRole("group", { name: "users" }));

    expect(uploads.getAllByRole("checkbox")).toHaveLength(1);
    expect(
      uploads.getByRole("checkbox", { name: /^uploads\.deleted/ }),
    ).not.toBeChecked();
    expect(
      uploads.getByText(
        "A file was deleted from the organization and its storage",
      ),
    ).toBeVisible();
    expect(users.getAllByRole("checkbox")).toHaveLength(2);
    expect(
      users.getByText("A user was invited to the organization by email"),
    ).toBeVisible();
    expect(
      users.getByText("An invitation was canceled before it was accepted"),
    ).toBeVisible();
  });

  it("can be sent only with an address, a description and an event", async () => {
    const user = userEvent.setup();
    renderTable();
    const dialog = await openCreateDialog(user);
    const add = dialog.getByRole("button", { name: "Add" });
    const event = dialog.getByRole("checkbox", { name: /^uploads\.deleted/ });

    expect(add).toBeDisabled();
    await user.type(
      dialog.getByLabelText("URL"),
      "https://hooks.example.com/in",
    );
    await user.type(dialog.getByLabelText("Description"), "ERP");
    expect(add).toBeDisabled();
    await user.click(event);
    expect(add).toBeEnabled();
    await user.clear(dialog.getByLabelText("Description"));
    await user.type(dialog.getByLabelText("Description"), "   ");
    expect(add).toBeDisabled();
    await user.type(dialog.getByLabelText("Description"), "ERP");
    await user.clear(dialog.getByLabelText("URL"));
    expect(add).toBeDisabled();
    expect(createWebhookEndpoint).not.toHaveBeenCalled();
  });

  it("sends the address, the description and the chosen events", async () => {
    const user = userEvent.setup();
    renderTable();
    const dialog = await fillCreateDialog(user);

    await user.click(dialog.getByRole("button", { name: "Add" }));

    await waitFor(() =>
      expect(createWebhookEndpoint).toHaveBeenCalledWith({
        url: "https://hooks.example.com/in",
        description: "ERP",
        events: ["uploads.deleted"],
      }),
    );
  });

  it("does not send an event that was chosen and then cleared", async () => {
    const user = userEvent.setup();
    renderTable();
    const dialog = await fillCreateDialog(user);
    const invited = dialog.getByRole("checkbox", { name: /^users\.invited/ });

    await user.click(invited);
    await user.click(invited);
    await user.click(dialog.getByRole("button", { name: "Add" }));

    await waitFor(() =>
      expect(createWebhookEndpoint).toHaveBeenCalledWith({
        url: "https://hooks.example.com/in",
        description: "ERP",
        events: ["uploads.deleted"],
      }),
    );
  });

  it("does not add a second endpoint on a second click", async () => {
    let answer: (result: unknown) => void = () => undefined;
    createWebhookEndpoint.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const user = userEvent.setup();
    renderTable();
    const dialog = await fillCreateDialog(user);
    const add = dialog.getByRole("button", { name: "Add" });

    await user.click(add);
    await user.click(add);
    answer({ success: true, data: { id: "new", secret: SECRET } });
    await screen.findByText(SECRET);

    expect(createWebhookEndpoint).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["webhooks.invalid-url", "Enter an https:// address of a public server."],
    ["webhooks.host-not-allowed", "This address is not allowed in this app."],
  ])("shows the refusal %s at the address field", async (code, error) => {
    createWebhookEndpoint.mockResolvedValue({ success: false, code, error });
    const user = userEvent.setup();
    renderTable();
    const dialog = await fillCreateDialog(user);

    await user.click(dialog.getByRole("button", { name: "Add" }));

    expect(await dialog.findByText(error)).toBeVisible();
    expect(dialog.getByLabelText("URL")).toBeInvalid();
    expect(dialog.getByLabelText("URL")).toHaveAccessibleDescription(
      new RegExp(error.replaceAll(".", "\\.")),
    );
    expect(dialog.getByLabelText("URL")).toHaveValue(
      "https://hooks.example.com/in",
    );
    expect(document.body).not.toHaveTextContent(code);
    expect(
      screen.queryByRole("dialog", { name: "Signing secret" }),
    ).not.toBeInTheDocument();
  });

  it("moves the focus to the address after each refusal of it", async () => {
    createWebhookEndpoint.mockResolvedValue({
      success: false,
      code: "webhooks.invalid-url",
      error: "Enter an https:// address of a public server.",
    });
    const user = userEvent.setup();
    renderTable();
    const dialog = await fillCreateDialog(user);
    const add = dialog.getByRole("button", { name: "Add" });

    await user.click(add);
    await waitFor(() => expect(dialog.getByLabelText("URL")).toHaveFocus());
    await user.click(add);

    await waitFor(() => expect(createWebhookEndpoint).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(dialog.getByLabelText("URL")).toHaveFocus());
  });

  it("shows any other refusal in a toast and keeps the form", async () => {
    createWebhookEndpoint.mockResolvedValue({
      success: false,
      code: "webhooks.limit-reached",
      error: "An organization can have at most 10 endpoints.",
    });
    const user = userEvent.setup();
    renderTable();
    const dialog = await fillCreateDialog(user);

    await user.click(dialog.getByRole("button", { name: "Add" }));

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        "An organization can have at most 10 endpoints.",
      ),
    );
    expect(dialog.getByLabelText("Description")).toHaveValue("ERP");
    expect(dialog.getByLabelText("URL")).not.toBeInvalid();
    expect(toastSuccess).not.toHaveBeenCalled();
    expect(
      screen.queryByRole("dialog", { name: "Signing secret" }),
    ).not.toBeInTheDocument();
  });
});

describe("closing the dialog that adds an endpoint", () => {
  const WAYS = [
    ["the Escape key", byEscape],
    ["a click outside", byClickOutside],
    ["the close button", byButton("Close")],
  ] as const;

  it.each(WAYS)("works with %s before the form is sent", async (_, close) => {
    const user = userEvent.setup();
    renderTable();
    await fillCreateDialog(user);

    await close(user);

    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(createWebhookEndpoint).not.toHaveBeenCalled();
  });

  it.each(WAYS)(
    "does not work with %s until the answer, and a late refusal is shown in it",
    async (_, close) => {
      const answer = holdAnswer(createWebhookEndpoint);
      const user = userEvent.setup();
      renderTable();
      const form = await fillCreateDialog(user);
      await user.click(form.getByRole("button", { name: "Add" }));

      await close(user);
      answer.resolve({
        success: false,
        code: "webhooks.invalid-url",
        error: "Enter an https:// address of a public server.",
      });

      const refused = await screen.findByText(
        "Enter an https:// address of a public server.",
      );
      const dialog = screen.getByRole("dialog", { name: "Add endpoint" });
      expect(dialog).toContainElement(refused);
      expect(within(dialog).getByLabelText("Description")).toHaveValue("ERP");

      await close(user);

      await waitFor(() =>
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
      );
    },
  );
});

describe("adding an endpoint that fails", () => {
  it("shows a connection error and lets the form be sent again", async () => {
    createWebhookEndpoint.mockRejectedValue(new Error("offline"));
    const user = userEvent.setup();
    renderTable();
    const dialog = await fillCreateDialog(user);

    await user.click(dialog.getByRole("button", { name: "Add" }));

    await waitFor(() =>
      expect(toastError.mock.calls).toEqual([
        ["Connection error. Please try again."],
      ]),
    );
    await waitFor(() =>
      expect(dialog.getByRole("button", { name: "Add" })).toBeEnabled(),
    );
    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it("refreshes the list after a refusal", async () => {
    createWebhookEndpoint.mockResolvedValue({
      success: false,
      code: "webhooks.limit-reached",
      error: "An organization can have at most 10 endpoints.",
    });
    const user = userEvent.setup();
    renderTable();
    const dialog = await fillCreateDialog(user);

    await user.click(dialog.getByRole("button", { name: "Add" }));

    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });
});

describe("the secret of a new endpoint", () => {
  async function addEndpoint(user: UserEvent) {
    const dialog = await fillCreateDialog(user);
    await user.click(dialog.getByRole("button", { name: "Add" }));
    return within(
      await screen.findByRole("dialog", { name: "Signing secret" }),
    );
  }

  it("is shown once with a warning, in place of the form", async () => {
    const user = userEvent.setup();
    renderTable();
    const secretDialog = await addEndpoint(user);

    expect(
      secretDialog.getByText("whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw"),
    ).toBeVisible();
    expect(
      secretDialog.getByText(
        "Copy the secret now. It will not be shown again.",
      ),
    ).toBeVisible();
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Add endpoint" }),
      ).not.toBeInTheDocument(),
    );
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expectNoNavigation();
  });

  it("can be copied", async () => {
    const user = userEvent.setup();
    renderTable();
    const secretDialog = await addEndpoint(user);

    await user.click(secretDialog.getByRole("button", { name: "Copy secret" }));

    await expect(navigator.clipboard.readText()).resolves.toBe(
      "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw",
    );
    await waitFor(() =>
      expect(toastSuccess).toHaveBeenCalledWith("Secret copied"),
    );
  });

  it("stays on the screen when the browser refuses to copy it", async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(
      new Error("denied"),
    );
    renderTable();
    const secretDialog = await addEndpoint(user);

    await user.click(secretDialog.getByRole("button", { name: "Copy secret" }));

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith("Could not copy the secret"),
    );
    expect(toastSuccess).not.toHaveBeenCalledWith("Secret copied");
    expect(secretDialog.getByText(SECRET)).toBeVisible();
  });

  it.each([
    [
      "the Done button",
      (user: UserEvent) =>
        user.click(screen.getByRole("button", { name: "Done" })),
    ],
    ["the Escape key", (user: UserEvent) => user.keyboard("{Escape}")],
  ])("leaves the page after closing with %s", async (_name, close) => {
    const user = userEvent.setup();
    const { container } = renderTable();
    await addEndpoint(user);

    await close(user);

    await waitFor(() =>
      expect(screen.queryByText(SECRET)).not.toBeInTheDocument(),
    );
    expect(container.ownerDocument.documentElement.innerHTML).not.toContain(
      SECRET,
    );
  });

  it("does not come back, and the form is empty, when the next endpoint is added", async () => {
    const user = userEvent.setup();
    renderTable();
    await addEndpoint(user);
    await user.click(screen.getByRole("button", { name: "Done" }));
    await waitFor(() =>
      expect(screen.queryByText(SECRET)).not.toBeInTheDocument(),
    );

    const dialog = await openCreateDialog(user);

    expect(dialog.getByLabelText("URL")).toHaveValue("");
    expect(dialog.getByLabelText("Description")).toHaveValue("");
    expect(
      dialog.getByRole("checkbox", { name: /^uploads\.deleted/ }),
    ).not.toBeChecked();
    expect(document.body).not.toHaveTextContent(SECRET);
  });
});

describe("the list while impersonating", () => {
  it("does not let an endpoint be added and says why", () => {
    renderTable([endpointRow()], true);

    expect(screen.getByRole("button", { name: "Add endpoint" })).toBeDisabled();
    expect(screen.getByText(ADD_BLOCKED_HINT)).toBeVisible();
    expect(screen.queryByText(IMPERSONATION_HINT)).not.toBeInTheDocument();
  });

  it("has no hint in a normal session", () => {
    renderTable([endpointRow()]);

    expect(screen.getByRole("button", { name: "Add endpoint" })).toBeEnabled();
    expect(screen.queryByText(ADD_BLOCKED_HINT)).not.toBeInTheDocument();
    expect(screen.queryByText(IMPERSONATION_HINT)).not.toBeInTheDocument();
  });
});

describe("the rows of the endpoint list", () => {
  const ERP = endpointRow();
  const CRM = endpointRow({
    id: "0190a000-0000-7000-8000-00000000e002",
    url: "https://a.example.com/in",
    description: "CRM",
    enabled: false,
    disabledReason: "manual",
  });
  const shownOrder = () =>
    screen.getAllByRole("link").map((link) => link.textContent);

  it.each(["Host", "Status"])("can be sorted by %s", async (column) => {
    const user = userEvent.setup();
    renderTable([ERP, CRM]);
    expect(shownOrder()).toEqual(["ERP", "CRM"]);

    await user.click(screen.getByRole("button", { name: column }));

    expect(shownOrder()).toEqual(["CRM", "ERP"]);
  });

  it("show the port of an address and the full description as a title", () => {
    renderTable([endpointRow({ url: "https://hooks.example.com:8443/in" })]);

    expect(
      within(rowOf("ERP")).getByText("hooks.example.com:8443"),
    ).toBeVisible();
    expect(screen.getByRole("link", { name: "ERP" })).toHaveAttribute(
      "title",
      "ERP",
    );
  });

  it("keep the focus on the same endpoint when a refresh adds one above", async () => {
    const user = userEvent.setup();
    const list = (endpoints: WebhookEndpointRow[]) => (
      <WebhookEndpointsTable
        endpoints={endpoints}
        events={EVENTS}
        impersonating={false}
      />
    );
    const { rerender } = renderInWebhooksApp(list([ERP]));
    while (document.activeElement !== screen.getByRole("link")) {
      await user.tab();
    }

    rerender(inWebhooksApp(list([CRM, ERP])));

    expect(shownOrder()).toEqual(["CRM", "ERP"]);
    expect(screen.getByRole("link", { name: "ERP" })).toHaveFocus();
  });
});

describe("the fields of the form that adds an endpoint", () => {
  const REFUSED_ADDRESS = {
    success: false,
    code: "webhooks.invalid-url",
    error: "Enter an https:// address of a public server.",
  };

  it("drop the message of a refused address when it is changed", async () => {
    createWebhookEndpoint.mockResolvedValue(REFUSED_ADDRESS);
    const user = userEvent.setup();
    renderTable();
    const dialog = await fillCreateDialog(user);
    await user.click(dialog.getByRole("button", { name: "Add" }));
    await dialog.findByRole("alert");

    await user.type(dialog.getByLabelText("URL"), "2");

    expect(dialog.queryByRole("alert")).not.toBeInTheDocument();
    expect(dialog.getByLabelText("URL")).not.toBeInvalid();
  });

  it("drop the message of a refused address when the next refusal is another one", async () => {
    createWebhookEndpoint
      .mockResolvedValueOnce(REFUSED_ADDRESS)
      .mockResolvedValueOnce({
        success: false,
        code: "webhooks.limit-reached",
        error: "An organization can have at most 10 endpoints.",
      });
    const user = userEvent.setup();
    renderTable();
    const dialog = await fillCreateDialog(user);
    const add = dialog.getByRole("button", { name: "Add" });
    await user.click(add);
    await dialog.findByRole("alert");
    await waitFor(() => expectUsable(add));

    await user.click(add);

    await waitFor(() =>
      expect(toastError.mock.calls).toEqual([
        ["An organization can have at most 10 endpoints."],
      ]),
    );
    expect(dialog.queryByRole("alert")).not.toBeInTheDocument();
    expect(dialog.getByLabelText("URL")).not.toBeInvalid();
  });

  it("show no empty message for a refused address without a text", async () => {
    createWebhookEndpoint.mockResolvedValue({
      success: false,
      code: "webhooks.invalid-url",
    });
    const user = userEvent.setup();
    renderTable();
    const dialog = await fillCreateDialog(user);

    await user.click(dialog.getByRole("button", { name: "Add" }));

    await waitFor(() =>
      expect(toastError.mock.calls).toEqual([
        ["Something went wrong. Please try again."],
      ]),
    );
    expect(dialog.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("take at most 200 characters of a description", async () => {
    const user = userEvent.setup();
    renderTable();
    const dialog = await openCreateDialog(user);

    await user.click(dialog.getByLabelText("Description"));
    await user.paste("x".repeat(201));

    expect(dialog.getByLabelText("Description")).toHaveValue("x".repeat(200));
  });

  it("tie the description of an event to its checkbox", async () => {
    const user = userEvent.setup();
    renderTable();
    const dialog = await openCreateDialog(user);
    const canceled = dialog.getByRole("checkbox", {
      name: "users.invitation-canceled",
    });
    expect(canceled).toHaveAccessibleDescription(
      "An invitation was canceled before it was accepted",
    );

    await user.click(
      dialog.getByText("An invitation was canceled before it was accepted"),
    );

    expect(canceled).toBeChecked();
  });

  it("keep the focus on Add while the form is sent and after a refusal", async () => {
    const answer = holdAnswer(createWebhookEndpoint);
    const user = userEvent.setup();
    renderTable();
    const dialog = await fillCreateDialog(user);
    const add = dialog.getByRole("button", { name: "Add" });

    await user.click(add);
    expectBusyWithFocus(add);
    answer.resolve({
      success: false,
      code: "webhooks.limit-reached",
      error: "An organization can have at most 10 endpoints.",
    });

    await waitFor(() => expectUsable(add));
    expect(add).toHaveFocus();
  });
});

describe("closing the secret of a new endpoint", () => {
  async function addEndpointFromUnfocusedButton(user: UserEvent) {
    // WHY: Safari gives no focus to a clicked button, and fireEvent.click does the same.
    fireEvent.click(screen.getByRole("button", { name: "Add endpoint" }));
    const dialog = within(
      await screen.findByRole("dialog", { name: "Add endpoint" }),
    );
    await user.type(
      dialog.getByLabelText("URL"),
      "https://hooks.example.com/in",
    );
    await user.type(dialog.getByLabelText("Description"), "ERP");
    await user.click(
      dialog.getByRole("checkbox", { name: /^uploads\.deleted/ }),
    );
    await user.click(dialog.getByRole("button", { name: "Add" }));
    await screen.findByRole("dialog", { name: "Signing secret" });
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Add endpoint" }),
      ).not.toBeInTheDocument(),
    );
  }

  it("does not work with a click outside", async () => {
    const user = userEvent.setup();
    renderTable();
    await addEndpointFromUnfocusedButton(user);

    await byClickOutside(user);
    await user.click(screen.getByRole("button", { name: "Copy secret" }));

    await waitFor(() =>
      expect(toastSuccess).toHaveBeenCalledWith("Secret copied"),
    );
    expect(screen.getByText(SECRET)).toBeVisible();
  });

  it("returns the focus to Add endpoint, also when the click gave it none", async () => {
    const user = userEvent.setup();
    renderTable();
    await addEndpointFromUnfocusedButton(user);

    await user.click(screen.getByRole("button", { name: "Done" }));

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Add endpoint" }),
      ).toHaveFocus(),
    );
  });
});

describe("the list in Polish while impersonating", () => {
  it("says that an endpoint cannot be added", () => {
    renderInWebhooksApp(
      <WebhookEndpointsTable endpoints={[]} events={EVENTS} impersonating />,
      { locale: "pl" },
    );

    expect(
      screen.getByRole("button", { name: "Dodaj endpoint" }),
    ).toBeDisabled();
    expect(
      screen.getByText(
        "Nie możesz dodać endpointu, gdy działasz jako inny użytkownik.",
      ),
    ).toBeVisible();
  });
});

describe("the Columns button of the endpoint list", () => {
  function pageHeader(): HTMLElement {
    const header = screen
      .getByRole("heading", { level: 1, name: "Webhooks" })
      .closest<HTMLElement>('[data-slot="page-header"]');
    if (header === null) {
      throw new Error("the title is outside the page header");
    }
    return header;
  }

  it("is once on the page, in the page header before Add endpoint", () => {
    renderTable([endpointRow()]);

    const columns = screen.getByRole("button", { name: "Columns" });
    expect(pageHeader()).toContainElement(columns);
    expect(columns).toAppearBefore(
      within(pageHeader()).getByRole("button", { name: "Add endpoint" }),
    );
  });

  it("hides a column of the table and shows it again", async () => {
    const user = userEvent.setup();
    renderTable([endpointRow()]);

    await user.click(screen.getByRole("button", { name: "Columns" }));
    await user.click(await screen.findByRole("switch", { name: /^host$/i }));

    expect(
      screen.getAllByRole("columnheader").map((header) => header.textContent),
    ).toEqual(["Description", "Status", "Events", "Last delivered"]);
    expect(screen.queryByText("hooks.example.com")).not.toBeInTheDocument();

    await user.click(screen.getByRole("switch", { name: /^host$/i }));

    expect(screen.getByText("hooks.example.com")).toBeInTheDocument();
  });

  it("is absent without endpoints", () => {
    renderTable();

    expect(
      screen.queryByRole("button", { name: "Columns" }),
    ).not.toBeInTheDocument();
  });
});

describe("the frame of the endpoint list", () => {
  it("is a card that holds the table alone", () => {
    renderTable([endpointRow()]);

    const card = screen.getByRole("table").closest('[data-slot="card"]');
    expect(card).toBeInTheDocument();
    expect(card).not.toContainElement(
      screen.getByRole("heading", { level: 1 }),
    );
    expect(card).not.toContainElement(
      screen.getByRole("button", { name: "Columns" }),
    );
  });

  it("is absent without endpoints", () => {
    const { container } = renderTable();

    expect(container.querySelector('[data-slot="card"]')).toBeNull();
  });
});

it("lists the translated column names in the Columns panel", async () => {
  const user = userEvent.setup();
  renderTable([endpointRow()]);
  await user.click(screen.getByRole("button", { name: "Columns" }));
  await screen.findAllByRole("switch");
  expect(
    screen
      .getAllByRole("switch")
      .map((item) => item.getAttribute("aria-label")),
  ).toEqual(["Description", "Status", "Host", "Events", "Last delivered"]);
});
