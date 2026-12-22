import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { z } from "zod";
import type { EnqueueJob } from "@/shared/lib/jobs/enqueue";
import { jobOrigin } from "@/shared/lib/jobs/origin";
import type { EventEntryData } from "@/shared/lib/devtools/kinds";
import { devtoolsProbe } from "@/shared/lib/devtools/probe";
import { snapshot, summarizeThrown } from "@/shared/lib/devtools/safe-copy";
import { newId } from "@/shared/lib/ids";
import { logger } from "@/shared/lib/logger";
import type { ModuleEntry } from "@/shared/lib/modules/gato-config";
import {
  EventError,
  isQueuedSubscriber,
  isUserEventSchema,
  type AnyDomainEvent,
  type AnySubscriber,
  type EventMap,
  type EventOrigin,
  type EventSchema,
  type EventScope,
  type LooseSubscriberMap,
  type QueuedSubscriber,
} from "./define-events";
import { scopeOfSchema } from "./event-scope";

export interface EventBusInput {
  core: EventMap;
  events: readonly ModuleEntry<EventMap>[];
  subscribers: readonly ModuleEntry<LooseSubscriberMap>[];
  enqueueJob?: EnqueueJob;
  newId?: () => string;
  now?: () => Date;
}

export interface EmitOptions {
  tx?: unknown;
}

export interface EmitResult {
  afterCommit(): Promise<void>;
}

export interface EventBus {
  emit(
    origin: EventOrigin,
    name: string,
    payload: unknown,
    options?: EmitOptions,
  ): Promise<EmitResult>;
}

interface DeclaredEvent {
  module: string | null;
  name: string;
  schema: EventSchema;
}

const MAX_EVENT_DEPTH = 8;

const NOTHING_AFTER_COMMIT: EmitResult = {
  afterCommit: async () => undefined,
};

interface RegisteredSubscriber {
  module: string;
  event: string;
  subscriber: AnySubscriber;
}

function isSubscriberList(
  value: AnySubscriber | readonly AnySubscriber[],
): value is readonly AnySubscriber[] {
  return Array.isArray(value);
}

function subscriberList(
  value: LooseSubscriberMap[string],
): readonly AnySubscriber[] {
  if (value === undefined) {
    return [];
  }
  return isSubscriberList(value) ? value : [value];
}

function byId(left: AnySubscriber, right: AnySubscriber): number {
  return left.id < right.id ? -1 : 1;
}

function repeated(values: readonly string[]): string[] {
  return [
    ...new Set(
      values.filter((value, index) => values.indexOf(value) !== index),
    ),
  ];
}

function declaredEvents(input: EventBusInput): DeclaredEvent[] {
  return [
    ...Object.entries(input.core).map(([name, schema]) => ({
      module: null,
      name,
      schema,
    })),
    ...input.events.flatMap((entry) =>
      Object.entries(entry.value).map(([name, schema]) => ({
        module: entry.module,
        name,
        schema,
      })),
    ),
  ];
}

function registeredSubscribers(input: EventBusInput): RegisteredSubscriber[] {
  return input.subscribers.flatMap((entry) =>
    Object.entries(entry.value).flatMap(([event, value]) =>
      [...subscriberList(value)].sort(byId).map((subscriber) => ({
        module: entry.module,
        event,
        subscriber,
      })),
    ),
  );
}

function schemaProblems(event: DeclaredEvent): string[] {
  const userScoped = isUserEventSchema(event.schema);
  const schema: unknown = event.schema;
  if (!(schema instanceof z.ZodObject)) {
    return [`event ${event.name} must be a z.object() schema`];
  }
  return [
    ...(schema.def.catchall === undefined
      ? []
      : [`event ${event.name} must be a z.object() that strips unknown keys`]),
    ...(Object.hasOwn(schema.shape, "organizationId")
      ? [
          `event ${event.name} must not declare organizationId; emitEvent sets it`,
        ]
      : []),
    ...(userScoped && !Object.hasOwn(schema.shape, "userId")
      ? [`event ${event.name} is user-scoped and must declare userId`]
      : []),
  ];
}

function deepFreeze<T>(value: T): Readonly<T> {
  if (typeof value === "object" && value !== null) {
    for (const nested of Object.values(value)) {
      deepFreeze(nested);
    }
    Object.freeze(value);
  }
  return value;
}

function registryProblems(
  declared: readonly DeclaredEvent[],
  registered: readonly RegisteredSubscriber[],
): string[] {
  const names = new Set(declared.map((event) => event.name));
  return [
    ...declared
      .filter(
        (event) =>
          event.module !== null && !event.name.startsWith(`${event.module}.`),
      )
      .map(
        (event) =>
          `event keys must start with "${event.module}.": ${event.name}`,
      ),
    ...repeated(declared.map((event) => event.name)).map(
      (name) => `duplicate event: ${name}`,
    ),
    ...declared.flatMap(schemaProblems),
    ...registered
      .filter(
        ({ module, subscriber }) => !subscriber.id.startsWith(`${module}.`),
      )
      .map(
        ({ module, subscriber }) =>
          `subscriber ids must start with "${module}.": ${subscriber.id}`,
      ),
    ...repeated(registered.map(({ subscriber }) => subscriber.id)).map(
      (id) => `duplicate subscriber: ${id}`,
    ),
    ...registered
      .filter(({ event }) => !names.has(event))
      .map(
        ({ event, subscriber }) =>
          `unknown event: ${event} (subscriber ${subscriber.id})`,
      ),
  ];
}

