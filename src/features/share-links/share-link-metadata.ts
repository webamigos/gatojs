import type { Metadata } from "next";

export const shareLinkMetadata = {
  robots: { index: false, follow: false },
  referrer: "no-referrer",
} as const satisfies Metadata;
