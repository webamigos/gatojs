import type { Workflow } from "../define-workflow";
import { startsFrom } from "./transition-rules";

export interface AutomaticTransition {
  name: string;
  from: string;
  afterDays: number;
}

function automaticFrom(
  { transitions }: Pick<Workflow, "transitions">,
  status: string,
): AutomaticTransition[] {
  return Object.entries(transitions).flatMap(([name, transition]) =>
    transition.afterDays !== undefined && startsFrom(transition, status)
      ? [{ name, from: status, afterDays: transition.afterDays }]
      : [],
  );
}

export function automaticTransitions(
  workflow: Pick<Workflow, "statuses" | "transitions">,
): AutomaticTransition[] {
  return Object.keys(workflow.statuses).flatMap((status) =>
    automaticFrom(workflow, status)
      .toSorted((one, other) => one.afterDays - other.afterDays)
      .slice(0, 1),
  );
}
