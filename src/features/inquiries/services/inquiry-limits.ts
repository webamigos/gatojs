import { addressLimiter } from "@/shared/lib/rate-limit";

const PER_ADDRESS = { windowSeconds: 600, max: 5 };
const PER_FORM = { windowSeconds: 3600, max: 100 };

export async function isOverLimit(
  formId: string,
  address: string | null,
): Promise<boolean> {
  if (address !== null) {
    const visitor = await addressLimiter().consume(
      `address:${address}:inquiries`,
      PER_ADDRESS,
    );
    if (!visitor.allowed) {
      return true;
    }
  }
  const form = await addressLimiter().consume(
    `inquiry-form:${formId}`,
    PER_FORM,
  );
  return !form.allowed;
}
