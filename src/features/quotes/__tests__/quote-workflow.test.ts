import { describe, expect, it } from "vitest";
import type { RecordOf } from "@/features/workflows/define-workflow";
import { quoteWorkflow } from "../quote-workflow";

type Version = RecordOf<"QuoteVersion">;

const { confirm, submit, approve, withdraw } = quoteWorkflow.transitions;

const SALESPERSON = "0190a000-0000-7000-8000-000000000001";
const ASSISTANT = "0190a000-0000-7000-8000-000000000002";
const MANAGER = "0190a000-0000-7000-8000-000000000003";

const madeBy = (createdById: string | null, submittedById: string | null) =>
  ({ createdById, submittedById }) as Version;

const withReasons = (...approvalReasons: string[]) =>
  ({ approvalReasons }) as Version;

describe("the author of a quote", () => {
  it.each([
    ["the one who made it", SALESPERSON, ASSISTANT, SALESPERSON],
    ["the one who submitted it", SALESPERSON, ASSISTANT, ASSISTANT],
    [
      "the one who made it when the other is gone",
      SALESPERSON,
      null,
      SALESPERSON,
    ],
    [
      "the one who submitted it when the other is gone",
      null,
      ASSISTANT,
      ASSISTANT,
    ],
  ])(
    "is %s: withdraws it and does not approve it",
    (_name, createdById, submittedById, userId) => {
      const version = madeBy(createdById, submittedById);

      expect(withdraw.refuse?.(version, { userId })).toBeNull();
      expect(approve.refuse?.(version, { userId })).toBe("quotes.own-approval");
    },
  );

  it.each([
    ["another person", SALESPERSON, ASSISTANT, MANAGER],
    ["another person when both authors are gone", null, null, MANAGER],
    ["a job when both authors are gone", null, null, null],
    ["a job when the one who made it is gone", null, ASSISTANT, null],
    ["a job when the one who submitted it is gone", SALESPERSON, null, null],
  ])(
    "is not %s: does not withdraw it",
    (_name, createdById, submittedById, userId) => {
      const version = madeBy(createdById, submittedById);

      expect(withdraw.refuse?.(version, { userId })).toBe("quotes.not-author");
      expect(approve.refuse?.(version, { userId })).toBeNull();
    },
  );
});

describe("a draft", () => {
  it("with a reason is submitted and not confirmed", () => {
    const version = withReasons("discount");

    expect(confirm.refuse?.(version, { userId: SALESPERSON })).toBe(
      "quotes.approval-needed",
    );
    expect(submit.refuse?.(version, { userId: SALESPERSON })).toBeNull();
  });

  it("without a reason is confirmed and not submitted", () => {
    const version = withReasons();

    expect(confirm.refuse?.(version, { userId: SALESPERSON })).toBeNull();
    expect(submit.refuse?.(version, { userId: SALESPERSON })).toBe(
      "quotes.approval-not-needed",
    );
  });
});
