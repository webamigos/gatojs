import { z } from "zod";

export const mailedErrorSchema = z
  .enum([
    "http-status",
    "redirect",
    "timeout",
    "connect",
    "tls",
    "response-too-large",
    "unreachable-address",
    "unknown",
  ])
  .catch("unknown");

export const endpointDisabledPropsSchema = z.object({
  description: z.string(),
  host: z.string(),
  days: z.number().int().nullable(),
  error: mailedErrorSchema,
  url: z.string(),
});

export type EndpointDisabledProps = z.output<
  typeof endpointDisabledPropsSchema
>;
