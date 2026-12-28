import { describe, expect, it } from "vitest";
import { z } from "zod";
import { defineWorkflow } from "../define-workflow";
import { missingWorkflowMessages } from "../testing";
import { paidInvoiceWorkflow } from "./paid-invoice-workflow-fixture";
import { requestWorkflow } from "./request-workflow-fixture";

const nested = defineWorkflow({
  key: "requests.nested",
  model: "Invitation",
  field: "status",
  initial: "draft",
  statuses: {
    draft: { labelKey: "status.draft", badge: "secondary" },
    sent: { labelKey: "status.sent", badge: "info" },
  },
  transitions: {
    send: {
      from: ["draft"],
      to: "sent",
      permission: null,
      labelKey: "status.sent",
    },
  },
});

describe("missingWorkflowMessages", () => {
  it("lists the labels without a text, sorted", () => {
    expect(
      missingWorkflowMessages(requestWorkflow, { "status-draft": "Draft" }),
    ).toEqual([
      "status-approved",
      "status-cancelled",
      "status-submitted",
      "transition-approve",
      "transition-cancel",
      "transition-submit",
    ]);
  });

  it("is empty when every label has a text, next to other messages", () => {
    expect(
      missingWorkflowMessages(requestWorkflow, {
        title: "Requests",
        errors: { "own-request": "You cannot approve your own request" },
        "status-draft": "Draft",
        "status-submitted": "Submitted",
        "status-approved": "Approved",
        "status-cancelled": "Cancelled",
        "transition-submit": "Submit",
        "transition-approve": "Approve",
        "transition-cancel": "Cancel",
      }),
    ).toEqual([]);
  });

  it("finds a label inside a group of messages", () => {
    expect(
      missingWorkflowMessages(nested, {
        status: { draft: "Draft", sent: "Sent" },
      }),
    ).toEqual([]);
  });

  it("lists a label of a status and a transition once", () => {
    expect(
      missingWorkflowMessages(nested, { status: { draft: "Draft" } }),
    ).toEqual(["status.sent"]);
  });

  it("does not take a group of messages for a text", () => {
    expect(
      missingWorkflowMessages(nested, {
        status: { draft: { title: "Draft" }, sent: "Sent" },
      }),
    ).toEqual(["status.draft"]);
  });

  it("lists the labels of a group that is null", () => {
    expect(missingWorkflowMessages(nested, { status: null })).toEqual([
      "status.draft",
      "status.sent",
    ]);
  });

  it("lists every label when there are no messages", () => {
    expect(missingWorkflowMessages(nested, {})).toEqual([
      "status.draft",
      "status.sent",
    ]);
  });
});

const PAYMENT_MESSAGES = {
  "status-draft": "Draft",
  "status-submitted": "Submitted",
  "status-approved": "Approved",
  "status-paid": "Paid",
  "transition-submit": "Submit",
  "transition-approve": "Approve",
  "transition-mark-paid": "Mark as paid",
  "field-paid-on": "Payment date",
  "field-method": "Method",
  "field-note": "Note",
  "method-transfer": "Transfer",
  "method-card": "Card",
};

describe("missingWorkflowMessages for the fields of a transition", () => {
  it("is empty when every field and option has a text", () => {
    expect(
      missingWorkflowMessages(paidInvoiceWorkflow, PAYMENT_MESSAGES),
    ).toEqual([]);
  });

  it.each(["method-card", "field-note", "field-method"])(
    "lists the missing %s",
    (labelKey) => {
      expect(
        missingWorkflowMessages(paidInvoiceWorkflow, {
          ...PAYMENT_MESSAGES,
          [labelKey]: undefined,
        }),
      ).toEqual([labelKey]);
    },
  );

  function withCustomForm(labels: { lines?: string }) {
    return defineWorkflow({
      key: "requests.custom",
      model: "Invitation",
      field: "status",
      initial: "draft",
      statuses: {
        draft: { labelKey: "status-draft", badge: "secondary" },
        paid: { labelKey: "status-paid", badge: "violet" },
      },
      transitions: {
        pay: {
          from: ["draft"],
          to: "paid",
          permission: null,
          labelKey: "transition-mark-paid",
          input: {
            schema: z.object({ lines: z.array(z.string()) }),
            form: "custom",
            labels,
            keep: ["lines"],
          },
        },
      },
    });
  }

  it("lists a missing label of a custom form", () => {
    expect(
      missingWorkflowMessages(
        withCustomForm({ lines: "field-lines" }),
        PAYMENT_MESSAGES,
      ),
    ).toEqual(["field-lines"]);
  });

  it("does not ask for a text when a label of a custom form is left out", () => {
    expect(
      missingWorkflowMessages(
        withCustomForm({ lines: undefined }),
        PAYMENT_MESSAGES,
      ),
    ).toEqual([]);
  });
});
