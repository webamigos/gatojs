import { describe, expect, it } from "vitest";
import { envSchema } from "../env";

const TOO_LOW = "webhooks: JOBS_MAX_ENVELOPE_BYTES must be at least 65536";

function messages(value: string | undefined): string[] {
  const parsed = envSchema.safeParse({ JOBS_MAX_ENVELOPE_BYTES: value });
  return parsed.success
    ? []
    : parsed.error.issues.map(({ message }) => message);
}

describe("webhooks env", () => {
  it.each(["32768", "65535", "1"])(
    "stops the start when JOBS_MAX_ENVELOPE_BYTES is %s",
    (value) => {
      expect(messages(value)).toEqual([TOO_LOW]);
    },
  );

  it.each([undefined, "", "65536", "131072"])(
    "accepts JOBS_MAX_ENVELOPE_BYTES %j",
    (value) => {
      expect(messages(value)).toEqual([]);
    },
  );
});
