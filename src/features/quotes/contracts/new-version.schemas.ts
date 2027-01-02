import { z } from "zod";
import { idSchema } from "@/shared/lib/ids";

export const createVersionSchema = z.strictObject({ versionId: idSchema });

export type CreateVersionInput = z.input<typeof createVersionSchema>;

const shownVersionSchema = z
  .string()
  .regex(/^[1-9]\d{0,8}$/)
  .transform(Number);

// WHY: null is an address that names no version, and undefined asks for the current one.
export function readShownVersion(
  version: string | string[] | undefined,
): number | null | undefined {
  return version === undefined
    ? undefined
    : (shownVersionSchema.safeParse(version).data ?? null);
}
