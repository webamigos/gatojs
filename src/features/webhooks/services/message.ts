export { TEST_MESSAGE_TYPE } from "../contracts/test-message";

export const TEST_MESSAGE_DATA = { message: "Test message" };

export interface WebhookMessage {
  id: string;
  type: string;
  occurredAt: string;
  organizationId: string;
  data: unknown;
}

export function webhookBody({
  id,
  type,
  occurredAt,
  organizationId,
  data,
}: WebhookMessage): string {
  return JSON.stringify({
    id,
    type,
    timestamp: occurredAt,
    organizationId,
    data,
  });
}