function subscribersByEvent(
  registered: readonly RegisteredSubscriber[],
): Map<string, RegisteredSubscriber[]> {
  const byEvent = new Map<string, RegisteredSubscriber[]>();
  for (const entry of registered) {
    byEvent.set(entry.event, [...(byEvent.get(entry.event) ?? []), entry]);
  }
  return byEvent;
}

type SubscriberRecord = EventEntryData["subscribers"][number];

interface EventIdentity {
  organizationId: string | null;
  actorUserId: string | null;
  serviceMode?: boolean;
  impersonatedBy?: string | null;
}

interface EmittedEvent {
  id: string | null;
  identity: EventIdentity;
  name: string;
  payload: unknown;
  depth: number;
}

interface Delivery {
  event: AnyDomainEvent;
  emitted: EmittedEvent;
  tx: unknown;
  delivered: SubscriberRecord[];
}

function recordEvent(
  emitted: EmittedEvent,
  rejected: EventEntryData["rejected"],
  subscribers: readonly SubscriberRecord[],
): void {
  devtoolsProbe.record("event", () => ({
    id: emitted.id,
    name: emitted.name,
    organizationId: emitted.identity.organizationId,
    actorUserId: emitted.identity.actorUserId,
    serviceMode: emitted.identity.serviceMode === true,
    impersonatedBy: emitted.identity.impersonatedBy ?? null,
    payload: snapshot(emitted.payload),
    depth: emitted.depth,
    rejected,
    subscribers: [...subscribers],
  }));
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonical);
  }
  if (typeof value === "object" && value !== null) {
    const record: Record<string, unknown> = { ...value };
    return Object.fromEntries(
      Object.keys(record)
        .sort()
        .map((key) => [key, canonical(record[key])]),
    );
  }
  return value;
}

function defaultJobKey(
  event: AnyDomainEvent,
  subscriber: QueuedSubscriber,
  payload: unknown,
): string {
  // WHY: a finished job keeps its id, so a second identical change of a person would be
  // dropped if the key of a user event were built from the payload.
  const discriminator = event.scope === "user" ? event.id : canonical(payload);
  return createHash("sha256")
    .update(JSON.stringify([event.name, subscriber.id, discriminator]))
    .digest("hex");
}

async function deliverQueued(
  enqueueJob: EnqueueJob | undefined,
  subscriber: QueuedSubscriber,
  { event, tx }: Delivery,
): Promise<void> {
  if (enqueueJob === undefined) {
    throw new EventError(
      `no job enqueuer for queued subscriber ${subscriber.id}`,
    );
  }
  const { job, payload, jobKey } = subscriber.queued;
  const jobPayload = payload(event);
  await enqueueJob(jobOrigin(event), job, jobPayload, {
    ...(tx === undefined ? {} : { tx }),
    jobKey: jobKey?.(event) ?? defaultJobKey(event, subscriber, jobPayload),
  });
}

function originScope(origin: EventOrigin): EventScope {
  return origin.organizationId === null ? "user" : "organization";
}

function scopeMismatch(name: string, scope: EventScope): EventError {
  return new EventError(
    scope === "user"
      ? `event ${name} is user-scoped; emit it with userEventOrigin`
      : `event ${name} is organization-scoped; emit it with an organization origin`,
  );
}

function envelope(
  { id, occurredAt }: Pick<AnyDomainEvent, "id" | "occurredAt">,
  origin: EventOrigin,
  name: string,
  data: unknown,
): AnyDomainEvent {
  const common = {
    id,
    occurredAt,
    name,
    actorUserId: origin.actorUserId,
    impersonatedBy: origin.impersonatedBy ?? null,
    payload: deepFreeze(data) as Readonly<unknown>,
  };
  return Object.freeze(
    origin.organizationId === null
      ? {
          ...common,
          scope: "user",
          organizationId: null,
          serviceMode: false,
        }
      : {
          ...common,
          scope: "organization",
          organizationId: origin.organizationId,
          serviceMode: origin.serviceMode === true,
        },
  );
}

function logSubject(
  event: AnyDomainEvent,
): { userId: unknown } | { organizationId: string } {
  return event.scope === "user"
    ? { userId: (event.payload as { userId: unknown }).userId }
    : { organizationId: event.organizationId };
}

function acceptedPayload(
  schemas: ReadonlyMap<string, EventSchema>,
  origin: EventOrigin,
  { name, payload, depth }: Omit<EmittedEvent, "id" | "identity">,
): unknown {
  const reject = (
    reason: EventEntryData["rejected"],
    error: EventError,
  ): EventError => {
    recordEvent(
      { id: null, identity: origin, name, payload, depth },
      reason,
      [],
    );
    return error;
  };
  const schema = schemas.get(name);
  if (schema === undefined) {
    throw reject("unknown-event", new EventError(`unknown event: ${name}`));
  }
  const scope = scopeOfSchema(schema);
  if (originScope(origin) !== scope) {
    throw reject("scope-mismatch", scopeMismatch(name, scope));
  }
  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    throw reject(
      "invalid-payload",
      new EventError(`invalid payload for ${name}`, { cause: parsed.error }),
    );
  }
  return parsed.data;
}

