import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import {
  DECIDE,
  DEPARTMENT,
  FINANCE,
  invoiceWorkflow,
  withInvoiceApprove,
  withInvoiceNeeds,
} from "../../__tests__/invoice-workflow-fixture";
import type { Workflow } from "../../define-workflow";
import { approvalRound } from "../approval-round";

const invoice = {
  id: "01a27925-0900-7000-8000-000000000001",
  organizationId: "01a27925-0900-7000-8000-00000000000a",
  inviterId: "01a27925-0900-7000-8000-0000000000a1",
  status: "submitted",
  role: "12000",
  email: "supplier@example.com",
  createdAt: new Date("2027-03-01T10:00:00.000Z"),
  expiresAt: null as Date | null,
};

function computed(
  changes: Record<string, unknown> = {},
  workflow: Workflow = invoiceWorkflow,
  name = "approve",
) {
  return approvalRound(workflow, name, {
    ...invoice,
    ...changes,
  } as unknown as Parameters<typeof approvalRound>[2]);
}

function roundOf(...args: Parameters<typeof computed>): string {
  return computed(...args).round;
}

function covering(...covers: string[]): Workflow {
  return withInvoiceApprove({
    approvals: { covers: covers as never, needs: () => [DEPARTMENT] },
  });
}

describe("approvalRound", () => {
  it("is a SHA-256 in hex", () => {
    expect(roundOf()).toMatch(/^[0-9a-f]{64}$/);
  });

  it("keeps its format, so an update does not restart open approvals", () => {
    const workflow = withInvoiceApprove({
      approvals: {
        covers: ["total", "role", "note", "email", "dueAt", "cents"] as never,
        needs: () => [FINANCE, DEPARTMENT],
      },
    });
    const changes = {
      total: new Prisma.Decimal("12000.50"),
      note: null,
      email: 'Żółw "A" & Co',
      dueAt: new Date("2027-04-01T00:00:00.000Z"),
      cents: BigInt("9007199254740993"),
    };

    expect(roundOf(changes, workflow)).toBe(
      "aaf747548f24effe486444cf2b9ac980ac6c02e83eeb674ef93636457b4690f4",
    );
  });

  it.each([
    ["12000", [DEPARTMENT, FINANCE]],
    ["10000", [DEPARTMENT]],
    ["500", [DEPARTMENT]],
  ])("names the needed permissions of the amount %s", (role, needs) => {
    expect(computed({ role }).needs.toSorted()).toEqual(needs);
  });

  it("keeps two places with the same permission", () => {
    const twice = withInvoiceNeeds(() => [DECIDE, DECIDE]);

    expect(computed({}, twice).needs).toEqual([
      "invoices.decide",
      "invoices.decide",
    ]);
  });

  it.each([
    ["the record", { id: "01a27925-0900-7000-8000-000000000002" }],
    ["since", { createdAt: new Date("2027-03-01T10:00:00.001Z") }],
    ["the first covered field", { role: "13000" }],
    ["the second covered field", { email: "other@example.com" }],
  ])("changes with %s", (_what, changes) => {
    expect(roundOf(changes)).not.toBe(roundOf());
  });

  it("changes with the workflow and with the transition", () => {
    const { approve } = invoiceWorkflow.transitions;
    const twoWays: Workflow = {
      ...invoiceWorkflow,
      transitions: { approve, release: approve },
    };

    expect(roundOf({}, { ...invoiceWorkflow, key: "invoices.other" })).not.toBe(
      roundOf(),
    );
    expect(roundOf({}, twoWays, "approve")).toBe(roundOf());
    expect(roundOf({}, twoWays, "release")).not.toBe(roundOf());
  });

  it("changes with the needed permissions, also with the number of the same ones", () => {
    const rounds = [
      [DECIDE],
      [DECIDE, DECIDE],
      [DECIDE, DECIDE, DECIDE],
      [DEPARTMENT],
      [DEPARTMENT, DECIDE],
    ].map((needs) =>
      roundOf(
        {},
        withInvoiceNeeds(() => needs),
      ),
    );

    expect(new Set(rounds).size).toBe(5);
  });

  it("does not change with the status and the fields that are not covered", () => {
    expect(
      roundOf({
        status: "approved",
        expiresAt: new Date("2027-04-01T00:00:00.000Z"),
        inviterId: "01a27925-0900-7000-8000-0000000000b1",
        updatedAt: new Date("2027-03-02T00:00:00.000Z"),
      }),
    ).toBe(roundOf());
  });

  it("does not depend on the order in covers and in needs", () => {
    const written = withInvoiceApprove({
      approvals: {
        covers: ["role", "email"],
        needs: () => [DEPARTMENT, FINANCE],
      },
    });
    const reversed = withInvoiceApprove({
      approvals: {
        covers: ["email", "role"],
        needs: () => [FINANCE, DEPARTMENT],
      },
    });

    expect(roundOf({}, reversed)).toBe(roundOf({}, written));
  });

  it("does not change the lists of the definition", () => {
    const covers = Object.freeze(["role", "email"] as const);
    const needs = Object.freeze([FINANCE, DEPARTMENT]);
    const frozen = withInvoiceApprove({
      approvals: { covers, needs: () => needs },
    });

    expect(roundOf({}, frozen)).toBe(roundOf());
  });

  it("tells apart the same values in other fields", () => {
    const covers = covering("role", "email");

    expect(roundOf({ role: "a", email: "b" }, covers)).not.toBe(
      roundOf({ role: "b", email: "a" }, covers),
    );
  });

  it("tells apart an empty value, the text null and an empty text", () => {
    const covers = covering("note");
    const rounds = [null, "null", ""].map((note) => roundOf({ note }, covers));

    expect(new Set(rounds).size).toBe(3);
  });

  it("without covered fields still changes with since", () => {
    expect(roundOf({ role: "1" }, covering())).toBe(roundOf({}, covering()));
    expect(
      roundOf({ createdAt: new Date("2027-03-02T10:00:00.000Z") }, covering()),
    ).not.toBe(roundOf({}, covering()));
  });

  it("covers a date to the millisecond", () => {
    const due = (at: string) =>
      roundOf({ dueAt: new Date(at) }, covering("dueAt"));

    expect(due("2027-04-01T00:00:00.000Z")).toBe(
      due("2027-04-01T00:00:00.000Z"),
    );
    expect(due("2027-04-01T00:00:00.001Z")).not.toBe(
      due("2027-04-01T00:00:00.000Z"),
    );
  });

  it("covers a decimal number without losing digits", () => {
    const total = (text: string) =>
      roundOf({ total: new Prisma.Decimal(text) }, covering("total"));

    expect(total("12000.00")).toBe(total("12000"));
    expect(total("9007199254740993.01")).not.toBe(total("9007199254740993.02"));
  });

  it("covers a bigint without losing digits", () => {
    const cents = (value: bigint) =>
      roundOf({ cents: value }, covering("cents"));

    expect(cents(BigInt("9007199254740993"))).toBe(
      cents(BigInt("9007199254740993")),
    );
    expect(cents(BigInt("9007199254740993"))).not.toBe(
      cents(BigInt("9007199254740992")),
    );
  });

  test.prop([
    fc.record({ role: fc.string(), email: fc.string() }),
    fc.record({ role: fc.string(), email: fc.string() }),
  ])("is equal only for equal covered values", (one, other) => {
    const isSame = one.role === other.role && one.email === other.email;
    const covers = covering("role", "email");

    expect(roundOf(one, covers) === roundOf(other, covers)).toBe(isSame);
  });
});
