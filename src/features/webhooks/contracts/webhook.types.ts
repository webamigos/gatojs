export interface WebhookEndpointRow {
  id: string;
  url: string;
  description: string;
  events: string[];
  enabled: boolean;
  disabledReason: string | null;
  lastSuccessAt: Date | null;
  createdAt: Date;
}
