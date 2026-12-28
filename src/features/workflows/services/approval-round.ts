import { createHash } from "node:crypto";
import type { PermissionKey } from "@/extension-points.generated";
import type { TransitionInput } from "../contracts/transition.schemas";
import type { Workflow, WorkflowApprovals } from "../define-workflow";
import { refusal } from "./refusal";
import type { WorkflowRecord } from "./status-model";

export interface ApprovalRound {
  round: string;
  needs: readonly PermissionKey[];
}

function bigintAsText(_key: string, value: unknown): unknown {
  return typeof value === "bigint" ? String(value) : value;
}

export function approvalRound(
  { key, since, transitions }: Workflow,
  name: string,
  record: WorkflowRecord,
): ApprovalRound {
  const approvals = transitions[name].approvals as WorkflowApprovals;
  const needs = approvals.needs(record).toSorted();
  if (needs.length === 0) {
    throw new Error(`workflow ${key}: ${name} needs at least one approval`);
  }
  const covered = approvals.covers
    .toSorted()
    .map((field) => [field, record[field]]);
  const content = JSON.stringify(
    [key, name, record.id, record[since as string], covered, needs],
    bigintAsText,
  );
  return { round: createHash("sha256").update(content).digest("hex"), needs };
}

export function assertSameRound(
  { round }: ApprovalRound,
  { round: seen }: TransitionInput,
): void {
  if (round !== seen) {
    throw refusal("workflows.record-changed");
  }
}
