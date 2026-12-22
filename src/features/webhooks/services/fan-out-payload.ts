import type { AnyDomainEvent } from "@/shared/lib/events/define-events";

export const WEBHOOK_MAX_DATA_BYTES = 49_152;

export interface FanOutPayload {
  eventId: string;
  type: string;
  occurredAt: string;
  data: Record<string, unknown> | null;
  dataBytes?: number;
}

export function fanOutPayload(event: AnyDomainEvent): FanOutPayload {
  const envelope = {
    eventId: event.id,
    type: event.name,
    occurredAt: event.occurredAt,
  };
  const dataBytes = Buffer.byteLength(JSON.stringify(event.payload), "utf8");
  return dataBytes > WEBHOOK_MAX_DATA_BYTES
    ? { ...envelope, data: null, dataBytes }
    : { ...envelope, data: event.payload as Record<string, unknown> };
}
