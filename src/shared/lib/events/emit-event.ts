import { moduleEvents, moduleSubscribers } from "@/server-registry.generated";
import { enqueueJob } from "@/shared/lib/jobs/enqueue-job";
import { coreEvents } from "./core-events";
import type {
  EventName,
  EventPayload,
  EventScope,
  OriginOf,
} from "./define-events";
import {
  createEventBus,
  type EmitOptions,
  type EmitResult,
  type EventBus,
} from "./event-bus";
import { findEventScope } from "./event-scope";

let registryBus: EventBus | undefined;

// WHY: a subscriber that emits imports this file from the registry, so the bus reads the
// registry on the first emit, never while the modules are still being evaluated.
function bus(): EventBus {
  registryBus ??= createEventBus({
    core: coreEvents,
    events: moduleEvents,
    subscribers: moduleSubscribers,
    enqueueJob,
  });
  return registryBus;
}

export async function emitEvent<N extends EventName>(
  origin: OriginOf<N>,
  name: N,
  payload: EventPayload<N>,
  options?: EmitOptions,
): Promise<EmitResult> {
  return bus().emit(origin, name, payload, options);
}

export function declaredEventScope(name: string): EventScope | undefined {
  return findEventScope({ core: coreEvents, events: moduleEvents }, name);
}

export function eventScope(name: EventName): EventScope {
  return declaredEventScope(name) ?? "organization";
}
