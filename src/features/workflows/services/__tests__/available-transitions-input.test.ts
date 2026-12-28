import { beforeEach, describe, expect, it, vi } from "vitest";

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
import {
  paidInvoiceWorkflow,
  withMarkPaid,
} from "../../__tests__/paid-invoice-workflow-fixture";
import { requestLocale } from "../../__tests__/request-intl-fixture";
import type { Workflow } from "../../define-workflow";
import { availableTransitions } from "../../server";

const ORGANIZATION_ID = "01a27925-0900-7000-8000-00000000000a";

const pay: OrgContext = {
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
  id: "01a27925-0900-7000-8000-000000000001",
  organizationId: ORGANIZATION_ID,
  email: "supplier@example.com",
  role: "500",
  status: "approved",
  expiresAt: null,
  createdAt: new Date("2027-03-01T10:00:00.000Z"),
  inviterId: "01a27925-0900-7000-8000-0000000000b1",
};

function offered(
  workflow: Workflow = paidInvoiceWorkflow as unknown as Workflow,
  context = pay,
) {
  return availableTransitions(workflow, context, approved as never);
}

beforeEach(() => {
  requestLocale.value = "en";
});

describe("the view of a transition with fields", () => {
  it("describes the fields of the payment in their order, with texts instead of keys", async () => {
    expect(await offered()).toStrictEqual([
      {
        name: "mark-paid",
        to: "paid",
        label: "Mark as paid",
        reason: null,
        destructive: false,
        fields: [
          {
            name: "paidOn",
            label: "Payment date",
            kind: "date",
            required: true,
          },
          {
            name: "method",
            label: "Method",
            kind: "choice",
            required: true,
            options: [
              { value: "transfer", label: "Transfer" },
              { value: "card", label: "Card" },
            ],
          },
          {
            name: "note",
            label: "Note",
            kind: "multiline",
            required: false,
            maxLength: 500,
          },
        ],
      },
    ]);
  });

  it("has Polish texts in a Polish request", async () => {
    requestLocale.value = "pl";

    expect(await offered()).toMatchObject([
      {
        label: "Oznacz jako opłaconą",
        fields: [
          { label: "Data płatności" },
          {
            label: "Metoda",
            options: [
              { value: "transfer", label: "Przelew" },
              { value: "card", label: "Karta" },
            ],
          },
          { label: "Notatka" },
        ],
      },
    ]);
  });

  it("keeps the limits of the schema, also a zero", async () => {
    const [view] = await offered(
      withMarkPaid({
        input: {
          schema: z.object({
            note: z.string().min(2).max(40),
            fee: z.number().min(0).max(100).optional(),
            sent: z.boolean(),
          }),
          fields: {
            note: { labelKey: "field-note" },
            fee: { labelKey: "field-fee" },
            sent: { labelKey: "field-sent" },
          },
        },
      }),
    );

    expect(view?.fields).toStrictEqual([
      {
        name: "note",
        label: "Note",
        kind: "text",
        required: true,
        minLength: 2,
        maxLength: 40,
      },
      {
        name: "fee",
        label: "Fee",
        kind: "number",
        required: false,
        min: 0,
        max: 100,
      },
      { name: "sent", label: "Invoice sent", kind: "checkbox", required: true },
    ]);
  });

  it("is plain data, because the browser gets it", async () => {
    const views = await offered();

    expect(views[0]?.fields).toHaveLength(3);
    expect(JSON.parse(JSON.stringify(views))).toStrictEqual(views);
  });

  it("is not given to a person who may not mark an invoice as paid", async () => {
    expect(
      await offered(undefined, { ...pay, memberRole: "member" }),
    ).toStrictEqual([]);
  });
});

describe("the view of a field with one fixed text", () => {
  it("is a choice with the text of its only option", async () => {
    const [view] = await offered(
      withMarkPaid({
        input: {
          schema: z.object({ method: z.literal("transfer") }),
          fields: {
            method: {
              labelKey: "field-method",
              options: { transfer: "method-transfer" },
            },
          },
        },
      }),
    );

    expect(view?.fields).toStrictEqual([
      {
        name: "method",
        label: "Method",
        kind: "choice",
        required: true,
        options: [{ value: "transfer", label: "Transfer" }],
      },
    ]);
  });
});

describe("the view of a transition with a form of the project", () => {
  it("says only that there is such a form", async () => {
    expect(
      await offered(
        withMarkPaid({
          input: {
            schema: z.object({ lines: z.array(z.string()) }),
            form: "custom",
            fields: undefined,
            labels: { lines: "field-lines" },
            keep: ["lines"],
          },
        }),
      ),
    ).toStrictEqual([
      {
        name: "mark-paid",
        to: "paid",
        label: "Mark as paid",
        reason: null,
        destructive: false,
        customForm: true,
      },
    ]);
  });
});
