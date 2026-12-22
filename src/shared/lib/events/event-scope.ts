import type { ModuleEntry } from "@/shared/lib/modules/gato-config";
import {
  isUserEventSchema,
  type EventMap,
  type EventSchema,
  type EventScope,
} from "./define-events";

export interface DeclaredEvents {
  core: EventMap;
  events: readonly ModuleEntry<EventMap>[];
}

export function scopeOfSchema(schema: EventSchema): EventScope {
  return isUserEventSchema(schema) ? "user" : "organization";
}

export function findEventScope(
  { core, events }: DeclaredEvents,
  name: string,
): EventScope | undefined {
  const declaring = [core, ...events.map(({ value }) => value)].find((map) =>
    Object.hasOwn(map, name),
  );
  return declaring === undefined ? undefined : scopeOfSchema(declaring[name]);
}