function reportDepthExceeded(
  emitted: EmittedEvent,
  event: AnyDomainEvent,
): void {
  const { name } = event;
  recordEvent(emitted, "depth-exceeded", []);
  logger.error("Event depth exceeded", {
    event: name,
    ...logSubject(event),
    error: new EventError(`event depth exceeded ${MAX_EVENT_DEPTH}: ${name}`),
  });
}

function logSubscriberFailure(
  event: AnyDomainEvent,
  { module, subscriber }: RegisteredSubscriber,
  error: unknown,
): void {
  logger.error("Event subscriber failed", {
    event: event.name,
    subscriber: subscriber.id,
    module,
    ...logSubject(event),
    error,
  });
}

function deliveredOutcome(
  subscriber: AnySubscriber,
): Pick<SubscriberRecord, "outcome" | "job"> {
  return isQueuedSubscriber(subscriber)
    ? { outcome: "queued", job: subscriber.queued.job }
    : { outcome: "ok" };
}

export function createEventBus(input: EventBusInput): EventBus {
  const declared = declaredEvents(input);
  const registered = registeredSubscribers(input);
  const problems = registryProblems(declared, registered);
  if (problems.length > 0) {
    throw new EventError(problems.join("\n"));
  }
  const schemas = new Map(declared.map((event) => [event.name, event.schema]));
  const subscribers = subscribersByEvent(registered);
  const createId = input.newId ?? newId;
  const now = input.now ?? (() => new Date());
  const depthStorage = new AsyncLocalStorage<number>();

  async function deliver(
    { module, subscriber }: RegisteredSubscriber,
    delivery: Delivery,
  ): Promise<void> {
    const { event, emitted, delivered } = delivery;
    const recording = devtoolsProbe.isActive();
    const startedAt = recording ? performance.now() : 0;
    const record = (
      outcome: () => Omit<SubscriberRecord, "id" | "module" | "durationMs">,
    ) => {
      if (recording) {
        delivered.push({
          id: subscriber.id,
          module,
          durationMs: performance.now() - startedAt,
          ...outcome(),
        });
      }
    };
    try {
      await depthStorage.run(emitted.depth + 1, () =>
        isQueuedSubscriber(subscriber)
          ? deliverQueued(input.enqueueJob, subscriber, delivery)
          : subscriber.run(event),
      );
      record(() => deliveredOutcome(subscriber));
    } catch (error) {
      record(() => ({ outcome: "error", error: summarizeThrown(error) }));
      throw error;
    }
  }

  async function deliverLogged(
    entries: readonly RegisteredSubscriber[],
    delivery: Delivery,
  ): Promise<void> {
    for (const entry of entries) {
      try {
        await deliver(entry, delivery);
      } catch (error) {
        logSubscriberFailure(delivery.event, entry, error);
      }
    }
    recordEvent(delivery.emitted, null, delivery.delivered);
  }

  async function enqueueInTransaction(
    entries: readonly RegisteredSubscriber[],
    delivery: Delivery,
  ): Promise<void> {
    try {
      for (const entry of entries) {
        await deliver(entry, delivery);
      }
    } catch (error) {
      recordEvent(delivery.emitted, null, delivery.delivered);
      throw error;
    }
  }

  async function deliverAroundCommit(
    entries: readonly RegisteredSubscriber[],
    delivery: Delivery,
  ): Promise<EmitResult> {
    const isQueued = ({ subscriber }: RegisteredSubscriber) =>
      isQueuedSubscriber(subscriber);
    const plain = entries.filter((entry) => !isQueued(entry));
    await enqueueInTransaction(entries.filter(isQueued), delivery);
    let running: Promise<void> | undefined;
    return {
      afterCommit: () => (running ??= deliverLogged(plain, delivery)),
    };
  }

  return {
    async emit(origin, name, payload, options) {
      const depth = depthStorage.getStore() ?? 0;
      const data = acceptedPayload(schemas, origin, { name, payload, depth });
      const event = envelope(
        { id: createId(), occurredAt: now().toISOString() },
        origin,
        name,
        data,
      );
      const emitted = {
        id: event.id,
        identity: event,
        name,
        payload: event.payload,
        depth,
      };
      if (depth >= MAX_EVENT_DEPTH) {
        reportDepthExceeded(emitted, event);
        return NOTHING_AFTER_COMMIT;
      }
      const entries = subscribers.get(name) ?? [];
      const delivery: Delivery = {
        event,
        emitted,
        tx: options?.tx,
        delivered: [],
      };
      if (delivery.tx !== undefined) {
        return deliverAroundCommit(entries, delivery);
      }
      await deliverLogged(entries, delivery);
      return NOTHING_AFTER_COMMIT;
    },
  };
}
