import "server-only";

import { extensionPoints } from "@/extension-points.generated";
import { webhookEventNames } from "@/shared/lib/events/webhook-events";
import type { WebhookEventOption } from "../contracts/webhook.types";

export function webhookEventOptions(): WebhookEventOption[] {
  const sendable = new Set(webhookEventNames(extensionPoints));
  return extensionPoints.events
    .filter(({ key }) => sendable.has(key))
    .map(({ key, module, description }) => ({
      name: key,
      module,
      description,
    }));
}
