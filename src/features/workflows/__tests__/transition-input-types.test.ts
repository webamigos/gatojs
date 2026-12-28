import { describe, expectTypeOf, it } from "vitest";
import { z } from "zod";
import type { TransitionInput } from "../contracts/transition.schemas";
import { defineWorkflow, type Workflow } from "../define-workflow";

const base = {
  key: "invoices.invoice",
  model: "Invitation",
  field: "status",
  initial: "approved",
  statuses: {
    approved: { labelKey: "status-approved", badge: "success" },
    paid: { labelKey: "status-paid", badge: "violet" },
  },
} as const;

const markPaid = {
  from: ["approved"],
  to: "paid",
  permission: null,
  labelKey: "transition-mark-paid",
} as const;

const reopen = {
  from: ["paid"],
  to: "approved",
  permission: null,
  labelKey: "transition-reopen",
} as const;

const schema = z.object({
  paidOn: z.iso.date(),
  method: z.enum(["transfer", "card"]),
  note: z.string().trim().max(500).optional(),
});

const paidOn = { labelKey: "field-paid-on" } as const;
const method = {
  labelKey: "field-method",
  options: { transfer: "method-transfer", card: "method-card" },
} as const;
const note = { labelKey: "field-note", multiline: true } as const;

interface Payment {
  paidOn: string;
  method: "transfer" | "card";
  note?: string | undefined;
}

describe("the values of a transition at compile time", () => {
  it("have the type of its schema in check and onTransition, for each transition its own", () => {
    expectTypeOf(() =>
      defineWorkflow({
        ...base,
        transitions: {
          "mark-paid": {
            ...markPaid,
            input: { schema, fields: { paidOn, method, note } },
            check: async (_tx, { input }) => {
              expectTypeOf(input).toEqualTypeOf<Payment>();
              return null;
            },
            onTransition: async (_tx, _change, _actor, input) => {
              expectTypeOf(input).toEqualTypeOf<Payment>();
            },
          },
          reopen: {
            ...reopen,
            input: {
              schema: z.object({ rows: z.array(z.number()) }),
              form: "custom",
            },
            check: async (_tx, { input }) => {
              expectTypeOf(input).toEqualTypeOf<{ rows: number[] }>();
              return null;
            },
            onTransition: async (_tx, _change, _actor, input) => {
              expectTypeOf(input).toEqualTypeOf<{ rows: number[] }>();
            },
          },
        },
      }),
    ).toBeFunction();
  });

  it("are the cleaned ones, not the entered ones", () => {
    expectTypeOf(() =>
      defineWorkflow({
        ...base,
        transitions: {
          "mark-paid": {
            ...markPaid,
            input: {
              schema: z.object({
                paidOn: z.iso.date().transform((day) => new Date(day)),
              }),
              fields: { paidOn },
            },
            onTransition: async (_tx, _change, _actor, input) => {
              expectTypeOf(input).toEqualTypeOf<{ paidOn: Date }>();
            },
          },
        },
      }),
    ).toBeFunction();
  });

  it("are undefined for a transition without input, also next to one with input", () => {
    expectTypeOf(() =>
      defineWorkflow({
        ...base,
        transitions: {
          "mark-paid": {
            ...markPaid,
            input: { schema, fields: { paidOn, method, note } },
          },
          reopen: {
            ...reopen,
            check: async (_tx, { input }) => {
              expectTypeOf(input).toEqualTypeOf<undefined>();
              return null;
            },
            onTransition: async (_tx, _change, _actor, input) => {
              expectTypeOf(input).toEqualTypeOf<undefined>();
            },
          },
        },
      }),
    ).toBeFunction();
  });

  it("do not have a field that the schema does not have", () => {
    expectTypeOf(() =>
      defineWorkflow({
        ...base,
        transitions: {
          "mark-paid": {
            ...markPaid,
            input: { schema, fields: { paidOn, method, note } },
            onTransition: async (_tx, _change, _actor, input) => {
              // @ts-expect-error the schema has paidOn
              void input.paidOnn;
            },
          },
        },
      }),
    ).toBeFunction();
  });
});

describe("check at compile time", () => {
  it("gets a transaction, the record of the model, the organization and the person", () => {
    expectTypeOf(() =>
      defineWorkflow({
        ...base,
        transitions: {
          "mark-paid": {
            ...markPaid,
            check: async (tx, { record, organizationId, userId }) => {
              await tx.invitation.count({ where: { organizationId } });
              expectTypeOf(record.email).toEqualTypeOf<string>();
              expectTypeOf(record.expiresAt).toEqualTypeOf<Date | null>();
              expectTypeOf(organizationId).toEqualTypeOf<string>();
              expectTypeOf(userId).toEqualTypeOf<string | null>();
              return "invoices.open-credit-note";
            },
          },
        },
      }),
    ).toBeFunction();
  });

  it("must return a code or null, so a forgotten return does not compile", () => {
    expectTypeOf(() =>
      defineWorkflow({
        ...base,
        transitions: {
          "mark-paid": {
            ...markPaid,
            // @ts-expect-error nothing is returned
            check: async () => {},
          },
        },
      }),
    ).toBeFunction();
    expectTypeOf(() =>
      defineWorkflow({
        ...base,
        transitions: {
          "mark-paid": {
            ...markPaid,
            // @ts-expect-error a boolean is not a code
            check: async () => true,
          },
        },
      }),
    ).toBeFunction();
  });
});

