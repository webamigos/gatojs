import type { z } from "zod";
import type { OutboundMethod } from "@/shared/lib/outbound/transport";
import type { ServiceQuery } from "./request-target";

interface CommonRequest<R extends z.ZodType | null> {
  path: string;
  params?: Record<string, string | number>;
  query?: ServiceQuery;
  response: R;
  errors?: Readonly<Record<string, string>>;
  timeoutMs?: number;
  signal?: AbortSignal;
}

interface ReadRequest<R extends z.ZodType | null> extends CommonRequest<R> {
  method: "GET";
  body?: never;
  idempotencyKey?: never;
}

interface WriteRequest<R extends z.ZodType | null> extends CommonRequest<R> {
  method: Exclude<OutboundMethod, "GET">;
  body?: unknown;
  idempotencyKey: string | null;
}

export interface StreamRequest<
  R extends z.ZodType | null,
> extends WriteRequest<R> {
  idempotencyKey: string;
}

export interface StreamOptions<E extends z.ZodType> {
  event: E;
  onEvent: (event: z.output<E>) => unknown;
  idleTimeoutMs?: number;
}

export type ServiceRequest<R extends z.ZodType | null> =
  ReadRequest<R> | WriteRequest<R>;

export type ServiceResponse<R extends z.ZodType | null> = R extends z.ZodType
  ? z.output<R>
  : void;
