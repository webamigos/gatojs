import { screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/gato.config", async () => {
  const { paidInvoiceConfig } =
    await import("../../__tests__/paid-invoice-access-fixture");
  return { default: paidInvoiceConfig };
});
vi.mock("@/modules.data.generated", async () => {
  const { paidInvoiceModules } =
    await import("../../__tests__/paid-invoice-access-fixture");
  return { modules: paidInvoiceModules };
});
vi.mock("next-intl/server", async () => {
  const { serverIntl } = await import("../../__tests__/request-intl-fixture");
  return serverIntl;
});

import { z } from "zod";
import type { Invitation } from "@/generated/prisma/client";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import { focusLikeABrowser } from "@/test/browser-focus";
import { withMarkPaid } from "../../__tests__/paid-invoice-workflow-fixture";
import { requestLocale } from "../../__tests__/request-intl-fixture";
import { availableTransitions } from "../../server";
import { RECORD_ID, renderActions } from "./transition-actions-fixture";
import {
  confirm,
  control,
  openPayment,
  PAY_INPUT,
  pick,
  shownChoice,
} from "./transition-fields-fixture";

const ORGANIZATION_ID = "01a27925-0900-7000-8000-00000000000a";

const payer: OrgContext = {
  userId: "01a27925-0900-7000-8000-0000000000a1",
  organizationId: ORGANIZATION_ID,
  orgRole: "member",
  memberRole: "payer",
  userRole: "user",
  serviceMode: false,
  impersonatedBy: null,
  timezone: "Europe/Warsaw",
};

const approved: Invitation = {
  id: RECORD_ID,
  organizationId: ORGANIZATION_ID,
  email: "supplier@example.com",
  role: "500",
  status: "approved",
  expiresAt: null,
  createdAt: new Date("2027-03-01T10:00:00.000Z"),
  inviterId: "01a27925-0900-7000-8000-0000000000b1",
};

const oneMethod = withMarkPaid({
  input: {
    schema: z.object({ method: z.literal("transfer") }),
    fields: {
      method: {
        labelKey: "field-method",
        options: { transfer: "method-transfer" },
      },
    },
  },
});

let stopFocusing: () => void;

beforeEach(() => {
  requestLocale.value = "en";
  stopFocusing = focusLikeABrowser();
});

afterEach(() => {
  stopFocusing();
});

async function renderOneMethod() {
  const transitions = await availableTransitions(
    oneMethod,
    payer,
    approved as never,
  );
  return renderActions({ status: "approved", transitions });
}

describe("the dialog of a field with one fixed text", () => {
  it("shows a choice with the text of the option, not a text box", async () => {
    const { user } = await renderOneMethod();
    const dialog = await openPayment(user);

    expect(dialog.queryByRole("textbox", { name: /^Method/ })).toBeNull();
    expect(shownChoice(dialog, "Method")).toBe("Choose");

    await user.click(control(dialog, "Method"));

    expect(
      (await screen.findAllByRole("option")).map(
        (option) => option.textContent,
      ),
    ).toEqual(["Transfer"]);
  });

  it("sends the fixed text when its option is chosen", async () => {
    const { user, action } = await renderOneMethod();
    const dialog = await openPayment(user);

    await pick(user, dialog, "Method", "Transfer");
    await waitFor(() => expect(shownChoice(dialog, "Method")).toBe("Transfer"));
    await confirm(user, dialog);

    await waitFor(() =>
      expect(action.mock.calls).toStrictEqual([
        [{ ...PAY_INPUT, values: { method: "transfer" } }],
      ]),
    );
  });
});
