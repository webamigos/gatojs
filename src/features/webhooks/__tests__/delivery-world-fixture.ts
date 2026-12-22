import { vi } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import type {
  OrganizationJobContext,
  SystemJobContext,
} from "@/shared/lib/jobs";
import { runInJobScope } from "@/shared/lib/jobs/job-scope";
import { createTestJobContext } from "@/shared/lib/jobs/testing";
import type {
  OutboundPolicy,
  safeFetch,
  SafeFetchInit,
  SafeFetchResult,
} from "@/shared/lib/outbound";
import { prisma } from "@/shared/lib/prisma";
import { runInOrganizationScope } from "@/shared/lib/tenant-scope";
import { createUser } from "@/test/integration/database";
import { sealSecret } from "../services/endpoint-secret";
import {
  queueProbe,
  recordEnqueue,
  SUBSCRIBER_JOB,
  type QueuedJob,
} from "./queue-probe-fixture";
import { webhooksProbe } from "./webhooks-registry-fixture";
import { currentSession, type World } from "./webhooks-world-fixture";

export const ORG_A = "0190a000-0000-7000-8000-00000000a001";
export const ORG_B = "0190a000-0000-7000-8000-00000000b001";
export const EVENT_ID = "0190a000-0000-7000-8000-000000000001";
export const ENDPOINT_A = "0190a000-0000-7000-8000-00000000e001";
export const ENDPOINT_B = "0190a000-0000-7000-8000-00000000e002";
export const ENDPOINT_C = "0190a000-0000-7000-8000-00000000e003";
export const ENDPOINT_D = "0190a000-0000-7000-8000-00000000e004";
export const DELIVERY = "0190a000-0000-7000-8000-00000000d001";
export const OTHER_DELIVERY = "0190a000-0000-7000-8000-00000000d002";

export const SECRET = "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw";
export const PREVIOUS_SECRET =
  "whsec_AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE=";

export const BODY_OF_EVENT = `{"id":"0190a000-0000-7000-8000-000000000001","type":"uploads.deleted","timestamp":"2026-12-19T10:00:00.000Z","organizationId":"0190a000-0000-7000-8000-00000000a001","data":{"uploadId":"up-1"}}`;

export interface DeliveryHarness {
  store: string;
  reset(): Promise<void>;
  isBlocked(): Promise<boolean>;
  mostDeliveriesRead(): number;
}

export async function untilBlocked(
  harness: DeliveryHarness,
  running: Promise<unknown>,
): Promise<void> {
  let hasEnded = false;
  const end = () => {
    hasEnded = true;
  };
  running.then(end, end);
  while (!hasEnded && !(await harness.isBlocked())) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

export function atTime(now: string): void {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(now) });
}

export async function seedDeliveryWorld(): Promise<World> {
  const alice = await createUser({ email: "alice@a.example" });
  const adam = await createUser({ email: "adam@a.example" });
  const carol = await createUser({ email: "carol@a.example" });
  const bob = await createUser({ email: "bob@b.example" });
  const superadmin = await createUser({
    email: "service@webamigos.example",
    role: "superadmin",
  });
  const orgA = await prisma.organization.create({
    data: {
      id: ORG_A,
      name: "Org A",
      slug: "org-a",
      members: {
        create: [
          { userId: alice.id, role: "owner" },
          { userId: adam.id, role: "admin" },
          { userId: carol.id, role: "member" },
        ],
      },
    },
    select: { id: true },
  });
  const orgB = await prisma.organization.create({
    data: {
      id: ORG_B,
      name: "Org B",
      slug: "org-b",
      members: { create: [{ userId: bob.id, role: "owner" }] },
    },
    select: { id: true },
  });
  return { alice, adam, carol, bob, superadmin, orgA, orgB };
}

export async function resetDeliveryWorld(
  harness: DeliveryHarness,
): Promise<World> {
  vi.useRealTimers();
  await harness.reset();
  webhooksProbe.reset();
  queueProbe.reset();
  currentSession.value = null;
  return seedDeliveryWorld();
}

export async function seedWebhookEndpoint(
  overrides: Partial<Prisma.WebhookEndpointUncheckedCreateInput> & {
    secret?: string;
  } = {},
): Promise<void> {
  const { secret = SECRET, organizationId = ORG_A, ...fields } = overrides;
  await prisma.webhookEndpoint.create({
    data: {
      id: ENDPOINT_A,
      organizationId,
      url: "https://hooks.example.com/in",
      description: "ERP",
      events: ["uploads.deleted"],
      secretCiphertext: await sealSecret(organizationId, secret),
      createdAt: new Date("2026-12-18T10:00:00.000Z"),
      ...fields,
    },
  });
}

export async function seedWebhookEvent(
  overrides: Partial<Prisma.WebhookEventUncheckedCreateInput> = {},
): Promise<void> {
  await prisma.webhookEvent.create({
    data: {
      id: EVENT_ID,
      organizationId: ORG_A,
      type: "uploads.deleted",
      occurredAt: new Date("2026-12-19T10:00:00.000Z"),
      data: { uploadId: "up-1" },
      createdAt: new Date("2026-12-19T10:00:00.000Z"),
      ...overrides,
    },
  });
}

