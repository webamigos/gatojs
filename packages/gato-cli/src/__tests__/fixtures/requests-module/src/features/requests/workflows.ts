import { defineWorkflows, registered } from "@/features/workflows/register";
import { requestWorkflow } from "./request-workflow";

export const workflows = defineWorkflows([
  registered({
    workflow: requestWorkflow,
    labelKey: "request",
    event: "requests.request-transitioned",
    describe: ({ id, number }) => ({ label: number, href: `/requests/${id}` }),
  }),
]);