describe("the fields of a dialog at compile time", () => {
  it("are exactly the keys of the schema", () => {
    expectTypeOf(() =>
      defineWorkflow({
        ...base,
        transitions: {
          "mark-paid": {
            ...markPaid,
            input: {
              schema,
              // @ts-expect-error the optional note has no label
              fields: { paidOn, method },
            },
          },
        },
      }),
    ).toBeFunction();
    expectTypeOf(() =>
      defineWorkflow({
        ...base,
        transitions: {
          "mark-paid": {
            ...markPaid,
            input: {
              schema,
              fields: {
                paidOn,
                method,
                note,
                // @ts-expect-error the schema has no field amount
                amount: { labelKey: "field-amount" },
              },
            },
          },
        },
      }),
    ).toBeFunction();
  });

  it("have a text for each option of a choice", () => {
    expectTypeOf(() =>
      defineWorkflow({
        ...base,
        transitions: {
          "mark-paid": {
            ...markPaid,
            input: {
              schema,
              fields: {
                paidOn,
                note,
                method: {
                  labelKey: "field-method",
                  // @ts-expect-error card has no text
                  options: { transfer: "method-transfer" },
                },
              },
            },
          },
        },
      }),
    ).toBeFunction();
    expectTypeOf(() =>
      defineWorkflow({
        ...base,
        transitions: {
          "mark-paid": {
            ...markPaid,
            input: {
              schema,
              fields: {
                paidOn,
                note,
                // @ts-expect-error a choice needs options
                method: { labelKey: "field-method" },
              },
            },
          },
        },
      }),
    ).toBeFunction();
  });

  it("have no option that the choice does not have", () => {
    expectTypeOf(() =>
      defineWorkflow({
        ...base,
        transitions: {
          "mark-paid": {
            ...markPaid,
            input: {
              schema,
              fields: {
                paidOn,
                note,
                method: {
                  labelKey: "field-method",
                  options: {
                    transfer: "method-transfer",
                    card: "method-card",
                    // @ts-expect-error cash is not in the schema
                    cash: "method-cash",
                  },
                },
              },
            },
          },
        },
      }),
    ).toBeFunction();
  });

  it("are kept only when the schema has them", () => {
    expectTypeOf(() =>
      defineWorkflow({
        ...base,
        transitions: {
          "mark-paid": {
            ...markPaid,
            input: {
              schema,
              fields: { paidOn, method, note },
              keep: ["paidOn", "method"],
            },
          },
        },
      }),
    ).toBeFunction();
    expectTypeOf(() =>
      defineWorkflow({
        ...base,
        transitions: {
          "mark-paid": {
            ...markPaid,
            input: {
              schema,
              fields: { paidOn, method, note },
              // @ts-expect-error the schema has no field amount
              keep: ["paidOn", "amount"],
            },
          },
        },
      }),
    ).toBeFunction();
  });

  it("are left out of a custom form, which can have labels for the history", () => {
    expectTypeOf(() =>
      defineWorkflow({
        ...base,
        transitions: {
          "mark-paid": {
            ...markPaid,
            input: {
              schema,
              form: "custom",
              labels: { paidOn: "field-paid-on" },
              keep: ["paidOn"],
            },
          },
        },
      }),
    ).toBeFunction();
  });
});

describe("the types around the values", () => {
  it("leave a definition without input as it was", () => {
    const plain = () =>
      defineWorkflow({ ...base, transitions: { "mark-paid": markPaid } });

    expectTypeOf(plain).returns.toEqualTypeOf<
      Workflow<"Invitation", "approved" | "paid", "mark-paid">
    >();
  });

  it("let a workflow with input go where any workflow goes", () => {
    const paid = () =>
      defineWorkflow({
        ...base,
        transitions: {
          "mark-paid": {
            ...markPaid,
            input: { schema, fields: { paidOn, method, note } },
            check: async (_tx, { input }) =>
              input.method === "card" ? "invoices.no-cards" : null,
          },
          reopen,
        },
      });

    expectTypeOf(paid).returns.toExtend<Workflow>();
    expectTypeOf(paid).returns.toExtend<Workflow<"Invitation">>();
    expectTypeOf<keyof ReturnType<typeof paid>["transitions"]>().toEqualTypeOf<
      "mark-paid" | "reopen"
    >();
  });

  it("let a caller send values that nobody has checked", () => {
    expectTypeOf<TransitionInput["values"]>().toEqualTypeOf<
      Record<string, unknown> | undefined
    >();
  });
});
