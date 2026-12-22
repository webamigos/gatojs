import { extensionPoints } from "@/extension-points.generated";
import {
  defineSubscribers,
  type AnyDomainEvent,
} from "@/shared/lib/events/define-events";
import { webhookEventNames } from "@/shared/lib/events/webhook-events";
import { fanOutPayload } from "./services/fan-out-payload";

const FAN_OUT_JOB = "webhooks.fan-out";

function fanOutSubscriber(eventName: string) {
  return {
    id: `${FAN_OUT_JOB}.${eventName}`,
    queued: {
      job: FAN_OUT_JOB,
      payload: (event: AnyDomainEvent) => ({ ...fanOutPayload(event) }),
      jobKey: (event: AnyDomainEvent) => `${FAN_OUT_JOB}:${event.id}`,
    },
  };
}

export const subscribers = defineSubscribers(
  Object.fromEntries(
    webhookEventNames(extensionPoints).map((name) => [
      name,
      fanOutSubscriber(name),
    ]),
  ),
);
