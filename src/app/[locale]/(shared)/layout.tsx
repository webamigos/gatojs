import type { ReactNode } from "react";
import { setRequestLocale } from "next-intl/server";
import { shareLinkMetadata } from "@/features/share-links/share-link-metadata";

// WHY: a page behind a link must never be stored, also for an address that is not a token.
export const dynamic = "force-dynamic";

export const metadata = shareLinkMetadata;

interface SharedLayoutProps {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}

export default async function SharedLayout({
  children,
  params,
}: SharedLayoutProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <main className="mx-auto min-h-screen w-full max-w-4xl bg-background px-4 py-10 sm:px-6">
      {children}
    </main>
  );
}
