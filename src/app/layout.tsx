import type { Metadata, Viewport } from "next";
import { getLocale } from "next-intl/server";
import gatoConfig from "@/gato.config";
import { env } from "@/env";
import { fontVariables } from "@/gato.fonts";
import { defaultLocale } from "@/i18n/config";
import { project } from "@/shared/config/project";
import { appMetadataOf } from "@/shared/lib/app/identity";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  return appMetadataOf({
    config: gatoConfig,
    fallbackName: project.name,
    locale: await getLocale(),
    defaultLocale,
    appUrl: env.APP_URL,
  });
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const locale = await getLocale();
  return (
    <html
      lang={locale}
      className={`${fontVariables} antialiased`}
      suppressHydrationWarning
    >
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
