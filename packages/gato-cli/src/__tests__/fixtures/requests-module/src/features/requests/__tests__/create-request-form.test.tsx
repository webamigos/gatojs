import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ServiceModeProvider } from "@/shared/components/service-mode/service-mode-provider";
import { TestIntlProvider } from "@/test/intl";

const { create } = vi.hoisted(() => ({ create: vi.fn() }));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock("../services/commands/create-request-command", () => ({
  createRequestCommand: create,
}));

import { CreateRequestForm } from "../components/create-request-form";
import { messages } from "./next-fixture";

function openForm() {
  render(
    <TestIntlProvider locale="en" messages={messages}>
      <ServiceModeProvider
        active={false}
        organizationId="0190a000-0000-7000-8000-00000000000a"
        organizationName="Acme"
      >
        <CreateRequestForm nextNumber={null} canSetNumber={false} />
      </ServiceModeProvider>
    </TestIntlProvider>,
  );
  return userEvent.setup();
}

async function sentAfterSaving(user: ReturnType<typeof openForm>) {
  await user.click(screen.getByRole("button", { name: "Add request" }));
  await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
  return create.mock.calls[0]?.[0];
}

beforeEach(() => {
  create.mockReset();
  create.mockResolvedValue({
    success: true,
    data: { id: "0190a000-0000-7000-8000-000000000001", number: "REQ/1" },
  });
});

describe("CreateRequestForm", () => {
  it("sends the typed amount as a number", async () => {
    const user = openForm();
    await user.type(screen.getByRole("textbox", { name: "Title" }), "Server");
    await user.clear(screen.getByLabelText("Amount"));
    await user.type(screen.getByLabelText("Amount"), "12000");

    expect(await sentAfterSaving(user)).toMatchObject({
      title: "Server",
      amount: 12_000,
    });
  });

  it("saves a request when only the title was typed", async () => {
    const user = openForm();
    await user.type(screen.getByRole("textbox", { name: "Title" }), "Desk");

    const { title, amount = 0 } = await sentAfterSaving(user);

    expect({ title, amount }).toEqual({ title: "Desk", amount: 0 });
  });
});
