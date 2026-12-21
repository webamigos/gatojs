import type { JobScope } from "@/shared/lib/jobs/define-jobs";
import type { ModuleEntry } from "@/shared/lib/modules/gato-config";
import {
  isQueuedSubscriber,
  type LooseSubscriberMap,
  type QueuedSubscriber,
} from "./define-events";
import { findEventScope, type DeclaredEvents } from "./event-scope";

export interface RegisteredQueuedSubscriber {
  module: string;
  event: string;
  subscriber: QueuedSubscriber;
}

export interface QueuedScopeInput extends DeclaredEvents {
  subscribers: readonly ModuleEntry<LooseSubscriberMap>[];
  jobs: readonly ModuleEntry<Record<string, { scope: JobScope }>>[];
}

export function registeredQueuedSubscribers(
  subscribers: readonly ModuleEntry<LooseSubscriberMap>[],
): RegisteredQueuedSubscriber[] {
  return subscribers.flatMap((entry) =>
    Object.entries(entry.value).flatMap(([event, value]) =>
      [value ?? []]
        .flat()
        .filter(isQueuedSubscriber)
        .map((subscriber) => ({ module: entry.module, event, subscriber })),
    ),
  );
}

export function queuedScopeProblems(input: QueuedScopeInput): string[] {
  const jobScopes = new Map(
    input.jobs.flatMap(({ value }) =>
      Object.entries(value).map(([name, { scope }]) => [name, scope] as const),
    ),
  );
  return registeredQueuedSubscribers(input.subscribers)
    .filter(
      ({ event, subscriber }) =>
        findEventScope(input, event) === "user" &&
        jobScopes.get(subscriber.queued.job) === "organization",
    )
    .map(
      ({ event, subscriber }) =>
        `queued subscriber ${subscriber.id} of user event ${event} names organization job ${subscriber.queued.job}`,
    );
}
