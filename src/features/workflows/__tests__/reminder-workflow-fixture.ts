import { invoiceWorkflow } from "./invoice-workflow-fixture";

export function withReminder(remindAfterDays: number): typeof invoiceWorkflow {
  const { statuses } = invoiceWorkflow;
  return {
    ...invoiceWorkflow,
    statuses: {
      ...statuses,
      submitted: { ...statuses.submitted, remindAfterDays },
    },
  };
}
