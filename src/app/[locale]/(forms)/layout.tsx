import type { Metadata } from "next";
import type { ReactNode } from "react";
import { setRequestLocale } from "next-intl/server";

// WHY: the page shows the state of the form at this moment, so nothing may store it.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { robots: { index: false, follow: false } };

interface FormsLayoutProps {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}

export default async function FormsLayout({
  children,
  params,
}: FormsLayoutProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <main className="mx-auto min-h-screen w-full max-w-2xl bg-background px-4 py-10 sm:px-6">
      {children}
    </main>
  );
}
