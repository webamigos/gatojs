import type {
  WebhookEndpointRow,
  WebhookEventOption,
} from "../contracts/webhook.types";

export interface EndpointFormValues {
  url: string;
  description: string;
  events: string[];
}

export interface EndpointChanges extends Partial<EndpointFormValues> {
  id: string;
}

export interface EventGroup {
  module: string;
  events: WebhookEventOption[];
}

export const EMPTY_ENDPOINT: EndpointFormValues = {
  url: "",
  description: "",
  events: [],
};

function trimmed(values: EndpointFormValues): EndpointFormValues {
  return {
    url: values.url.trim(),
    description: values.description.trim(),
    events: values.events,
  };
}

function hasSameEvents(left: string[], right: string[]): boolean {
  return (
    left.length === right.length && left.every((name) => right.includes(name))
  );
}

export function groupByModule(events: WebhookEventOption[]): EventGroup[] {
  const modules = [...new Set(events.map(({ module }) => module))];
  return modules.map((module) => ({
    module,
    events: events.filter((event) => event.module === module),
  }));
}

export function editableValues(
  { url, description, events }: WebhookEndpointRow,
  catalog: WebhookEventOption[],
): EndpointFormValues {
  const available = new Set(catalog.map(({ name }) => name));
  return {
    url,
    description,
    events: events.filter((name) => available.has(name)),
  };
}

export function removedEvents(
  { events }: WebhookEndpointRow,
  catalog: WebhookEventOption[],
): string[] {
  const available = new Set(catalog.map(({ name }) => name));
  return events.filter((name) => !available.has(name));
}

export function newEndpointInput(
  values: EndpointFormValues,
): EndpointFormValues | null {
  const input = trimmed(values);
  const complete =
    input.url !== "" && input.description !== "" && input.events.length > 0;
  return complete ? input : null;
}

export function endpointChanges(
  id: string,
  saved: EndpointFormValues,
  values: EndpointFormValues,
): EndpointChanges | null {
  const { url, description, events } = trimmed(values);
  const eventsChanged = !hasSameEvents(events, saved.events);
  if (
    url === "" ||
    description === "" ||
    (eventsChanged && events.length === 0)
  ) {
    return null;
  }
  const changes = {
    ...(url !== saved.url && { url }),
    ...(description !== saved.description && { description }),
    ...(eventsChanged && { events }),
  };
  return Object.keys(changes).length > 0 ? { id, ...changes } : null;
}
