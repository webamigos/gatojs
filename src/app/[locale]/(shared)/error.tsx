"use client";

import { LinkErrorPage } from "@/features/share-links/components/link-error-page";

export default function SharedError() {
  return <LinkErrorPage onRetry={() => window.location.reload()} />;
}
