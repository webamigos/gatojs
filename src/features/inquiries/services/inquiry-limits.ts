import { addressLimiter } from "@/shared/lib/rate-limit";

const PER_ADDRESS = { windowSeconds: 600, max: 5 };
const PER_FORM = { windowSeconds: 3600, max: 100 };

export async function isOverLimit(
  formId: string,
  address: string | null,
): Promise<boolean> {
  throw new Error("not implemented");
}