export async function seedWebhookDelivery(
  overrides: Partial<Prisma.WebhookDeliveryUncheckedCreateInput> = {},
): Promise<void> {
  await prisma.webhookDelivery.create({
    data: {
      id: DELIVERY,
      organizationId: ORG_A,
      endpointId: ENDPOINT_A,
      eventId: EVENT_ID,
      status: "pending",
      attempts: 0,
      nextAttemptAt: new Date("2026-12-19T10:00:00.000Z"),
      createdAt: new Date("2026-12-19T10:00:00.000Z"),
      ...overrides,
    },
  });
}

export async function seedPendingDelivery(
  overrides: Partial<Prisma.WebhookDeliveryUncheckedCreateInput> = {},
): Promise<void> {
  await seedWebhookEndpoint();
  await seedWebhookEvent();
  await seedWebhookDelivery(overrides);
}

export async function deliveryRow(id = DELIVERY, organizationId = ORG_A) {
  return prisma.webhookDelivery.findFirstOrThrow({
    where: { id, organizationId },
  });
}

export async function endpointState(id = ENDPOINT_A, organizationId = ORG_A) {
  return prisma.webhookEndpoint.findFirstOrThrow({
    where: { id, organizationId },
  });
}

export async function attemptsOf(
  deliveryId = DELIVERY,
  organizationId = ORG_A,
) {
  return prisma.webhookAttempt.findMany({
    where: { deliveryId, organizationId },
    orderBy: { startedAt: "asc" },
  });
}

export async function deliveriesOf(organizationId: string) {
  return prisma.webhookDelivery.findMany({ where: { organizationId } });
}

const MAIL_JOB = "jobs.send-mail";

function isInTransaction({ options }: QueuedJob): boolean {
  return options.tx !== undefined && options.tx !== prisma;
}

export function enqueuedJobs() {
  return queueProbe.enqueued
    .filter(({ name }) => name !== MAIL_JOB && name !== SUBSCRIBER_JOB)
    .map((job) => ({
      organizationId: job.organizationId,
      name: job.name,
      payload: job.payload,
      jobKey: job.options.jobKey,
      delayMs: job.options.delayMs ?? 0,
      inTransaction: isInTransaction(job),
    }));
}

export function enqueuedOrigins() {
  return queueProbe.enqueued.map(({ name, origin }) => ({ name, origin }));
}

export function enqueuedSubscribers() {
  return queueProbe.enqueued
    .filter(({ name }) => name === SUBSCRIBER_JOB)
    .map((job) => ({
      organizationId: job.organizationId,
      payload: job.payload,
      inTransaction: isInTransaction(job),
    }));
}

export function enqueuedMails() {
  return queueProbe.enqueued
    .filter(({ name }) => name === MAIL_JOB)
    .map((job) => ({
      organizationId: job.organizationId,
      to: (job.payload as { to: string }).to,
      inTransaction: isInTransaction(job),
    }))
    .sort((left, right) => left.to.localeCompare(right.to));
}

export function organizationContext(
  options: { organizationId?: string; signal?: AbortSignal } = {},
): OrganizationJobContext {
  const organizationId = options.organizationId ?? ORG_A;
  const context = createTestJobContext({ organizationId });
  const origin = { organizationId, actorUserId: null, serviceMode: false };
  return {
    ...context,
    organizationId,
    signal: options.signal ?? context.signal,
    enqueue: (name, payload, enqueueOptions) =>
      recordEnqueue(origin, name, payload, enqueueOptions),
  };
}

export function systemContext(
  options: { signal?: AbortSignal } = {},
): SystemJobContext {
  const context = createTestJobContext();
  const origin = {
    organizationId: null,
    actorUserId: null,
    serviceMode: false,
  };
  return {
    ...context,
    organizationId: undefined,
    signal: options.signal ?? context.signal,
    enqueue: (name, payload, enqueueOptions) =>
      recordEnqueue(origin, name, payload, enqueueOptions),
  };
}

export function asOrganizationJob<T>(
  organizationId: string,
  work: () => Promise<T>,
): Promise<T> {
  return runInJobScope(() => runInOrganizationScope(organizationId, work));
}

export function asSystemJob<T>(work: () => Promise<T>): Promise<T> {
  return runInJobScope(work);
}

export interface FetchCall {
  url: string;
  init: SafeFetchInit;
  policy: OutboundPolicy;
}

export function answer(
  status: number,
  extra: Partial<SafeFetchResult> = {},
): SafeFetchResult {
  return { status, headers: {}, bodySnippet: "", durationMs: 42, ...extra };
}

export function fakeFetch(
  respond: () => SafeFetchResult | Promise<SafeFetchResult>,
): { fetch: typeof safeFetch; calls: FetchCall[] } {
  const calls: FetchCall[] = [];
  return {
    calls,
    fetch: async (url, init, policy) => {
      calls.push({ url, init, policy });
      return respond();
    },
  };
}

export function stalledFetch() {
  let started = () => {};
  let settle: (result: SafeFetchResult) => void = () => {};
  const hasStarted = new Promise<void>((resolve) => {
    started = resolve;
  });
  const result = new Promise<SafeFetchResult>((resolve) => {
    settle = resolve;
  });
  const fake = fakeFetch(() => {
    started();
    return result;
  });
  return {
    ...fake,
    hasStarted,
    respond: (value: SafeFetchResult) => settle(value),
  };
}

export const middle = () => 0.5;
