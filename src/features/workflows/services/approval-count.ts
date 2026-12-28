import type { WaitingRecord } from "../contracts/waiting.types";
import { placesFilledBy } from "./approval-places";
import type { RecordApprovals } from "./load-approvals";

export function approvalCount(
  approvals: RecordApprovals,
): WaitingRecord["progress"] {
  const [first] = approvals.values();
  return !first || first.needs.length === 1
    ? null
    : {
        given: placesFilledBy(first.needs, first.given),
        needed: first.needs.length,
      };
}
