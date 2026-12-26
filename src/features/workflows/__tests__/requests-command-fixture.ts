import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import type { EventName } from "@/shared/lib/events/define-events";
import type { WorkflowTransaction } from "../define-workflow";
import { runTransition } from "../api";
import {
  transitionInputSchema,
  type StatusTransition,
} from "../contracts/transition.schemas";
import { requestWorkflow } from "./request-workflow-fixture";
import { probe } from "./requests-module-fixture";
import type { World } from "./transition-world-fixture";

type EmitTransition = (
  name: string,
  payload: StatusTransition,
  options: { tx: WorkflowTransaction },
) => Promise<void>;

const transitionRequest = defineCommand({
  key: "requests.transition",
  module: "requests",
  access: "module",
  input: transitionInputSchema,
  failureCode: "requests.transition-failed",
  deniedCode: "core.denied",
  events: ["requests.request-transitioned" as EventName],
  run: (input, context, emit) =>
    runTransition(requestWorkflow, context, input, (tx, change) =>
      (emit as unknown as EmitTransition)(
        "requests.request-transitioned",
        change,
        { tx },
      ),
    ),
});

export function transitionRequestCommand(
  input: unknown,
  confirmation?: unknown,
) {
  return runCommand(transitionRequest, input, confirmation);
}

export function signIn(
  userId: string,
  { orgA }: World,
  {
    role = "user",
    impersonatedBy = null,
  }: { role?: string; impersonatedBy?: string | null } = {},
): void {
  probe.session = {
    user: { id: userId, role },
    session: { id: "session-1", activeOrganizationId: orgA, impersonatedBy },
  };
}
