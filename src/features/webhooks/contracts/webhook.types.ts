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

export interface WebhookDeliveryRow {
  id: string;
  type: string;
  status: string;
  attempts: number;
  lastStatusCode: number | null;
  lastError: string | null;
  createdAt: Date;
}

export interface WebhookDeliveryPage {
  items: WebhookDeliveryRow[];
  nextCursor: string | null;
}

export interface WebhookAttemptRow {
  number: number;
  startedAt: Date;
  durationMs: number | null;
  statusCode: number | null;
  error: string | null;
  responseSnippet: string | null;
}

export interface WebhookDeliveryDetails extends WebhookDeliveryRow {
  attemptLog: WebhookAttemptRow[];
}

export interface WebhookEventOption {
  name: string;
  module: string;
  description: string;
}
