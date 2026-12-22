import type { ExtensionPoint } from "@/extension-points.generated";
import { findEventScope, type DeclaredEvents } from "./event-scope";

export interface WebhookEventCatalog {
  events: readonly ExtensionPoint[];
}

export function webhookEventNames({
  events,
}: WebhookEventCatalog): readonly string[] {
  return events
    .filter(({ webhook }) => webhook)
    .map(({ key }) => key)
    .sort();
}

export function webhookEventProblems({
  catalog,
  ...declared
}: DeclaredEvents & { catalog: WebhookEventCatalog }): string[] {
  return webhookEventNames(catalog).flatMap((name) => {
    const scope = findEventScope(declared, name);
    if (scope === undefined) {
      return [`webhook event ${name} is not declared on the bus`];
    }
    return scope === "user" ? [`webhook event ${name} is user-scoped`] : [];
  });
}
