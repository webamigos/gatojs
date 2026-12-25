import { createFailedCallLimit } from "@/shared/lib/rate-limit/failed-calls";

export const { blockedAddressSeconds, countFailedCall } = createFailedCallLimit(
  {
    module: "api-keys",
    counter: "api-key-failures",
    label: "API",
    credential: "key",
  },
);
