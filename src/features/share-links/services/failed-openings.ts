import { createFailedCallLimit } from "@/shared/lib/rate-limit/failed-calls";

export const { blockedAddressSeconds, countFailedCall } = createFailedCallLimit(
  {
    module: "share-links",
    counter: "share-link-failures",
    label: "SHARE LINKS",
    credential: "link",
  },
);
