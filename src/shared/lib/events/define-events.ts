import type { z } from "zod";
import type { moduleEvents } from "@/server-registry.generated";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { coreEvents } from "./core-events";

export type EventSchema = z.ZodObject<
  z.core.$ZodShape,
  z.core.$ZodObjectConfig
>;

export type EventMap = Record<string, EventSchema>;

export type EventScope = "organization" | "user";

declare const userEventBrand: unique symbol;

interface UserEventBrand {
  readonly [userEventBrand]: true;
}

export type UserEventSchema<S extends EventSchema = EventSchema> = S &
  UserEventBrand;

export interface OrganizationEventOrigin {
  organizationId: string;
  actorUserId: string | null;
  serviceMode?: boolean;
  impersonatedBy?: string | null;
}

export interface UserEventOrigin {
  organizationId: null;
  actorUserId: string | null;
  impersonatedBy?: string | null;
}

export type EventOrigin = OrganizationEventOrigin | UserEventOrigin;

export interface DomainEvent<N extends string = string, P = unknown> {
  readonly id: string;
  readonly occurredAt: string;
  readonly name: N;
  readonly scope: "organization";
  readonly organizationId: string;
  readonly actorUserId: string | null;
  readonly serviceMode: boolean;
  readonly impersonatedBy: string | null;
  readonly payload: Readonly<P>;
}

export interface UserDomainEvent<N extends string = string, P = unknown> {
  readonly id: string;
  readonly occurredAt: string;
  readonly name: N;
  readonly scope: "user";
  readonly organizationId: null;
  readonly actorUserId: string | null;
  readonly serviceMode: false;
  readonly impersonatedBy: string | null;
  readonly payload: Readonly<P>;
}

export type AnyDomainEvent = DomainEvent | UserDomainEvent;

export interface EventSubscriber<E extends AnyDomainEvent = AnyDomainEvent> {
  id: string;
  runsWhileModuleDisabled?: true;
  run(event: E): Promise<void> | void;
}

export interface QueuedSubscriber<E extends AnyDomainEvent = AnyDomainEvent> {
  id: string;
  runsWhileModuleDisabled?: never;
  queued: {
    job: string;
    payload(event: E): Record<string, unknown>;
    jobKey?(event: E): string;
  };
}

export type AnySubscriber<E extends AnyDomainEvent = AnyDomainEvent> =
  EventSubscriber<E> | QueuedSubscriber<E>;

export type LooseSubscriberMap = Record<
  string,
  AnySubscriber | readonly AnySubscriber[] | undefined
>;

type UnionToIntersection<U> = (
  U extends unknown ? (value: U) => void : never
) extends (value: infer I) => void
  ? I
  : never;

type ModuleEventMaps = (typeof moduleEvents)[number]["value"];

export type KnownEvents = typeof coreEvents &
  UnionToIntersection<ModuleEventMaps>;

export type EventName = keyof KnownEvents & string;

export type EventPayload<N extends EventName> = z.input<KnownEvents[N]>;

export type EventOf<N extends EventName> = N extends EventName
  ? KnownEvents[N] extends UserEventBrand
    ? UserDomainEvent<N, z.output<KnownEvents[N]>>
    : DomainEvent<N, z.output<KnownEvents[N]>>
  : never;

export type OriginOf<N extends EventName> = N extends EventName
  ? KnownEvents[N] extends UserEventBrand
    ? UserEventOrigin
    : OrganizationEventOrigin
  : never;

export type SubscriberMap = {
  [N in EventName]?:
    AnySubscriber<EventOf<N>> | readonly AnySubscriber<EventOf<N>>[];
};

export class EventError extends Error {
  name = "EventError";
}

export function isQueuedSubscriber(
  subscriber: AnySubscriber,
): subscriber is QueuedSubscriber {
  return "queued" in subscriber;
}

const userEventSchemas = new WeakSet<EventSchema>();

export function userEvent<const S extends EventSchema>(
  schema: S,
): UserEventSchema<S> {
  userEventSchemas.add(schema);
  return schema as UserEventSchema<S>;
}

export function isUserEventSchema(schema: EventSchema): boolean {
  return userEventSchemas.has(schema);
}

export function defineEvents<const M extends EventMap>(map: M): M {
  return map;
}

export function defineSubscribers<const M extends SubscriberMap>(map: M): M {
  return map;
}

export function eventOrigin(context: OrgContext): OrganizationEventOrigin {
  return {
    organizationId: context.organizationId,
    actorUserId: context.userId,
    serviceMode: context.serviceMode,
    impersonatedBy: context.impersonatedBy,
  };
}

export function userEventOrigin(source: {
  userId: string;
  impersonatedBy: string | null;
}): UserEventOrigin {
  return {
    organizationId: null,
    actorUserId: source.userId,
    impersonatedBy: source.impersonatedBy,
  };
}
