import { describe, expect, it } from "vitest";
import { defineWorkflow } from "../define-workflow";
import { missingWorkflowMessages } from "../testing";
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
